import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api.js";

const ANGLES = ["front", "left", "right", "up", "down"] as const;

export function EnrollPage() {
  const nav = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [captured, setCaptured] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((stream) => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => setError("Camera permission denied"));
    return () => {
      const v = videoRef.current?.srcObject as MediaStream | undefined;
      v?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function capture(angle: string) {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 320;
    canvas.height = video.videoHeight || 240;
    canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const b64 = canvas.toDataURL("image/jpeg", 0.9).split(",")[1];
    setCaptured((c) => ({ ...c, [angle]: b64 }));
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      await api.enrollFace(ANGLES.map((a) => ({ angle: a, image: captured[a]! })));
      nav("/dashboard");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const allCaptured = ANGLES.every((a) => captured[a]);

  return (
    <div className="centered">
      <div className="card wide">
        <h2>Enroll your face</h2>
        <div className="enroll">
          <video ref={videoRef} autoPlay playsInline muted className="video" />
          <ul className="angles">
            {ANGLES.map((a) => (
              <li key={a}>
                <span>{captured[a] ? "✔" : "○"} {a}</span>
                <button onClick={() => capture(a)}>Capture</button>
              </li>
            ))}
          </ul>
        </div>
        {error && <p className="error">{error}</p>}
        <button disabled={!allCaptured || busy} onClick={finish}>
          {busy ? "Uploading…" : "Finish enrollment"}
        </button>
      </div>
    </div>
  );
}
