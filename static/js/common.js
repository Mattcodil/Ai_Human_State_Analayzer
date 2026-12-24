"use strict";

// Shared by the camera and photo pages: API access, readouts and drawing.
const REQUEST_TIMEOUT_MS = 15000;
const SKELETON = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28],
];
const EMOTIONS = {
    happiness: "شادی", neutral: "خنثی", surprise: "تعجب", sadness: "غم",
    anger: "خشم", disgust: "انزجار", fear: "ترس", contempt: "تحقیر",
};
const EXPRESSIONS = {
    smiling: "لبخند", eyes_closed: "چشم‌بسته",
    mouth_open: "دهان باز", brows_raised: "ابرو بالا",
};
const ERRORS = {
    400: "این تصویر قابل خواندن نیست.",
    413: "حجم تصویر بیش از حد مجاز است.",
    415: "فقط JPEG و PNG پشتیبانی می‌شود.",
    503: "سرور در دسترس نیست.",
};
// What to do about each picture problem the server can report.
const QUALITY_HINTS = {
    dark: "تصویر تاریک است. نور بیشتری روی صورت بیندازید.",
    bright: "صورت بیش‌ازحد روشن است. از نور مستقیم یا پنجره‌ی پشت سر دور شوید.",
    blurry: "تصویر تار است. دوربین را ثابت نگه دارید و لنز را پاک کنید.",
    small_face: "صورت کوچک است. کمی به دوربین نزدیک‌تر شوید.",
};
const ERROR_CODES = {
    busy: "سرور مشغول است.",
    no_models: "فایل‌های مدل روی سرور نصب نشده‌اند (راهنما را ببینید).",
};

const $ = (id) => document.getElementById(id);
const number = (value) => value.toLocaleString("fa-IR", { maximumFractionDigits: 0 });
const percent = (value) => `${number(value * 100)}٪`;
// Isolate as left-to-right so the minus sign stays in front of the number.
const degrees = (value) => `⁦${number(Math.round(value) || 0)}°⁩`;
const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

function setStatus(text) {
    $("status").textContent = text;
}

function download(filename, blob) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// ``pose: false`` asks the server to skip the body, which makes the frame cheaper.
async function analyze(blob, { pose = true } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const response = await fetch($("status").dataset.api + (pose ? "" : "?pose=0"), {
            method: "POST",
            headers: { "Content-Type": "image/jpeg" },
            body: blob,
            signal: controller.signal,
        });
        if (!response.ok) {
            const { code } = await response.json().catch(() => ({}));
            throw new Error(
                ERROR_CODES[code] || ERRORS[response.status] || `خطای سرور (${response.status})`,
            );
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

// Tells people how to improve the picture; nothing is shown when it is fine.
function renderQuality(issues) {
    const hints = issues.map((issue) => QUALITY_HINTS[issue]).filter(Boolean);
    $("quality").hidden = !hints.length;
    $("quality").textContent = hints.join(" ");
}

function emotionRows() {
    const list = $("emotionBars");
    if (!list.children.length) {
        for (const [key, label] of Object.entries(EMOTIONS)) {
            const row = document.createElement("li");
            row.dataset.emotion = key;
            row.innerHTML = '<span class="name"></span><span class="track"><i></i></span><b></b>';
            row.querySelector(".name").textContent = label;
            list.append(row);
        }
    }
    return list.children;
}

// A dot that follows where the head is pointing; the face line shows the tilt.
function drawCompass(head) {
    const marker = $("compassHead");
    const clamp = (v) => Math.max(-45, Math.min(45, v));
    // Mirror view: turning to your left moves the dot left.
    marker.setAttribute("transform", head
        ? `translate(${-clamp(head.yaw)} ${clamp(head.pitch)}) rotate(${-head.roll})`
        : "translate(0 0)");
    marker.classList.toggle("off", !head);
}

function showResults({ face, pose }) {
    $("emotion").textContent = face ? EMOTIONS[face.emotion.label] : "چهره‌ای دیده نشد";
    $("confidence").textContent = face ? `اطمینان ${percent(face.emotion.confidence)}` : "";
    $("emotion").closest(".panel").dataset.emotion = face ? face.emotion.label : "";
    for (const row of emotionRows()) {
        const score = face ? face.emotion.scores[row.dataset.emotion] : 0;
        row.querySelector("i").style.width = `${score * 100}%`;
        row.querySelector("b").textContent = percent(score);
    }

    for (const chip of $("expression").children) {
        chip.classList.toggle("on", Boolean(face?.expression[chip.dataset.key]));
    }

    const headWords = face ? Analysis.headWords(face.head) : [];
    $("head").textContent = face ? headWords.join("، ") || "رو به جلو" : "چهره‌ای دیده نشد";
    $("headAngles").textContent = face
        ? `چرخش ${degrees(face.head.yaw)}، بالا و پایین ${degrees(face.head.pitch)}، کجی ${degrees(face.head.roll)}`
        : "";
    drawCompass(face?.head);

    const words = [];
    const angles = [];
    if (pose) {
        words.push(...Analysis.bodyWords(pose));
        if (pose.left_hand_raised) words.push("دست چپ بالا");
        if (pose.right_hand_raised) words.push("دست راست بالا");
        if (pose.shoulder_tilt !== null) angles.push(`شانه‌ها ${degrees(pose.shoulder_tilt)}`);
        if (pose.torso_lean !== null) angles.push(`بالاتنه ${degrees(pose.torso_lean)}`);
    }
    $("pose").textContent = !pose ? "بدنی دیده نشد"
        : pose.shoulder_tilt === null ? "شانه‌ها دیده نمی‌شوند"
            : words.join("، ") || "صاف";
    $("poseAngles").textContent = angles.join("، ");
}

const SELECTED = { box: "#ffd23f", body: "#59e3ff", alpha: 1 };
const OTHER = { box: "#ffffff", body: "#9fb4c8", alpha: 0.75 };

function drawPerson(context, person, style, show, label) {
    const { width, height } = context.canvas;
    const unit = Math.max(2, width / 260);
    context.lineWidth = unit;
    context.lineCap = "round";
    context.globalAlpha = style.alpha;
    const { face, pose } = person;

    if (face && show.box) {
        const [x0, y0, x1, y1] = face.box;
        const [left, top, w, h] = [x0 * width, y0 * height, (x1 - x0) * width, (y1 - y0) * height];
        const arm = Math.min(w, h) * 0.22;
        context.strokeStyle = style.box;
        context.beginPath();
        // Viewfinder corners.
        for (const [x, y, dx, dy] of [
            [left, top, 1, 1], [left + w, top, -1, 1],
            [left, top + h, 1, -1], [left + w, top + h, -1, -1],
        ]) {
            context.moveTo(x + dx * arm, y);
            context.lineTo(x, y);
            context.lineTo(x, y + dy * arm);
        }
        context.stroke();

        if (label) {
            // The picture may be mirrored by CSS; the number must still read correctly.
            const size = Math.max(14, width / 28);
            const [cx, cy] = [left + w / 2, Math.max(size, top - size * 0.2)];
            context.save();
            context.translate(cx, cy);
            if (show.mirrored) context.scale(-1, 1);
            context.font = `700 ${size}px Vazirmatn, Tahoma, sans-serif`;
            context.textAlign = "center";
            context.textBaseline = "bottom";
            const text = number(label);
            const pad = size * 0.3;
            context.fillStyle = style.box;
            context.fillRect(-size * 0.7, -size - pad, size * 1.4, size + pad);
            context.fillStyle = "#161e36";
            context.fillText(text, 0, -pad * 0.4);
            context.restore();
        }
    }
    if (pose && show.skeleton) {
        context.strokeStyle = style.body;
        context.fillStyle = "#fff";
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
        for (const index of new Set(SKELETON.flat())) {
            const point = pose.landmarks[index];
            if (point) {
                context.beginPath();
                context.arc(point[0] * width, point[1] * height, unit, 0, 2 * Math.PI);
                context.fill();
            }
        }
    }
    context.globalAlpha = 1;
}

// Draws everyone; the selected person is highlighted. Numbers are shown only
// when there is more than one person.
function drawPeople(context, people, selectedId, show = { box: true, skeleton: true }) {
    const ordered = [...people].sort((a, b) => (a.id === selectedId) - (b.id === selectedId));
    for (const person of ordered) {
        const style = person.id === selectedId ? SELECTED : OTHER;
        drawPerson(context, person, style, show, people.length > 1 ? person.id : null);
    }
}

// One button per person. Buttons are rebuilt only when the people change, so
// that a click is never lost to a redraw.
function renderPeople(people, selectedId, onSelect) {
    const box = $("people");
    box.hidden = people.length < 2;
    const key = people.map((p) => p.id).join(",");
    if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.replaceChildren(...people.map((person) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "secondary";
            button.dataset.id = person.id;
            button.textContent = `نفر ${number(person.id)}`;
            button.addEventListener("click", () => onSelect(person.id));
            return button;
        }));
    }
    for (const button of box.children) {
        button.setAttribute("aria-pressed", String(Number(button.dataset.id) === selectedId));
    }
}

// Normalised (0..1) position of a click inside an element, upright even when
// the element is mirrored by CSS.
function clickPosition(event, element, mirrored) {
    const rect = element.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    return [mirrored ? 1 - x : x, (event.clientY - rect.top) / rect.height];
}
