import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyAdminRequest } from '@/lib/admin-auth';

export async function POST(request: Request) {
  // Require admin authentication — this endpoint deletes files and marks orders COMPLETED
  const auth = await verifyAdminRequest(request);
  if (!auth.isAdmin) {
    return NextResponse.json({ error: auth.errorMessage || 'Unauthorized' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { orderId } = body;

    if (!orderId || typeof orderId !== 'string') {
      return NextResponse.json(
        { error: 'Invalid or missing orderId parameter' },
        { status: 400 }
      );
    }

    const adminSupabase = createAdminClient();

    // 1. Fetch order details
    const { data: order, error: fetchError } = await adminSupabase
      .from('orders')
      .select('id, stl_file_path, status, user_id, completed_at')
      .eq('id', orderId)
      .single();

    if (fetchError || !order) {
      return NextResponse.json(
        { error: 'Order not found' },
        { status: 404 }
      );
    }

    const currentFilePath = order.stl_file_path;

    // 2. Permanently delete `.stl` file from private `stl-uploads` bucket if not already cleaned
    if (currentFilePath && currentFilePath !== '[DELETED_FOR_PRIVACY]') {
      const { error: deleteStorageError } = await adminSupabase.storage
        .from('stl-uploads')
        .remove([currentFilePath]);

      if (deleteStorageError) {
        console.error('Failed to delete STL file from storage:', deleteStorageError.message);
      }
    }

    // 3. Update stl_file_path in DB to '[DELETED_FOR_PRIVACY]' & status to 'COMPLETED'
    const { data: updatedOrder, error: updateError } = await adminSupabase
      .from('orders')
      .update({
        stl_file_path: '[DELETED_FOR_PRIVACY]',
        status: 'COMPLETED',
        completed_at: order.completed_at || new Date().toISOString(),
      })
      .eq('id', orderId)
      .select()
      .single();

    if (updateError) {
      return NextResponse.json(
        { error: 'Failed to update order status' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Order transitioned to COMPLETED and STL file deleted for privacy.',
      order: updatedOrder,
    });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
