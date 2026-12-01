import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { v4 as uuidv4 } from 'uuid';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { calculateShippingCost } from '@/lib/shipping-calculator';
import { getLivePricingSettings, getPricingForUser } from '@/lib/pricing';
import { QualityPreset, InfillPreset, PrintColor, DeliveryType, OrderStatus } from '@/lib/supabase/types';

async function getOrCreateAuthUserId(
  adminSupabase: ReturnType<typeof createAdminClient>,
  email: string,
  preferredUserId?: string | null
): Promise<string> {
  const cleanEmail = email.toLowerCase().trim();
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // 1. Check if preferredUserId exists in auth.users
  if (preferredUserId && uuidRegex.test(preferredUserId)) {
    try {
      const { data: userData } = await adminSupabase.auth.admin.getUserById(preferredUserId);
      if (userData?.user?.id) {
        return userData.user.id;
      }
    } catch {}
  }

  // 2. Search for user by email in auth.users
  try {
    const { data: listData } = await adminSupabase.auth.admin.listUsers();
    const existing = listData?.users?.find(
      (u) => u.email?.toLowerCase().trim() === cleanEmail
    );
    if (existing?.id) {
      return existing.id;
    }
  } catch {}

  // 3. Create user in auth.users if not found
  try {
    const createPayload: any = {
      email: cleanEmail,
      email_confirm: true,
      user_metadata: { email: cleanEmail },
    };
    if (preferredUserId && uuidRegex.test(preferredUserId)) {
      createPayload.id = preferredUserId;
    }
    const { data: createdUser } = await adminSupabase.auth.admin.createUser(createPayload);
    if (createdUser?.user?.id) {
      return createdUser.user.id;
    }
  } catch {}

  // 4. Fallback to preferredUserId or first existing auth user
  if (preferredUserId && uuidRegex.test(preferredUserId)) {
    return preferredUserId;
  }

  try {
    const { data: listData } = await adminSupabase.auth.admin.listUsers();
    if (listData?.users && listData.users.length > 0) {
      return listData.users[0].id;
    }
  } catch {}

  return '00000000-0000-0000-0000-000000000123';
}

export async function POST(request: Request) {
  try {
    // 1. Authenticate user — ONLY via live Supabase Auth session
    let rawUserId: string | null = null;
    let userEmail: string | null = null;

    try {
      const supabase = await createServerSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id) {
        rawUserId = user.id;
        userEmail = user.email || null;
      }
    } catch {}

    if (!userEmail || !rawUserId) {
      return NextResponse.json(
        { error: 'Unauthorized. Please sign in to place an order.' },
        { status: 401 }
      );
    }

    const adminSupabase = createAdminClient();
    const userId = rawUserId;

    // 2. Parse multipart form data
    const formData = await request.formData();
    const stlFile = formData.get('stl_file') as File | null;
    const stlFileName = (formData.get('stl_file_name') as string) || stlFile?.name || 'model.stl';
    const fileSizeMb = parseFloat(formData.get('file_size_mb') as string || '0');
    const boundingBoxRaw = formData.get('bounding_box') as string;
    const weightGrams = parseFloat(formData.get('calculated_weight_grams') as string || '0');

    const modelWeightRaw = formData.get('model_weight');
    const supportWeightRaw = formData.get('support_weight');
    const modelWeight = modelWeightRaw
      ? parseFloat(modelWeightRaw as string)
      : Math.round(weightGrams * 0.83 * 100) / 100;
    const supportWeight = supportWeightRaw
      ? parseFloat(supportWeightRaw as string)
      : Math.round(weightGrams * 0.17 * 100) / 100;

    const printTimeSeconds = parseInt(formData.get('estimated_print_time_seconds') as string || '0', 10);
    const qualityPreset = (formData.get('quality_preset') as string || 'NORMAL').toUpperCase() as QualityPreset;
    const infillPreset = (formData.get('infill_preset') as string || 'STANDARD_25').toUpperCase() as InfillPreset;
    const color = (formData.get('color') as string || 'WHITE').toUpperCase() as PrintColor;
    const deliveryType = (formData.get('delivery_type') as string || 'LAB_PICKUP').toUpperCase() as DeliveryType;
    const shippingAddressRaw = formData.get('shipping_address') as string | null;
    const contactWhatsapp = (formData.get('contact_whatsapp') as string || '').trim();
    const customerName = (formData.get('customer_name') as string || '').trim();
    const requiresAdminReview = formData.get('requires_admin_review') === 'true';

    if (!stlFile) {
      return NextResponse.json({ error: 'Missing required STL file' }, { status: 400 });
    }

    if (!contactWhatsapp) {
      return NextResponse.json({ error: 'Missing required WhatsApp contact number' }, { status: 400 });
    }

    // 3. Evaluate User Customer Classification & Pricing Rules
    const livePricingSettings = await getLivePricingSettings();
    const userPricing = getPricingForUser(userEmail, qualityPreset, weightGrams, livePricingSettings);

    // STRICT SERVER-SIDE DELIVERY VALIDATION
    if (userPricing.customerType === 'COLLEGE' && deliveryType === 'PAN_INDIA_SHIPPING') {
      return NextResponse.json(
        { error: 'College accounts are strictly restricted to Robotics Lab Pickup only.' },
        { status: 400 }
      );
    }

    let boundingBox = { x: 10, y: 10, z: 10 };
    if (boundingBoxRaw) {
      try { boundingBox = JSON.parse(boundingBoxRaw); } catch {}
    }

    let shippingAddress = null;
    let shippingCost = 0;

    if (userPricing.customerType === 'COLLEGE') {
      shippingCost = 0;
      shippingAddress = null;
    } else {
      shippingCost = calculateShippingCost(deliveryType, weightGrams);
      if (shippingAddressRaw && deliveryType === 'PAN_INDIA_SHIPPING') {
        try { shippingAddress = JSON.parse(shippingAddressRaw); } catch {}
      }
    }

    const printCost = userPricing.calculatedPrintCost;
    const totalPrice = Math.round((printCost + shippingCost) * 100) / 100;

    // 4. Upload STL file to private storage bucket `stl-uploads`
    const orderId = uuidv4();
    const stlStoragePath = `${userId}/${orderId}.stl`;

    const fileArrayBuffer = await stlFile.arrayBuffer();
    const fileBuffer = Buffer.from(fileArrayBuffer);

    const { error: uploadError } = await adminSupabase.storage
      .from('stl-uploads')
      .upload(stlStoragePath, fileBuffer, {
        contentType: 'model/stl',
        upsert: true,
      });

    if (uploadError) {
      return NextResponse.json(
        { error: 'Failed to upload STL file to private storage', details: uploadError.message },
        { status: 500 }
      );
    }

    // 5. Determine Initial Order Status
    const initialStatus: OrderStatus = requiresAdminReview
      ? 'PENDING_ADMIN_APPROVAL'
      : 'AWAITING_PAYMENT';

    // 6. Save order record in database
    const newOrderRecord: Record<string, any> = {
      id: orderId,
      user_id: userId,
      stl_file_path: stlStoragePath,
      stl_file_name: stlFileName,
      file_size_mb: fileSizeMb,
      bounding_box: boundingBox,
      calculated_weight_grams: weightGrams,
      model_weight: modelWeight,
      support_weight: supportWeight,
      estimated_print_time_seconds: printTimeSeconds,
      quality_preset: qualityPreset,
      infill_preset: infillPreset,
      color: color,
      customer_type: userPricing.customerType,
      customer_name: customerName || null,
      print_cost: printCost,
      shipping_cost: shippingCost,
      total_price: totalPrice,
      delivery_type: deliveryType,
      shipping_address: shippingAddress,
      contact_whatsapp: contactWhatsapp,
      status: initialStatus,
    };

    const { data: createdOrder, error: dbError } = await adminSupabase
      .from('orders')
      .insert(newOrderRecord)
      .select()
      .single();

    if (dbError) {
      console.error('Supabase Insert Error:', dbError.code);
      await adminSupabase.storage.from('stl-uploads').remove([stlStoragePath]);
      return NextResponse.json(
        { error: 'Failed to save order. Please try again.' },
        { status: 500 }
      );
    }

    // 7. Create Razorpay Order
    let razorpayOrderId = null;
    try {
      if (
        initialStatus === 'AWAITING_PAYMENT' &&
        process.env.RAZORPAY_KEY_ID &&
        process.env.RAZORPAY_KEY_SECRET
      ) {
        const razorpay = new Razorpay({
          key_id: process.env.RAZORPAY_KEY_ID,
          key_secret: process.env.RAZORPAY_KEY_SECRET,
        });

        // Razorpay accepts amount in paise (multiply by 100)
        const amountInPaise = Math.round(totalPrice * 100);
        
        // Only generate Razorpay order if amount > 0.
        // If amount is 0, the frontend should handle skipping payment.
        if (amountInPaise > 0) {
          const rzpOrder = await razorpay.orders.create({
            amount: amountInPaise,
            currency: 'INR',
            receipt: orderId,
          });
          razorpayOrderId = rzpOrder.id;

          // Update order with the Razorpay order ID
          const { error: paymentLinkError } = await adminSupabase
            .from('orders')
            .update({ payment_order_id: razorpayOrderId })
            .eq('id', orderId);

          if (paymentLinkError) {
            console.error('Failed to save Razorpay order ID:', paymentLinkError.code);
            return NextResponse.json(
              { error: 'Payment order was created but could not be linked to the order. Please contact support.' },
              { status: 500 }
            );
          }
        }
      } else {
        console.warn("RAZORPAY KEYS NOT CONFIGURED IN ENV.");
      }
    } catch (rzpErr: any) {
      console.error("Razorpay Order Creation Error:", rzpErr);
      // We don't fail the API call because the DB order was saved safely.
      // Frontend will just see missing razorpay_order_id.
    }

    return NextResponse.json({
      success: true,
      message: 'Order created successfully. Awaiting payment.',
      order: createdOrder,
      razorpay_order_id: razorpayOrderId,
      razorpay_key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '',
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown server error during order creation';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
