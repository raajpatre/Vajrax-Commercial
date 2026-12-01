'use client';

import { Suspense, useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';

function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const searchParams = useSearchParams();
  const explicitRedirectPath = searchParams.get('redirect');

  const supabase = createClient();
  const isCollegeEmail = email.toLowerCase().trim().endsWith('@svyasa-sas.edu.in');
  const isAdminEmail = email.toLowerCase().trim().includes('admin');

  const setUserSessionCookie = (userId: string, userEmail: string, role?: string) => {
    const isCollege = userEmail.toLowerCase().trim().endsWith('@svyasa-sas.edu.in');
    const isAdmin = role === 'admin' || userEmail.toLowerCase().trim().includes('admin');

    const sessionUser = {
      id: userId,
      email: userEmail.trim(),
      user_metadata: {
        is_college: isCollege,
        role: isAdmin ? 'admin' : 'user',
      },
    };
    document.cookie = `vajrax-mock-user=${encodeURIComponent(JSON.stringify(sessionUser))}; path=/; max-age=86400`;
  };

  const getAutoRedirectPath = (userEmailStr: string) => {
    if (explicitRedirectPath) return explicitRedirectPath;
    return userEmailStr.toLowerCase().trim().includes('admin') ? '/admin/dashboard' : '/slicer';
  };

  // Listen for real email confirmation link redirects & Supabase auth state changes
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user?.email) {
        const uEmail = session.user.email;
        const uId = session.user.id;
        const uRole = uEmail.toLowerCase().includes('admin') ? 'admin' : 'user';
        setUserSessionCookie(uId, uEmail, uRole);
        setMessage({ type: 'success', text: 'Email verified! Redirecting to Slicer Engine...' });
        const targetPath = getAutoRedirectPath(uEmail);
        setTimeout(() => {
          window.location.href = targetPath;
        }, 300);
      }
    });

    if (typeof window !== 'undefined' && (window.location.hash.includes('access_token') || window.location.search.includes('code'))) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user?.email) {
          const uEmail = session.user.email;
          const uId = session.user.id;
          const uRole = uEmail.toLowerCase().includes('admin') ? 'admin' : 'user';
          setUserSessionCookie(uId, uEmail, uRole);
          setMessage({ type: 'success', text: 'Email verified! Redirecting to Slicer Engine...' });
          setTimeout(() => {
            window.location.href = getAutoRedirectPath(uEmail);
          }, 300);
        }
      });
    }

    return () => subscription.unsubscribe();
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;

    setLoading(true);
    setMessage(null);

    const targetPath = getAutoRedirectPath(email);
    const role = isAdminEmail ? 'admin' : 'user';

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
      const redirectUrl = `${origin}/auth/callback?next=${encodeURIComponent(targetPath)}`;

      if (mode === 'signin') {
        // REAL SUPABASE SIGN IN
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          setMessage({ type: 'error', text: error.message });
          setLoading(false);
          return;
        }

        if (data.user) {
          setUserSessionCookie(data.user.id, data.user.email || email, role);
          setMessage({ type: 'success', text: 'Sign in successful! Redirecting...' });
          setTimeout(() => {
            window.location.href = targetPath;
          }, 200);
        }
      } else {
        // REAL SUPABASE SIGN UP
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: redirectUrl,
            data: {
              is_college: isCollegeEmail,
              role,
            },
          },
        });

        if (error) {
          // If error says user already registered, try sign in directly
          if (error.message?.toLowerCase().includes('already registered')) {
            const signInRes = await supabase.auth.signInWithPassword({
              email: email.trim(),
              password,
            });
            if (signInRes.data?.user) {
              setUserSessionCookie(signInRes.data.user.id, signInRes.data.user.email || email, role);
              setMessage({ type: 'success', text: 'Account exists! Logging you in...' });
              setTimeout(() => {
                window.location.href = targetPath;
              }, 300);
              return;
            }
          }
          setMessage({ type: 'error', text: error.message });
          setLoading(false);
          return;
        }

        if (data.user) {
          // If the user already had an account but hit the signup button, Supabase might return an empty identities array.
          if (data.user.identities && data.user.identities.length === 0) {
            const signInRes = await supabase.auth.signInWithPassword({
              email: email.trim(),
              password,
            });
            if (signInRes.data?.user) {
              setUserSessionCookie(signInRes.data.user.id, signInRes.data.user.email || email, role);
              setMessage({ type: 'success', text: 'Account found! Logging you in...' });
              setTimeout(() => {
                window.location.href = targetPath;
              }, 300);
              return;
            }
          }

          // Check if Email Confirmation is required (Supabase returns null session if unverified)
          if (!data.session) {
            setMessage({ type: 'success', text: 'Please check your email and click the confirmation link to complete signup.' });
            setLoading(false);
            return;
          }

          // If email confirmation is disabled in Supabase, they get a session instantly
          setUserSessionCookie(data.user.id, data.user.email || email, role);
          setMessage({ type: 'success', text: 'Account created! Redirecting...' });
          setTimeout(() => {
            window.location.href = targetPath;
          }, 300);
        }
      }
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Authentication failed. Please check your credentials.' });
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center py-12 px-4 bg-black selection:bg-zinc-800">
      <div className="relative max-w-md w-full bg-[#080808] border border-zinc-800/80 rounded-2xl p-8 space-y-6 shadow-2xl">
        
        {/* Subtitle */}
        <div className="flex items-start justify-between gap-4">
          <p className="flex-1 pt-1 text-center text-zinc-400 text-sm font-sans">
            Sign in or create account to start printing.
          </p>
          <Link
            href="/"
            aria-label="Close sign in and return home"
            title="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-700 text-zinc-400 transition-colors hover:border-emerald-700 hover:bg-emerald-950/40 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeLinecap="round" strokeWidth="1.5" />
            </svg>
          </Link>
        </div>

        {/* Campus Rate Discount Box */}
        <div className="bg-[#0b0b0d] border border-zinc-800/80 p-4 sm:p-4.5 rounded-xl flex items-start gap-4 text-xs font-sans">
          <svg className="w-6 h-6 text-zinc-200 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M22 10v6M2 10l10-5 10 5-10 5z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M6 12v5c3 3 9 3 12 0v-5" />
          </svg>
          <div>
            <h3 className="text-white font-bold text-base tracking-tight block mb-1">
              Campus Rate Discount
            </h3>
            <p className="text-zinc-400 text-xs leading-relaxed font-normal">
              Use your{' '}
              <span className="bg-[#18181b] border border-zinc-700/80 px-2 py-0.5 rounded-md text-[11px] font-mono text-zinc-200 font-normal inline-block mx-0.5">
                @svyasa-sas.edu.in
              </span>{' '}
              email for student benefits.
            </p>
          </div>
        </div>

        {/* Tab Switcher: Create Account | Sign In */}
        <div className="flex bg-black p-1 rounded-xl border border-zinc-900 text-sm font-sans font-medium">
          <button
            type="button"
            onClick={() => { setMode('signup'); setMessage(null); }}
            className={`flex-1 py-2.5 rounded-lg text-center transition-all ${
              mode === 'signup'
                ? 'bg-[#242424] text-white font-semibold shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => { setMode('signin'); setMessage(null); }}
            className={`flex-1 py-2.5 rounded-lg text-center transition-all ${
              mode === 'signin'
                ? 'bg-[#242424] text-white font-semibold shadow-md'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Sign In
          </button>
        </div>

        {/* Form Controls */}
        <form onSubmit={handleAuth} className="space-y-4">
          <div>
            <label className="block text-[11px] font-mono text-zinc-500 uppercase tracking-wider mb-2 font-medium">
              EMAIL ADDRESS
            </label>
            <input
              type="email"
              required
              placeholder="user@svyasa-sas.edu.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-black border border-zinc-800/90 rounded-lg px-4 py-3 text-sm font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono text-zinc-500 uppercase tracking-wider mb-2 font-medium">
              PASSWORD
            </label>
            <input
              type="password"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-black border border-zinc-800/90 rounded-lg px-4 py-3 text-sm font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors"
            />
          </div>

          {message && (
            <div
              className={`p-3.5 rounded-xl text-xs font-sans leading-relaxed border ${
                message.type === 'error'
                  ? 'bg-red-950/60 border-red-800/80 text-red-300'
                  : 'bg-emerald-950/60 border-emerald-800/80 text-emerald-300'
              }`}
            >
              {message.text}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 rounded-lg font-bold bg-white text-black hover:bg-zinc-200 transition-colors shadow-md disabled:opacity-50 text-sm font-sans flex items-center justify-center gap-2 mt-2"
          >
            {loading ? (
              <>
                <div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                <span>Processing...</span>
              </>
            ) : mode === 'signup' ? (
              'Create Account'
            ) : (
              'Sign In'
            )}
          </button>
        </form>

      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-black flex items-center justify-center text-xs font-mono text-zinc-500">Loading authentication form...</div>}>
      <LoginForm />
    </Suspense>
  );
}
