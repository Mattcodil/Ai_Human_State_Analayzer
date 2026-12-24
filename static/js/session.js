"use strict";

// Pure logic (no DOM), so it can be tested with: node --test tests/js
(function (global) {
    const LIMITS = { yaw: 15, pitch: 18, roll: 12, shoulder_tilt: 10, torso_lean: 10 };
    const SMOOTHING = 0.45; // weight of the newest frame
    const FACE_GRACE_MS = 1000; // a lost face keeps its history this long
    // A new emotion must lead for this long, and by this much, to replace the
    // one on screen. Quick flickers between two close labels never show.
    const HOLD_MS = 700;
    const MARGIN = 0.1;
    const MAX_MISSED_MS = 1500; // a person out of view keeps their number this long
    const MATCH_RANGE = 1.5; // in head sizes
    const MIN_SIZE = 0.08;
    // Quality hints show when most of the latest frames agree, not on one bad frame.
    const QUALITY_FRAMES = 6;
    const QUALITY_AGREE = 4;
    // Alertness is judged over a sliding window, once enough of it has been seen.
    const ALERT = {
        WINDOW_MS: 120000, MIN_MS: 15000, MAX_GAP_MS: 1000,
        LONG_CLOSURE_MS: 800, YAWN_MS: 1500, AWAY_ANGLE: 25,
        WATCH: { perclos: 0.15, closures: 1, yawns: 1 },
        TIRED: { perclos: 0.3, closures: 2, yawns: 2 },
        AWAY_SOME: 0.25, AWAY_MOST: 0.5,
    };
    const REMIND_AFTER_MS = 15000;
    const REMIND_AGAIN_MS = 60000;
    const MAX_SAMPLES = 20000;

    const blend = (previous, next) =>
        previous === undefined || previous === null || next === null
            ? next
            : previous + SMOOTHING * (next - previous);

    const leaderOf = (scores) => Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];

    function createStabilizer() {
        let current = null;
        let challenger = null;
        let since = 0;
        const stabilizer = function stabilize(scores, now) {
            const leader = leaderOf(scores);
            if (current === null || !(current in scores)) {
                current = leader;
                challenger = null;
            } else if (leader === current) {
                challenger = null;
            } else {
                if (challenger !== leader) {
                    challenger = leader;
                    since = now;
                }
                if (now - since >= HOLD_MS && scores[leader] - scores[current] >= MARGIN) {
                    current = leader;
                    challenger = null;
                }
            }
            return { label: current, confidence: scores[current] };
        };
        stabilizer.reset = () => {
            current = null;
            challenger = null;
        };
        return stabilizer;
    }

    // Smooths one person's readings over consecutive frames.
    function createSmoother() {
        let scores = null;
        let faceSeen = -Infinity;
        let poseSeen = -Infinity;
        const angles = {};
        const stabilize = createStabilizer();
        let heldPose = null;

        // With ``holdPose`` a missing pose is not a lost body: the page skipped
        // it on purpose, so the last one stays until it is too old.
        return function smooth({ face, pose }, now = 0, holdPose = false) {
            const out = { face: null, pose: null };
            // After a long gap (even with no frames in between) start afresh.
            if (face && now - faceSeen > FACE_GRACE_MS) {
                scores = null;
                stabilize.reset();
                for (const key of ["yaw", "pitch", "roll"]) delete angles[key];
            }
            if (pose && now - poseSeen > FACE_GRACE_MS) {
                delete angles.shoulder_tilt;
                delete angles.torso_lean;
            }
            if (face) {
                faceSeen = now;
                const next = face.emotion.scores;
                scores = Object.fromEntries(
                    Object.keys(next).map((k) => [k, blend(scores?.[k], next[k])]),
                );
                const head = {};
                for (const key of ["yaw", "pitch", "roll"]) {
                    angles[key] = head[key] = blend(angles[key], face.head[key]);
                }
                out.face = { ...face, head, emotion: { ...stabilize(scores, now), scores } };
            } else if (now - faceSeen > FACE_GRACE_MS) {
                scores = null;
                stabilize.reset();
                for (const key of ["yaw", "pitch", "roll"]) delete angles[key];
            }
            if (pose) {
                poseSeen = now;
                out.pose = { ...pose };
                for (const key of ["shoulder_tilt", "torso_lean"]) {
                    angles[key] = out.pose[key] = blend(angles[key], pose[key]);
                }
                heldPose = out.pose;
            } else if (holdPose && heldPose && now - poseSeen <= MAX_MISSED_MS) {
                out.pose = { ...heldPose };
            } else if (now - poseSeen > FACE_GRACE_MS) {
                delete angles.shoulder_tilt;
                delete angles.torso_lean;
            }
            return out;
        };
    }

    // Where a person is in the frame (0..1), how big their head or shoulders are.
    function anchorOf({ face, pose }) {
        if (face) {
            const [x0, y0, x1, y1] = face.box;
            return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, size: Math.max(x1 - x0, y1 - y0) };
        }
        const marks = pose?.landmarks;
        if (!marks) return null;
        const [nose, left, right] = [marks[0], marks[11], marks[12]];
        const shoulders = left && right
            ? { x: (left[0] + right[0]) / 2, y: (left[1] + right[1]) / 2,
                size: Math.abs(left[0] - right[0]) / 2 }
            : null;
        const point = nose ? { x: nose[0], y: nose[1] } : shoulders;
        return point && { x: point.x, y: point.y, size: shoulders?.size ?? 0.1 };
    }

    // Gives every person a number that stays the same from frame to frame.
    // ``holdPose`` says the frame was analysed without bodies: people keep
    // their last body, and people known only by their body stay in the list.
    function createTracker() {
        let tracks = [];
        let nextId = 1;

        return function update(people, now, { holdPose = false } = {}) {
            tracks = tracks.filter((track) => now - track.seen <= MAX_MISSED_MS);
            const anchors = people.map(anchorOf);
            const pairs = [];
            tracks.forEach((track, t) => {
                anchors.forEach((anchor, p) => {
                    if (!anchor) return;
                    const size = Math.max(track.anchor.size, anchor.size, MIN_SIZE);
                    const distance = Math.hypot(track.anchor.x - anchor.x, track.anchor.y - anchor.y);
                    if (distance <= MATCH_RANGE * size) pairs.push([distance / size, t, p]);
                });
            });
            pairs.sort((a, b) => a[0] - b[0]);

            const trackFor = new Map();
            const taken = new Set();
            for (const [, t, p] of pairs) {
                if (!trackFor.has(p) && !taken.has(t)) {
                    trackFor.set(p, tracks[t]);
                    taken.add(t);
                }
            }
            const found = [];
            const updated = new Set();
            people.forEach((person, p) => {
                if (!anchors[p]) return;
                let track = trackFor.get(p);
                if (!track) {
                    track = { id: nextId++, smooth: createSmoother() };
                    tracks.push(track);
                }
                track.anchor = anchors[p];
                track.seen = now;
                track.last = track.smooth(person, now, holdPose);
                updated.add(track);
                found.push({ x: track.anchor.x, person: { id: track.id, ...track.last } });
            });
            if (holdPose) {
                for (const track of tracks) {
                    if (!updated.has(track) && track.last && !track.last.face && track.last.pose) {
                        found.push({
                            x: track.anchor.x,
                            person: { id: track.id, face: null, pose: { ...track.last.pose } },
                        });
                    }
                }
            }
            // Left to right, so the order is the same with or without bodies.
            return found.sort((a, b) => a.x - b.x).map(({ person }) => person);
        };
    }

    // The person with the largest face; with no faces at all, the first one.
    function primary(people) {
        const area = ({ face }) => (face ? (face.box[2] - face.box[0]) * (face.box[3] - face.box[1]) : 0);
        return people.reduce((best, person) => (area(person) > area(best) ? person : best),
            people[0]) ?? null;
    }

    function selected(people, id) {
        return people.find((person) => person.id === id) ?? primary(people);
    }

    // Box (0..1) around everything known about a person: face and body.
    function boundsOf({ face, pose }) {
        const points = (pose?.landmarks ?? []).filter(Boolean);
        if (face) points.push([face.box[0], face.box[1]], [face.box[2], face.box[3]]);
        if (!points.length) return null;
        const xs = points.map((p) => p[0]);
        const ys = points.map((p) => p[1]);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }

    // Who is at this point? A face wins over a body, so that people standing
    // close together can still be told apart.
    function personAt(people, x, y) {
        const inside = ([x0, y0, x1, y1], margin) => {
            const mx = (x1 - x0) * margin;
            const my = (y1 - y0) * margin;
            return x >= x0 - mx && x <= x1 + mx && y >= y0 - my && y <= y1 + my;
        };
        const area = ([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0);
        const smallest = (list) => list.sort((a, b) => area(a.box) - area(b.box))[0]?.person ?? null;

        const faces = people.filter((p) => p.face && inside(p.face.box, 0.2))
            .map((person) => ({ person, box: person.face.box }));
        if (faces.length) return smallest(faces);
        const bodies = people.map((person) => ({ person, box: boundsOf(person) }))
            .filter(({ box }) => box && inside(box, 0));
        return smallest(bodies);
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
            ...result,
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

    function createReminder(afterMs = REMIND_AFTER_MS, againMs = REMIND_AGAIN_MS) {
        let badSince = null;
        let lastReminder = -Infinity;
        return function shouldRemind(good, now) {
            if (good !== false) {
                badSince = null;
                return false;
            }
            badSince ??= now;
            if (now - badSince < afterMs || now - lastReminder < againMs) {
                return false;
            }
            lastReminder = now;
            return true;
        };
    }

    // Turns the issues the server reports for each frame into the ones worth
    // showing: those present in most of the latest frames.
    function createQualityWatch() {
        let recent = [];
        const watch = function update(issues) {
            recent = [...recent, issues].slice(-QUALITY_FRAMES);
            const counts = {};
            for (const list of recent) for (const issue of list) counts[issue] = (counts[issue] ?? 0) + 1;
            return Object.keys(counts).filter((issue) => counts[issue] >= QUALITY_AGREE);
        };
        watch.reset = () => { recent = []; };
        return watch;
    }

    // Rough signs of tiredness and of attention, from what one person's face
    // did over the last two minutes. They are hints, not a measurement.
    // ``add`` takes the person's face (or null when only the body is visible).
    function createAlertness() {
        let samples = [];
        let events = [];
        let last = null;
        let closedRun = 0;
        let mouthRun = 0;
        let closureCounted = false;
        let yawnCounted = false;

        function prune(now) {
            samples = samples.filter((s) => now - s.time <= ALERT.WINDOW_MS);
            events = events.filter((e) => now - e.time <= ALERT.WINDOW_MS);
        }

        function add(face, now) {
            const gap = last === null ? Infinity : now - last;
            last = now;
            // After a pause (no frames, paused video) nothing is carried over.
            const dt = gap <= ALERT.MAX_GAP_MS ? gap : 0;
            if (gap > ALERT.MAX_GAP_MS) {
                closedRun = mouthRun = 0;
                closureCounted = yawnCounted = false;
            }
            const closed = Boolean(face?.expression.eyes_closed);
            // A wide-open mouth with raised brows is surprise, not a yawn.
            const mouth = Boolean(face?.expression.mouth_open && !face.expression.brows_raised);
            const away = !face
                || Math.abs(face.head.yaw) > ALERT.AWAY_ANGLE
                || Math.abs(face.head.pitch) > ALERT.AWAY_ANGLE;

            closedRun = closed ? closedRun + dt : 0;
            if (!closed) closureCounted = false;
            if (closedRun >= ALERT.LONG_CLOSURE_MS && !closureCounted) {
                closureCounted = true;
                events.push({ time: now, kind: "closure" });
            }
            mouthRun = mouth ? mouthRun + dt : 0;
            if (!mouth) yawnCounted = false;
            if (mouthRun >= ALERT.YAWN_MS && !yawnCounted) {
                yawnCounted = true;
                events.push({ time: now, kind: "yawn" });
            }
            samples.push({ time: now, dt, closed, away });
            prune(now);
        }

        function status(now) {
            prune(now);
            const seen = samples.reduce((sum, s) => sum + s.dt, 0);
            const share = (key) => samples.reduce((sum, s) => sum + (s[key] ? s.dt : 0), 0) / seen;
            const count = (kind) => events.filter((e) => e.kind === kind).length;
            if (seen < ALERT.MIN_MS) {
                return { ready: false, seconds: seen / 1000, fatigue: null, attention: null };
            }
            const perclos = share("closed");
            const away = share("away");
            const closures = count("closure");
            const yawns = count("yawn");
            const reached = (limit) => perclos >= limit.perclos
                || closures >= limit.closures || yawns >= limit.yawns;
            return {
                ready: true,
                seconds: seen / 1000,
                perclos, away, closures, yawns,
                fatigue: reached(ALERT.TIRED) ? "tired" : reached(ALERT.WATCH) ? "watch" : "ok",
                attention: away >= ALERT.AWAY_MOST ? "low" : away >= ALERT.AWAY_SOME ? "medium" : "good",
            };
        }

        return { add, status, reset() { samples = []; events = []; last = null; closedRun = mouthRun = 0; closureCounted = yawnCounted = false; } };
    }

    function createSession() {
        let samples = [];
        return {
            add(result, time, people = 1) {
                samples.push({
                    time,
                    people,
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
                    s.people,
                    s.emotion ?? "",
                    s.confidence?.toFixed(3) ?? "",
                    s.smiling ?? "",
                    s.head?.yaw.toFixed(1) ?? "",
                    s.head?.pitch.toFixed(1) ?? "",
                    s.head?.roll.toFixed(1) ?? "",
                    s.good ?? "",
                ].join(","));
                return ["seconds,people,emotion,confidence,smiling,yaw,pitch,roll,good_posture", ...rows]
                    .join("\n");
            },
        };
    }

    const api = {
        createStabilizer, createSmoother, createTracker, primary, selected, boundsOf, personAt,
        calibrate,
        headWords, bodyWords, postureIsGood, createReminder, createSession,
        createQualityWatch, createAlertness,
    };
    if (typeof module !== "undefined") module.exports = api;
    else global.Analysis = api;
})(this);
