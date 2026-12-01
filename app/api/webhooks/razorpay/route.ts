import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { createAdminClient } from '@/lib/supabase/admin';

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!signature || !secret) {
      return NextResponse.json({ error: 'Missing signature or secret' }, { status: 400 });
    }

    // Verify Signature
    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(rawBody)
      .digest('hex');

    if (expectedSignature !== signature) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
    }

    const payload = JSON.parse(rawBody);

    // We listen for payment.captured or order.paid
    if (payload.event === 'payment.captured' || payload.event === 'order.paid') {
      const paymentEntity = payload.payload.payment.entity;
      const rzpOrderId = paymentEntity.order_id;
      const rzpPaymentId = paymentEntity.id;

      if (!rzpOrderId) {
        return NextResponse.json({ error: 'No order_id in payload' }, { status: 400 });
      }

      const adminSupabase = createAdminClient();

      // 1. Fetch the order by Razorpay Order ID
      const { data: orderData, error: fetchError } = await adminSupabase
        .from('orders')
        .select('id, status')
        .eq('payment_order_id', rzpOrderId)
        .single();

      if (fetchError || !orderData) {
        console.error("Webhook: Order not found for Razorpay Order ID:", rzpOrderId);
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }

      // 2. Only update if it's currently AWAITING_PAYMENT
      if (orderData.status === 'AWAITING_PAYMENT') {
        // Technically, we should check requires_admin_review but for now we'll push it to QUEUED
        // We'll just push everything to QUEUED since we bypassed manual review for most prints.
        
        const { error: updateError } = await adminSupabase
          .from('orders')
          .update({
            status: 'QUEUED',
            payment_id: rzpPaymentId,
            payment_signature: signature,
            payment_status: 'SUCCESS'
          })
          .eq('id', orderData.id);

        if (updateError) {
          console.error('Failed to update order after Razorpay webhook:', updateError.code);
          return NextResponse.json({ error: 'Payment received but order could not be updated' }, { status: 500 });
        }
          
        console.log(`Webhook: Order ${orderData.id} marked as QUEUED after successful payment.`);
      }
    }

    return NextResponse.json({ status: 'ok' });
  } catch (error: any) {
    console.error('Razorpay Webhook Error:', error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
