import { Request, Response, NextFunction } from "express";
import kycService from "../services/v1/kyc.service";
import User from "../../models/user.model";
import sendError from "../assets/errorController";

// Default export object
const kycServices = kycService as any;

export const initializeKYC = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await kycServices.initializeKYC(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export const submitKYCData = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await kycServices.submitKYCData(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export const getKYCStatus = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await kycServices.getKYCStatus(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export const checkKYCAccess = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const minLevel = Number(req.query.level) || 1;
    await kycServices.checkKYCAccess(minLevel)(req, res, () => {});
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export const sumsubWebhookHandler = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await kycServices.sumsubWebhookHandler(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

export const getKYCReviewQueue = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    await kycServices.getKYCReviewQueue(req, res);
  } catch (err) {
    sendError(err, 500, req, res);
  }
};

// Export all functions as default
export default {
  initializeKYC,
  submitKYCData,
  getKYCStatus,
  checkKYCAccess,
  sumsubWebhookHandler,
  getKYCReviewQueue
};