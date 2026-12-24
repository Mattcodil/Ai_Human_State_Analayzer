"use strict";

const test = require("node:test");
const assert = require("node:assert");
const A = require("../../static/js/session.js");

const SCORES = { neutral: 1, happiness: 0 };
const face = (head = {}, scores = SCORES, box = [0.4, 0.2, 0.5, 0.35]) => ({
    box,
    head: { yaw: 0, pitch: 0, roll: 0, ...head },
    emotion: { label: "neutral", confidence: 1, scores },
    expression: { smiling: false },
});
const pose = (tilt = 0, lean = 0) => ({ shoulder_tilt: tilt, torso_lean: lean });
const mix = (neutral) => ({ neutral, happiness: 1 - neutral });

test("a quick flicker between two labels never shows", () => {
    const stabilize = A.createStabilizer();
    assert.strictEqual(stabilize(mix(0.6), 0).label, "neutral");
    for (let t = 100; t < 5000; t += 100) {
        const scores = (t / 100) % 2 ? mix(0.45) : mix(0.55);
        assert.strictEqual(stabilize(scores, t).label, "neutral");
    }
});

test("a lasting change shows only after the hold time and a clear lead", () => {
    const stabilize = A.createStabilizer();
    stabilize(mix(0.9), 0);
    assert.strictEqual(stabilize(mix(0.2), 100).label, "neutral"); // 0 ms of leading
    assert.strictEqual(stabilize(mix(0.2), 600).label, "neutral"); // 500 ms
    assert.strictEqual(stabilize(mix(0.2), 800).label, "happiness"); // 700 ms
});

test("a narrow lead is not enough, however long it lasts", () => {
    const stabilize = A.createStabilizer();
    stabilize(mix(0.52), 0);
    for (let t = 100; t <= 3000; t += 100) {
        assert.strictEqual(stabilize(mix(0.46), t).label, "neutral");
    }
    assert.strictEqual(stabilize(mix(0.3), 3100).label, "happiness");
});

test("the countdown restarts when another label takes the lead", () => {
    const stabilize = A.createStabilizer();
    const three = (a, b, c) => ({ neutral: a, happiness: b, sadness: c });
    stabilize(three(0.8, 0.1, 0.1), 0);
    stabilize(three(0.1, 0.8, 0.1), 100); // happiness leads from 100
    stabilize(three(0.1, 0.1, 0.8), 600); // sadness leads from 600
    assert.strictEqual(stabilize(three(0.1, 0.1, 0.8), 1000).label, "neutral");
    assert.strictEqual(stabilize(three(0.1, 0.1, 0.8), 1300).label, "sadness");
});

test("the confidence shown belongs to the label shown", () => {
    const stabilize = A.createStabilizer();
    stabilize(mix(0.9), 0);
    assert.strictEqual(stabilize(mix(0.4), 100).confidence, 0.4);
});

test("smoothing averages frames and keeps history through a brief dropout", () => {
    const smooth = A.createSmoother();
    smooth({ face: face({ yaw: 0 }), pose: null }, 0);
    const second = smooth({ face: face({ yaw: 20 }, mix(0)), pose: null }, 100);
    assert.ok(second.face.head.yaw > 0 && second.face.head.yaw < 20);
    assert.strictEqual(second.face.emotion.label, "neutral");

    assert.strictEqual(smooth({ face: null, pose: null }, 300).face, null);
    const back = smooth({ face: face({ yaw: 20 }), pose: null }, 500);
    assert.ok(back.face.head.yaw < 20); // history kept
    smooth({ face: null, pose: null }, 600);
    assert.strictEqual(smooth({ face: face({ yaw: 20 }), pose: null }, 2000).face.head.yaw, 20);
});

test("calibration subtracts the baseline and keeps unknown values", () => {
    const out = A.calibrate(
        { face: face({ pitch: 25 }), pose: { shoulder_tilt: 5, torso_lean: null } },
        { pitch: 20, shoulder_tilt: 5, torso_lean: 3 },
    );
    assert.strictEqual(out.face.head.pitch, 5);
    assert.strictEqual(out.pose.shoulder_tilt, 0);
    assert.strictEqual(out.pose.torso_lean, null);
});

test("posture judgement", () => {
    assert.strictEqual(A.postureIsGood({ face: null, pose: null }), null);
    assert.strictEqual(A.postureIsGood({ face: face(), pose: pose() }), true);
    assert.strictEqual(A.postureIsGood({ face: face({ yaw: 60 }), pose: null }), true);
    assert.strictEqual(A.postureIsGood({ face: face({ pitch: 30 }), pose: null }), false);
    assert.strictEqual(A.postureIsGood({ face: null, pose: pose(15) }), false);
});

test("reminder waits, then does not repeat too soon", () => {
    const remind = A.createReminder();
    assert.strictEqual(remind(false, 0), false);
    assert.strictEqual(remind(false, 16000), true);
    assert.strictEqual(remind(false, 17000), false);
    assert.strictEqual(remind(true, 18000), false);
    assert.strictEqual(remind(false, 80000), false);
    assert.strictEqual(remind(false, 96000), true);
});

const at = (x) => ({ face: face({}, SCORES, [x - 0.05, 0.2, x + 0.05, 0.35]), pose: null });

test("people keep their number as they move and when the list order changes", () => {
    const track = A.createTracker();
    const first = track([at(0.25), at(0.75)], 0);
    assert.deepStrictEqual(first.map((p) => p.id), [1, 2]);

    // Both moved a little and arrive in the opposite order; each keeps their
    // number, and the result is listed left to right.
    const second = track([at(0.78), at(0.27)], 100);
    assert.deepStrictEqual(second.map((p) => p.id), [1, 2]);
    assert.ok(second[0].face.box[0] < second[1].face.box[0]);
});

test("someone who leaves briefly keeps their number, a long absence does not", () => {
    const track = A.createTracker();
    track([at(0.25), at(0.75)], 0);
    assert.deepStrictEqual(track([at(0.25)], 500).map((p) => p.id), [1]);
    assert.deepStrictEqual(track([at(0.25), at(0.75)], 1000).map((p) => p.id), [1, 2]);

    track([at(0.25)], 1100);
    track([at(0.25)], 2000);
    assert.deepStrictEqual(track([at(0.25), at(0.75)], 3000).map((p) => p.id), [1, 3]);
});

test("a new person gets a new number and nobody is merged", () => {
    const track = A.createTracker();
    track([at(0.2)], 0);
    const ids = track([at(0.2), at(0.8)], 100).map((p) => p.id);
    assert.deepStrictEqual(ids, [1, 2]);
});

test("a body without a face can be followed too", () => {
    const marks = Array(33).fill(null);
    marks[0] = [0.5, 0.3];
    const body = { face: null, pose: { landmarks: marks, shoulder_tilt: 0, torso_lean: null } };
    const track = A.createTracker();
    track([body], 0);
    assert.deepStrictEqual(track([body], 100).map((p) => p.id), [1]);
});

test("each person has their own smoothing and stable label", () => {
    const track = A.createTracker();
    const calm = (x) => ({ ...at(x), face: { ...at(x).face, emotion: { ...at(x).face.emotion, scores: mix(0.9) } } });
    const glad = (x) => ({ ...at(x), face: { ...at(x).face, emotion: { ...at(x).face.emotion, scores: mix(0.1) } } });
    track([calm(0.25), glad(0.75)], 0);
    const out = track([calm(0.25), glad(0.75)], 100);
    assert.deepStrictEqual(out.map((p) => p.face.emotion.label), ["neutral", "happiness"]);
});

test("choosing the person to show", () => {
    const big = { id: 7, face: face({}, SCORES, [0.1, 0.1, 0.4, 0.5]), pose: null };
    const small = { id: 8, face: face({}, SCORES, [0.6, 0.1, 0.7, 0.2]), pose: null };
    assert.strictEqual(A.primary([small, big]).id, 7);
    assert.strictEqual(A.selected([small, big], 8).id, 8);
    assert.strictEqual(A.selected([small, big], 99).id, 7); // gone: back to the main person
    assert.strictEqual(A.selected([], null), null);
    assert.strictEqual(A.primary([{ id: 1, face: null, pose: null }]).id, 1);
});

test("clicking picks a face first, then a body", () => {
    const body = Array(33).fill(null);
    body[11] = [0.1, 0.5];
    body[12] = [0.5, 0.5];
    body[24] = [0.4, 0.9];
    const left = { id: 1, face: face({}, SCORES, [0.2, 0.2, 0.4, 0.4]), pose: { landmarks: body } };
    const right = { id: 2, face: face({}, SCORES, [0.6, 0.2, 0.8, 0.4]), pose: null };
    assert.strictEqual(A.personAt([left, right], 0.7, 0.3).id, 2);
    assert.strictEqual(A.personAt([left, right], 0.3, 0.3).id, 1);
    assert.strictEqual(A.personAt([left, right], 0.45, 0.8).id, 1); // on the body
    assert.strictEqual(A.personAt([left, right], 0.95, 0.95), null);
    assert.strictEqual(A.personAt([], 0.5, 0.5), null);
    assert.deepStrictEqual(A.boundsOf({ face: null, pose: null }), null);
});

test("session summary and CSV", () => {
    const session = A.createSession();
    assert.strictEqual(session.summary().topEmotion, null);
    session.add({ face: face(), pose: null }, 1000, 2);
    session.add({ face: face({ pitch: 30 }), pose: null }, 3000, 2);
    session.add({ face: null, pose: null }, 4000, 0);
    assert.deepStrictEqual(session.summary(), {
        duration: 3000, topEmotion: "neutral", smiling: 0, goodPosture: 0.5,
    });
    const lines = session.csv().split("\n");
    assert.strictEqual(lines.length, 4);
    assert.strictEqual(lines[0], "seconds,people,emotion,confidence,smiling,yaw,pitch,roll,good_posture");
    assert.strictEqual(lines[1], "0.0,2,neutral,1.000,false,0.0,0.0,0.0,true");
    assert.strictEqual(lines[3], "3.0,0,,,,,,,");
});

// ---- frames analysed without bodies ----

const body = (x = 0.5, tilt = 0) => ({
    shoulder_tilt: tilt,
    torso_lean: 0,
    landmarks: Array.from({ length: 33 }, (_, i) =>
        (i === 0 ? [x, 0.2] : i === 11 ? [x - 0.1, 0.45] : i === 12 ? [x + 0.1, 0.45] : null)),
});

test("a person keeps their last body while bodies are skipped", () => {
    const track = A.createTracker();
    const full = track([{ face: face({}, SCORES, [0.45, 0.15, 0.55, 0.3]), pose: body(0.5, 4) }], 0);
    assert.strictEqual(full[0].pose.shoulder_tilt, 4);

    const skipped = track([{ face: face({}, SCORES, [0.45, 0.15, 0.55, 0.3]), pose: null }], 200,
        { holdPose: true });
    assert.strictEqual(skipped[0].id, full[0].id);
    assert.strictEqual(skipped[0].pose.shoulder_tilt, 4);
    assert.ok(skipped[0].face);
});

test("without the hold a missing body is a lost body", () => {
    const track = A.createTracker();
    track([{ face: face(), pose: body() }], 0);
    assert.strictEqual(track([{ face: face(), pose: null }], 200)[0].pose, null);
});

test("a held body expires when it is never refreshed", () => {
    const track = A.createTracker();
    track([{ face: face(), pose: body() }], 0);
    assert.ok(track([{ face: face(), pose: null }], 1000, { holdPose: true })[0].pose);
    assert.strictEqual(track([{ face: face(), pose: null }], 1600, { holdPose: true })[0].pose, null);
});

test("someone seen only as a body stays listed while bodies are skipped", () => {
    const track = A.createTracker();
    const first = track([
        { face: face({}, SCORES, [0.2, 0.15, 0.3, 0.3]), pose: body(0.25) },
        { face: null, pose: body(0.75) },
    ], 0);
    assert.deepStrictEqual(first.map((p) => p.id), [1, 2]);

    const skipped = track([{ face: face({}, SCORES, [0.2, 0.15, 0.3, 0.3]), pose: null }], 200,
        { holdPose: true });
    assert.deepStrictEqual(skipped.map((p) => p.id), [1, 2]);
    assert.strictEqual(skipped[1].face, null);
    assert.ok(skipped[1].pose);

    // Never refreshed: gone after the usual time, not kept forever.
    const late = track([{ face: face({}, SCORES, [0.2, 0.15, 0.3, 0.3]), pose: null }], 1600,
        { holdPose: true });
    assert.deepStrictEqual(late.map((p) => p.id), [1]);
});

// ---- picture quality ----

test("a quality hint needs most of the latest frames to agree", () => {
    const watch = A.createQualityWatch();
    assert.deepStrictEqual(watch(["dark"]), []);
    assert.deepStrictEqual(watch(["dark"]), []);
    assert.deepStrictEqual(watch(["dark"]), []);
    assert.deepStrictEqual(watch(["dark"]), ["dark"]); // 4 frames
    assert.deepStrictEqual(watch([]), ["dark"]); // one good frame does not clear it
    watch([]);
    assert.deepStrictEqual(watch([]), []); // 3 of the last 6 are good
});

test("one bad frame in a row of good ones never shows", () => {
    const watch = A.createQualityWatch();
    for (let i = 0; i < 20; i++) {
        assert.deepStrictEqual(watch(i % 5 === 0 ? ["blurry"] : []), []);
    }
});

test("several issues are reported together", () => {
    const watch = A.createQualityWatch();
    let shown = [];
    for (let i = 0; i < 6; i++) shown = watch(["dark", "small_face"]);
    assert.deepStrictEqual(shown.sort(), ["dark", "small_face"]);
});

// ---- alertness ----

const looking = (extra = {}) => ({
    head: { yaw: 0, pitch: 0, roll: 0 },
    expression: { eyes_closed: false, mouth_open: false, brows_raised: false },
    ...extra,
});
const closed = () => looking({ expression: { eyes_closed: true } });
const yawning = () => looking({ expression: { mouth_open: true } });

function run(monitor, seconds, face, start = 0, step = 200) {
    let t = start;
    for (; t < start + seconds * 1000; t += step) monitor.add(face(t), t);
    return t;
}

test("alertness says nothing until it has watched long enough", () => {
    const monitor = A.createAlertness();
    const end = run(monitor, 10, () => looking());
    assert.strictEqual(monitor.status(end).ready, false);
    const later = run(monitor, 10, () => looking(), end);
    assert.deepStrictEqual(
        [monitor.status(later).fatigue, monitor.status(later).attention], ["ok", "good"]);
});

test("normal blinking is not tiredness", () => {
    const monitor = A.createAlertness();
    // One blink (a single frame) every 3 seconds.
    const end = run(monitor, 60, (t) => (t % 3000 < 200 ? closed() : looking()));
    const status = monitor.status(end);
    assert.strictEqual(status.fatigue, "ok");
    assert.strictEqual(status.closures, 0);
});

test("eyes closed for a long time count as a long closure", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    t = run(monitor, 1.2, closed, t);
    t = run(monitor, 5, () => looking(), t);
    assert.strictEqual(monitor.status(t).closures, 1);
    assert.strictEqual(monitor.status(t).fatigue, "watch");
    t = run(monitor, 1.2, closed, t);
    t = run(monitor, 2, () => looking(), t);
    assert.strictEqual(monitor.status(t).closures, 2);
    assert.strictEqual(monitor.status(t).fatigue, "tired");
});

test("a long closure is counted once, not on every frame", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    t = run(monitor, 6, closed, t);
    assert.strictEqual(monitor.status(t).closures, 1);
});

test("a wide-open mouth is a yawn only when it lasts, and not with raised brows", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    t = run(monitor, 1, yawning, t); // talking or a short gasp
    assert.strictEqual(monitor.status(t).yawns, 0);
    t = run(monitor, 3, () => looking({ expression: { mouth_open: true, brows_raised: true } }), t);
    assert.strictEqual(monitor.status(t).yawns, 0);
    t = run(monitor, 2, yawning, t);
    assert.strictEqual(monitor.status(t).yawns, 1);
    assert.strictEqual(monitor.status(t).fatigue, "watch");
});

test("looking away and a missing face both lower attention", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    t = run(monitor, 10, () => looking({ head: { yaw: 40, pitch: 0, roll: 0 } }), t);
    assert.strictEqual(monitor.status(t).attention, "medium"); // 10 of 30 s
    t = run(monitor, 20, () => null, t);
    assert.strictEqual(monitor.status(t).attention, "low"); // 30 of 50 s
});

test("a pause is not counted as time away or as closed eyes", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    monitor.add(closed(), t + 60000); // a minute later, after a paused video
    t = run(monitor, 5, () => looking(), t + 60200);
    const status = monitor.status(t);
    assert.strictEqual(status.fatigue, "ok");
    assert.ok(status.seconds < 30);
});

test("old events leave the window", () => {
    const monitor = A.createAlertness();
    let t = run(monitor, 20, () => looking());
    t = run(monitor, 3, yawning, t);
    assert.strictEqual(monitor.status(t).yawns, 1);
    t = run(monitor, 130, () => looking(), t);
    assert.strictEqual(monitor.status(t).yawns, 0);
    assert.strictEqual(monitor.status(t).fatigue, "ok");
});

test("the rest reminder can be spaced out with its own times", () => {
    const remind = A.createReminder(5000, 300000);
    assert.strictEqual(remind(false, 0), false);
    assert.strictEqual(remind(false, 5000), true);
    assert.strictEqual(remind(false, 20000), false);
    assert.strictEqual(remind(true, 25000), false);
    assert.strictEqual(remind(false, 400000), false); // the condition restarted
    assert.strictEqual(remind(false, 405000), true);
});
