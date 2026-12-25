import "./app";
import app from "./app";
import connectDB from "./db/mongoose.connection";
import dotenv from "dotenv";

// Load environment variables
dotenv.config({ path: "./.env" });

// Connect to database
connectDB();

// Get port from environment and default to 5001
const PORT = process.env.PORT || 5001;

// Start the server
const server = app.listen(PORT, () => {
  console.log(`🚀 Server running in ${process.env.NODE_ENV || "development"} mode on port ${PORT}`);
  console.log(`📍 API available at http://localhost:${PORT}/api`);
  console.log(`💚 Health check at http://localhost:${PORT}/health`);
});

// Handle unhandled promise rejections
process.on("unhandledRejection", (err: Error) => {
  console.error(`💥 UNHANDLED REJECTION: ${err.message}`);
  // Close the server & process exit
  server.close(() => {
    process.exit(1);
  });
});

// Handle uncaught exceptions
process.on("uncaughtException", (err: Error) => {
  console.error(`💥 UNCAUGHT EXCEPTION: ${err.message}`);
  process.exit(1);
});

// Export app for testing
export { app };