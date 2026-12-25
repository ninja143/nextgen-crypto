import { Request, Response, NextFunction } from "express";
import authService from "../services/v1/auth/auth.service";
import User from "../../models/user.model";
import config from "config";

// Import default exported object from auth.service
const authServices = authService as any;

export const registerUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.registerUser(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const loginUser = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.loginUser(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const loginWith2FA = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.loginWith2FA(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const setup2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    await authServices.setup2FA(req, res);
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error setting up 2FA"
    });
  }
};

export const enable2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    await authServices.enable2FA(req, res);
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error enabling 2FA"
    });
  }
};

export const disable2FA = async (req: Request, res: Response): Promise<void> => {
  try {
    await authServices.disable2FA(req, res);
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: "Error disabling 2FA"
    });
  }
};

export const refreshToken = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.refreshToken(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const forgotPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.forgotPassword(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const resetPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.resetPassword(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const verifyCurrentPassword = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.verifyCurrentPassword(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const getProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.getProfile(req, res, next);
  } catch (err) {
    next(err);
  }
};

export const updateProfile = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await authServices.updateProfile(req, res, next);
  } catch (err) {
    next(err);
  }
};

// Export all functions as default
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