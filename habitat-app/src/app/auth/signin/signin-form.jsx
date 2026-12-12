'use client';

import { useState } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import ResendVerification from '@/components/auth/ResendVerification';
import FieldError, { fieldBorder } from '@/components/auth/FieldError';

// Must match EMAIL_NOT_VERIFIED in src/lib/emailVerification.js.
const EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED';

// Login only checks that something sensible was typed. It does not apply the
// strict signup rule (emailAddress.js): older accounts were created before
// that rule existed and must still be able to log in.
function validate({ email, password }) {
  return {
    email: !email.trim()
      ? 'Please enter your email address.'
      : !email.includes('@')
        ? 'The email address needs an @, like name@example.com.'
        : '',
    password: password ? '' : 'Please enter your password.',
  };
}

export default function SignInForm() {
  // /auth/verify-email sends people here with ?verified=1&email=... after success.
  const searchParams = useSearchParams();
  const justVerified = searchParams.get('verified') === '1';
  const [email, setEmail] = useState(() => (justVerified && searchParams.get('email')) || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [notVerified, setNotVerified] = useState(false);
  // Message per field, shown under that field.
  const [fieldErrors, setFieldErrors] = useState({});
  const router = useRouter();
  const { status } = useSession();

  // Redirect if already authenticated
  if (status === 'authenticated') {
    router.push('/');
    return null;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setNotVerified(false);

    const errors = validate({ email, password });
    setFieldErrors(errors);
    const firstInvalid = ['email', 'password'].find((field) => errors[field]);
    if (firstInvalid) {
      document.getElementById(firstInvalid === 'email' ? 'email-address' : 'password')?.focus();
      return;
    }

    setLoading(true);

    try {
      const result = await signIn('credentials', {
        redirect: false,
        email,
        password,
      });

      if (result.error) {
        if (result.error === EMAIL_NOT_VERIFIED) {
          setNotVerified(true);
          setError(
            'Please verify your email address first. Click the link in the email we sent you when you signed up.'
          );
        } else {
          setError(result.error);
        }
        setLoading(false);
        return;
      }

      // Redirect to dashboard or homepage
      router.push('/');
      router.refresh();
    } catch (error) {
      setError('An unexpected error occurred');
      setLoading(false);
    }
  };

  return (
    <>
      {justVerified && !error && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-3 rounded" role="status">
          Your email address is verified. You can now log in.
        </div>
      )}

      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
          <span className="block sm:inline">{error}</span>
        </div>
      )}

      {notVerified && (
        <div className="mt-4">
          <ResendVerification key={email} email={email} />
        </div>
      )}
      
      {/* noValidate: our own messages below each field replace the browser's popups. */}
      <form className="mt-8 space-y-6" onSubmit={handleSubmit} noValidate>
        <div className="space-y-3">
          <div>
            <label htmlFor="email-address" className="sr-only">
              Email address
            </label>
            <input
              id="email-address"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'signin-email-error' : undefined}
              className={`appearance-none relative block w-full px-3 py-2 border rounded-md placeholder-gray-500 text-gray-900 focus:outline-none focus:z-10 sm:text-sm ${fieldBorder(fieldErrors.email)}`}
              placeholder="Email address"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: '' }));
              }}
            />
            <FieldError id="signin-email-error" message={fieldErrors.email} />
          </div>
          <div>
            <label htmlFor="password" className="sr-only">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'signin-password-error' : undefined}
              className={`appearance-none relative block w-full px-3 py-2 border rounded-md placeholder-gray-500 text-gray-900 focus:outline-none focus:z-10 sm:text-sm ${fieldBorder(fieldErrors.password)}`}
              placeholder="Password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: '' }));
              }}
            />
            <FieldError id="signin-password-error" message={fieldErrors.password} />
          </div>
        </div>

        <div>
          <button
            type="submit"
            disabled={loading}
            className="group relative w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-md text-white bg-emerald-700 hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-600"
          >
            {loading ? 'Signing in...' : 'Login'}
          </button>
        </div>
      </form>

      <div className="mt-6">
        <div className="relative">
          <div className="absolute inset-0 flex items-center">
            <div className="w-full border-t border-gray-300"></div>
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="px-2 bg-white text-gray-500">Or continue with</span>
          </div>
        </div>

        <div className="mt-6">
          <button
            onClick={() => signIn('google', { callbackUrl: '/' })}
            className="w-full flex justify-center py-2 px-4 border border-gray-300 rounded-md shadow-sm bg-white text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            <span>Login with Google</span>
          </button>
        </div>
      </div>

      <div className="text-center mt-4">
        <p className="text-sm text-gray-600">
          Don&apos;t have an account?{' '}
          <Link href="/auth/signup" className="font-medium text-emerald-700 hover:text-emerald-600">
            Sign up
          </Link>
        </p>
      </div>
    </>
  );
}