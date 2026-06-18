import { useEffect, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { io, type Socket } from "socket.io-client";
import { getUser, logout } from "../api.js";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL ?? "http://localhost:4000";

interface AttendanceRow {
  userId: string;
  status: string;
  totalDurationSec: number;
  nameVerified: boolean;
}

export function DashboardPage() {
  const { meetingId } = useParams();
  const nav = useNavigate();
  const user = getUser();
  const [rows, setRows] = useState<Record<string, AttendanceRow>>({});
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!meetingId) return;
    const token = localStorage.getItem("accessToken");
    const socket: Socket = io(SOCKET_URL, { auth: { token } });
    socket.on("connect", () => {
      setConnected(true);
      socket.emit("join:meeting", meetingId);
    });
    socket.on("disconnect", () => setConnected(false));
    socket.on("attendance:update", (msg: AttendanceRow) => {
      setRows((r) => ({ ...r, [msg.userId]: msg }));
    });
    return () => {
      socket.emit("leave:meeting", meetingId);
      socket.disconnect();
    };
  }, [meetingId]);

  const list = Object.values(rows);
  const present = list.filter((r) => r.status === "present").length;
  const pct = list.length ? Math.round((present / list.length) * 100) : 0;

  return (
    <div className="page">
      <header className="topbar">
        <strong>Attendance Tracker</strong>
        <span>{user?.name} ({user?.role})</span>
        <button onClick={() => { logout(); nav("/login"); }}>Logout</button>
      </header>

      {!meetingId ? (
        <p className="muted pad">
          Open <code>/dashboard/&lt;meetingId&gt;</code> to watch a live meeting.
        </p>
      ) : (
        <main className="pad">
          <div className="metrics">
            <Metric label="Total" value={String(list.length)} />
            <Metric label="Present" value={String(present)} />
            <Metric label="Present %" value={`${pct}%`} />
            <Metric label="Live" value={connected ? "● yes" : "○ no"} />
          </div>

          <table className="roster">
            <thead>
              <tr><th>User</th><th>Status</th><th>Duration</th><th>Verified</th></tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr><td colSpan={4} className="muted">Waiting for recognition events…</td></tr>
              )}
              {list.map((r) => (
                <tr key={r.userId}>
                  <td>{r.userId}</td>
                  <td><span className={`badge ${r.status}`}>{r.status}</span></td>
                  <td>{Math.round(r.totalDurationSec / 60)}m</td>
                  <td>{r.nameVerified ? "✔" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </main>
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="metric-value">{value}</div>
      <div className="metric-label">{label}</div>
    </div>
  );
}
