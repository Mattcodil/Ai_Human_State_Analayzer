"use strict";

// Shared by the camera and photo pages: API access, Persian labels and drawing.
const REQUEST_TIMEOUT_MS = 15000;
const SKELETON = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const EMOTIONS = {
    neutral: "خنثی", happiness: "شادی", surprise: "تعجب", sadness: "غم",
    anger: "خشم", disgust: "انزجار", fear: "ترس", contempt: "تحقیر",
};
const EXPRESSIONS = {
    smiling: "لبخند", eyes_closed: "چشم‌های بسته",
    mouth_open: "دهان باز", brows_raised: "ابروهای بالا",
};
// The API describes head and body in English phrases.
const PHRASES = {
    "facing forward": "رو به جلو",
    "turned left": "چرخیده به چپ",
    "turned right": "چرخیده به راست",
    "looking down": "نگاه به پایین",
    "looking up": "نگاه به بالا",
    "tilted left": "کج به چپ",
    "tilted right": "کج به راست",
    "shoulders not visible": "شانه‌ها دیده نمی‌شوند",
    "upright": "صاف",
    "left shoulder lower": "شانه‌ی چپ پایین‌تر",
    "right shoulder lower": "شانه‌ی راست پایین‌تر",
    "leaning left": "متمایل به چپ",
    "leaning right": "متمایل به راست",
    "left hand raised": "دست چپ بالا",
    "right hand raised": "دست راست بالا",
};
const ERRORS = {
    400: "این تصویر قابل خواندن نیست.",
    413: "حجم تصویر بیش از حد مجاز است.",
    415: "فقط JPEG و PNG پشتیبانی می‌شود.",
    503: "سرور مشغول است یا آماده نیست.",
};

const $ = (id) => document.getElementById(id);
const translate = (text) => text.split(", ").map((part) => PHRASES[part] || part).join("، ");
const number = (value) => value.toLocaleString("fa-IR", { maximumFractionDigits: 1 });
// Isolate as left-to-right so the minus sign stays in front of the number.
const degrees = (value) => `\u2066${number(value)}°\u2069`;
const percent = (value) => `${number(Math.round(value * 100))}٪`;

function setStatus(text) {
    $("status").textContent = text;
}

async function analyze(blob) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch($("status").dataset.api, {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: blob,
            signal: controller.signal,
        });
        if (!response.ok) {
            throw new Error(ERRORS[response.status] || `خطای سرور (${response.status})`);
        }
        return await response.json();
    } catch (error) {
        if (error instanceof TypeError || error.name === "AbortError") {
            throw new Error("ارتباط با سرور برقرار نشد.");
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
}

function showResults({ face, pose }) {
    $("results").hidden = false;

    $("emotion").textContent = face
        ? `${EMOTIONS[face.emotion.label]} (${percent(face.emotion.confidence)})`
        : "چهره‌ای دیده نشد";
    const top = face
        ? Object.entries(face.emotion.scores).sort((a, b) => b[1] - a[1]).slice(0, 3)
        : [];
    $("emotionScores").replaceChildren(...top.map(([name, score]) => {
        const item = document.createElement("li");
        item.textContent = `${EMOTIONS[name]}: ${percent(score)}`;
        return item;
    }));

    const actions = face
        ? Object.entries(face.expression).filter(([, on]) => on).map(([k]) => EXPRESSIONS[k])
        : [];
    $("expression").textContent = face ? actions.join("، ") || "عادی" : "چهره‌ای دیده نشد";

    $("head").textContent = face ? translate(face.head.direction) : "چهره‌ای دیده نشد";
    $("headAngles").textContent = face
        ? `چرخش ${degrees(face.head.yaw)}، بالا/پایین ${degrees(face.head.pitch)}، کجی ${degrees(face.head.roll)}`
        : "";

    $("pose").textContent = pose ? translate(pose.summary) : "بدنی دیده نشد";
    const angles = [];
    if (pose && pose.shoulder_tilt !== null) angles.push(`شانه‌ها ${degrees(pose.shoulder_tilt)}`);
    if (pose && pose.torso_lean !== null) angles.push(`بالاتنه ${degrees(pose.torso_lean)}`);
    $("poseAngles").textContent = angles.join("، ");
}

function drawShapes(context, { face, pose }) {
    const { width, height } = context.canvas;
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
