import { Suspense } from 'react';
import VerifyEmailClient from './verify-email-client';

export const metadata = {
  title: 'Verify email',
  description: 'Confirm your email address',
};

export default function VerifyEmailPage() {
  return (
    <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div>
          <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
            Verify your email
          </h2>
        </div>

        <Suspense fallback={<p className="text-center text-gray-700">Verifying your email address...</p>}>
          <VerifyEmailClient />
        </Suspense>
      </div>
    </div>
  );
}
