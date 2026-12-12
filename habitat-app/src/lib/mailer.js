import nodemailer from 'nodemailer';

// Sends email through any SMTP server (Brevo, Resend, Mailgun, Gmail with an
// app password, ...). Configured with SMTP_* variables, see .env.local.example.
//
// Without SMTP_HOST in development the email is printed to the server console
// instead, so signup can be tested locally. In production a missing SMTP_HOST
// is an error: signup then fails with a clear message instead of creating
// accounts that can never be verified.

let transporter;

function getTransporter() {
  if (transporter) return transporter;

  const port = Number(process.env.SMTP_PORT || 587);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    // Port 465 uses TLS from the start; other ports (587) upgrade with STARTTLS.
    secure: port === 465,
    requireTLS: port !== 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
  });
  return transporter;
}

export function isMailConfigured() {
  return Boolean(process.env.SMTP_HOST);
}

export async function sendMail({ to, subject, text, html }) {
  if (!isMailConfigured()) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(
        `\n[mailer] SMTP_HOST not set; email not sent (development only).\nTo: ${to}\nSubject: ${subject}\n\n${text}\n`
      );
      return;
    }
    throw new Error('SMTP_HOST is not set; cannot send email');
  }

  const from = process.env.EMAIL_FROM || process.env.SMTP_USER;
  if (!from) {
    throw new Error('EMAIL_FROM is not set; cannot send email');
  }

  await getTransporter().sendMail({ from, to, subject, text, html });
}
