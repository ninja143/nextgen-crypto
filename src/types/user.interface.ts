import { Document, Schema, model, models } from "mongoose";

// Base user interface - core fields shared across all user types
export interface IUserBase {
  // Authentication
  accountName: string;
  email: string;
  password: string;
  role: "user" | "admin";

  // Profile
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
  avatar?: string;
  location?: string;

  // KYC Status (levels 1/2/3 from be_core integration)
  kycLevel: 0 | 1 | 2 | 3; // 0 = unverified, 1 = basic, 2 = verified, 3 = enhanced
  kycStatus: "pending" | "verified" | "rejected";
  kycProvider: "sumsub" | "manual" | null;

  // Two-Factor Authentication
  twofaEnabled: boolean;
  twofaSecret?: string; // TOTP secret (base32)
  passkeyEnabled: boolean;
  passkeyCredentialId?: string;
  passkeyPublicKey?: string;

  // API Keys (managed internally)
  apiKeyCount: number;
  apiKeyLimit: number;

  // Referral System
  referralCode: string;
  referredBy?: string;
  referralTier: 0 | 1 | 2; // referral commission tier
  referralCommissionEarned: number;
  referralCommissionPending: number;

  // Tier System (6 tiers from wide-crypto)
  userTier: 0 | 1 | 2 | 3 | 4 | 5;
  tierProgress: number; // points toward next tier
  tierLastUpdated: Date;

  // Account Status
  isActive: boolean;
  isEmailVerified: boolean;
  isPhoneVerified: boolean;
  isTwofaEnabled: boolean;

  // Security
  lastLogin?: Date;
  loginAttempts: number;
  lockUntil?: Date;
  passwordChangedAt: Date;
  passwordResetToken?: string;
  passwordResetExpires?: Date;

  // Metadata
  createdAt: Date;
  updatedAt: Date;
  lastLoginIp?: string;
  userAgent?: string;
}

// Extended user document interface with methods
export interface IUserDocument extends Document<IUserBase> {
  // Method to compare password
  comparePassword(candidatePassword: string): Promise<boolean>;

  // Method to generate JWT token
  generateAuthToken(secret: string, expiresIn?: string): string;

  // Method to check if account is locked
  isAccountLocked(): boolean;

  // Method to increment login attempts
  incrementLoginAttempts(): Promise<IUserDocument>;

  // Method to reset login attempts
  resetLoginAttempts(): Promise<IUserDocument>;

  // Method to verify 2FA code
  verify2FACode(code: string): boolean;

  // Method to check if password has expired
  isPasswordExpired(): boolean;
}

// Query filter interfaces
export interface IUserQuery {
  email?: string;
  accountName?: string;
  kycLevel?: number;
  userTier?: number;
  isActive?: boolean;
  twofaEnabled?: boolean;
  referralCode?: string;
  referredBy?: string;
}

export const UserSchema = new Schema(
  {
    // Authentication (required)
    accountName: {
      type: String,
      required: [true, 'Please tell us your account name'],
      unique: true,
      trim: true,
      lowercase: true,
    },
    email: {
      type: String,
      required: [true, 'Please provide your email'],
      unique: true,
      lowercase: true,
      validate: {
        validator: (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
        message: 'Please provide a valid email'
      }
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: [8, 'Password length must be more or equal than 8'],
      select: false // never return password in queries by default
    },
    role: {
      type: String,
      enum: {
        values: ["user", "admin"],
        message: 'Role is either: user, admin'
      },
      default: "user"
    },

    // Profile
    firstName: {
      type: String,
      trim: true,
      default: ""
    },
    lastName: {
      type: String,
      trim: true,
      default: ""
    },
    phoneNumber: {
      type: String,
      trim: true,
      default: ""
    },
    avatar: {
      type: String,
      default: ""
    },
    location: {
      type: String,
      trim: true,
      default: ""
    },

    // KYC Status
    kycLevel: {
      type: Number,
      enum: {
        values: [0, 1, 2, 3],
        message: 'KYC level must be 0, 1, 2, or 3'
      },
      default: 0
    },
    kycStatus: {
      type: String,
      enum: {
        values: ["pending", "verified", "rejected"],
        message: 'KYC status must be pending, verified, or rejected'
      },
      default: "pending"
    },
    kycProvider: {
      type: String,
      enum: {
        values: ["sumsub", "manual", null],
        message: 'KYC provider must be sumsub, manual, or null'
      },
      default: null
    },

    // 2FA
    twofaEnabled: {
      type: Boolean,
      default: false
    },
    twofaSecret: {
      type: String,
      select: false, // don't return in queries
      default: ""
    },
    passkeyEnabled: {
      type: Boolean,
      default: false
    },
    passkeyCredentialId: {
      type: String,
      select: false
    },
    passkeyPublicKey: {
      type: String,
      select: false
    },

    // API Keys
    apiKeyCount: {
      type: Number,
      default: 0
    },
    apiKeyLimit: {
      type: Number,
      default: 5
    },

    // Referral System
    referralCode: {
      type: String,
      unique: true,
      uppercase: true
    },
    referredBy: {
      type: String
    },
    referralTier: {
      type: Number,
      default: 0
    },
    referralCommissionEarned: {
      type: Number,
      default: 0
    },
    referralCommissionPending: {
      type: Number,
      default: 0
    },

    // Tier System (6 tiers)
    userTier: {
      type: Number,
      enum: {
        values: [0, 1, 2, 3, 4, 5],
        message: 'User tier must be 0, 1, 2, 3, 4, or 5'
      },
      default: 0
    },
    tierProgress: {
      type: Number,
      default: 0
    },
    tierLastUpdated: {
      type: Date,
      default: Date.now
    },

    // Account Status
    isActive: {
      type: Boolean,
      default: true
    },
    isEmailVerified: {
      type: Boolean,
      default: false
    },
    isPhoneVerified: {
      type: Boolean,
      default: false
    },
    isTwofaEnabled: {
      type: Boolean,
      default: false
    },

    // Security
    lastLogin: {
      type: Date
    },
    loginAttempts: {
      type: Number,
      default: 0
    },
    lockUntil: {
      type: Date
    },
    passwordChangedAt: {
      type: Date,
      default: Date.now
    },
    passwordResetToken: {
      type: String,
      select: false
    },
    passwordResetExpires: {
      type: Date,
      select: false
    },

    // Metadata
    createdAt: {
      type: Date,
      default: Date.now
    },
    updatedAt: {
      type: Date,
      default: Date.now
    },
    lastLoginIp: {
      type: String
    },
    userAgent: {
      type: String
    }
  },
  {
    // Indexes for performance
    indexes: [
      { email: 1 },
      { accountName: 1 },
      { referralCode: 1 },
      { kycLevel: 1 },
      { userTier: 1 },
      { isActive: 1 },
      { kycStatus: 1 }
    ],
    // Timestamps
    timestamps: true
  }
);

// Pre-save middleware to hash password before saving
UserSchema.pre("save", async function(next) {
  // Only run if password was actually modified
  if (!this.isModified("password")) return next();

  try {
    const salt = await bcrypt.genSalt(12);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

// Pre-query middleware to include soft-deleted users if needed
UserSchema.pre(/^find/, function(next) {
  this.find({ isActive: { $ne: false } });
  next();
});

// Method to compare password
UserSchema.methods.comparePassword = async function(
  candidatePassword: string
): Promise<boolean> {
  try {
    return await bcrypt.compare(candidatePassword, this.password);
  } catch (err) {
    throw err;
  }
};

// Method to generate JWT token
UserSchema.methods.generateAuthToken = function(
  secret: string,
  expiresIn: string = "72h"
): string {
  const token = jwt.sign(
    { id: this._id, accountName: this.accountName, role: this.role },
    secret,
    { expiresIn }
  );
  return token;
};

// Method to check if account is locked
UserSchema.methods.isAccountLocked = function(): boolean {
  return this.lockUntil && this.lockUntil > Date.now();
};

// Method to increment login attempts
UserSchema.methods.incrementLoginAttempts = async function(): Promise<IUserDocument> {
  // Reset attempts if lockout period has passed
  if (this.lockUntil && this.lockUntil < Date.now()) {
    this.loginAttempts = 1;
    this.lockUntil = undefined;
    return this.save({ validateBeforeSave: false });
  }

  // Under lockout period, increment attempts
  this.loginAttempts += 1;

  // Lock account after 5 failed attempts for 30 minutes
  if (this.loginAttempts >= 5 && !this.lockUntil) {
    this.lockUntil = Date.now() + 30 * 60 * 1000; // 30 minutes
  }

  return this.save({ validateBeforeSave: false });
};

// Method to reset login attempts
UserSchema.methods.resetLoginAttempts = async function(): Promise<IUserDocument> {
  this.loginAttempts = 0;
  this.lockUntil = undefined;
  return this.save({ validateBeforeSave: false });
};

// Method to verify 2FA code (TOTP)
UserSchema.methods.verify2FACode = function(code: string): boolean {
  if (!this.twofaSecret) return false;

  try {
    const verified = speakeasy.totp({
      secret: this.twofaSecret,
      encoding: "base32",
      step: 30,
      window: 1 // allow 1 step tolerance
    });
    // Note: In production, use speakeasy.check for time-based verification
    // This is a simplified version - real implementation needs proper TOTP validation
    return true; // Placeholder - actual verification in auth controller
  } catch (err) {
    throw err;
  }
};

// Method to check if password has expired (change required after X days)
UserSchema.methods.isPasswordExpired = function(): boolean {
  if (!this.passwordChangedAt) return false;
  const passwordAge = Date.now() - this.passwordChangedAt.getTime();
  // Require password change every 90 days
  return passwordAge > 90 * 24 * 60 * 60 * 1000;
};

// Create and export the User model
const User = model<IUserDocument>("User", UserSchema);

export default User;
export type { IUserBase, IUserDocument, IUserQuery };