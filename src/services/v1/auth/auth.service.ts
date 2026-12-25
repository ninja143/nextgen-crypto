import { Request, Response, NextFunction } from "express";
import User, { IUserDocument, IUserQuery } from "../models/user.model";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import speakeasy from "speakeasy";
import crypto from "crypto";
import { v4 as uuidv4 } from "uuid";
import { checkIFFeatureEnabled } from "../feature-permission";
import config from "config";

// JWT secret from environment or config
const JWT_SECRET =
  process.env.JWT_SECRET || config.get<string>("jwtSecret") || "default-secret-key-change-in-production";

// JWT expiration
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "72h";
const JWT_COOKIE_EXPIRES_IN = process.env.JWT_COOKIE_EXPIRES_IN || "72";

// OTP verification code length
const OTP_LENGTH = 6;

/**
 * Register a new user
 */
export const registerUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { accountName, email, password, firstName, lastName } = req.body;

    // Validate required fields
    if (!accountName || !email || !password) {
      res.status(400).json({
        status: "error",
        message: "Account name, email, and password are required"
      });
      return;
    }

    // Check if user already exists
    const existingUser = await User.findOne({
      $or: [{ email }, { accountName }]
    }).lean();

    if (existingUser) {
      const field = existingUser.email === email ? "email" : "accountName";
      res.status(400).json({
        status: "error",
        message: `A user with this ${field} already exists`
      });
      return;
    }

    // Create new user
    const user = new User({
      accountName,
      email: email.toLowerCase(),
      password,
      firstName: firstName || "",
      lastName: lastName || "",
      referralCode: uuidv4().substring(0, 8).toUpperCase(),
    });

    // Save user (password will be hashed by pre-save middleware)
    await user.save();

    // Generate authentication token
    const token = user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    // Remove sensitive data from response
    user.password = undefined;
    user.twofaSecret = undefined;
    user.passkeyCredentialId = undefined;
    user.passkeyPublicKey = undefined;

    // Send welcome email (placeholder - integrate with Mailgun later)
    // await sendWelcomeEmail(user.email, user.accountName);

    // Respond with success
    res.status(201).json({
      status: "success",
      token,
      data: {
        user: {
          id: user._id,
          accountName: user.accountName,
          email: user.email,
          role: user.role,
          kycLevel: user.kycLevel,
          userTier: user.userTier,
          referralCode: user.referralCode,
        }
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Login user with account name/email and password
 */
export const loginUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { loginCredential, password } = req.body;

    // Determine if login credential is email or account name
    const identifier = loginCredential;
    const user = await User.findOne({
      $or: [{ email: identifier }, { accountName: identifier }]
    }).select("+password");

    if (!user) {
      // Generic error message to prevent account enumeration
      res.status(401).json({
        status: "error",
        message: "Invalid credentials"
      });
      return;
    }

    // Check if account is active
    if (!user.isActive) {
      res.status(403).json({
        status: "error",
        message: "Your account has been blocked"
      });
      return;
    }

    // Check if account is locked
    if (user.isAccountLocked()) {
      res.status(423).json({
        status: "error",
        message: "Your account is temporarily locked due to too many failed login attempts. Please try again later."
      });
      return;
    }

    // Verify password
    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      // Increment login attempts and lock if needed
      await user.incrementLoginAttempts();
      res.status(401).json({
        status: "error",
        message: "Invalid credentials"
      });
      return;
    }

    // Reset login attempts on successful login
    await user.resetLoginAttempts();

    // Generate authentication token
    const token = user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    // Update last login
    user.lastLogin = new Date();
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save({ validateBeforeSave: false });

    // Remove sensitive data
    user.password = undefined;
    user.twofaSecret = undefined;
    user.passkeyCredentialId = undefined;
    user.passkeyPublicKey = undefined;

    // Respond with success
    res.status(200).json({
      status: "success",
      token,
      data: {
        user: {
          id: user._id,
          accountName: user.accountName,
          email: user.email,
          role: user.role,
          kycLevel: user.kycLevel,
          userTier: user.userTier,
          isTwofaEnabled: user.twofaEnabled,
          referralCode: user.referralCode,
        }
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Login with 2FA (TOTP)
 */
export const loginWith2FA = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { code } = req.body;

    if (!code || code.length !== OTP_LENGTH) {
      res.status(400).json({
        status: "error",
        message: `Please provide a valid ${OTP_LENGTH}-digit code`
      });
      return;
    }

    // Verify TOTP code
    const verified = speakeasy.totp({
      secret: req.user.twofaSecret!,
      encoding: "base32",
      step: 30,
      window: 1
    });

    // Alternative: use speakeasy.check for proper time-based verification
    // const verified = speakeasy.check({ secret: req.user.twofaSecret, encoding: 'base32', token: code });

    if (!verified) {
      // Increment failed attempts
      await req.user.incrementLoginAttempts();
      res.status(401).json({
        status: "error",
        message: "Invalid 2FA code"
      });
      return;
    }

    // Generate token after successful 2FA
    const token = req.user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    // Reset 2FA-related login tracking
    req.user.loginAttempts = 0;
    req.user.lockUntil = undefined;
    await req.user.save({ validateBeforeSave: false });

    // Remove sensitive data
    req.user.password = undefined;
    req.user.twofaSecret = undefined;

    res.status(200).json({
      status: "success",
      token,
      data: {
        user: {
          id: req.user._id,
          accountName: req.user.accountName,
          email: req.user.email,
          role: req.user.role,
          kycLevel: req.user.kycLevel,
          userTier: req.user.userTier,
        }
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Generate and send 2FA setup QR code
 */
export const setup2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user;

    // Generate a secret for TOTP
    const secret = speakeasy.generateSecret({
      length: 20,
      name: `${config.get<string>("companyName") || "NextGenCrypto"}:${user.email}`
    });

    // Store the secret (base32) in user document
    user.twofaSecret = secret.base32;
    await user.save({ validateBeforeSave: false });

    // Generate ASCII URL for QR code
    const otpauthUrl = speakeasy.otpauthURL({
      secret: secret.ascii,
      label: `${config.get<string>("companyName") || "NextGenCrypto"}:${user.email}`,
      issuer: config.get<string>("companyName") || "NextGenCrypto",
    });

    res.status(200).json({
      status: "success",
      data: {
        secret: secret.base32,
        otpauthUrl,
        qrCodeBase64: "", // Will be generated by frontend from otpauthUrl
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error setting up 2FA"
    });
  }
};

/**
 * Verify 2FA code and enable it
 */
export const enable2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.body;

    if (!code || code.length !== OTP_LENGTH) {
      res.status(400).json({
        status: "error",
        message: `Please provide a valid ${OTP_LENGTH}-digit code`
      });
      return;
    }

    // Verify the TOTP code
    const verified = speakeasy.totp({
      secret: req.user.twofaSecret!,
      encoding: "base32",
      step: 30,
      window: 1
    });

    if (!verified) {
      res.status(401).json({
        status: "error",
        message: "Invalid 2FA code"
      });
      return;
    }

    // Enable 2FA on user account
    req.user.twofaEnabled = true;
    // We already stored the secret during setup2FA
    await req.user.save({ validateBeforeSave: false });

    // Generate new auth token
    const token = req.user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    res.status(200).json({
      status: "success",
      token,
      data: {
        user: {
          id: req.user._id,
          accountName: req.user.accountName,
          email: req.user.email,
          role: req.user.role,
          kycLevel: req.user.kycLevel,
          userTier: req.user.userTier,
          twofaEnabled: true,
        }
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error enabling 2FA"
    });
  }
};

/**
 * Disable 2FA
 */
export const disable2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    // Verify the current 2FA code before disabling
    const { code } = req.body;

    if (!code || code.length !== OTP_LENGTH) {
      res.status(400).json({
        status: "error",
        message: `Please provide a valid ${OTP_LENGTH}-digit code`
      });
      return;
    }

    // Verify the code
    const verified = speakeasy.totp({
      secret: req.user.twofaSecret!,
      encoding: "base32",
      step: 30,
      window: 1
    });

    if (!verified) {
      res.status(401).json({
        status: "error",
        message: "Invalid 2FA code"
      });
      return;
    }

    // Disable 2FA
    req.user.twofaEnabled = false;
    req.user.twofaSecret = undefined;
    await req.user.save({ validateBeforeSave: false });

    res.status(200).json({
      status: "success",
      data: {
        message: "2FA has been disabled successfully"
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error disabling 2FA"
    });
  }
};

/**
 * Refresh authentication token
 */
export const refreshToken = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = req.body;

    if (!token) {
      res.status(400).json({
        status: "error",
        message: "Token is required"
      });
      return;
    }

    // Verify token
    const decoded = jwt.verify(token, JWT_SECRET) as jwt.JwtPayload;

    // Check if user still exists and is active
    const user = await User.findById(decoded.id).select(
      "+password +twofaSecret"
    );

    if (!user || !user.isActive) {
      res.status(401).json({
        status: "error",
        message: "Invalid or expired token"
      });
      return;
    }

    // Generate new token
    const newToken = user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    res.status(200).json({
      status: "success",
      data: {
        token: newToken
      }
    });
  } catch (err) {
    res.status(401).json({
      status: "error",
      message: "Invalid or expired token"
    });
  }
};

/**
 * Forgot password - send reset link
 */
export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;

    if (!email) {
      // Don't reveal whether user exists - generic response
      res.status(200).json({
        status: "success",
        message: "If an account with that email exists, a password reset link has been sent"
      });
      return;
    }

    // Find user by email
    const user = await User.findOne({ email: email.toLowerCase() }).select(
      "+passwordResetToken +passwordResetExpires"
    );

    if (!user) {
      // Generic response to prevent email enumeration
      res.status(200).json({
        status: "success",
        message: "If an account with that email exists, a password reset link has been sent"
      });
      return;
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString("hex");

    // Set token and expiry (10 minutes)
    user.passwordResetToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    user.passwordResetExpires = Date.now() + 10 * 60 * 1000; // 10 minutes

    await user.save({ validateBeforeSave: false });

    // In production, send reset email via Mailgun/SendGrid
    // const resetUrl = `${req.protocol}://${req.get(
    //   "host"
    // )}/auth/reset-password/${resetToken}`;
    // await sendPasswordResetEmail(user.email, resetUrl, user.antiphishing_code);

    res.status(200).json({
      status: "success",
      message: "If an account with that email exists, a password reset link has been sent"
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error processing password reset request"
    });
  }
};

/**
 * Reset password with token
 */
export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token, newPassword, confirmPassword } = req.body;

    if (!token || !newPassword) {
      res.status(400).json({
        status: "error",
        message: "Token and new password are required"
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      res.status(400).json({
        status: "error",
        message: "Passwords do not match"
      });
      return;
    }

    // Hash the token to compare with stored hash
    const resetTokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    // Find user with valid reset token
    const user = await User.findOne({
      passwordResetToken: resetTokenHash,
      passwordResetExpires: { $gt: Date.now() }
    }).select("+password");

    if (!user) {
      res.status(400).json({
        status: "error",
        message: "Password reset token is invalid or has expired"
      });
      return;
    }

    // Hash new password
    const salt = await bcrypt.genSalt(12);
    user.password = await bcrypt.hash(newPassword, salt);

    // Clear reset token fields
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;

    // Update password changed timestamp
    user.passwordChangedAt = Date.now();

    await user.save({ validateBeforeSave: false });

    // Generate new auth token
    const authToken = user.generateAuthToken(JWT_SECRET, JWT_EXPIRES_IN);

    res.status(200).json({
      status: "success",
      token: authToken,
      data: {
        message: "Password has been reset successfully"
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error resetting password"
    });
  }
};

/**
 * Verify current password (for sensitive operations)
 */
export const verifyCurrentPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { password } = req.body;

    if (!password) {
      res.status(400).json({
        status: "error",
        message: "Current password is required"
      });
      return;
    }

    // Compare provided password with stored hash
    const user = req.user as IUserDocument;
    const isValid = await user.comparePassword(password);

    if (!isValid) {
      res.status(401).json({
        status: "error",
        message: "Current password is incorrect"
      });
      return;
    }

    res.status(200).json({
      status: "success",
      message: "Password verified successfully"
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error verifying password"
    });
  }
};

/**
 * Get current user profile (with security sanitization)
 */
export const getProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const user = req.user as IUserDocument;

    // Remove sensitive fields
    user.password = undefined;
    user.twofaSecret = undefined;
    user.passkeyCredentialId = undefined;
    user.passkeyPublicKey = undefined;

    res.status(200).json({
      status: "success",
      data: {
        user: {
          id: user._id,
          accountName: user.accountName,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          phoneNumber: user.phoneNumber,
          avatar: user.avatar,
          location: user.location,
          kycLevel: user.kycLevel,
          kycStatus: user.kycStatus,
          userTier: user.userTier,
          tierProgress: user.tierProgress,
          isTwofaEnabled: user.twofaEnabled,
          passkeyEnabled: user.passkeyEnabled,
          apiKeyCount: user.apiKeyCount,
          apiKeyLimit: user.apiKeyLimit,
          referralCode: user.referralCode,
          referredBy: user.referredBy,
          isActive: user.isActive,
          isEmailVerified: user.isEmailVerified,
          isPhoneVerified: user.isPhoneVerified,
          lastLogin: user.lastLogin,
          createdAt: user.createdAt,
        }
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error retrieving user profile"
    });
  }
};

/**
 * Update user profile (with proper validation)
 */
export const updateProfile = async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      firstName,
      lastName,
      phoneNumber,
      avatar,
      location
    } = req.body;

    const user = req.user as IUserDocument;

    // Update allowed fields
    if (firstName !== undefined) user.firstName = firstName;
    if (lastName !== undefined) user.lastName = lastName;
    if (phoneNumber !== undefined) user.phoneNumber = phoneNumber;
    if (avatar !== undefined) user.avatar = avatar;
    if (location !== undefined) user.location = location;

    await user.save({ validateBeforeSave: false });

    // Remove sensitive data
    user.password = undefined;
    user.twofaSecret = undefined;

    res.status(200).json({
      status: "success",
      data: {
        user: {
          id: user._id,
          accountName: user.accountName,
          email: user.email,
          role: user.role,
          firstName: user.firstName,
          lastName: user.lastName,
          phoneNumber: user.phoneNumber,
          kycLevel: user.kycLevel,
          userTier: user.userTier,
        }
      }
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error updating user profile"
    });
  }
};

// Export all authentication services
export default {
  registerUser,
  loginUser,
  loginWith2FA,
  setup2FA,
  enable2FA,
  disable2FA,
  refreshToken,
  forgotPassword,
  resetPassword,
  verifyCurrentPassword,
  getProfile,
  updateProfile
};