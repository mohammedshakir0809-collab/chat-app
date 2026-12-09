import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";
const SERVER_URL = "https://chat-app-mrjx.onrender.com";
export default function App() {
  const [name, setName] = useState(localStorage.getItem("chat_name") || "");
  const [key, setKey] = useState("");
  const [joined, setJoined] = useState(false);
  const [status, setStatus] = useState("");
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const socketRef = useRef(null);
  const endRef = useRef(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat]);
  useEffect(() => {
    localStorage.removeItem("chat_key");
  }, []);
  useEffect(() => {
    return () => socketRef.current?.disconnect();
  }, []);
  const join = () => {
    if (!name.trim() || !key.trim()) return;
    socketRef.current?.disconnect();
    setStatus("Connect aaguthu... (server sleep la irundha 1 min aagum)");
    const s = io(SERVER_URL, { auth: { key: key.trim(), name: name.trim() } });
    socketRef.current = s;
    s.on("connect", () => {
      localStorage.setItem("chat_name", name.trim());
      setKey("");
      setStatus("");
      setJoined(true);
    });
    s.on("connect_error", (err) => {
      if (err.message === "unauthorized") {
        s.disconnect();
        setJoined(false);
        setStatus("Key thappu. Thirumba check panni type pannu.");
      } else if (err.message === "room_full") {
        s.disconnect();
        setJoined(false);
        setStatus("Room full. Rendu peru already irukanga.");
      } else if (err.message === "blocked") {
        s.disconnect();
        setJoined(false);
        setStatus("Romba thappu key. 15 minute wait pannu.");
      } else {
        setStatus("Server connect aagala, thirumba try pannuren...");
      }
    });
    s.on("receive_message", (d) => setChat((p) => [...p, d]));
    s.on("rate_limited", () => {
      setStatus("Romba fast! Konjam wait pannu.");
      setTimeout(() => setStatus(""), 3000);
    });
  };
  const send = () => {
    if (!msg.trim()) return;
    socketRef.current?.emit("send_message", { msg });
    setMsg("");
  };
  if (!joined) {
    return (
      <div style={{ maxWidth: 400, margin: "40px auto", padding: 10 }}>
        <h3>Private Chat</h3>
        <input placeholder="Un name" value={name} onChange={(e) => setName(e.target.value)} style={{ width: "100%", padding: 8, marginBottom: 8 }} />
        <input type="password" placeholder="Secret key" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === "Enter" && join()} style={{ width: "100%", padding: 8, marginBottom: 8 }} />
        <button onClick={join} style={{ padding: "8px 14px" }}>Join</button>
        <p style={{ color: "crimson" }}>{status}</p>
      </div>
    );
  }
  return (
    <div style={{ maxWidth: 400, margin: "20px auto", padding: 10 }}>
      <b>{name}</b>
      <div style={{ height: 350, overflowY: "auto", border: "1px solid #ccc", margin: "10px 0", padding: 8 }}>
        {chat.map((c, i) => (<p key={i}><b>{c.name}:</b> {c.msg}</p>))}
        <div ref={endRef} />
      </div>
      <p style={{ color: "crimson", minHeight: 18, margin: "0 0 6px" }}>{status}</p>
      <div style={{ display: "flex", gap: 6 }}>
        <input placeholder="Message..." value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} style={{ flex: 1, padding: 8 }} />
        <button onClick={send} style={{ padding: "8px 14px" }}>Send</button>
      </div>
    </div>
  );
}