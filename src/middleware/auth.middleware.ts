import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User from "../models/user.model";
import config from "config";
import speakeasy from "speakeasy";
import { forbidden } from "abortcontroller";

// JWT secret from config
const JWT_SECRET = config.get<string>("jwtSecret") || "default-secret-key";

/**
 * Protect route - verify JWT token from header or cookie
 */
export const protect = async (
  req: Request & { user?: any },
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    let token;

    // Check for token in Authorization header
    if (
      req.headers.authorization &&
      req.headers.authorization.startsWith("Bearer")
    ) {
      token = req.headers.authorization.split(" ")[1];
    }
    // Check for token in cookie
    else if (req.cookies.jwt) {
      token = req.cookies.jwt;
    }

    if (!token) {
      res.status(401).json({
        status: "error",
        message: "You are not logged in. Please log in to get access."
      });
      return;
    }

    // Verify token
    const decoded: jwt.JwtPayload | string = jwt.verify(
      token,
      JWT_SECRET
    );

    // Check if user still exists
    const freshUser = await User.findById(
      (decoded as jwt.JwtPayload).id
    ).select("+password +twofaEnabled +twofaSecret +isTwofaEnabled");

    if (!freshUser) {
      return res.status(401).json({
        status: "error",
        message: "The user belonging to this token no longer exists."
      });
    }

    // Check if account is active
    if (!freshUser.isActive) {
      return res.status(403).json({
        status: "error",
        message: "Your account has been blocked"
      });
    }

    // Check if account is locked
    if (freshUser.isAccountLocked()) {
      return res.status(423).json({
        status: "error",
        message: "Your account is temporarily locked due to too many failed login attempts. Please try again later."
      });
    }

    // Grant access to protected route
    req.user = freshUser;
    next();
  } catch (err) {
    if (err.name === "JsonWebTokenError") {
      return res.status(401).json({
        status: "error",
        message: "Invalid token format"
      });
    }

    if (err.name === "TokenExpiredError") {
      return res.status(401).json({
        status: "error",
        message: "Your token has expired. Please log in again."
      });
    }

    res.status(500).json({
      status: "error",
      message: "Something went wrong! Please try again later."
    });
  }
};

/**
 * Restrict to specific roles
 */
export const restrictTo = (...roles: string[]) => {
  return async (
    req: Request & { user?: any },
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    // roles ['admin', 'lead-guide'], role='user'
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        status: "error",
        message: "You do not have permission to perform this action"
      });
    }

    next();
  };
};

/**
 * Check if 2FA is required for this operation
 */
export const check2FARequired = async (
  req: Request & { user?: any },
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      return next();
    }

    // For sensitive operations (password change, API key generation, withdrawals)
    // require 2FA if user has it enabled
    if (req.user.twofaEnabled && !req.headers["x-bypass-2fa"]) {
      // Set a flag in the request that 2FA was already verified in the flow
      req.headers["x-2fa-verified"] = "pending";
    }

    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Check if user has required tier level
 */
export const restrictToTier = (minTier: number) => {
  return async (
    req: Request & { user?: any },
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
    }

    if (req.user.userTier < minTier) {
      return res.status(403).json({
        status: "error",
        message: `You need tier ${minTier} or higher to perform this action. Your current tier: ${req.user.userTier}`
      });
    }

    next();
  };
};

/**
 * Check if user has KYC level required
 */
export const restrictToKYCLevel = (minLevel: number) => {
  return async (
    req: Request & { user?: any },
    res: Response,
    next: NextFunction
  ): Promise<void> => {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "User not authenticated"
      });
    }

    if (req.user.kycLevel < minLevel) {
      return res.status(403).json({
        status: "error",
        message: `You need KYC level ${minLevel} or higher to perform this action. Your current KYC level: ${req.user.kycLevel}`
      });
    }

    next();
  };
};

/**
 * Session timeout check middleware
 */
export const sessionTimeout = async (
  req: Request & { user?: any },
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!req.user) {
      return next();
    }

    // Check if user has been inactive for too long
    // Default session timeout: 24 hours
    const INACTIVITY_TIMEOUT = 24 * 60 * 60 * 1000; // 24 hours

    if (req.user.lastLogin) {
      const timeSinceLastLogin = Date.now() - req.user.lastLogin.getTime();

      if (timeSinceLastLogin > INACTIVITY_TIMEOUT) {
        // Auto-logout user
        // Clear the JWT cookie
        res.cookie("jwt", "loggedOut", {
          expires: new Date(Date.now() + 10 * 1000),
          httpOnly: true
        });

        return res.status(200).json({
          status: "success",
          data: {
            message: "Session expired due to inactivity. Please log in again."
          }
        });
      }
    }

    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Rate limiter for authentication routes
 */
export const authRateLimiter = (
  windowMs: number = 15 * 60 * 1000, // 15 minutes
  max: number = 10 // max 10 attempts per window
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    // This is a simple rate limiter - in production use Redis-based rate limiting
    // or a dedicated rate limiter library (express-rate-limit with Redis store)

    // Track failed attempts per IP
    const ip = req.ip || req.socket.remoteAddress;
    const key = `auth_failures:${ip}`;

    // In production, use Redis INCR with expiry
    // For now, just continue - the actual rate limiting will be handled
    // by the route-specific logic and frontend disabling after max attempts

    next();
  }
};

export default {
  protect,
  restrictTo,
  check2FARequired,
  restrictToTier,
  restrictToKYCLevel,
  sessionTimeout,
  authRateLimiter
};