// Email address rules shared by the signup/resend forms (browser) and the API
// routes (server), so both always agree. No server-only imports here.

// One plain address (name@domain.tld), at most 254 characters. Refuses lists
// ("a@x.org, b@y.org"), display names ("Name <a@x.org>") and spaces: the mail
// library would otherwise send one signup's email to several people, which
// would let anyone use the signup form to send email from our domain.
// Dots only between characters (no "a..b", ".a", "a.", "a@b..org"): such
// addresses cannot receive mail, and bounces harm the sender reputation.
const PART = String.raw`[^\s@,;:<>()[\]\\".]+`;
const PLAIN_EMAIL = new RegExp(`^${PART}(?:\\.${PART})*@${PART}(?:\\.${PART})+$`);
const NOT_ALLOWED = /[<>()[\]\\":]/;

export const MAX_EMAIL_LENGTH = 254;

export function isPlainEmailAddress(email) {
  return typeof email === 'string' && email.length <= MAX_EMAIL_LENGTH && PLAIN_EMAIL.test(email);
}

// Says what is wrong with an address, in words a user understands, or returns
// '' when the address is fine. Uses the same rule as isPlainEmailAddress.
export function emailAddressProblem(email) {
  const value = typeof email === 'string' ? email : '';
  if (!value.trim()) return 'Please enter your email address.';
  if (isPlainEmailAddress(value)) return '';

  if (/[,;]/.test(value)) return 'Please enter only one email address.';
  if (/\s/.test(value.trim())) return 'An email address cannot contain spaces.';
  if (/^\s|\s$/.test(value)) return 'Please remove the space at the start or end of the email address.';
  if (value.length > MAX_EMAIL_LENGTH) return 'This email address is too long.';
  const bad = value.match(NOT_ALLOWED);
  if (bad) return `An email address cannot contain the character ${bad[0]}`;

  const at = value.split('@').length - 1;
  if (at === 0) return 'The email address needs an @, like name@example.com.';
  if (at > 1) return 'An email address can contain only one @.';

  const [local, domain] = value.split('@');
  if (!local) return 'Please add the part before the @, like name@example.com.';
  if (!domain) return 'Please add the part after the @, like name@example.com.';
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return 'There is a dot in the wrong place before the @ (for example two dots, or a dot at the start or end).';
  }
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return 'There is a dot in the wrong place after the @ (for example two dots, or a dot at the end).';
  }
  if (!domain.includes('.')) return 'The part after the @ needs a dot, like example.com.';
  return 'Please enter a valid email address, like name@example.com.';
}
