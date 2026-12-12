"use strict";

const MAX_FRAME_WIDTH = 640;
const MIN_INTERVAL_MS = 200;
const RETRY_MS = 2000;
const REQUEST_TIMEOUT_MS = 10000;
const SKELETON = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];

const $ = (id) => document.getElementById(id);
const video = $("camera");
const overlay = $("overlay");
const startButton = $("startCamera");
const switchButton = $("switchCamera");
const grabber = document.createElement("canvas");

let stream = null;
let facingMode = "user";
// Incremented on every start/stop so that stale loops and responses are ignored.
let session = 0;

function setStatus(text) {
    $("status").textContent = text;
}

function cameraError(error) {
    const messages = {
        NotAllowedError: "Camera permission was denied. Allow it in the browser settings.",
        NotFoundError: "No camera was found on this device.",
        NotReadableError: "The camera is being used by another application.",
    };
    return messages[error.name] || "Could not access camera.";
}

function stop(message = "Camera stopped.") {
    session += 1;
    if (stream) {
        stream.getTracks().forEach((track) => track.stop());
    }
    stream = null;
    video.srcObject = null;
    overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
    $("results").hidden = true;
    startButton.textContent = "Start Camera";
    startButton.disabled = false;
    switchButton.disabled = true;
    setStatus(message);
}

async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus("The camera needs HTTPS (or localhost) and a modern browser.");
        return;
    }
    stop("Starting camera...");
    const current = session;
    startButton.disabled = true;
    try {
        const media = await navigator.mediaDevices.getUserMedia({
            video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
        });
        if (current !== session) {
            media.getTracks().forEach((track) => track.stop());
            return;
        }
        stream = media;
        video.srcObject = media;
        await video.play();
    } catch (error) {
        console.error("Camera access failed:", error);
        if (current === session) {
            stop(cameraError(error));
        }
        return;
    }
    if (current !== session) {
        return;
    }
    $("stage").classList.toggle("mirrored", facingMode === "user");
    startButton.textContent = "Stop Camera";
    startButton.disabled = false;
    switchButton.disabled = false;
    setStatus("Analyzing...");
    loop(current);
}

function grabFrame() {
    if (!video.videoWidth) {
        return Promise.resolve(null);
    }
    const scale = Math.min(1, MAX_FRAME_WIDTH / video.videoWidth);
    grabber.width = Math.round(video.videoWidth * scale);
    grabber.height = Math.round(video.videoHeight * scale);
    grabber.getContext("2d").drawImage(video, 0, 0, grabber.width, grabber.height);
    return new Promise((resolve) => grabber.toBlob(resolve, "image/jpeg", 0.8));
}

async function analyze(blob) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch("api/analyze", {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: blob,
            signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || `Server error (${response.status}).`);
        }
        return data;
    } finally {
        clearTimeout(timer);
    }
}

// One request at a time: the next frame is sent only after the previous reply.
async function loop(current) {
    while (current === session) {
        const started = performance.now();
        let wait = MIN_INTERVAL_MS;
        try {
            const blob = await grabFrame();
            if (blob) {
                const data = await analyze(blob);
                if (current !== session) {
                    return;
                }
                render(data);
            }
        } catch (error) {
            if (current !== session) {
                return;
            }
            console.error(error);
            setStatus(error instanceof TypeError || error.name === "AbortError"
                ? "Cannot reach the server, retrying..."
                : error.message);
            wait = RETRY_MS;
        }
        const elapsed = performance.now() - started;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait - elapsed)));
    }
}

function render({ face, pose }) {
    $("results").hidden = false;
    setStatus(face || pose ? "Analyzing..." : "No person detected.");

    $("emotion").textContent = face
        ? `${face.emotion.label} (${Math.round(face.emotion.confidence * 100)}%)`
        : "no face";
    const top = face
        ? Object.entries(face.emotion.scores).sort((a, b) => b[1] - a[1]).slice(0, 3)
        : [];
    $("emotionScores").replaceChildren(...top.map(([name, score]) => {
        const item = document.createElement("li");
        item.textContent = `${name}: ${Math.round(score * 100)}%`;
        return item;
    }));

    const actions = face
        ? Object.entries(face.expression).filter(([, on]) => on).map(([k]) => k.replace("_", " "))
        : [];
    $("expression").textContent = face ? actions.join(", ") || "relaxed" : "no face";

    $("head").textContent = face ? face.head.direction : "no face";
    $("headAngles").textContent = face
        ? `yaw ${face.head.yaw}°, pitch ${face.head.pitch}°, roll ${face.head.roll}°`
        : "";

    $("pose").textContent = pose ? pose.summary : "no body";
    const angles = [];
    if (pose && pose.shoulder_tilt !== null) angles.push(`shoulders ${pose.shoulder_tilt}°`);
    if (pose && pose.torso_lean !== null) angles.push(`torso ${pose.torso_lean}°`);
    $("poseAngles").textContent = angles.join(", ");

    draw(face, pose);
}

function draw(face, pose) {
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
    const context = overlay.getContext("2d");
    const { width, height } = overlay;
    context.lineWidth = Math.max(2, width / 300);

    if (face) {
        const [x0, y0, x1, y1] = face.box;
        context.strokeStyle = "#34d399";
        context.strokeRect(x0 * width, y0 * height, (x1 - x0) * width, (y1 - y0) * height);
    }
    if (pose) {
        context.strokeStyle = "#60a5fa";
        context.beginPath();
        for (const [a, b] of SKELETON) {
            const from = pose.landmarks[a];
            const to = pose.landmarks[b];
            if (from && to) {
                context.moveTo(from[0] * width, from[1] * height);
                context.lineTo(to[0] * width, to[1] * height);
            }
        }
        context.stroke();
    }
}

startButton.addEventListener("click", () => (stream ? stop() : start()));
switchButton.addEventListener("click", () => {
    facingMode = facingMode === "user" ? "environment" : "user";
    start();
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden && stream) {
        stop("Camera stopped while the page was hidden.");
    }
});
