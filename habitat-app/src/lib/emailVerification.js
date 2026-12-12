import { createHash, randomBytes } from 'crypto';
import { sendMail } from '@/lib/mailer';

// How long a verification link stays valid.
export const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
// Minimum time between two verification emails to the same account.
export const RESEND_COOLDOWN_MS = 60 * 1000;

// Error text the login returns for an account that is not verified yet. The
// sign-in form matches on it to offer "send the link again".
export const EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

// Returns the token for the link and the fields to store on the user. Only the
// hash is stored, so a database leak does not expose working links.
export function createVerificationToken() {
  const token = randomBytes(32).toString('hex');
  return {
    token,
    fields: {
      verificationTokenHash: hashToken(token),
      verificationTokenExpires: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
      verificationEmailSentAt: new Date(),
    },
  };
}

// One plain address (name@domain.tld), at most 254 characters. Refuses lists
// ("a@x.org, b@y.org"), display names ("Name <a@x.org>") and spaces: the mail
// library would otherwise send one signup's email to several people, which
// would let anyone use the signup form to send email from our domain.
// Dots only between characters (no "a..b", ".a", "a.", "a@b..org"): such
// addresses cannot receive mail, and bounces harm the sender reputation.
const PART = String.raw`[^\s@,;:<>()[\]\\".]+`;
const PLAIN_EMAIL = new RegExp(`^${PART}(?:\\.${PART})*@${PART}(?:\\.${PART})+$`);

export function isPlainEmailAddress(email) {
  return typeof email === 'string' && email.length <= 254 && PLAIN_EMAIL.test(email);
}

// True for an account that must verify its email before it may log in.
// Accounts created before verification existed have no
// emailVerificationRequired flag and are not affected.
export function needsVerification(user) {
  return Boolean(user?.emailVerificationRequired && !user.emailVerified);
}

// The email does not include the name typed at signup: anyone can sign up with
// someone else's address, so that text would reach a stranger in an email from
// our domain (spam or phishing text). The greeting is therefore fixed.
export async function sendVerificationEmail({ email, token }) {
  // The link is built from NEXTAUTH_URL only, never from the request's Host
  // header, which a client could set to send the token to another site.
  const baseUrl = process.env.NEXTAUTH_URL;
  if (!baseUrl) {
    throw new Error('NEXTAUTH_URL is not set; cannot build the verification link');
  }
  const link = `${baseUrl.replace(/\/+$/, '')}/auth/verify-email?token=${token}`;
  const hours = VERIFICATION_TOKEN_TTL_MS / (60 * 60 * 1000);

  const text = [
    'Hello,',
    '',
    'Please confirm your email address to activate your Vegif account:',
    link,
    '',
    `The link is valid for ${hours} hours.`,
    'If you did not create an account, you can ignore this email.',
  ].join('\n');

  const html = `
    <p>Hello,</p>
    <p>Please confirm your email address to activate your Vegif account:</p>
    <p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#047857;color:#ffffff;text-decoration:none;border-radius:6px;">Verify email address</a></p>
    <p>Or open this link: <br><a href="${link}">${link}</a></p>
    <p>The link is valid for ${hours} hours. If you did not create an account, you can ignore this email.</p>
  `;

  await sendMail({
    to: email,
    subject: 'Verify your email address for Vegif',
    text,
    html,
  });
}
