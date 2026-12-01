import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin-auth';
import { createAdminClient } from '@/lib/supabase/admin';

export async function GET(request: Request) {
  try {
    // 1. Verify admin authorization
    const auth = await verifyAdminRequest(request);
    if (!auth.isAdmin) {
      return NextResponse.json({ error: auth.errorMessage || 'Unauthorized admin access' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const filterStatus = searchParams.get('filter');

    const adminSupabase = createAdminClient();

    // 2. Query orders from database (oldest first, latest last)
    let query = adminSupabase
      .from('orders')
      .select('*')
      .order('created_at', { ascending: true });

    if (filterStatus) {
      query = query.eq('status', filterStatus);
    }

    const { data: orders, error: dbError } = await query;

    if (dbError) {
      return NextResponse.json({ error: 'Failed to fetch orders', details: dbError.message }, { status: 500 });
    }

    // 3. Fetch profiles to build a userId → full name map
    const userNameMap: Record<string, string> = {};
    try {
      const { data: profiles } = await adminSupabase
        .from('profiles')
        .select('id, first_name, last_name, email');

      for (const p of profiles || []) {
        const firstName = (p.first_name || '').trim();
        const lastName = (p.last_name || '').trim();
        const fullName = [firstName, lastName].filter(Boolean).join(' ');
        if (fullName && p.id) {
          userNameMap[p.id] = fullName;
        }
      }
    } catch {
      // Non-fatal
    }

    // 3b. Secondary fallback: Auth user list for any user_ids still missing a name
    try {
      const orderUserIds = [...new Set((orders || []).map((o) => o.user_id).filter(Boolean))];
      const missingIds = orderUserIds.filter((id) => !userNameMap[id]);

      if (missingIds.length > 0) {
        const { data: usersData } = await adminSupabase.auth.admin.listUsers({ perPage: 1000 });
        for (const user of usersData?.users || []) {
          if (!missingIds.includes(user.id)) continue;
          const meta = user.user_metadata || {};
          const firstName = (meta.first_name || meta.firstName || '').trim();
          const lastName = (meta.last_name || meta.lastName || '').trim();
          const fullName = [firstName, lastName].filter(Boolean).join(' ');
          if (fullName) {
            userNameMap[user.id] = fullName;
          } else if (user.email) {
            // Parse name from email: "raaj.patre@svyasa-sas.edu.in" → "Raaj Patre"
            const emailPrefix = user.email.split('@')[0].replace(/[._]/g, ' ');
            const parsedName = emailPrefix
              .split(' ')
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
              .join(' ');
            userNameMap[user.id] = parsedName;
          }
        }
      }
    } catch {
      // Non-fatal
    }

    // 4. Attach signed URLs, effective status, and resolved customer name
    const enrichedOrders = await Promise.all(
      (orders || []).map(async (order) => {
        let signedUrl: string | null = null;

        if (order.stl_file_path && order.stl_file_path !== '[DELETED_FOR_PRIVACY]') {
          const { data: urlData } = await adminSupabase.storage
            .from('stl-uploads')
            .createSignedUrl(order.stl_file_path, 900); // 15 Minutes (900s)

          signedUrl = urlData?.signedUrl || null;
        }

        const effectiveStatus = order.status;

        // Resolve customer_name: prefer DB column (if it exists) → Auth metadata → contact_whatsapp → generic fallback
        const authName = order.user_id ? userNameMap[order.user_id] : null;
        const resolvedCustomerName =
          order.customer_name ||
          authName ||
          order.shipping_address?.fullName ||
          null;

        return {
          ...order,
          status: effectiveStatus,
          stl_signed_download_url: signedUrl,
          resolved_customer_name: resolvedCustomerName,
        };
      })
    );

    return NextResponse.json({
      success: true,
      count: enrichedOrders.length,
      orders: enrichedOrders,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown admin server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
