import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature } = body;

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      return NextResponse.json({ error: 'Missing required Razorpay fields' }, { status: 400 });
    }

    const secret = process.env.RAZORPAY_KEY_SECRET;
    if (!secret) {
      return NextResponse.json({ error: 'Razorpay secret not configured' }, { status: 500 });
    }

    // Algorithm: HMAC-SHA256(order_id + "|" + payment_id, KEY_SECRET)
    const generatedSignature = crypto
      .createHmac('sha256', secret)
      .update(razorpay_order_id + "|" + razorpay_payment_id)
      .digest('hex');

    if (generatedSignature !== razorpay_signature) {
      console.error("Signature mismatch in /api/verify-payment");
      return NextResponse.json({ error: 'Invalid payment signature' }, { status: 400 });
    }

    // Signature matches, update order status in database
    const adminSupabase = createAdminClient();

    // 1. Fetch the order by Razorpay Order ID
    const { data: orderData, error: fetchError } = await adminSupabase
      .from('orders')
      .select('id, status')
      .eq('payment_order_id', razorpay_order_id)
      .single();

    if (fetchError || !orderData) {
      console.error("Verify Payment: Order not found for Razorpay Order ID:", razorpay_order_id);
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 2. Only update if it's currently AWAITING_PAYMENT (prevent duplicate updates from webhook)
    if (orderData.status === 'AWAITING_PAYMENT') {
      const { error: updateError } = await adminSupabase
        .from('orders')
        .update({
          status: 'QUEUED',
          payment_id: razorpay_payment_id,
          payment_signature: razorpay_signature,
          payment_status: 'SUCCESS'
        })
        .eq('id', orderData.id);

      if (updateError) {
        console.error('Failed to update order after payment verification:', updateError.code);
        return NextResponse.json({ error: 'Payment verified but order could not be updated' }, { status: 500 });
      }
        
      console.log(`Verify Payment: Order ${orderData.id} marked as QUEUED after successful payment verification.`);
    }

    return NextResponse.json({ success: true, order_id: orderData.id });
  } catch (error: any) {
    console.error('Verify Payment Error:', error);
    return NextResponse.json({ error: 'Payment verification failed' }, { status: 500 });
  }
}
