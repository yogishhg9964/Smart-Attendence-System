/* ===================================================
   AttendEase — Smart Attendance System
   No dashboard. Top-nav navigation.
   Home page with college info + project introduction.
   Register, Attendance, History, Students pages.
   =================================================== */

// ═══════════════════════════════════════════════════
//  DOM REFERENCES
// ═══════════════════════════════════════════════════

const navLinks       = document.querySelectorAll(".nav-link");
const btnHamburger   = document.getElementById("btnHamburger");
const navLinksWrap   = document.getElementById("navLinks");
const pageTitle      = document.querySelector(".topnav .nav-title");
const statusBar      = document.getElementById("statusBar");

// Theme
const btnToggleTheme = document.getElementById("btnToggleTheme");
const themeIcon      = document.getElementById("themeIcon");

// Video / overlay
const video   = document.getElementById("video");
const overlay = document.getElementById("overlay");

// Register
const registerVideoWrap = document.getElementById("registerVideoWrap");
const btnSnapshot       = document.getElementById("btnSnapshot");
const photoPreview      = document.getElementById("photoPreview");
const regUSN            = document.getElementById("regUSN");
const regName           = document.getElementById("regName");
const regBranch         = document.getElementById("regBranch");
const btnSaveStudent    = document.getElementById("btnSaveStudent");
const registerMsg       = document.getElementById("registerMsg");

// Attendance
const attendVideoWrap   = document.getElementById("attendVideoWrap");
const btnStartAttend    = document.getElementById("btnStartAttend");
const btnStopAttend     = document.getElementById("btnStopAttend");
const btnExportSession  = document.getElementById("btnExportSession");
const attendStatus      = document.getElementById("attendStatus");
const attendTable       = document.getElementById("attendTable").querySelector("tbody");
const attendEmpty       = document.getElementById("attendEmpty");

// History
const histBranchFilter  = document.getElementById("histBranchFilter");
const btnExportAllHist  = document.getElementById("btnExportAllHistory");
const historyContainer  = document.getElementById("historyContainer");

// Students
const stuBranchFilter   = document.getElementById("stuBranchFilter");
const btnClearAll       = document.getElementById("btnClearAll");
const studentsGrid      = document.getElementById("studentsGrid");

// ═══════════════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════════════

let currentPage           = "home";
let attendanceLoop        = null;
let attendanceCount       = 0;
let markedThisSession     = new Set();
let currentSessionRecords = [];
let capturedDescriptor    = null;
let capturedPhoto         = null;

const MODEL_URL = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.12/model/";

// ═══════════════════════════════════════════════════
//  1. INIT
// ═══════════════════════════════════════════════════

async function init() {
  try {
    setStatus("Loading face detection models…", "info");

    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);

    setStatus("Starting webcam…", "info");
    await startWebcam();
    await sleep(800);

    btnSnapshot.disabled    = false;
    btnStartAttend.disabled = false;

    setStatus("Ready", "success");
  } catch (err) {
    console.error(err);
    setStatus("Init failed: " + err.message, "error");
  }
}

// ═══════════════════════════════════════════════════
//  2. WEBCAM
// ═══════════════════════════════════════════════════

async function startWebcam() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: 640, height: 480, facingMode: "user" },
    audio: false,
  });
  video.srcObject = stream;
  return new Promise((resolve) => {
    video.onloadedmetadata = () => {
      overlay.width  = video.videoWidth;
      overlay.height = video.videoHeight;
      resolve();
    };
  });
}

// ═══════════════════════════════════════════════════
//  3. FACE DETECTION
// ═══════════════════════════════════════════════════

async function detectAllFaces() {
  if (video.readyState < 2 || video.videoWidth === 0) return [];
  return faceapi
    .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.3 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
}

async function detectSingleFace() {
  const dets = await detectAllFaces();
  if (dets.length === 0) { setStatus("⚠ No face detected — look at the camera", "warning"); return null; }
  if (dets.length > 1)   { setStatus("⚠ Multiple faces — one person at a time!", "warning"); return null; }
  return dets[0];
}

function drawDetections(detections, labels) {
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const resized = faceapi.resizeResults(detections, { width: overlay.width, height: overlay.height });

  resized.forEach((det, i) => {
    const box     = det.detection.box;
    const label   = labels[i] || "Unknown";
    const isKnown = label !== "Unknown";

    ctx.strokeStyle = isKnown ? "#10b981" : "#ef4444";
    ctx.lineWidth   = 2;
    ctx.strokeRect(box.x, box.y, box.width, box.height);

    ctx.fillStyle = isKnown ? "#10b981" : "#ef4444";
    const tw = ctx.measureText(label).width;
    ctx.fillRect(box.x, box.y - 24, tw + 16, 24);

    ctx.fillStyle = "#fff";
    ctx.font      = "bold 13px Inter, sans-serif";
    ctx.fillText(label, box.x + 8, box.y - 7);
  });
}

function clearOverlay() {
  overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
}

// ═══════════════════════════════════════════════════
//  4. DATA — localStorage
// ═══════════════════════════════════════════════════

function getStudents()     { return JSON.parse(localStorage.getItem("sts_students") || "[]"); }
function saveStudents(arr) { localStorage.setItem("sts_students", JSON.stringify(arr)); }
function getSessions()     { return JSON.parse(localStorage.getItem("sts_sessions") || "[]"); }
function saveSessions(arr) { localStorage.setItem("sts_sessions", JSON.stringify(arr)); }
function todayISO()        { return new Date().toISOString().slice(0, 10); }

function buildMatcher() {
  const students = getStudents();
  if (students.length === 0) return null;
  const labeled = students.map(s => {
    const desc = new Float32Array(s.descriptor);
    return new faceapi.LabeledFaceDescriptors(s.usn, [desc]);
  });
  return new faceapi.FaceMatcher(labeled, 0.5);
}

function captureSnapshot() {
  const c = document.createElement("canvas");
  c.width = video.videoWidth;
  c.height = video.videoHeight;
  c.getContext("2d").drawImage(video, 0, 0);
  return c.toDataURL("image/jpeg", 0.8);
}

// ═══════════════════════════════════════════════════
//  5. NAVIGATION
// ═══════════════════════════════════════════════════

function moveVideoTo(wrapperId) {
  const target = document.getElementById(wrapperId);
  if (!target) return;
  target.prepend(video);
  target.appendChild(overlay);
  overlay.width  = video.videoWidth;
  overlay.height = video.videoHeight;
}

function navigateTo(page) {
  if (currentPage === "attendance" && page !== "attendance") stopAttendance();
  currentPage = page;

  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  document.getElementById("page-" + page).classList.add("active");
  navLinks.forEach(n => n.classList.toggle("active", n.dataset.page === page));

  if (page === "register")   moveVideoTo("registerVideoWrap");
  if (page === "attendance") moveVideoTo("attendVideoWrap");
  clearOverlay();

  if (page === "history")   renderHistory();
  if (page === "students")  renderStudents();

  navLinksWrap.classList.remove("open"); // close mobile menu
}

// ═══════════════════════════════════════════════════
//  6. REGISTER
// ═══════════════════════════════════════════════════

async function takeSnapshot() {
  setStatus("Detecting face…", "info");
  const det = await detectSingleFace();
  if (!det) return;

  capturedDescriptor = det.descriptor;
  capturedPhoto      = captureSnapshot();

  photoPreview.innerHTML = `<img src="${capturedPhoto}" alt="face" />`;
  photoPreview.classList.add("has-photo");
  drawDetections([det], ["Ready ✓"]);
  btnSaveStudent.disabled = false;
  setStatus("Face captured — fill in details and save", "success");
}

function saveStudent() {
  const usn    = regUSN.value.trim().toUpperCase();
  const name   = regName.value.trim();
  const branch = regBranch.value;

  if (!usn)    { showRegMsg("❌ Enter a USN", true); return; }
  if (!name)   { showRegMsg("❌ Enter a name", true); return; }
  if (!branch) { showRegMsg("❌ Select a branch", true); return; }
  if (!capturedDescriptor) { showRegMsg("❌ Capture a face first", true); return; }

  const students = getStudents();
  if (students.find(s => s.usn === usn)) { showRegMsg("❌ USN already registered", true); return; }

  students.push({
    usn, name, branch,
    descriptor: Array.from(capturedDescriptor),
    photo: capturedPhoto,
    registeredAt: new Date().toISOString(),
  });
  saveStudents(students);
  showRegMsg(`✅ ${usn} — ${name} registered!`, false);
  resetRegisterForm();
}

function resetRegisterForm() {
  regUSN.value = "";
  regName.value = "";
  regBranch.value = "";
  capturedDescriptor = null;
  capturedPhoto = null;
  photoPreview.innerHTML = '<span class="muted">Photo preview</span>';
  photoPreview.classList.remove("has-photo");
  btnSaveStudent.disabled = true;
  clearOverlay();
}

function showRegMsg(msg, isErr) {
  registerMsg.textContent = msg;
  registerMsg.style.color = isErr ? "var(--danger)" : "var(--success)";
}

// ═══════════════════════════════════════════════════
//  7. ATTENDANCE
// ═══════════════════════════════════════════════════

function startAttendance() {
  const students = getStudents();
  if (students.length === 0) {
    setStatus("⚠ Register at least one student first", "warning");
    return;
  }

  markedThisSession.clear();
  currentSessionRecords = [];
  attendanceCount       = 0;
  attendTable.innerHTML = "";
  attendEmpty.style.display = "none";

  btnStartAttend.style.display   = "none";
  btnStopAttend.style.display    = "inline-flex";
  btnExportSession.style.display = "none";

  attendStatus.textContent = "Scanning…";
  attendStatus.style.color = "var(--accent)";
  setStatus("Scanning for faces…", "info");

  attendanceLoop = setInterval(scanAttendance, 1500);
}

async function scanAttendance() {
  const dets = await detectAllFaces();
  if (dets.length === 0) { clearOverlay(); attendStatus.textContent = "Looking for faces…"; return; }

  const matcher  = buildMatcher();
  if (!matcher) return;
  const students = getStudents();
  const labels   = [];

  dets.forEach(det => {
    const best  = matcher.findBestMatch(det.descriptor);
    const label = best.label;

    if (label !== "unknown" && !markedThisSession.has(label)) {
      markedThisSession.add(label);
      attendanceCount++;
      const stu  = students.find(s => s.usn === label) || {};
      const time = new Date().toLocaleTimeString();
      const rec  = { usn: label, name: stu.name || "", branch: stu.branch || "", time };
      currentSessionRecords.push(rec);
      const row  = attendTable.insertRow();
      row.innerHTML = `<td>${attendanceCount}</td><td>${rec.usn}</td><td>${rec.name}</td><td>${rec.branch}</td><td>${rec.time}</td>`;
      attendStatus.textContent = `✅ ${label} marked present`;
      attendStatus.style.color = "var(--success)";
    } else if (label === "unknown") {
      attendStatus.textContent = "❓ Unknown face";
      attendStatus.style.color = "var(--danger)";
    }
    labels.push(label === "unknown" ? "Unknown" : label);
  });

  drawDetections(dets, labels);
}

function stopAttendance() {
  if (attendanceLoop) { clearInterval(attendanceLoop); attendanceLoop = null; }
  clearOverlay();
  btnStartAttend.style.display = "inline-flex";
  btnStopAttend.style.display  = "none";

  if (currentSessionRecords.length > 0) {
    const sessions = getSessions();
    sessions.push({ id: "sess_" + Date.now(), date: todayISO(), records: currentSessionRecords });
    saveSessions(sessions);
    btnExportSession.style.display = "inline-flex";
    attendStatus.textContent = `Session saved — ${currentSessionRecords.length} student(s).`;
    attendStatus.style.color = "var(--success)";
    setStatus("Attendance saved", "success");
  } else {
    attendStatus.textContent = "No attendance recorded.";
    setStatus("Ready", "success");
  }
}

// ═══════════════════════════════════════════════════
//  8. HISTORY
// ═══════════════════════════════════════════════════

function renderHistory() {
  populateBranchFilters();
  const sessions  = getSessions().slice().reverse();
  const branchVal = histBranchFilter.value;

  if (sessions.length === 0) {
    historyContainer.innerHTML = '<p class="muted">No attendance history yet.</p>';
    return;
  }

  let html = "";
  sessions.forEach(sess => {
    let records = sess.records;
    if (branchVal !== "all") records = records.filter(r => r.branch === branchVal);
    if (records.length === 0) return;

    html += `<div class="session-card">
      <div class="session-header"><h4>📅 ${sess.date}</h4><span>${records.length} student(s)</span></div>
      <table><thead><tr><th>#</th><th>USN</th><th>Name</th><th>Branch</th><th>Time</th></tr></thead><tbody>`;
    records.forEach((r, i) => {
      html += `<tr><td>${i+1}</td><td>${r.usn}</td><td>${r.name}</td><td>${r.branch}</td><td>${r.time}</td></tr>`;
    });
    html += `</tbody></table></div>`;
  });

  historyContainer.innerHTML = html || '<p class="muted">No records match selected branch.</p>';
}

// ═══════════════════════════════════════════════════
//  9. STUDENTS
// ═══════════════════════════════════════════════════

function renderStudents() {
  populateBranchFilters();
  const branchVal = stuBranchFilter.value;
  let students = getStudents();
  if (branchVal !== "all") students = students.filter(s => s.branch === branchVal);

  if (students.length === 0) {
    studentsGrid.innerHTML = '<p class="muted">No students registered yet.</p>';
    return;
  }

  studentsGrid.innerHTML = students.map(s => `
    <div class="student-card">
      ${s.photo
        ? `<img class="stu-photo" src="${s.photo}" alt="${s.usn}" />`
        : `<div class="stu-photo-placeholder">👤</div>`}
      <div class="stu-usn">${s.usn}</div>
      <div class="stu-name">${s.name}</div>
      <span class="stu-branch">${s.branch}</span><br/>
      <button class="stu-delete" onclick="deleteStudent('${s.usn}')">🗑 Remove</button>
    </div>
  `).join("");
}

function deleteStudent(usn) {
  if (!confirm(`Delete student ${usn}?`)) return;
  saveStudents(getStudents().filter(s => s.usn !== usn));
  renderStudents();
}

function clearAllData() {
  if (!confirm("Delete ALL students and attendance data?")) return;
  localStorage.removeItem("sts_students");
  localStorage.removeItem("sts_sessions");
  renderStudents();
  setStatus("All data cleared", "info");
}

// ═══════════════════════════════════════════════════
//  10. CSV EXPORT
// ═══════════════════════════════════════════════════

function exportSessionCSV() {
  if (currentSessionRecords.length === 0) return;
  const h = "SNo,USN,Name,Branch,Time\n";
  const r = currentSessionRecords.map((r, i) => `${i+1},${r.usn},${r.name},${r.branch},${r.time}`).join("\n");
  downloadCSV(h + r, `attendance_${todayISO()}.csv`);
}

function exportAllHistory() {
  const sessions = getSessions();
  if (sessions.length === 0) return;
  const h = "Date,SNo,USN,Name,Branch,Time\n";
  const rows = [];
  sessions.forEach(sess => sess.records.forEach((r, i) => {
    rows.push(`${sess.date},${i+1},${r.usn},${r.name},${r.branch},${r.time}`);
  }));
  downloadCSV(h + rows.join("\n"), `attendance_history_${todayISO()}.csv`);
}

function downloadCSV(csv, filename) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

// ═══════════════════════════════════════════════════
//  11. THEME
// ═══════════════════════════════════════════════════

function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
  html.setAttribute("data-theme", next);
  themeIcon.textContent = next === "dark" ? "☀️" : "🌙";
  localStorage.setItem("sts_theme", next);
}

function loadTheme() {
  const saved = localStorage.getItem("sts_theme") || "light";
  document.documentElement.setAttribute("data-theme", saved);
  themeIcon.textContent = saved === "dark" ? "☀️" : "🌙";
}

// ═══════════════════════════════════════════════════
//  12. HELPERS
// ═══════════════════════════════════════════════════

function setStatus(msg, type = "info") {
  statusBar.textContent = msg;
  statusBar.className   = "status-pill status-" + type;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function populateBranchFilters() {
  const branches = [...new Set(getStudents().map(s => s.branch))].sort();
  [histBranchFilter, stuBranchFilter].forEach(sel => {
    const val = sel.value;
    sel.innerHTML = '<option value="all">All Branches</option>';
    branches.forEach(b => { sel.innerHTML += `<option value="${b}">${b}</option>`; });
    sel.value = val;
  });
}

// ═══════════════════════════════════════════════════
//  13. EVENT WIRING
// ═══════════════════════════════════════════════════

// Navigation
navLinks.forEach(link => {
  link.addEventListener("click", e => { e.preventDefault(); navigateTo(link.dataset.page); });
});

btnHamburger.addEventListener("click", () => navLinksWrap.classList.toggle("open"));

// Theme
btnToggleTheme.addEventListener("click", toggleTheme);

// Register
btnSnapshot.addEventListener("click", takeSnapshot);
btnSaveStudent.addEventListener("click", saveStudent);
regUSN.addEventListener("keydown",  e => { if (e.key === "Enter") regName.focus(); });
regName.addEventListener("keydown", e => { if (e.key === "Enter") regBranch.focus(); });

// Attendance
btnStartAttend.addEventListener("click", startAttendance);
btnStopAttend.addEventListener("click", stopAttendance);
btnExportSession.addEventListener("click", exportSessionCSV);

// History
histBranchFilter.addEventListener("change", renderHistory);
btnExportAllHist.addEventListener("click", exportAllHistory);

// Students
stuBranchFilter.addEventListener("change", renderStudents);
btnClearAll.addEventListener("click", clearAllData);

// ═══════════════════════════════════════════════════
//  14. BOOT
// ═══════════════════════════════════════════════════

loadTheme();
init();
