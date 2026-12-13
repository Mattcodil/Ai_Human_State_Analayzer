"use strict";

const MAX_FRAME_WIDTH = 640;
const MIN_INTERVAL_MS = 200;
const RETRY_MS = 2000;

const video = $("camera");
const overlay = $("overlay");
const startButton = $("startCamera");
const switchButton = $("switchCamera");
const grabber = document.createElement("canvas");

let stream = null;
let facingMode = "user";
// Incremented on every start/stop so that stale loops and responses are ignored.
let session = 0;

function cameraError(error) {
    const messages = {
        NotAllowedError: "اجازه‌ی دوربین داده نشد. آن را در تنظیمات مرورگر فعال کنید.",
        NotFoundError: "دوربینی روی این دستگاه پیدا نشد.",
        NotReadableError: "برنامه‌ی دیگری در حال استفاده از دوربین است.",
    };
    return messages[error.name] || "دسترسی به دوربین ممکن نشد.";
}

function stop(message = "دوربین خاموش شد.") {
    session += 1;
    if (stream) {
        stream.getTracks().forEach((track) => track.stop());
    }
    stream = null;
    video.srcObject = null;
    overlay.getContext("2d").clearRect(0, 0, overlay.width, overlay.height);
    $("results").hidden = true;
    startButton.textContent = "روشن کردن دوربین";
    startButton.disabled = false;
    switchButton.disabled = true;
    setStatus(message);
}

async function start() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setStatus("دوربین به HTTPS (یا localhost) و مرورگر به‌روز نیاز دارد.");
        return;
    }
    stop("در حال روشن کردن دوربین...");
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
    startButton.textContent = "خاموش کردن دوربین";
    startButton.disabled = false;
    switchButton.disabled = false;
    setStatus("در حال تحلیل...");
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
            setStatus(`${error.message} دوباره تلاش می‌شود...`);
            wait = RETRY_MS;
        }
        const elapsed = performance.now() - started;
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, wait - elapsed)));
    }
}

function render(data) {
    showResults(data);
    setStatus(data.face || data.pose ? "در حال تحلیل..." : "فردی شناسایی نشد.");
    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;
    drawShapes(overlay.getContext("2d"), data);
}

startButton.addEventListener("click", () => (stream ? stop() : start()));
switchButton.addEventListener("click", () => {
    facingMode = facingMode === "user" ? "environment" : "user";
    start();
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden && stream) {
        stop("با ترک صفحه، دوربین خاموش شد.");
    }
});
