import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export async function POST(request: Request, { params }: { params: { id: string } }) {
  try {
    // Require authenticated session — verify the user owns this order
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();

    if (!user?.id) {
      return NextResponse.json({ error: 'Unauthorized. Please sign in.' }, { status: 401 });
    }

    const orderId = params.id;
    if (!orderId) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const adminSupabase = createAdminClient();

    // 1. Fetch the order and verify ownership
    const { data: order, error: fetchError } = await adminSupabase
      .from('orders')
      .select('id, total_price, payment_order_id, status, user_id')
      .eq('id', orderId)
      .single();

    if (fetchError || !order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Ownership check — user must own this order
    if (order.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden. This order does not belong to you.' }, { status: 403 });
    }

    if (order.status !== 'AWAITING_PAYMENT') {
      return NextResponse.json({ error: 'This order is not ready for payment.' }, { status: 409 });
    }

    // If it already has a payment_order_id, just return it
    if (order.payment_order_id) {
      return NextResponse.json({
        success: true,
        payment_order_id: order.payment_order_id,
        razorpay_key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
      });
    }

    // 2. Generate Razorpay Order
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return NextResponse.json({ error: 'Payment system not configured' }, { status: 500 });
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });

    const amountInPaise = Math.round(order.total_price * 100);
    if (amountInPaise <= 0) {
      return NextResponse.json({ error: 'Order total is zero, payment not required.' }, { status: 400 });
    }

    const rzpOrder = await razorpay.orders.create({
      amount: amountInPaise,
      currency: 'INR',
      receipt: order.id,
    });

    const razorpayOrderId = rzpOrder.id;

    // 3. Save it to DB
    const { error: updateError } = await adminSupabase
      .from('orders')
      .update({ payment_order_id: razorpayOrderId })
      .eq('id', order.id);

    if (updateError) {
      return NextResponse.json({ error: 'Failed to save payment ID' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      payment_order_id: razorpayOrderId,
      razorpay_key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
    });

  } catch {
    return NextResponse.json({ error: 'Failed to generate payment order' }, { status: 500 });
  }
}
