import mongoose from 'mongoose';

const UserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a name'],
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
    },
    password: {
      type: String,
      // Not required because of social login
    },
    image: {
      type: String,
    },
    emailVerified: {
      type: Date,
      default: null,
    },
    // Set on accounts created through email/password signup after email
    // verification was introduced. Login is refused while this is true and
    // emailVerified is empty. Older accounts do not have it and are not
    // affected (see docs/notes/email-verification.md).
    emailVerificationRequired: {
      type: Boolean,
    },
    // SHA-256 hash of the token in the verification link; the token itself is
    // never stored.
    verificationTokenHash: {
      type: String,
      index: true,
      sparse: true,
    },
    verificationTokenExpires: {
      type: Date,
    },
    verificationEmailSentAt: {
      type: Date,
    },
    provider: {
      type: String,
      default: 'credentials',
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
  },
  { timestamps: true }
);

// Check if model exists already to prevent overwrite error in development with hot reloading
const User = mongoose.models.User || mongoose.model('User', UserSchema);

export default User;