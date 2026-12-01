import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';
import { calculateShippingCost } from '@/lib/shipping-calculator';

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

    const body = await request.json().catch(() => ({}));
    const { adjusted_weight_grams, adjusted_print_cost, admin_notes } = body;

    const adminSupabase = createAdminClient();

    // 2. Fetch existing order
    const { data: existingOrder, error: fetchError } = await adminSupabase
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .single();

    if (fetchError || !existingOrder) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const updatedWeight = adjusted_weight_grams !== undefined ? parseFloat(adjusted_weight_grams) : existingOrder.calculated_weight_grams;
    const printRate = existingOrder.quality_preset === 'PRECISION' ? 7 : 5;
    const defaultPrintCost = Math.max(30, Math.round(updatedWeight * printRate * 100) / 100);
    const updatedPrintCost = adjusted_print_cost !== undefined ? parseFloat(adjusted_print_cost) : defaultPrintCost;

    const updatedShippingCost = calculateShippingCost(existingOrder.delivery_type, updatedWeight);
    const updatedTotalPrice = Math.round((updatedPrintCost + updatedShippingCost) * 100) / 100;

    // Approved orders can now proceed to payment.
    const updatePayload = {
      calculated_weight_grams: updatedWeight,
      print_cost: updatedPrintCost,
      shipping_cost: updatedShippingCost,
      total_price: updatedTotalPrice,
      status: 'AWAITING_PAYMENT',
    };

    const { data: updatedOrder, error: updateError } = await adminSupabase
      .from('orders')
      .update(updatePayload)
      .eq('id', orderId)
      .select()
      .single();

    if (updateError) {
      return NextResponse.json({ error: 'Failed to approve order', details: updateError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: `Order ${orderId} approved and is awaiting payment. Notification flag triggered.`,
      notification_triggered: {
        event: 'ORDER_APPROVED_BY_ADMIN',
        recipient_whatsapp: existingOrder.contact_whatsapp,
        new_total_price: updatedTotalPrice,
      },
      order: updatedOrder,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error during order approval';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
