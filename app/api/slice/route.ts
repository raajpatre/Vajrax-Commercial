import { NextResponse } from 'next/server';
import { runSecureSlice } from '@/lib/slicer';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getLivePricingSettings, getPricingForUser } from '@/lib/pricing';

const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB Hard Limit

export async function POST(request: Request) {
  try {
    // Require authenticated session before running expensive slicer computation
    let userEmail: string | undefined;
    try {
      const supabase = await createServerSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.id) {
        return NextResponse.json({ error: 'Unauthorized. Please sign in to use the slicer.' }, { status: 401 });
      }
      userEmail = user.email;
    } catch {
      return NextResponse.json({ error: 'Authentication error. Please sign in.' }, { status: 401 });
    }

    const contentLength = request.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'File size exceeds maximum upload limit of 200 MB.' },
        { status: 413 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('stl_file') as File | null;
    const qualityPreset = (formData.get('quality_preset') as string || 'NORMAL').toUpperCase() as 'NORMAL' | 'PRECISION';
    const infillPresetRaw = (formData.get('infill_preset') as string || 'STANDARD_25').toUpperCase();

    if (!file) {
      return NextResponse.json(
        { error: 'Missing required "stl_file" form data field.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: `File size (${(file.size / (1024 * 1024)).toFixed(2)} MB) exceeds 200 MB limit.` },
        { status: 413 }
      );
    }

    // Map infill preset to density percentage
    let infillDensityPercent = 25;
    if (infillPresetRaw.includes('15')) infillDensityPercent = 15;
    else if (infillPresetRaw.includes('70')) infillDensityPercent = 70;
    else infillDensityPercent = 25;

    const fileBuffer = Buffer.from(await file.arrayBuffer());
    const fileSizeMb = Math.round((file.size / (1024 * 1024)) * 100) / 100;

    // Run secure slicing engine with CLI parameters
    const sliceResult = await runSecureSlice({
      stlBuffer: fileBuffer,
      originalFilename: file.name,
      infillDensityPercent,
      qualityPreset,
    });

    const { max_x, max_y, max_z } = sliceResult.boundingBox;

    // Admin Review Evaluation
    const requiresAdminReview =
      fileSizeMb > 50 || max_x > 256 || max_y > 256 || max_z > 256;

    const initialStatus = requiresAdminReview
      ? 'PENDING_ADMIN_APPROVAL'
      : 'AWAITING_PAYMENT';

    // Dynamic Dual Pricing Calculation & Transparent Breakdown
    const livePricingSettings = await getLivePricingSettings();
    const userPricing = getPricingForUser(userEmail, qualityPreset, sliceResult.weightGrams, livePricingSettings);

    return NextResponse.json({
      success: true,
      stl_file_name: file.name,
      file_size_mb: fileSizeMb,
      bounding_box: {
        x: max_x,
        y: max_y,
        z: max_z,
      },
      calculated_weight_grams: sliceResult.weightGrams,
      estimated_print_time_seconds: sliceResult.printTimeSeconds,
      quality_preset: qualityPreset,
      infill_preset: infillPresetRaw,
      customer_type: userPricing.customerType,
      is_college_account: userPricing.isCollegeAccount,
      allowed_delivery: userPricing.allowedDelivery,
      print_rate_per_gram: userPricing.ratePerGram,
      raw_calculated_cost: userPricing.rawCalculatedCost,
      is_minimum_fee_applied: userPricing.isMinimumFeeApplied,
      min_order_fee: userPricing.minOrderFee,
      print_cost: userPricing.calculatedPrintCost,
      requires_admin_review: requiresAdminReview,
      review_reasons: requiresAdminReview
        ? [
            fileSizeMb > 50 ? `File size (${fileSizeMb} MB) > 50 MB` : null,
            max_x > 256 ? `Width (${max_x} mm) exceeds Bambu Lab P1S 256mm build plate` : null,
            max_y > 256 ? `Depth (${max_y} mm) exceeds Bambu Lab P1S 256mm build plate` : null,
            max_z > 256 ? `Height (${max_z} mm) exceeds Bambu Lab P1S 256mm build height` : null,
          ].filter(Boolean)
        : [],
      initial_status: initialStatus,
      used_fallback_engine: sliceResult.usedFallback,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown slicing engine error';
    return NextResponse.json(
      { error: 'Failed to process STL slicing request', details: message },
      { status: 500 }
    );
  }
}
