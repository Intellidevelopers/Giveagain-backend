import { Server } from "socket.io";
import { Event, check } from "./core/contracts";
import { identify } from "./modules/accounts/auth";
import { participant } from "./modules/exchanges/service";
import { execute } from "./core/commands";
import { validate } from "./core/http";
export function sockets(io: Server) {
  const emit = (events: Event[]) => {
    for (const e of events) {
      io.to(e.to).emit(e.name, e.data);
      if (e.name === "message:new")
        io.to(e.to).emit("conversation:updated", { id: e.data.parent });
    }
  };
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.headers.cookie
        ?.split(/; */)
        .find((c) => c.startsWith("ga_access="))
        ?.slice(10);
      const ctx = await identify(token);
      check(ctx.me.id);
      socket.data.token = token;
      socket.data.uid = ctx.me.id;
      next();
    } catch {
      next(new Error("Sign in required"));
    }
  });
  io.on("connection", (s) => {
    s.join(s.data.uid);
    const ttl = setTimeout(() => s.disconnect(true), 900000);
    s.on("disconnect", () => clearTimeout(ttl));
    let calls = 0,
      until = 0;
    for (const event of [
      "conversation:join",
      "conversation:leave",
      "typing:start",
      "typing:stop",
      "message:send",
      "message:read",
    ]) {
      s.on(event, async (raw: unknown, ack?: unknown) => {
        try {
          if (Date.now() > until) {
            until = Date.now() + 60000;
            calls = 0;
          }
          check(++calls <= 120);
          const ctx = await identify(s.data.token);
          check(ctx.me.id === s.data.uid && ctx.me.ready);
          const b = validate(raw);
          b.id = b.conversationId || b.id;
          const r = await participant(ctx.me.id, b.id),
            room = "conversation:" + r.id;
          if (event === "conversation:join") await s.join(room);
          else if (event === "conversation:leave") await s.leave(room);
          else if (event.startsWith("typing:"))
            s.to(room).emit("typing:update", {
              id: r.id,
              user: ctx.me.id,
              typing: event === "typing:start",
            });
          else {
            const result = await execute(
              ctx,
              event === "message:send" ? "message" : "seen",
              b,
            );
            emit(ctx.events);
            if (event === "message:send") s.emit("message:sent", result);
            if (typeof ack === "function") ack(result);
          }
        } catch {
          s.emit("socket:error", { error: "Unable to process event" });
        }
      });
    }
  });
  return emit;
}
