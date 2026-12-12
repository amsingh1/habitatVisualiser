import NextAuth from 'next-auth';
import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import connectDB from '@/lib/mongodb';
import User from '@/models/User';
import { EMAIL_NOT_VERIFIED, needsVerification } from '@/lib/emailVerification';

export const authOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
    CredentialsProvider({
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'text' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) {
          throw new Error('Email and password required');
        }

        await connectDB();

        // Find user with the email
        const user = await User.findOne({
          email: credentials.email,
        });

        // Email Not found
        if (!user) {
          throw new Error('No user found with this email');
        }

        // Check if password matches
        const isPasswordMatch = await compare(
          credentials.password,
          user.password || ''
        );

        // Incorrect password
        if (!isPasswordMatch) {
          throw new Error('Password doesn\'t match');
        }

        // Email/password accounts must confirm their email first. Checked
        // after the password so it does not tell strangers the account exists.
        if (needsVerification(user)) {
          throw new Error(EMAIL_NOT_VERIFIED);
        }

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          image: user.image,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account, user }) {
      // Initial Login
      if (account && user) {
        return {
          ...token,
          id: user.id,
        };
      }
      return token;
    },
    async session({ session, token }) {
      if (token && session.user) {
        session.user.id = token.id;
      }
      return session;
    },
    async signIn({ account, profile }) {
      if (account?.provider === 'google' && profile?.email) {
        // Only accept addresses Google has confirmed the person owns. Always
        // true for Gmail; can be false for a Google account made with another
        // address that was never confirmed.
        if (profile.email_verified !== true) {
          return false;
        }

        await connectDB();
        
        try {
          // Check if user already exists
          const userExists = await User.findOne({ email: profile.email });
          
          // If not, create new user
          if (!userExists) {
            await User.create({
              email: profile.email,
              name: profile.name,
              image: profile.image,
              provider: 'google',
              emailVerified: new Date(),
            });
          } else if (needsVerification(userExists)) {
            // Someone signed up with a password for this address but never
            // clicked the link; Google has just proved who owns it. Hand the
            // account to the owner: mark it verified and drop the unproven
            // password and pending link, so whoever chose that password
            // cannot log in with it later.
            await User.updateOne(
              { _id: userExists._id, emailVerified: null },
              {
                // The name was chosen by whoever signed up; use Google's.
                $set: {
                  emailVerified: new Date(),
                  provider: 'google',
                  ...(profile.name ? { name: profile.name } : {}),
                },
                $unset: {
                  password: '',
                  verificationTokenHash: '',
                  verificationTokenExpires: '',
                },
              }
            );
          }

          return true;
        } catch (error) {
          console.log('Error checking if user exists: ', error);
          return false;
        }
      }
      return true;
    },
  },
  pages: {
    signIn: '/auth/signin',
  },
  session: {
    strategy: 'jwt',
  },

  // Verbose auth logging in development only — it prints token and callback
  // internals, which must not reach production logs.
  debug: process.env.NODE_ENV === 'development',
  logger: {
    error: (code, metadata) => {
      console.error(code, metadata);
    },
    warn: (code) => {
      console.warn(code);
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

const handler = NextAuth(authOptions);
export { handler as GET, handler as POST };