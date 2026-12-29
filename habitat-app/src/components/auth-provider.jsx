'use client';

import { useEffect } from 'react';
import { SessionProvider, useSession } from 'next-auth/react';

const RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];

/**
 * next-auth treats a login check that failed (no connection) like "signed out"
 * and never checks again on that page. When the user appears signed out, ask
 * the server until it answers; if the login is still valid, restore it without
 * reloading the page, so a filled-in form is kept.
 */
function SessionRecovery() {
  const { status } = useSession();

  useEffect(() => {
    if (status !== 'unauthenticated') return undefined;
    let stopped = false;
    let checking = false;
    let attempt = 0;
    let timer;

    const check = async () => {
      if (stopped || checking) return;
      checking = true;
      clearTimeout(timer);
      try {
        const response = await fetch('/api/auth/session', { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const session = await response.json();
        if (stopped) return;
        if (!session?.user) {
          stopped = true; // the server answered: really signed out
          return;
        }
        // The message next-auth sends between tabs after a login; makes its
        // SessionProvider load the session again.
        window.dispatchEvent(new StorageEvent('storage', {
          key: 'nextauth.message',
          newValue: JSON.stringify({ event: 'session', data: { trigger: 'getSession' } }),
        }));
      } catch {
        // No answer yet
      } finally {
        checking = false;
      }
      // If the login was restored, `status` changes and this effect is cleaned up
      if (!stopped) {
        timer = setTimeout(check, RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]);
        attempt += 1;
      }
    };

    const checkNow = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    window.addEventListener('online', checkNow);
    document.addEventListener('visibilitychange', checkNow);
    return () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', checkNow);
      document.removeEventListener('visibilitychange', checkNow);
    };
  }, [status]);

  return null;
}

export function AuthProvider({ children }) {
  // Do not re-check the login each time the user returns to the tab: when that
  // check fails (no connection), next-auth shows the user as signed out,
  // although the login is still valid. The server checks the login on every
  // request anyway, and signing in or out in another tab still updates this one.
  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <SessionRecovery />
      {children}
    </SessionProvider>
  );
}
