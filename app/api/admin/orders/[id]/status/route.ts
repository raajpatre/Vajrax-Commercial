import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { OrderStatus } from '@/lib/supabase/types';

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    // 1. Verify admin authorization
    const auth = await verifyAdminRequest(request);
    if (!auth.isAdmin) {
      return NextResponse.json({ error: auth.errorMessage || 'Unauthorized admin access' }, { status: 403 });
    }

    const orderId = params.id;
    if (!orderId) {
      return NextResponse.json({ error: 'Missing order ID parameter' }, { status: 400 });
    }

    const body = await request.json();
    const { status, assigned_printer_id } = body as { status?: OrderStatus; assigned_printer_id?: number };

    // Runtime allowlist validation — prevent arbitrary strings being written to DB
    const VALID_STATUSES: OrderStatus[] = ['QUEUED', 'PRINTING', 'COMPLETED', 'DELIVERED', 'CANCELLED'];
    if (!status || !VALID_STATUSES.includes(status)) {
      return NextResponse.json({ error: `Invalid status value. Must be one of: ${VALID_STATUSES.join(', ')}` }, { status: 400 });
    }

    const adminSupabase = createAdminClient();

    // 2. Fetch target order
    const { data: existingOrder, error: fetchError } = await adminSupabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (fetchError || !existingOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    let stlFilePath = existingOrder.stl_file_path;

    // 3. Post-Print Cleanup when transitioning to COMPLETED or DELIVERED
    if (status === 'COMPLETED' || status === 'DELIVERED') {
      if (stlFilePath && stlFilePath !== '[DELETED_FOR_PRIVACY]') {
        const { error: deleteError } = await adminSupabase.storage
          .from('stl-uploads')
          .remove([stlFilePath]);

        if (deleteError) {
          console.error(`Failed to delete STL storage file for order ${orderId}:`, deleteError.message);
        }
        stlFilePath = '[DELETED_FOR_PRIVACY]';
      }
    }

    // 4. Build update payload
    const updatePayload: Record<string, any> = {
      status,
      stl_file_path: stlFilePath,
    };

    if (status === 'COMPLETED' || status === 'DELIVERED') {
      updatePayload.completed_at = existingOrder.completed_at || new Date().toISOString();
    }

    if (assigned_printer_id !== undefined) {
      updatePayload.assigned_printer_id = assigned_printer_id;
    }

    const { data: updatedOrder, error: updateError } = await adminSupabase
      .from('orders')
      .update(updatePayload)
      .eq('id', orderId)
      .select()
      .single();

    if (updateError) {
      console.error('Status update DB error:', updateError.code);
      return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 });
    }

    // 5. Update Printer current_order_id
    if (assigned_printer_id) {
      if (status === 'PRINTING') {
        await adminSupabase
          .from('printers')
          .update({ current_order_id: orderId })
          .eq('id', assigned_printer_id);
      } else if (status === 'COMPLETED' || status === 'DELIVERED' || status === 'CANCELLED') {
        await adminSupabase
          .from('printers')
          .update({ current_order_id: null })
          .eq('id', assigned_printer_id);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Order status updated to ${status}.`,
      order: updatedOrder,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error during status update';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
