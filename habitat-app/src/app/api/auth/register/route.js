import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { hash } from 'bcryptjs';
import {
  createVerificationToken,
  isPlainEmailAddress,
  needsVerification,
  sendVerificationEmail,
} from '@/lib/emailVerification';

export async function POST(req) {
  try {
    const { name, email, password } = await req.json();

    // Validate input
    if (!name || !email || !password) {
      return NextResponse.json(
        { message: 'Missing required fields' },
        { status: 400 }
      );
    }

    if (
      typeof name !== 'string' ||
      typeof email !== 'string' ||
      typeof password !== 'string'
    ) {
      return NextResponse.json(
        { message: 'Invalid input' },
        { status: 400 }
      );
    }

    if (!isPlainEmailAddress(email)) {
      return NextResponse.json(
        { message: 'Please enter a single, valid email address.' },
        { status: 400 }
      );
    }

    await connectDB();

    // Check if user already exists
    const userExists = await User.findOne({ email });

    if (userExists) {
      // An unverified signup whose link has expired is dropped, so the email
      // address can be registered again (also stops someone from blocking an
      // address for good by signing up with it and never verifying).
      const expiredPending =
        needsVerification(userExists) &&
        (!userExists.verificationTokenExpires ||
          userExists.verificationTokenExpires < new Date());

      if (expiredPending) {
        await User.deleteOne({ _id: userExists._id, emailVerified: null });
      } else if (needsVerification(userExists)) {
        return NextResponse.json(
          {
            message:
              'An account with this email is waiting for email verification. Check your inbox or send the link again.',
            code: 'EMAIL_NOT_VERIFIED',
          },
          { status: 422 }
        );
      } else {
        return NextResponse.json(
          { message: 'User already exists' },
          { status: 422 }
        );
      }
    }

    // Hash the password
    const hashedPassword = await hash(password, 12);
    const { token, fields } = createVerificationToken();

    // Create new user. It cannot log in until the email link is clicked.
    const user = await User.create({
      name,
      email,
      password: hashedPassword,
      emailVerificationRequired: true,
      ...fields,
    });

    try {
      await sendVerificationEmail({ email: user.email, token });
    } catch (mailError) {
      // Without the email the account could never be activated; remove it so
      // the person can simply try again.
      console.error('Sending verification email failed:', mailError);
      await User.deleteOne({ _id: user._id });
      return NextResponse.json(
        {
          message:
            'We could not send the verification email. Please try again later.',
        },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        verificationRequired: true,
        user: {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { message: 'Internal server error' },
      { status: 500 }
    );
  }
}