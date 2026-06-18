import type { Server as HttpServer } from "node:http";
import { Server, type Socket } from "socket.io";
import { verifyAccessToken } from "@att/auth-lib";

/**
 * Socket.IO server with JWT handshake auth. Clients join a per-meeting room
 * (`meeting:<id>`) scoped to their organization; the event bridge fans out
 * attendance updates into those rooms.
 */
export function initSocket(server: HttpServer): Server {
  const io = new Server(server, {
    cors: { origin: true, credentials: true },
  });

  io.use((socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error("unauthenticated"));
    try {
      const claims = verifyAccessToken(token);
      socket.data.org = claims.org;
      socket.data.userId = claims.sub;
      next();
    } catch {
      next(new Error("invalid token"));
    }
  });

  io.on("connection", (socket: Socket) => {
    socket.on("join:meeting", (meetingId: string) => {
      socket.join(`meeting:${meetingId}`);
    });
    socket.on("leave:meeting", (meetingId: string) => {
      socket.leave(`meeting:${meetingId}`);
    });
  });

  return io;
}
