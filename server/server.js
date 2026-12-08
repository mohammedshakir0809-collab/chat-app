const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");
const cors = require("cors");

// ---------- SETTINGS ----------
const SECRET = process.env.CHAT_SECRET;
if (!SECRET) {
  console.error("CHAT_SECRET set pannala! Environment variable add pannu.");
  process.exit(1);
}
const MAX_USERS = 2; // rendu peru mattum
const RATE_LIMIT_COUNT = 5; // 5 message
const RATE_LIMIT_WINDOW = 5000; // 5 second kulla (milliseconds)

// Un Vercel URL inga podu (last la / podadha).
// Vercel use pannala na antha oru line ah delete pannu.
const ALLOWED_ORIGINS = [
  "https://localhost", // Android app (Capacitor)
  "capacitor://localhost", // Capacitor (alternate)
  "http://localhost:5173", // PC la local test
];

// ---------- SERVER ----------
const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS }));
app.get("/", (req, res) => res.send("Chat server is running"));
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGINS },
  maxHttpBufferSize: 1e4, // periya data vandha block aagum
});

// Key compare panna safe way
function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// Gate 1: secret key Gate 2: max users
io.use((socket, next) => {
  const key = socket.handshake.auth && socket.handshake.auth.key;
  if (!key || !safeEqual(key, SECRET)) {
    return next(new Error("unauthorized"));
  }
  if (io.sockets.sockets.size >= MAX_USERS) {
    return next(new Error("room_full"));
  }
  next();
});

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);
  let times = [];
  socket.on("send_message", (data) => {
    // Rate limit
    const now = Date.now();
    times = times.filter((t) => now - t < RATE_LIMIT_WINDOW);
    if (times.length >= RATE_LIMIT_COUNT) {
      socket.emit("rate_limited");
      return;
    }
    times.push(now);
    // Validate (string ah irukanum, length limit)
    if (!data) return;
    if (typeof data.name !== "string") return;
    if (typeof data.msg !== "string") return;
    const name = data.name.trim().slice(0, 30);
    const msg = data.msg.trim().slice(0, 500);
    if (!name || !msg) return;
    io.emit("receive_message", { name, msg });
  });
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => console.log("Server running on " + PORT));