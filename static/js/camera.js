"use strict";

const MAX_FRAME_WIDTH = 640;
const MIN_INTERVAL_MS = 200;
const RETRY_MS = 2000;
const TAPE_WINDOW_MS = 120000;

const video = $("camera");
const overlay = $("overlay");
const stage = $("stage");
const grabber = document.createElement("canvas");
const session = Analysis.createSession();

const stored = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};
const store = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
};

const settings = { box: true, skeleton: true, mirror: true, reminder: true, sound: false,
    ...stored("settings", {}) };
let baseline = stored("baseline", null);
let smooth = Analysis.createSmoother();
let shouldRemind = Analysis.createReminder();

let stream = null;
let paused = false;
let facingMode = "user";
let deviceId = null;
let lastRaw = null; // smoothed result before calibration
let lastShown = null;
let audio = null;
// Incremented whenever the running loop must be abandoned.
let generation = 0;

function cameraError(error) {
    const messages = {
        NotAllowedError: "اجازه‌ی دوربین داده نشد. آن را در تنظیمات مرورگر فعال کنید.",
        NotFoundError: "دوربینی روی این دستگاه پیدا نشد.",
        NotReadableError: "برنامه‌ی دیگری در حال استفاده از دوربین است.",
    };
    return messages[error.name] || "دسترسی به دوربین ممکن نشد.";
}

function toast(text) {
    $("toast").textContent = text;
    $("toast").classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => $("toast").classList.remove("show"), 5000);
}

function beep() {
    if (!settings.sound || !audio) return;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    volume.gain.value = 0.08;
    tone.frequency.value = 660;
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + 0.25);
}

function updateControls() {
    const running = Boolean(stream);
    $("startCamera").textContent = running ? "خاموش کردن" : "روشن کردن دوربین";
    for (const id of ["switchCamera", "pause", "snapshot", "calibrate"]) {
        $(id).disabled = !running;
    }
    $("pause").textContent = paused ? "ادامه" : "توقف تصویر";
    $("resetBaseline").hidden = !baseline;
    stage.classList.toggle("live", running);
    stage.classList.toggle("mirrored", running && settings.mirror && facingMode === "user");
}

function stop(message = "دوربین خاموش شد.") {
    generation += 1;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    paused = false;
    video.srcObject = null;
    overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
    $("latency").textContent = "";
    $("badge").hidden = true;
    updateControls();
    setStatus(message);
}

async function listCameras() {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = devices.filter((d) => d.kind === "videoinput");
    $("device").replaceChildren(...cameras.map((camera, index) =>
        new Option(camera.label || `دوربین ${number(index + 1)}`, camera.deviceId)));
    const active = stream?.getVideoTracks()[0].getSettings().deviceId;
    if (active) $("device").value = active;
    $("deviceRow").hidden = cameras.length < 2;
}

async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("دوربین به HTTPS (یا localhost) و مرورگر به‌روز نیاز دارد.");
        return;
    }
    stop("در حال روشن کردن دوربین...");
    const current = generation;
    $("startCamera").disabled = true;
    try {
        const media = await navigator.mediaDevices.getUserMedia({
            video: {
                ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode }),
                width: { ideal: 640 },
                height: { ideal: 480 },
            },
            audio: false,
        });
        if (current !== generation) {
            media.getTracks().forEach((track) => track.stop());
            return;
        }
        stream = media;
        video.srcObject = media;
        await video.play();
        facingMode = media.getVideoTracks()[0].getSettings().facingMode || facingMode;
        await listCameras();
    } catch (error) {
        console.error("Camera access failed:", error);
        if (current === generation) stop(cameraError(error));
        return;
    } finally {
        $("startCamera").disabled = false;
    }
    if (current !== generation) return;
    session.clear();
    smooth = Analysis.createSmoother();
    shouldRemind = Analysis.createReminder();
    updateControls();
    renderSession();
    setStatus("در حال تحلیل...");
    loop(current);
}

function grabFrame() {
    if (!video.videoWidth) return Promise.resolve(null);
    const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    grabber.width = Math.round(video.videoWidth * scale);
    grabber.height = Math.round(video.videoHeight * scale);
    grabber.getContext("2d").drawImage(video, 0, 0, grabber.width, grabber.height);
    return new Promise((resolve) => grabber.toBlob(resolve, "image/jpeg", 0.8));
}

// One request at a time: the next frame is sent only after the previous reply.
async function loop(current) {
    while (current === generation) {
        const started = performance.now();
        let wait = MIN_INTERVAL_MS;
        if (!paused) {
            try {
                const blob = await grabFrame();
                if (blob) {
                    const data = await analyze(blob);
                    if (current !== generation) return;
                    if (!paused) {
                        $("latency").textContent = `پاسخ ${number(performance.now() - started)} میلی‌ثانیه`;
                        render(data);
                    }
                }
            } catch (error) {
                if (current !== generation) return;
                console.error(error);
                setStatus(`${error.message} دوباره تلاش می‌شود...`);
                wait = RETRY_MS;
            }
        }
        const elapsed = performance.now() - started;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait - elapsed)));
    }
}

function drawOverlay() {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
    if (lastShown) drawShapes(overlay.getContext("2d"), lastShown, settings);
}

function render(data) {
    lastRaw = smooth(data);
    lastShown = Analysis.calibrate(lastRaw, baseline);
    showResults(lastShown);
    $("badge").hidden = !lastShown.face;
    if (lastShown.face) $("badge").textContent = EMOTIONS[lastShown.face.emotion.label];
    setStatus(data.face || data.pose ? "در حال تحلیل..." : "فردی شناسایی نشد.");
    drawOverlay();

    const now = Date.now();
    session.add(lastShown, now);
    renderSession();
    if (settings.reminder && shouldRemind(Analysis.postureIsGood(lastShown), now)) {
        toast("چند لحظه است که صاف ننشسته‌اید. سر و شانه‌ها را تنظیم کنید.");
        beep();
    }
}

// Time runs from right to left, matching the reading direction.
function drawTape() {
    const canvas = $("tape");
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * ratio;
    canvas.height = canvas.clientHeight * ratio;
    const context = canvas.getContext("2d");
    const samples = session.samples;
    if (!samples.length) return;
    const first = samples[0].time;
    const span = Math.max(TAPE_WINDOW_MS, samples.at(-1).time - first);
    const colors = Object.fromEntries(
        Object.keys(EMOTIONS).map((key) => [key, cssColor(`--${key}`)]),
    );
    samples.forEach((sample, index) => {
        if (!sample.emotion) return;
        const next = samples[index + 1]?.time ?? sample.time + MIN_INTERVAL_MS;
        const length = Math.min(next - sample.time, 1500);
        const width = Math.max(1, (length / span) * canvas.width + 1);
        const right = canvas.width - ((sample.time - first) / span) * canvas.width;
        const height = canvas.height * (0.35 + 0.65 * sample.confidence);
        context.fillStyle = colors[sample.emotion];
        context.fillRect(right - width, canvas.height - height, width, height);
    });
}

function renderSession() {
    const summary = session.summary();
    const seconds = Math.round(summary.duration / 1000);
    $("sumTime").textContent =
        `${number(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")
            .replace(/\d/g, (d) => number(Number(d)))}`;
    $("sumEmotion").textContent = summary.topEmotion ? EMOTIONS[summary.topEmotion] : "-";
    $("sumSmile").textContent = summary.smiling === null ? "-" : percent(summary.smiling);
    $("sumPosture").textContent = summary.goodPosture === null ? "-" : percent(summary.goodPosture);
    $("exportCsv").disabled = !session.samples.length;
    drawTape();
}

function snapshot() {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (stage.classList.contains("mirrored")) {
        context.translate(canvas.width, 0);
        context.scale(-1, 1);
    }
    context.drawImage(video, 0, 0);
    context.drawImage(overlay, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => blob && download("snapshot.png", blob), "image/png");
}

$("startCamera").addEventListener("click", () => {
    if (window.AudioContext) audio ??= new AudioContext();
    if (stream) stop();
    else start();
});
$("switchCamera").addEventListener("click", () => {
    facingMode = facingMode === "user" ? "environment" : "user";
    deviceId = null;
    start();
});
$("device").addEventListener("change", (event) => {
    deviceId = event.target.value;
    start();
});
$("pause").addEventListener("click", () => {
    paused = !paused;
    if (paused) video.pause();
    else video.play();
    setStatus(paused ? "تصویر متوقف است." : "در حال تحلیل...");
    updateControls();
});
$("snapshot").addEventListener("click", snapshot);
$("calibrate").addEventListener("click", () => {
    if (!lastRaw?.face) {
        toast("برای تنظیم، صورتتان باید دیده شود.");
        return;
    }
    const { yaw, pitch, roll } = lastRaw.face.head;
    baseline = { yaw, pitch, roll };
    for (const key of ["shoulder_tilt", "torso_lean"]) {
        const value = lastRaw.pose?.[key];
        if (value !== null && value !== undefined) baseline[key] = value;
    }
    store("baseline", baseline);
    updateControls();
    toast("این وضعیت به‌عنوان حالت صاف ثبت شد.");
});
$("resetBaseline").addEventListener("click", () => {
    baseline = null;
    store("baseline", null);
    updateControls();
    toast("تنظیم حالت صاف پاک شد.");
});
for (const input of document.querySelectorAll("[data-setting]")) {
    input.checked = settings[input.dataset.setting];
    input.addEventListener("change", () => {
        settings[input.dataset.setting] = input.checked;
        store("settings", settings);
        updateControls();
        if (stream) drawOverlay();
    });
}
$("exportCsv").addEventListener("click", () => {
    download("session.csv", new Blob([session.csv()], { type: "text/csv" }));
});
window.addEventListener("resize", drawTape);
document.addEventListener("themechange", drawTape);
document.addEventListener("visibilitychange", () => {
    if (document.hidden && stream) stop("با ترک صفحه، دوربین خاموش شد.");
});

updateControls();
showResults({ face: null, pose: null });
$("emotion").textContent = "-";
$("head").textContent = "-";
$("pose").textContent = "-";
renderSession();
