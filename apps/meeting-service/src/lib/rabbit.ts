import amqp from "amqplib";
import { RECOGNITION_EXCHANGE } from "@att/shared-types";

let channel: amqp.Channel | null = null;

/** Connect a publisher channel to the events exchange (best-effort). */
export async function initPublisher(): Promise<void> {
  const url = process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672";
  const conn = await amqp.connect(url);
  const ch = await conn.createChannel();
  await ch.assertExchange(RECOGNITION_EXCHANGE, "topic", { durable: true });
  channel = ch;
  conn.on("close", () => {
    channel = null;
    // eslint-disable-next-line no-console
    console.warn("[meeting] rabbit closed, retrying publisher in 3s");
    setTimeout(() => initPublisher().catch(() => {}), 3000);
  });
  // eslint-disable-next-line no-console
  console.log("[meeting] rabbit publisher connected");
}

/** Publish an event; returns false if the broker is currently unavailable. */
export function publish(routingKey: string, payload: unknown): boolean {
  if (!channel) return false;
  return channel.publish(
    RECOGNITION_EXCHANGE,
    routingKey,
    Buffer.from(JSON.stringify(payload)),
    { persistent: true }
  );
}
