import amqp from "amqplib";
import type { Server } from "socket.io";
import {
  RECOGNITION_EXCHANGE,
  Topics,
  SocketEvents,
  type AttendanceUpdatedMsg,
} from "@att/shared-types";

/**
 * Subscribes to the events exchange and re-broadcasts attendance/participant
 * updates into the matching Socket.IO meeting room. Retries the AMQP connection
 * so the gateway can boot before RabbitMQ is ready.
 */
export async function startEventBridge(io: Server): Promise<void> {
  const url = process.env.RABBITMQ_URL ?? "amqp://guest:guest@localhost:5672";

  const connect = async (): Promise<void> => {
    const conn = await amqp.connect(url);
    const ch = await conn.createChannel();
    await ch.assertExchange(RECOGNITION_EXCHANGE, "topic", { durable: true });
    const q = await ch.assertQueue("", { exclusive: true });
    await ch.bindQueue(q.queue, RECOGNITION_EXCHANGE, Topics.ATTENDANCE_UPDATED);
    await ch.bindQueue(q.queue, RECOGNITION_EXCHANGE, Topics.PARTICIPANT_JOINED);
    await ch.bindQueue(q.queue, RECOGNITION_EXCHANGE, Topics.PARTICIPANT_LEFT);
    await ch.bindQueue(q.queue, RECOGNITION_EXCHANGE, Topics.ANOMALY_DETECTED);

    // eslint-disable-next-line no-console
    console.log("[gateway] event bridge connected to rabbitmq");

    ch.consume(q.queue, (msg) => {
      if (!msg) return;
      try {
        const payload = JSON.parse(msg.content.toString()) as AttendanceUpdatedMsg & {
          meetingId: string;
        };
        const room = `meeting:${payload.meetingId}`;
        const map: Record<string, string> = {
          [Topics.ATTENDANCE_UPDATED]: SocketEvents.ATTENDANCE_UPDATE,
          [Topics.PARTICIPANT_JOINED]: SocketEvents.PARTICIPANT_JOINED,
          [Topics.PARTICIPANT_LEFT]: SocketEvents.PARTICIPANT_LEFT,
          [Topics.ANOMALY_DETECTED]: SocketEvents.ANOMALY_DETECTED,
        };
        const event = map[msg.fields.routingKey] ?? SocketEvents.ATTENDANCE_UPDATE;
        io.to(room).emit(event, payload);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("[gateway] bad event message", err);
      } finally {
        ch.ack(msg);
      }
    });

    conn.on("close", () => {
      // eslint-disable-next-line no-console
      console.warn("[gateway] rabbitmq closed, reconnecting in 3s");
      setTimeout(connect, 3000);
    });
  };

  try {
    await connect();
  } catch {
    // eslint-disable-next-line no-console
    console.warn("[gateway] rabbitmq unavailable, retrying in 3s");
    setTimeout(() => startEventBridge(io), 3000);
  }
}
