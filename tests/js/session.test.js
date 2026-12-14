"use strict";

const test = require("node:test");
const assert = require("node:assert");
const A = require("../../static/js/session.js");

const face = (head = {}, scores = { neutral: 1, happiness: 0 }) => ({
    head: { yaw: 0, pitch: 0, roll: 0, ...head },
    emotion: { label: "neutral", confidence: 1, scores },
    expression: { smiling: false },
});
const pose = (tilt = 0, lean = 0) => ({ shoulder_tilt: tilt, torso_lean: lean });

test("smoothing averages frames and resets when the face is lost", () => {
    const smooth = A.createSmoother();
    smooth({ face: face({ yaw: 0 }), pose: null });
    const second = smooth({ face: face({ yaw: 20 }, { neutral: 0, happiness: 1 }), pose: null });
    assert.ok(second.face.head.yaw > 0 && second.face.head.yaw < 20);
    assert.strictEqual(second.face.emotion.label, "neutral");
    smooth({ face: null, pose: null });
    assert.strictEqual(smooth({ face: face({ yaw: 20 }), pose: null }).face.head.yaw, 20);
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

test("session summary and CSV", () => {
    const session = A.createSession();
    assert.strictEqual(session.summary().topEmotion, null);
    session.add({ face: face(), pose: null }, 1000);
    session.add({ face: face({ pitch: 30 }), pose: null }, 3000);
    session.add({ face: null, pose: null }, 4000);
    assert.deepStrictEqual(session.summary(), {
        duration: 3000, topEmotion: "neutral", smiling: 0, goodPosture: 0.5,
    });
    const lines = session.csv().split("\n");
    assert.strictEqual(lines.length, 4);
    assert.strictEqual(lines[1], "0.0,neutral,1.000,false,0.0,0.0,0.0,true");
    assert.strictEqual(lines[3], "3.0,,,,,,,");
});
