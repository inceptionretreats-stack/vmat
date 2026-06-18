// Ephemeral in-process MongoDB on a fixed port for local smoke testing.
// Usage: node scripts/mem-mongo.mjs  (Ctrl-C to stop)
import { MongoMemoryServer } from "mongodb-memory-server";

const PORT = Number(process.env.MEM_MONGO_PORT ?? 27017);

const mongo = await MongoMemoryServer.create({
  instance: { port: PORT, dbName: "attendance" },
});

console.log(`[mem-mongo] listening at ${mongo.getUri()}`);

const shutdown = async () => {
  await mongo.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
