import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { hashToken } from '@/lib/emailVerification';

// Called by the /auth/verify-email page with the token from the email link.
// A POST (not a plain GET link) so that mail scanners that open links do not
// use up the token.
export async function POST(req) {
  try {
    const { token } = await req.json();

    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
      return NextResponse.json(
        { message: 'This verification link is not valid.', code: 'INVALID' },
        { status: 400 }
      );
    }

    await connectDB();

    // One atomic update: only a matching, unexpired token verifies, and the
    // token is removed so the link works once.
    const user = await User.findOneAndUpdate(
      {
        verificationTokenHash: hashToken(token),
        verificationTokenExpires: { $gt: new Date() },
      },
      {
        $set: { emailVerified: new Date() },
        $unset: { verificationTokenHash: '', verificationTokenExpires: '' },
      },
      { returnDocument: 'after' }
    );

    if (!user) {
      return NextResponse.json(
        {
          message:
            'This verification link is invalid or has expired. Request a new one below.',
          code: 'INVALID',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({ success: true, email: user.email });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}
