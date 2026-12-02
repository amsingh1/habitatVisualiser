import { Suspense } from 'react';
import SignInForm from './signin-form';

export const metadata = {
  title: 'Login',
  description: 'Login to your account',
};

export default function SignInPage() {
  return (
    <div className="min-h-screen flex items-center justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8">
        <div>
          <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
            Login to your account
          </h2>
        </div>
        
        {/* SignInForm reads the URL (?verified=1), which needs a Suspense boundary. */}
        <Suspense fallback={null}>
          <SignInForm />
        </Suspense>
      </div>
    </div>
  );
}