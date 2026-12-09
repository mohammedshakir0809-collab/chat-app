const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");
const cors = require("cors");
const mongoose = require("mongoose");

// ---------- SETTINGS ---------
const SECRET = process.env.CHAT_SECRET;
if (!SECRET || SECRET.length < 12) {
  console.error("CHAT_SECRET illa illana romba short (min 12 characters).");
  process.exit(1);
}

const MAX_USERS = 2;
const RATE_LIMIT_COUNT = 5;          // 5 messages
const RATE_LIMIT_WINDOW = 5000;      // 5 seconds (ms)
const MAX_FAILS = 5;                 // thappu key attempts
const BLOCK_TIME = 15 * 60 * 1000;   // 15 minutes block
const ONE_DAY_SEC = 24 * 60 * 60;    // 24 hours auto-delete
const MAX_MEDIA_LEN = 11_500_000;    // ~8 MB binary file limit
const ALLOWED_ORIGINS = [
  "https://localhost",               // Android app (Capacitor)
  "capacitor://localhost",
  "http://localhost:5173",           // PC local test
];

// ---------- MONGODB (24 HOURS AUTO-DELETE) ---------
const msgSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 30 },
  type: { type: String, enum: ["text", "audio", "video"], default: "text" },
  msg: { type: String, default: "", maxlength: 500 },
  media: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now, expires: ONE_DAY_SEC },
});
const Message = mongoose.model("Message", msgSchema);

let dbReady = false;
if (process.env.MONGODB_URI) {
  mongoose
    .connect(process.env.MONGODB_URI)
    .then(() => {
      dbReady = true;
      console.log("MongoDB connected");
    })
    .catch((err) => console.error("MongoDB error:", err.message));
} else {
  console.warn("MONGODB_URI set pannala — messages save aagaadhu.");
}

// ---------- SERVER ---------
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.get("/", (req, res) => res.send("Chat server is running"));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGINS },
  maxHttpBufferSize: 12e6, // 12 MB audio/video allow panna
});

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ---------- BRUTE-FORCE PROTECTION ---------
const fails = new Map(); // ip -> { count, blockedUntil, last }
function getIP(socket) {
  const xff = socket.handshake.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return socket.handshake.address;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, r] of fails) {
    if (now - r.last > BLOCK_TIME) fails.delete(ip);
  }
}, 60 * 1000);

// Gate 1: block check  Gate 2: key  Gate 3: name  Gate 4: max users
io.use((socket, next) => {
  const ip = getIP(socket);
  const now = Date.now();
  const rec = fails.get(ip) || { count: 0, blockedUntil: 0, last: now };
  if (rec.blockedUntil > now) return next(new Error("blocked"));

  const auth = socket.handshake.auth || {};
  if (!auth.key || !safeEqual(auth.key, SECRET)) {
    rec.count += 1;
    rec.last = now;
    if (rec.count >= MAX_FAILS) {
      rec.blockedUntil = now + BLOCK_TIME;
      rec.count = 0;
    }
    fails.set(ip, rec);
    return next(new Error("unauthorized"));
  }
  fails.delete(ip);

  if (typeof auth.name !== "string" || !auth.name.trim()) {
    return next(new Error("bad_name"));
  }
  if (io.sockets.sockets.size >= MAX_USERS) {
    return next(new Error("room_full"));
  }
  socket.data.name = auth.name.trim().slice(0, 30); // name lock
  next();
});

io.on("connection", async (socket) => {
  console.log("User connected");

  // Last 24 hours messages + audio/video database la irundhu anuppu
  if (dbReady) {
    try {
      const cutoff = new Date(Date.now() - ONE_DAY_SEC * 1000);
      const history = await Message.find({ createdAt: { $gte: cutoff } })
        .sort({ createdAt: 1 })
        .limit(50)
        .lean();
      socket.emit(
        "chat_history",
        history.map((m) => ({
          name: m.name,
          type: m.type || "text",
          msg: m.msg || "",
          media: m.media || "",
          t: new Date(m.createdAt).getTime(),
        }))
      );
    } catch (err) {
      console.error("History fetch error:", err.message);
    }
  }

  let times = [];
  socket.on("send_message", (data) => {
    const now = Date.now();
    times = times.filter((t) => now - t < RATE_LIMIT_WINDOW);
    if (times.length >= RATE_LIMIT_COUNT) {
      socket.emit("rate_limited");
      return;
    }
    times.push(now);

    if (!data || typeof data !== "object") return;
    const type = data.type === "audio" || data.type === "video" ? data.type : "text";
    const msg = typeof data.msg === "string" ? data.msg.trim().slice(0, 500) : "";
    const media = typeof data.media === "string" ? data.media : "";

    if (type === "text" && !msg) return;
    if (type === "audio" && (!media.startsWith("data:audio/") || media.length > MAX_MEDIA_LEN)) return;
    if (type === "video" && (!media.startsWith("data:video/") || media.length > MAX_MEDIA_LEN)) return;

    if (dbReady) {
      Message.create({
        name: socket.data.name,
        type,
        msg,
        media: type === "text" ? "" : media,
        createdAt: new Date(now),
      }).catch((err) => console.error("Message save error:", err.message));
    }

    io.emit("receive_message", {
      name: socket.data.name,
      type,
      msg,
      media: type === "text" ? "" : media,
      t: now,
    });
  });

  socket.on("disconnect", () => console.log("User disconnected"));
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log("Server running on " + PORT));