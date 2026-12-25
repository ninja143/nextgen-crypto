import "dotenv/config";
import express, { Request, Response, NextFunction } from "express";
import helmet from "helmet";
import cors from "cors";
import hpp from "hpp";
import compression from "compression";
import rateLimit from "express-rate-limit";
import mongoSanitize from "express-mongo-sanitize";
import userRoutes from "./routes/v1/user.routes";
import authRoutes from "./routes/v1/auth.routes";
import orderRoutes from "./routes/v1/order.routes";
import walletRoutes from "./routes/v1/wallet.routes";
import referralRoutes from "./routes/v1/referral.routes";
import kycRoutes from "./routes/v1/kyc.routes";
import adminRoutes from "./routes/v1/admin.routes";
import path from "path";

// Initialize Express app
const app = express();

// Security headers - Helmet
app.use(helmet());

// CORS configuration - allow requests from our frontend origin
app.use(
  cors({
    origin: process.env.FRONTEND_URL || "http://localhost:3000",
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-bypass-2fa",
      "x-2fa-verified",
    ],
    credentials: true, // Allow cookies/credentials
  })
);

// HTTP Parameter Pollution protection
app.use(hpp());

// Body parser, reading data from body into req.body
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: true, limit: "10kb" }));

// Cookie parser
app.use(require("cookie-parser")());

// Data sanitization against NoSQL query injection
app.use(mongoSanitize());

// Compression
app.use(compression());

// Rate limiting
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per window
  message: "Too many requests from this IP, please try again in 15 minutes!"
});

app.use("/api", globalLimiter);

// Health check route
app.get("/health", (req: Request, res: Response) => {
  res.status(200).json({
    status: "success",
    message: "API is healthy",
    timestamp: new Date().toISOString()
  });
});

// --- API Routes ---

// Auth routes (public + protected)
app.use("/api/v1/auth", authRoutes);

// User routes (protected)
app.use("/api/v1/users", protectMiddleware, userRoutes);

// Order routes (protected)
app.use("/api/v1/orders", protectMiddleware, orderRoutes);

// Wallet routes (protected)
app.use("/api/v1/wallets", protectMiddleware, walletRoutes);

// Referral routes (protected)
app.use("/api/v1/referrals", protectMiddleware, referralRoutes);

// KYC routes (protected)
app.use("/api/v1/kyc", protectMiddleware, kycRoutes);

// Admin routes (admin only)
app.use("/api/v1/admin", protectMiddleware, restrictTo("admin"), adminRoutes);

// --- Serve static files in production ---
if (process.env.NODE_ENV === "production") {
  // Serve static assets outside of public
  app.use(express.static(path.join(__dirname, "..", "build")));

  // Handle React routing, return all requests to React app
  app.get("*", (req: Request, res: Response) => {
    res.sendFile(path.join(__dirname, "..", "build", "index.html"));
  });
}

app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    status: err.status === "fail" ? "fail" : "error",
    message: err.message || "Internal Server Error",
    ...(process.env.NODE_ENV === "development" && { stack: err.stack })
  });
});

export default app;