import mongoose from "mongoose";

let connecting: Promise<typeof mongoose> | null = null;

/** Connect once per process; safe to call from multiple services. */
export async function connectMongo(uri = process.env.MONGO_URI): Promise<typeof mongoose> {
  if (!uri) throw new Error("MONGO_URI is not set");
  if (mongoose.connection.readyState === 1) return mongoose;
  if (connecting) return connecting;

  mongoose.set("strictQuery", true);
  connecting = mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    maxPoolSize: 20,
  });

  mongoose.connection.on("error", (err) => {
    // eslint-disable-next-line no-console
    console.error("[mongo] connection error", err);
  });

  await connecting;
  // eslint-disable-next-line no-console
  console.log("[mongo] connected");
  return mongoose;
}

export async function disconnectMongo(): Promise<void> {
  await mongoose.disconnect();
  connecting = null;
}

export { mongoose };
