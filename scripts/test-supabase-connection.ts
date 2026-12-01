import { loadEnvConfig } from '@next/env';
import { createClient } from '@supabase/supabase-js';

loadEnvConfig(process.cwd());

async function main() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    console.error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.',
    );
    process.exitCode = 1;
    return;
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await supabase.from('pricing_settings').select('id').limit(1);

  if (error) {
    console.error('Supabase read-only check failed:', error.message);
    process.exitCode = 1;
    return;
  }

  console.log('Supabase is reachable and pricing_settings is readable.');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown connection error';
  console.error('Supabase read-only check failed:', message);
  process.exitCode = 1;
});
