import { useState, useEffect, useRef } from "react";
import { io } from "socket.io-client";

const SERVER_URL = "https://chat-app-wvjx.onrender.com";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MB max per audio/video

const ERRORS = {
  unauthorized: "Thappu key. Thirumba check pannu.",
  room_full: "Room full. Already rendu per irukkanga.",
  blocked: "Romba thappu key. 15 minute wait pannu.",
  bad_name: "Name type pannu.",
};

// Theme list: inga pudhu theme add pannalaam (CSS la [data-theme="..."] um add pannanum)
const THEMES = ["rose", "ocean", "forest"];
// Quick emoji bar: venum na maathikko
const EMOJIS = ["\u2764\uFE0F", "\uD83D\uDE02", "\uD83D\uDE18", "\uD83E\uDD7A", "\uD83D\uDE0D", "\uD83D\uDD25", "\uD83D\uDC4D", "\uD83D\uDE2D"];

const fmt = (t) =>
  new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const fmtSec = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const dayLabel = (t) => {
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return "Innaiku";
  return d.toLocaleDateString([], { day: "numeric", month: "short" });
};

// 1 to 3 emoji mattum irundha periya ah kaattum
const isJumbo = (t) =>
  /^(?:\p{Extended_Pictographic}[\uFE0F\u200D]*\s*)+$/u.test(t) &&
  (t.match(/\p{Extended_Pictographic}/gu) || []).length <= 3;

export default function App() {
  const [name, setName] = useState(localStorage.getItem("chat_name") || "");
  const [theme, setTheme] = useState(localStorage.getItem("chat_theme") || "rose");
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [joined, setJoined] = useState(false);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(false);
  const [status, setStatus] = useState(null);
  const [toast, setToast] = useState("");
  const [msg, setMsg] = useState("");
  const [chat, setChat] = useState([]);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showDown, setShowDown] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [sendingMedia, setSendingMedia] = useState(false);

  const socketRef = useRef(null);
  const listRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const toastTimer = useRef(null);
  const meRef = useRef("");
  const nearBottom = useRef(true);
  const mediaRecRef = useRef(null);
  const recChunksRef = useRef([]);
  const recSendRef = useRef(false);
  const recTimerRef = useRef(null);

  const me = name.trim().slice(0, 30);
  const partner = [...chat].reverse().find((c) => c.name !== me)?.name;

  // App open la irukkumbodhum 24 hours mudinja messages screen la irundhu delete aagum
  useEffect(() => {
    if (chat.length === 0) return;
    const timer = setInterval(() => {
      const cutoff = Date.now() - ONE_DAY_MS;
      setChat((prev) => {
        const valid = prev.filter((c) => c.t > cutoff);
        return valid.length === prev.length ? prev : valid;
      });
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [chat.length]);

  // pudhu message vandha: kadaisila irundha / nee anuppina mattum auto scroll
  useEffect(() => {
    const last = chat[chat.length - 1];
    if (last && (nearBottom.current || last.name === meRef.current)) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chat]);

  useEffect(() => {
    localStorage.removeItem("chat_key"); // pazhaya key save irundha delete
  }, []);

  useEffect(() => {
    return () => {
      clearInterval(recTimerRef.current);
      socketRef.current?.disconnect();
    };
  }, []);

  const flash = (text) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 2800);
  };

  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
    nearBottom.current = gap < 120;
    setShowDown(gap > 240);
  };

  const cycleTheme = () => {
    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(next);
    localStorage.setItem("chat_theme", next);
  };

  const join = () => {
    const n = name.trim();
    const k = key.trim();
    if (!n || !k || busy) return;
    socketRef.current?.disconnect();
    meRef.current = n.slice(0, 30);
    setBusy(true);
    setStatus({
      type: "info",
      text: "Connect aaguthu... server sleep la irundha 1 min aagum",
    });

    const s = io(SERVER_URL, { auth: { key: k, name: n } });
    socketRef.current = s;

    s.on("connect", () => {
      localStorage.setItem("chat_name", n);
      setJoined(true);
      setOnline(true);
      setBusy(false);
      setStatus(null);
      setKey("");
    });

    s.on("connect_error", (err) => {
      const known = ERRORS[err.message];
      if (known) {
        s.disconnect();
        setJoined(false);
        setBusy(false);
        setStatus({ type: "error", text: known });
      } else {
        setStatus({
          type: "error",
          text: "Server connect aagala, thirumba try pannuren...",
        });
      }
    });

    s.on("disconnect", () => setOnline(false));

    s.on("chat_history", (history) => {
      if (Array.isArray(history)) {
        const cutoff = Date.now() - ONE_DAY_MS;
        setChat(history.filter((c) => c && c.t > cutoff));
      }
    });

    s.on("receive_message", (d) => {
      if (d.name !== meRef.current) navigator.vibrate?.(30);
      setChat((c) => [
        ...c,
        {
          name: d.name,
          type: d.type || "text",
          msg: d.msg || "",
          media: d.media || "",
          t: d.t || Date.now(),
        },
      ]);
    });

    s.on("rate_limited", () => flash("Konjam slow ah anuppu"));
  };

  const send = () => {
    const m = msg.trim();
    if (!m || !socketRef.current?.connected) return;
    socketRef.current.emit("send_message", { type: "text", msg: m });
    setMsg("");
    setShowEmoji(false);
    inputRef.current?.focus();
  };

  // Gallery / file la irundhu Video or Audio select panni anuppu
  const onPickFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !socketRef.current?.connected) return;

    if (file.size > MAX_FILE_BYTES) {
      flash("Max 8 MB video/audio mattum anuppa mudiyum");
      return;
    }

    const type = file.type.startsWith("video/")
      ? "video"
      : file.type.startsWith("audio/")
      ? "audio"
      : null;

    if (!type) {
      flash("Audio or Video file mattum select pannu");
      return;
    }

    setSendingMedia(true);
    setShowEmoji(false);
    const reader = new FileReader();
    reader.onload = () => {
      socketRef.current?.emit("send_message", {
        type,
        media: reader.result,
        msg: "",
      });
      setSendingMedia(false);
    };
    reader.onerror = () => {
      setSendingMedia(false);
      flash("File read panna mudiyala");
    };
    reader.readAsDataURL(file);
  };

  // Direct Voice Note Record pannu
  const startRec = async () => {
    if (!online || recording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const mr = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recChunksRef.current = [];
      recSendRef.current = false;

      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };

      mr.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        clearInterval(recTimerRef.current);
        setRecording(false);
        setRecSec(0);

        if (!recSendRef.current || recChunksRef.current.length === 0) return;
        const blob = new Blob(recChunksRef.current, { type: mr.mimeType || "audio/webm" });
        if (blob.size > MAX_FILE_BYTES) {
          flash("Voice note romba perusu (max 8 MB)");
          return;
        }
        setSendingMedia(true);
        const reader = new FileReader();
        reader.onload = () => {
          socketRef.current?.emit("send_message", {
            type: "audio",
            media: reader.result,
            msg: "",
          });
          setSendingMedia(false);
        };
        reader.onerror = () => setSendingMedia(false);
        reader.readAsDataURL(blob);
      };

      mediaRecRef.current = mr;
      mr.start();
      setRecording(true);
      setRecSec(0);
      setShowEmoji(false);
      recTimerRef.current = setInterval(() => {
        setRecSec((s) => {
          if (s >= 119) {
            stopRec(true);
            return 120;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      flash("Mic permission allow pannu");
    }
  };

  const stopRec = (sendIt) => {
    recSendRef.current = sendIt;
    if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
      mediaRecRef.current.stop();
    }
  };

  const addEmoji = (e) => {
    setMsg((v) => v + e);
    inputRef.current?.focus();
  };

  const leave = () => {
    stopRec(false);
    socketRef.current?.disconnect();
    setJoined(false);
    setOnline(false);
    setChat([]);
    setStatus(null);
    setShowEmoji(false);
  };

  return (
    <div className="shell" data-theme={theme}>
      <style>{css}</style>

      {!joined ? (
        <main className="login">
          <div className="glow" aria-hidden="true" />
          <div className="lock" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="4" y="10.5" width="16" height="10" rx="3" />
              <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
            </svg>
          </div>
          <p className="sub">Habibi 😂🔥</p>

          <div className="card">
            <label>
              <span>Unga peru</span>
              <input
                value={name}
                maxLength={30}
                autoComplete="off"
                placeholder="Name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              <span>Secret key</span>
              <div className="keybox">
                <input
                  type={showKey ? "text" : "password"}
                  value={key}
                  autoComplete="off"
                  placeholder="Enter the key"
                  onChange={(e) => setKey(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && join()}
                />
                <button type="button" className="eye" onClick={() => setShowKey((v) => !v)}>
                  {showKey ? "Hide" : "Show"}
                </button>
              </div>
            </label>
            <button className="join" onClick={join} disabled={busy || !name.trim() || !key.trim()}>
              {busy ? "Connect aaguthu..." : "Join"}
            </button>
            {status && <p className={"status " + status.type}>{status.text}</p>}
          </div>
        </main>
      ) : (
        <main className="chat">
          <header>
            <div className="avatar">{(partner || me).charAt(0).toUpperCase() || "?"}</div>
            <div className="who">
              <strong>{partner || "Waiting..."}</strong>
              <span className={online ? "on" : "off"}>
                <i /> {online ? "Online (nee: " + me + ")" : "Reconnect aaguthu..."}
              </span>
            </div>
            <button className="theme" onClick={cycleTheme} aria-label="Theme maathu" />
            <button className="leave" onClick={leave}>Leave</button>
          </header>

          <section className="list" ref={listRef} onScroll={onScroll}>
            {chat.map((c, i) => {
              const prev = chat[i - 1];
              const mine = c.name === me;
              const newDay = !prev || dayLabel(prev.t) !== dayLabel(c.t);
              const first = !prev || prev.name !== c.name || c.t - prev.t > 5 * 60 * 1000;
              const type = c.type || "text";
              const jumbo = type === "text" && isJumbo(c.msg);
              return (
                <div key={i}>
                  {newDay && <div className="day"><span>{dayLabel(c.t)}</span></div>}
                  <div className={"row " + (mine ? "mine" : "theirs") + (first ? " first" : "")}>
                    <div className={"bubble" + (jumbo ? " jumbo" : "") + (type !== "text" ? " mediaBubble" : "")}>
                      {!mine && first && <b className="nm">{c.name}</b>}
                      {type === "audio" && c.media && (
                        <audio controls preload="metadata" src={c.media} className="aud" />
                      )}
                      {type === "video" && c.media && (
                        <video controls playsInline preload="metadata" src={c.media} className="vid" />
                      )}
                      {c.msg && <span className="txt">{c.msg}</span>}
                      <time>{fmt(c.t)}</time>
                    </div>
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </section>

          {showDown && (
            <button className="down" onClick={() => endRef.current?.scrollIntoView({ behavior: "smooth" })} aria-label="Kela po">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          )}

          {toast && <div className="toast">{toast}</div>}

          {showEmoji && (
            <div className="emojis">
              {EMOJIS.map((e) => (
                <button key={e} onClick={() => addEmoji(e)}>{e}</button>
              ))}
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="video/*,audio/*"
            hidden
            onChange={onPickFile}
          />

          {recording ? (
            <footer className="recBar">
              <button className="emo" onClick={() => stopRec(false)} aria-label="Cancel">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
              <div className="recInfo">
                <i className="recDot" /> Recording {fmtSec(recSec)}
              </div>
              <button className="send" onClick={() => stopRec(true)} aria-label="Send voice">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                  <path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.5 12.6 1.9-12.6 1.9z" />
                </svg>
              </button>
            </footer>
          ) : (
            <footer>
              <button className="emo" onClick={() => setShowEmoji((v) => !v)} aria-label="Emoji">
                <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M8.5 14c.9 1.3 2 2 3.5 2s2.6-.7 3.5-2" />
                  <path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.6" />
                </svg>
              </button>
              <button
                className="emo"
                onClick={() => fileRef.current?.click()}
                disabled={!online || sendingMedia}
                aria-label="Audio or Video"
              >
                <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </button>
              <input
                ref={inputRef}
                value={msg}
                maxLength={500}
                placeholder={sendingMedia ? "Sending..." : "Message..."}
                disabled={sendingMedia}
                autoComplete="off"
                onChange={(e) => setMsg(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && send()}
              />
              {msg.trim() ? (
                <button className="send" onClick={send} disabled={!online || sendingMedia} aria-label="Send">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                    <path d="M3.4 20.4 21 12 3.4 3.6l-.1 6.5 12.6 1.9-12.6 1.9z" />
                  </svg>
                </button>
              ) : (
                <button className="send" onClick={startRec} disabled={!online || sendingMedia} aria-label="Record voice">
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="3" width="6" height="11" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
                  </svg>
                </button>
              )}
            </footer>
          )}
        </main>
      )}
    </div>
  );
}

const css = `
@import url('https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600;700&display=swap');

/* ---------- THEMES: --a and --b gradient colors, --bg0/--bg1 background ---------- */
.shell{
  --bg0:#120d24; --bg1:#1d1440; --a:#7c4dff; --b:#ff5c8a; --nm:#ffb3c8;
  --glass:rgba(255,255,255,.06); --line:rgba(255,255,255,.11);
  --text:#f3efff; --muted:#a399c9; --ok:#3ddc97; --err:#ff8099;
}
.shell[data-theme="ocean"]{--bg0:#06121d; --bg1:#0c2a45; --a:#2f7bff; --b:#22d3ee; --nm:#9be7f5; --muted:#8fb0c9}
.shell[data-theme="forest"]{--bg0:#08160f; --bg1:#0f3324; --a:#10b981; --b:#a3e635; --nm:#d3f59a; --muted:#8fbfa6}

html,body,#root{height:100%;margin:0;padding:0}
body{display:block!important;background:#0a0818}
#root{max-width:none!important;width:100%!important;margin:0!important;padding:0!important;text-align:left!important}
*{box-sizing:border-box}

.shell{
  height:100dvh; width:100%;
  font-family:'Sora',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
  color:var(--text);
  background:radial-gradient(120% 80% at 50% 0%,var(--bg1) 0%,var(--bg0) 62%);
  padding-top:env(safe-area-inset-top,0px);
  padding-bottom:env(safe-area-inset-bottom,0px);
  overflow:hidden;
}
input,button{font-family:inherit;font-size:16px;color:inherit}
button{cursor:pointer;border:0;background:none}
:focus-visible{outline:2px solid var(--b);outline-offset:2px}

/* ---------- login ---------- */
.login{position:relative;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center}
.glow{
  position:absolute;width:340px;height:340px;border-radius:50%;
  background:conic-gradient(from 0deg,var(--a),var(--b),var(--a));
  filter:blur(90px);opacity:.38;top:8%;animation:drift 14s ease-in-out infinite alternate;
}
@keyframes drift{from{transform:translateX(-50px) rotate(0)}to{transform:translateX(50px) rotate(60deg)}}
.lock{
  position:relative;width:68px;height:68px;border-radius:22px;display:grid;place-items:center;margin-bottom:18px;
  background:linear-gradient(135deg,var(--a),var(--b));box-shadow:0 12px 40px rgba(0,0,0,.35);
}
h1{position:relative;margin:0 0 6px;font-size:30px;font-weight:700;letter-spacing:-.02em}
.sub{position:relative;margin:0 0 26px;max-width:290px;color:var(--muted);font-size:14px;line-height:1.55}
.card{
  position:relative;width:100%;max-width:360px;text-align:left;display:flex;flex-direction:column;gap:14px;padding:20px;border-radius:24px;
  background:var(--glass);border:1px solid var(--line);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
}
label{display:flex;flex-direction:column;gap:6px}
label span{font-size:13px;color:var(--muted);font-weight:500}
.card input{
  width:100%;padding:14px 16px;border-radius:14px;background:rgba(8,5,20,.55);border:1px solid var(--line);
  transition:border-color .15s,box-shadow .15s;
}
.card input::placeholder{color:var(--muted);opacity:.6}
.card input:focus{outline:none;border-color:var(--b);box-shadow:0 0 0 3px rgba(255,255,255,.08)}
.keybox{position:relative}
.keybox input{padding-right:64px}
.eye{position:absolute;right:8px;top:50%;transform:translateY(-50%);padding:6px 10px;border-radius:10px;color:var(--muted);font-size:13px}
.join{
  padding:15px;border-radius:16px;font-weight:600;color:#fff;
  background:linear-gradient(135deg,var(--a),var(--b));box-shadow:0 10px 28px rgba(0,0,0,.35);
  transition:transform .12s,opacity .15s;
}
.join:active{transform:scale(.98)}
.join:disabled{opacity:.45;box-shadow:none}
.status{margin:0;font-size:13px;line-height:1.5;text-align:center}
.status.info{color:var(--muted)}
.status.error{color:var(--err)}

/* ---------- chat ---------- */
.chat{height:100%;display:flex;flex-direction:column;position:relative}
header{
  display:flex;align-items:center;gap:10px;padding:12px 14px;
  background:rgba(10,8,24,.62);border-bottom:1px solid var(--line);
  backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
}
.avatar{
  width:42px;height:42px;border-radius:15px;display:grid;place-items:center;font-weight:700;font-size:17px;
  background:linear-gradient(135deg,var(--a),var(--b));
}
.who{flex:1;display:flex;flex-direction:column;gap:2px;min-width:0}
.who strong{font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who span{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.who i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--muted)}
.who .on i{background:var(--ok);box-shadow:0 0 8px var(--ok)}
.theme{width:30px;height:30px;border-radius:50%;flex:none;background:linear-gradient(135deg,var(--a),var(--b));border:2px solid rgba(255,255,255,.35)}
.leave{padding:8px 13px;border-radius:12px;background:var(--glass);border:1px solid var(--line);font-size:13px;color:var(--muted)}

/* wallpaper: subtle dots + soft glows */
.list{
  flex:1;overflow-y:auto;padding:14px 14px 8px;display:flex;flex-direction:column;overscroll-behavior:contain;
  background-image:
    radial-gradient(circle at 15% 10%,rgba(255,255,255,.05) 0,transparent 35%),
    radial-gradient(circle at 85% 80%,rgba(255,255,255,.04) 0,transparent 40%),
    radial-gradient(rgba(255,255,255,.07) 1px,transparent 1.5px);
  background-size:auto,auto,22px 22px;
}
.day{display:flex;justify-content:center;margin:12px 0 8px}
.day span{padding:4px 12px;border-radius:999px;font-size:11.5px;color:var(--muted);background:rgba(10,8,24,.55);border:1px solid var(--line)}
.row{display:flex;margin-top:3px}
.row.first{margin-top:10px}
.row.mine{justify-content:flex-end}
.bubble{
  position:relative;max-width:80%;padding:9px 13px 6px;display:flex;flex-direction:column;gap:4px;
  animation:pop .18s ease-out;word-break:break-word;
}
@keyframes pop{from{transform:scale(.94);opacity:0}to{transform:none;opacity:1}}
.mine .bubble{border-radius:20px 20px 6px 20px;background:linear-gradient(135deg,var(--a),var(--b));box-shadow:0 6px 18px rgba(0,0,0,.28)}
.theirs .bubble{border-radius:20px 20px 20px 6px;background:rgba(255,255,255,.08);border:1px solid var(--line);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)}
.row.mine:not(.first) .bubble{border-top-right-radius:8px}
.row.theirs:not(.first) .bubble{border-top-left-radius:8px}
.nm{font-size:12px;color:var(--nm);font-weight:600}
.txt{font-size:15px;line-height:1.45;white-space:pre-wrap}
time{align-self:flex-end;font-size:10.5px;opacity:.65}
.bubble.jumbo{background:none!important;border:0!important;box-shadow:none!important;backdrop-filter:none;padding:2px 4px}
.bubble.jumbo .txt{font-size:44px;line-height:1.15}
.bubble.mediaBubble{padding:7px 8px 6px}
.vid{width:230px;max-width:100%;max-height:290px;border-radius:14px;background:#000;display:block}
.aud{width:225px;max-width:100%;height:38px;display:block}

.down{
  position:absolute;right:16px;bottom:140px;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;
  background:rgba(10,8,24,.85);border:1px solid var(--line);box-shadow:0 6px 18px rgba(0,0,0,.4);
}
.toast{
  position:absolute;left:50%;bottom:150px;transform:translateX(-50%);padding:8px 14px;border-radius:999px;font-size:13px;
  background:rgba(10,8,24,.92);border:1px solid var(--line);white-space:nowrap;
}
.emojis{display:flex;justify-content:space-around;padding:8px 10px;background:rgba(10,8,24,.7);border-top:1px solid var(--line)}
.emojis button{font-size:26px;padding:4px 6px;border-radius:12px;transition:transform .1s}
.emojis button:active{transform:scale(1.25)}

footer{display:flex;align-items:center;gap:6px;padding:10px 10px 12px;background:rgba(10,8,24,.62);border-top:1px solid var(--line)}
footer input{
  flex:1;min-width:0;padding:13px 16px;border-radius:999px;background:rgba(8,5,20,.6);border:1px solid var(--line);
}
footer input::placeholder{color:var(--muted);opacity:.6}
footer input:focus{outline:none;border-color:var(--b)}
.emo{width:38px;height:38px;flex:none;display:grid;place-items:center;border-radius:50%;color:var(--muted)}
.emo:disabled{opacity:.35}
.send{
  width:46px;height:46px;border-radius:50%;display:grid;place-items:center;color:#fff;flex:none;
  background:linear-gradient(135deg,var(--a),var(--b));transition:transform .12s,opacity .15s;
}
.send:active{transform:scale(.92)}
.send:disabled{opacity:.35}
.recInfo{flex:1;display:flex;align-items:center;gap:8px;padding:0 12px;font-size:14px;font-weight:500}
.recDot{width:10px;height:10px;border-radius:50%;background:var(--err);animation:blink 1s infinite}
@keyframes blink{50%{opacity:.25}}

@media (prefers-reduced-motion:reduce){.glow,.bubble,.recDot{animation:none}}
`;