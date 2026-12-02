'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ResendVerification from '@/components/auth/ResendVerification';

export default function VerifyEmailClient() {
  const token = useSearchParams().get('token');
  // verifying | success | error
  const [status, setStatus] = useState(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(
    token ? '' : 'This verification link is not complete. Open the link from the email again.'
  );
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    // React strict mode runs effects twice in development; the token works
    // only once, so send it once.
    if (!token || started.current) return;
    started.current = true;

    (async () => {
      try {
        const response = await fetch('/api/auth/verify-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
          setStatus('error');
          setMessage(data.message || 'This verification link is invalid or has expired.');
          return;
        }

        setStatus('success');
        const params = new URLSearchParams({ verified: '1' });
        if (data.email) params.set('email', data.email);
        router.replace(`/auth/signin?${params.toString()}`);
      } catch {
        setStatus('error');
        setMessage('Could not reach the server. Please reload the page to try again.');
      }
    })();
  }, [router, token]);

  if (status === 'verifying') {
    return <p className="text-center text-gray-700" role="status">Verifying your email address...</p>;
  }

  if (status === 'success') {
    return (
      <div className="space-y-4 text-center">
        <p className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded" role="status">
          Your email address is verified.
        </p>
        <Link href="/auth/signin" className="font-medium text-emerald-700 hover:text-emerald-600">
          Go to login
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded" role="alert">
        {message}
      </div>

      <div>
        <p className="text-sm text-gray-700 mb-3">
          Enter your email address to get a new verification link. If your account is already
          verified, just log in.
        </p>
        <ResendVerification />
      </div>

      <div className="text-center">
        <Link href="/auth/signin" className="font-medium text-emerald-700 hover:text-emerald-600">
          Go to login
        </Link>
      </div>
    </div>
  );
}
