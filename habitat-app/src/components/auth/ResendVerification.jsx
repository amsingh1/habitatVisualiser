'use client';

import { useState } from 'react';
import FieldError, { fieldBorder } from '@/components/auth/FieldError';
import { emailAddressProblem } from '@/lib/emailAddress';

// "Send the verification email again" button. With an email given it sends to
// that address; without one it shows an email field first.
export default function ResendVerification({ email: presetEmail = '' }) {
  const [email, setEmail] = useState(presetEmail);
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error
  const [message, setMessage] = useState('');
  // Problem with the typed address, shown under the field.
  const [emailError, setEmailError] = useState('');

  const handleResend = async (e) => {
    e?.preventDefault();
    const problem = emailAddressProblem(email);
    if (problem) {
      if (presetEmail) {
        // No field is shown for a preset address: say it below the button.
        setStatus('error');
        setMessage(problem);
      } else {
        setEmailError(problem);
        setStatus('idle');
        setMessage('');
        document.getElementById('resend-email')?.focus();
      }
      return;
    }
    setEmailError('');
    setStatus('sending');
    setMessage('');

    try {
      const response = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setStatus('error');
        setMessage(data.message || 'Could not send the email. Please try again later.');
        return;
      }

      setStatus('sent');
      setMessage(data.message || 'A new verification link has been sent.');
    } catch {
      setStatus('error');
      setMessage('Could not reach the server. Please try again.');
    }
  };

  return (
    // noValidate: the message under the field replaces the browser's popup.
    <form onSubmit={handleResend} className="space-y-3" noValidate>
      {!presetEmail && (
        <div>
          <label htmlFor="resend-email" className="block text-sm font-medium text-gray-700">
            Email address
          </label>
          <input
            id="resend-email"
            type="email"
            autoComplete="email"
            required
            aria-invalid={Boolean(emailError)}
            aria-describedby={emailError ? 'resend-email-error' : undefined}
            className={`mt-1 appearance-none block w-full px-3 py-2 border rounded-md placeholder-gray-500 text-gray-900 focus:outline-none sm:text-sm ${fieldBorder(emailError)}`}
            placeholder="Email address"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailError) setEmailError('');
            }}
          />
          <FieldError id="resend-email-error" message={emailError} />
        </div>
      )}

      <button
        type="submit"
        disabled={status === 'sending'}
        className="w-full flex justify-center py-2 px-4 border border-emerald-700 rounded-md text-sm font-medium text-emerald-800 bg-white hover:bg-emerald-50 disabled:opacity-60"
      >
        {status === 'sending' ? 'Sending...' : 'Send verification email again'}
      </button>

      {message && (
        <p
          className={`text-sm ${status === 'error' ? 'text-red-700' : 'text-emerald-800'}`}
          role={status === 'error' ? 'alert' : 'status'}
        >
          {message}
        </p>
      )}
    </form>
  );
}
