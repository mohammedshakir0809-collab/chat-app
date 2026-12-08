import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
// Local test ku idhu. Deploy pannina apram Render URL ku maathanum (Part G)
const SERVER_URL = "https://chat-app-mrjx.onrender.com";
const socket = io(SERVER_URL);
export default function App() {
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const endRef = useRef(null);
  useEffect(() => {
    socket.on("receive_message", (d) => setChat((p) => [...p, d]));
    return () => socket.off("receive_message");
  }, []);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat]);
  const send = () => {
    if (!msg.trim() || !name.trim()) return;
    socket.emit("send_message", { name, msg });
    setMsg("");
  };
  return (
    <div style={{ maxWidth: 400, margin: "20px auto", padding: 10 }}>
      <input placeholder="Un name" value={name}
        onChange={(e) => setName(e.target.value)}
        style={{ width: "100%", padding: 8 }} />
      <div style={{ height: 350, overflowY: "auto", border: "1px solid #ccc",
        margin: "10px 0", padding: 8 }}>
        {chat.map((c, i) => (
          <p key={i}><b>{c.name}:</b> {c.msg}</p>
        ))}
        <div ref={endRef} />
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input placeholder="Message..." value={msg}
          onChange={(e) => setMsg(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send()}
          style={{ flex: 1, padding: 8 }} />
        <button onClick={send} style={{ padding: "8px 14px" }}>Send</button>
      </div>
    </div>
  );
}