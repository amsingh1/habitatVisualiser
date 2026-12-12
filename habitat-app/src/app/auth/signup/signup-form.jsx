'use client';

import { useState } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ResendVerification from '@/components/auth/ResendVerification';
import FieldError, { fieldBorder } from '@/components/auth/FieldError';
import { emailAddressProblem } from '@/lib/emailAddress';

const FIELD_ORDER = ['name', 'email', 'password', 'confirmPassword'];

// Checks every field and says what is wrong with each one ('' = fine).
function validate({ name, email, password, confirmPassword }) {
  return {
    name: name.trim() ? '' : 'Please enter your name.',
    email: emailAddressProblem(email),
    password: password ? '' : 'Please choose a password.',
    confirmPassword: !confirmPassword
      ? 'Please enter the password again.'
      : confirmPassword !== password
        ? 'The passwords do not match.'
        : '',
  };
}

export default function SignUpForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  // Message per field, shown under that field.
  const [fieldErrors, setFieldErrors] = useState({});
  const [loading, setLoading] = useState(false);
  // Set after a successful signup: the account exists but needs the email link.
  const [pendingEmail, setPendingEmail] = useState('');
  // Signup refused because this email already waits for verification.
  const [awaitingVerification, setAwaitingVerification] = useState(false);
  const router = useRouter();
  const { status } = useSession();

  // Redirect if already authenticated
  if (status === 'authenticated') {
    router.push('/');
    return null;
  }

  // Typing in a field removes its message.
  const update = (field, setter) => (e) => {
    setter(e.target.value);
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setAwaitingVerification(false);

    const errors = validate({ name, email, password, confirmPassword });
    setFieldErrors(errors);
    const firstInvalid = FIELD_ORDER.find((field) => errors[field]);
    if (firstInvalid) {
      document.getElementById(`signup-${firstInvalid}`)?.focus();
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name,
          email,
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (data.code === 'EMAIL_NOT_VERIFIED') {
          setAwaitingVerification(true);
        }
        // A problem with the address itself is shown under the email field.
        if (data.field === 'email') {
          setFieldErrors((prev) => ({ ...prev, email: data.message }));
          document.getElementById('signup-email')?.focus();
          setLoading(false);
          return;
        }
        throw new Error(data.message || 'Something went wrong');
      }

      // The account cannot be used until the email link is clicked, so the
      // user is not signed in here; show the "check your email" message.
      setPendingEmail(email);
      setPassword('');
      setConfirmPassword('');
      setLoading(false);
    } catch (error) {
      setError(error.message);
      setLoading(false);
    }
  };

  if (pendingEmail) {
    return (
      <div className="space-y-6">
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-4 rounded" role="status">
          <p className="font-medium">Check your email</p>
          <p className="mt-2 text-sm">
            We sent a verification link to <strong className="break-all">{pendingEmail}</strong>.
            Click the link in the email to activate your account, then log in.
            The link is valid for 24 hours.
          </p>
          <p className="mt-2 text-sm">
            No email? Check your spam folder, or send it again.
          </p>
        </div>

        <ResendVerification email={pendingEmail} />

        <div className="text-center">
          <Link href="/auth/signin" className="font-medium text-emerald-700 hover:text-emerald-600">
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  const inputBase =
    'appearance-none relative block w-full px-3 py-2 border rounded-md placeholder-gray-500 text-gray-900 focus:outline-none focus:z-10 sm:text-sm';

  return (
    <>
      {error && (
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
          <span className="block sm:inline">{error}</span>
        </div>
      )}

      {awaitingVerification && <ResendVerification key={email} email={email} />}

      {/* noValidate: our own messages below each field replace the browser's popups. */}
      <form className="mt-8 space-y-6" onSubmit={handleSubmit} noValidate>
        <div className="space-y-3">
          <div>
            <label htmlFor="signup-name" className="sr-only">
              Full name
            </label>
            <input
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'signup-name-error' : undefined}
              className={`${inputBase} ${fieldBorder(fieldErrors.name)}`}
              placeholder="Full name"
              value={name}
              onChange={update('name', setName)}
            />
            <FieldError id="signup-name-error" message={fieldErrors.name} />
          </div>
          <div>
            <label htmlFor="signup-email" className="sr-only">
              Email address
            </label>
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              aria-invalid={Boolean(fieldErrors.email)}
              aria-describedby={fieldErrors.email ? 'signup-email-error' : undefined}
              className={`${inputBase} ${fieldBorder(fieldErrors.email)}`}
              placeholder="Email address"
              value={email}
              onChange={update('email', setEmail)}
            />
            <FieldError id="signup-email-error" message={fieldErrors.email} />
          </div>
          <div>
            <label htmlFor="signup-password" className="sr-only">
              Password
            </label>
            <input
              id="signup-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              aria-invalid={Boolean(fieldErrors.password)}
              aria-describedby={fieldErrors.password ? 'signup-password-error' : undefined}
              className={`${inputBase} ${fieldBorder(fieldErrors.password)}`}
              placeholder="Password"
              value={password}
              onChange={update('password', setPassword)}
            />
            <FieldError id="signup-password-error" message={fieldErrors.password} />
          </div>
          <div>
            <label htmlFor="signup-confirmPassword" className="sr-only">
              Confirm password
            </label>
            <input
              id="signup-confirmPassword"
              name="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              aria-describedby={fieldErrors.confirmPassword ? 'signup-confirmPassword-error' : undefined}
              className={`${inputBase} ${fieldBorder(fieldErrors.confirmPassword)}`}
              placeholder="Confirm password"
              value={confirmPassword}
              onChange={update('confirmPassword', setConfirmPassword)}
            />
            <FieldError id="signup-confirmPassword-error" message={fieldErrors.confirmPassword} />
          </div>
        </div>

        <div>
          <button
            type="submit"
            disabled={loading}
            className="group relative w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-md text-white bg-emerald-700 hover:bg-emerald-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-emerald-600"
          >
            {loading ? 'Creating account...' : 'Sign up'}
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
            <span>Sign up with Google</span>
          </button>
        </div>
      </div>

      <div className="text-center mt-4">
        <p className="text-sm text-gray-600">
          Already have an account?{' '}
          <Link href="/auth/signin" className="font-medium text-emerald-700 hover:text-emerald-600">
            Login
          </Link>
        </p>
      </div>
    </>
  );
}
