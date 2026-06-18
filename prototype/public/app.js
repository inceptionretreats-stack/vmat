/* global faceapi, io */
const socket = io();
const $ = (id) => document.getElementById(id);
const statusEl = $("status");

const detectorOpts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });

// ── Load models + camera ──────────────────────────────────────────────
async function init() {
  try {
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
      faceapi.nets.faceLandmark68Net.loadFromUri("/models"),
      faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
    ]);
    statusEl.textContent = "models ready";
    statusEl.classList.add("ok");
    await startCamera($("enrollVideo"));
    $("captureBtn").disabled = false;
    $("liveBtn").disabled = false;
  } catch (e) {
    statusEl.textContent = "model load failed: " + e.message;
    console.error(e);
  }
}

async function startCamera(video) {
  if (video.srcObject) return;
  video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 360 } });
}

/** Detect one face in a video element and return its 128-d descriptor. */
async function getDescriptor(video) {
  const res = await faceapi
    .detectSingleFace(video, detectorOpts)
    .withFaceLandmarks()
    .withFaceDescriptor();
  return res ? Array.from(res.descriptor) : null;
}

// ── Tabs ──────────────────────────────────────────────────────────────
document.querySelectorAll("nav button").forEach((btn) => {
  btn.onclick = async () => {
    document.querySelectorAll("nav button").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.tab;
    $(tab).classList.add("active");
    if (tab === "meeting") await startCamera($("meetingVideo"));
  };
});

// ── Enroll ────────────────────────────────────────────────────────────
$("captureBtn").onclick = async () => {
  const name = $("enrollName").value.trim();
  if (!name) return ($("enrollMsg").textContent = "Enter a name first.");
  $("enrollMsg").textContent = "Detecting face…";
  const descriptor = await getDescriptor($("enrollVideo"));
  if (!descriptor) return ($("enrollMsg").textContent = "No face detected — face the camera and retry.");
  const r = await fetch("/api/enroll", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, descriptor }),
  });
  const j = await r.json();
  $("enrollMsg").textContent = r.ok ? `✅ Enrolled ${j.name}` : `❌ ${j.error}`;
  if (r.ok) $("enrollName").value = "";
};

socket.on("people", (people) => {
  $("peopleList").innerHTML =
    people.map((p) => `<li>👤 ${p.name}</li>`).join("") || '<li class="muted">none yet</li>';
});

// ── Live meeting ──────────────────────────────────────────────────────
let liveTimer = null;

$("startBtn").onclick = async () => {
  await fetch("/api/meeting/start", { method: "POST" });
  $("recogMsg").textContent = "Meeting reset. Click “Go live”.";
};

$("liveBtn").onclick = async () => {
  if (liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
    $("liveBtn").textContent = "Go live ▶";
    setBadge("idle", false);
    return;
  }
  await startCamera($("meetingVideo"));
  $("liveBtn").textContent = "Stop ⏹";
  setBadge("● live", true);
  liveTimer = setInterval(scanOnce, 1500); // ~1 frame / 1.5s
};

async function scanOnce() {
  const descriptor = await getDescriptor($("meetingVideo"));
  if (!descriptor) return;
  const r = await fetch("/api/observe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ descriptor }),
  });
  const j = await r.json();
  $("recogMsg").textContent = j.recognized
    ? `Recognized ${j.name} (conf ${j.confidence}) — ${j.status}`
    : "Face seen but not recognized (not enrolled).";
}

function setBadge(text, on) {
  const b = $("liveBadge");
  b.textContent = text;
  b.className = "badge " + (on ? "on" : "off");
}

socket.on("attendance", (rows) => {
  const body = $("rosterBody");
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="4" class="muted">No one recognized yet…</td></tr>';
    return;
  }
  body.innerHTML = rows
    .map(
      (r) => `<tr>
        <td>${r.name}</td>
        <td><span class="pill ${r.status}">${r.status}</span></td>
        <td>${r.durationSec}s</td>
        <td>${r.lastSeenSecAgo}s ago</td>
      </tr>`
    )
    .join("");
});

init();
