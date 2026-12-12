import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import {
  RESEND_COOLDOWN_MS,
  createVerificationToken,
  isPlainEmailAddress,
  needsVerification,
  sendVerificationEmail,
} from '@/lib/emailVerification';
import { emailAddressProblem } from '@/lib/emailAddress';

// Same answer whether or not the address has an account waiting for
// verification, so this cannot be used to find out who is registered.
const GENERIC_RESPONSE = {
  success: true,
  message:
    'If an account with this email is waiting for verification, a new link has been sent.',
};

export async function POST(req) {
  try {
    const { email } = await req.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { message: 'Email is required' },
        { status: 400 }
      );
    }

    if (!isPlainEmailAddress(email)) {
      return NextResponse.json(
        { message: emailAddressProblem(email), field: 'email' },
        { status: 400 }
      );
    }

    await connectDB();

    const user = await User.findOne({ email });
    if (!needsVerification(user)) {
      return NextResponse.json(GENERIC_RESPONSE);
    }

    // At most one email per account per cooldown period. The new token is
    // only stored if no other request sent one in the meantime.
    const cutoff = new Date(Date.now() - RESEND_COOLDOWN_MS);
    const { token, fields } = createVerificationToken();
    const updated = await User.findOneAndUpdate(
      {
        _id: user._id,
        emailVerified: null,
        $or: [
          { verificationEmailSentAt: { $exists: false } },
          { verificationEmailSentAt: { $lt: cutoff } },
        ],
      },
      { $set: fields },
      { returnDocument: 'after' }
    );

    if (!updated) {
      return NextResponse.json(
        {
          message:
            'A verification email was sent less than a minute ago. Please wait a moment before asking again.',
        },
        { status: 429 }
      );
    }

    await sendVerificationEmail({ email: updated.email, token });

    return NextResponse.json(GENERIC_RESPONSE);
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { message: 'Could not send the email. Please try again later.' },
      { status: 500 }
    );
  }
}
