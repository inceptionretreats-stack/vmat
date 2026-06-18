import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
// Load the monorepo-root .env regardless of the service's cwd.
config({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../../.env") });
import amqp from "amqplib";
import { connectMongo } from "@att/db";
import { RECOGNITION_EXCHANGE, Topics, type RecognitionEventMsg } from "@att/shared-types";
import { processRecognition } from "./process.js";

const RABBIT_URL = process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672";

async function main(): Promise<void> {
  await connectMongo();
  const conn = await amqp.connect(RABBIT_URL);
  const ch = await conn.createChannel();
  await ch.assertExchange(RECOGNITION_EXCHANGE, "topic", { durable: true });
  const q = await ch.assertQueue("attendance-engine", { durable: true });
  await ch.bindQueue(q.queue, RECOGNITION_EXCHANGE, Topics.RECOGNITION_EVENT);
  await ch.prefetch(20);

  const publish = (topic: string, payload: unknown) =>
    ch.publish(RECOGNITION_EXCHANGE, topic, Buffer.from(JSON.stringify(payload)), {
      persistent: true,
    });

  // eslint-disable-next-line no-console
  console.log("[engine] consuming recognition events");
  ch.consume(q.queue, async (m) => {
    if (!m) return;
    try {
      await processRecognition(JSON.parse(m.content.toString()) as RecognitionEventMsg, publish);
      ch.ack(m);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error("[engine] failed to process event", err);
      ch.nack(m, false, false); // drop poison message
    }
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("[engine] fatal", err);
  process.exit(1);
});
