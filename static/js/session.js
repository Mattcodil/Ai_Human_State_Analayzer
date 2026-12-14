"use strict";

// Pure logic (no DOM), so it can be tested with: node --test tests/js
(function (global) {
    const LIMITS = { yaw: 15, pitch: 18, roll: 12, shoulder_tilt: 10, torso_lean: 10 };
    const SMOOTHING = 0.45; // weight of the newest frame
    const REMIND_AFTER_MS = 15000;
    const REMIND_AGAIN_MS = 60000;
    const MAX_SAMPLES = 20000;

    const blend = (previous, next) =>
        previous === undefined || previous === null || next === null
            ? next
            : previous + SMOOTHING * (next - previous);

    // Averages consecutive frames so that values do not flicker.
    function createSmoother() {
        let scores = null;
        let angles = {};
        return function smooth({ face, pose }) {
            const out = { face: null, pose: null };
            if (face) {
                const next = face.emotion.scores;
                scores = Object.fromEntries(
                    Object.keys(next).map((k) => [k, blend(scores?.[k], next[k])]),
                );
                const [label, confidence] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0];
                const head = {};
                for (const key of ["yaw", "pitch", "roll"]) {
                    angles[key] = head[key] = blend(angles[key], face.head[key]);
                }
                out.face = { ...face, head, emotion: { label, confidence, scores } };
            } else {
                scores = null;
                delete angles.yaw;
                delete angles.pitch;
                delete angles.roll;
            }
            if (pose) {
                out.pose = { ...pose };
                for (const key of ["shoulder_tilt", "torso_lean"]) {
                    angles[key] = out.pose[key] = blend(angles[key], pose[key]);
                }
            } else {
                delete angles.shoulder_tilt;
                delete angles.torso_lean;
            }
            return out;
        };
    }

    // Subtracts the user's own "sitting straight" position.
    function calibrate(result, baseline) {
        const shift = (source, keys) => {
            const copy = { ...source };
            for (const key of keys) {
                if (copy[key] !== null && baseline?.[key] !== undefined) copy[key] -= baseline[key];
            }
            return copy;
        };
        return {
            face: result.face && {
                ...result.face,
                head: shift(result.face.head, ["yaw", "pitch", "roll"]),
            },
            pose: result.pose && shift(result.pose, ["shoulder_tilt", "torso_lean"]),
        };
    }

    function headWords({ yaw, pitch, roll }) {
        const words = [];
        if (Math.abs(yaw) > LIMITS.yaw) words.push(yaw > 0 ? "چرخیده به چپ" : "چرخیده به راست");
        if (Math.abs(pitch) > LIMITS.pitch) words.push(pitch > 0 ? "نگاه به پایین" : "نگاه به بالا");
        if (Math.abs(roll) > LIMITS.roll) words.push(roll > 0 ? "کج به راست" : "کج به چپ");
        return words;
    }

    function bodyWords(pose) {
        const words = [];
        const { shoulder_tilt: tilt, torso_lean: lean } = pose;
        if (tilt !== null && Math.abs(tilt) > LIMITS.shoulder_tilt) {
            words.push(tilt > 0 ? "شانه‌ی راست پایین‌تر" : "شانه‌ی چپ پایین‌تر");
        }
        if (lean !== null && Math.abs(lean) > LIMITS.torso_lean) {
            words.push(lean > 0 ? "متمایل به چپ" : "متمایل به راست");
        }
        return words;
    }

    // true / false, or null when there is nothing to judge. Turning the head
    // sideways is not bad posture, so yaw is ignored.
    function postureIsGood({ face, pose }) {
        const bodyKnown = pose && pose.shoulder_tilt !== null;
        if (!face && !bodyKnown) return null;
        if (bodyKnown && bodyWords(pose).length) return false;
        if (face) {
            const { pitch, roll } = face.head;
            if (pitch > LIMITS.pitch || Math.abs(roll) > LIMITS.roll) return false;
        }
        return true;
    }

    function createReminder() {
        let badSince = null;
        let lastReminder = -Infinity;
        return function shouldRemind(good, now) {
            if (good !== false) {
                badSince = null;
                return false;
            }
            badSince ??= now;
            if (now - badSince < REMIND_AFTER_MS || now - lastReminder < REMIND_AGAIN_MS) {
                return false;
            }
            lastReminder = now;
            return true;
        };
    }

    function createSession() {
        let samples = [];
        return {
            add(result, time) {
                samples.push({
                    time,
                    emotion: result.face?.emotion.label ?? null,
                    confidence: result.face?.emotion.confidence ?? null,
                    smiling: result.face ? result.face.expression.smiling : null,
                    head: result.face?.head ?? null,
                    good: postureIsGood(result),
                });
                if (samples.length > MAX_SAMPLES) samples = samples.slice(-MAX_SAMPLES);
            },
            clear() { samples = []; },
            get samples() { return samples; },
            summary() {
                const faces = samples.filter((s) => s.emotion);
                const judged = samples.filter((s) => s.good !== null);
                const counts = {};
                for (const s of faces) counts[s.emotion] = (counts[s.emotion] || 0) + 1;
                const share = (part, whole) => (whole ? part / whole : null);
                return {
                    duration: samples.length ? samples.at(-1).time - samples[0].time : 0,
                    topEmotion: Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
                    smiling: share(faces.filter((s) => s.smiling).length, faces.length),
                    goodPosture: share(judged.filter((s) => s.good).length, judged.length),
                };
            },
            csv() {
                const rows = samples.map((s) => [
                    ((s.time - samples[0].time) / 1000).toFixed(1),
                    s.emotion ?? "",
                    s.confidence?.toFixed(3) ?? "",
                    s.smiling ?? "",
                    s.head?.yaw.toFixed(1) ?? "",
                    s.head?.pitch.toFixed(1) ?? "",
                    s.head?.roll.toFixed(1) ?? "",
                    s.good ?? "",
                ].join(","));
                return ["seconds,emotion,confidence,smiling,yaw,pitch,roll,good_posture", ...rows]
                    .join("\n");
            },
        };
    }

    const api = {
        createSmoother, calibrate, headWords, bodyWords, postureIsGood,
        createReminder, createSession,
    };
    if (typeof module !== "undefined") module.exports = api;
    else global.Analysis = api;
})(this);
