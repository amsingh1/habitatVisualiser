'use client';

import { SessionProvider } from 'next-auth/react';

export function AuthProvider({ children }) {
  // Do not re-check the login each time the user returns to the tab: when that
  // check fails (no connection), next-auth shows the user as signed out and does
  // not recover, although the login is still valid. The server checks the login
  // on every request anyway, and signing in or out in another tab still updates
  // this one.
  return <SessionProvider refetchOnWindowFocus={false}>{children}</SessionProvider>;
}