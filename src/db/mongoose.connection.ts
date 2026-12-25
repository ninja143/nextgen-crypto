import mongoose from "mongoose";
import dotenv from "dotenv";

// Load env vars
dotenv.config({ path: "./.env" });

const connectDB = async (): Promise<void> => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI || "mongodb://localhost:27017/nextgen-crypto", {
      // useNewUrlParser: true,
      // useUnifiedTopology: true,
      // useCreateIndex: true,
      // useFindAndModify: false
    });

    console.log(`📊 MongoDB Connected: ${conn.connection.host}`);
    console.log(`📊 Database: ${conn.connection.name}`);

    // Connection event listeners
    mongoose.connection.on("error", (err) => {
      console.error(`💥 MongoDB connection error: ${err}`);
    });

    mongoose.connection.on("disconnected", () => {
      console.warn(`⚠️ MongoDB disconnected`);
    });

    // Graceful shutdown
    process.on("SIGTERM", async () => {
      try {
        await mongoose.connection.close();
        console.log("👋 MongoDB connection closed through app termination");
        process.exit(0);
      } catch (err) {
        console.error(err);
        process.exit(1);
      }
    });
  } catch (error) {
    console.error(`💥 MongoDB connection failed: ${error.message}`);
    // Don't exit process - let the app start without DB for basic routes
    console.log("⚠️ Starting application without database connection...");
  }
};

export default connectDB;