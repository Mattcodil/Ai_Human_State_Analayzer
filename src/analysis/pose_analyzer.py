"""
Body posture analysis from MediaPipe pose landmarks.
"""

import math

# MediaPipe landmark indices ("left" is the subject's left).
LEFT_SHOULDER, RIGHT_SHOULDER = 11, 12
LEFT_WRIST, RIGHT_WRIST = 15, 16
LEFT_HIP, RIGHT_HIP = 23, 24

MIN_VISIBILITY = 0.5
# Hips are often guessed when they are out of frame, so require more certainty.
HIP_MIN_VISIBILITY = 0.8
SHOULDER_TILT_LIMIT = 10.0
TORSO_LEAN_LIMIT = 10.0


def _visible(landmarks, *indices, threshold=MIN_VISIBILITY):
    return all(
        landmarks[i].visibility >= threshold
        and 0.0 <= landmarks[i].x <= 1.0
        and 0.0 <= landmarks[i].y <= 1.0
        for i in indices
    )


class PoseAnalyzer:
    def analyze(self, landmarks, width, height):
        """Describe posture. Values that cannot be measured are None."""
        if len(landmarks) < 33:
            return None

        def point(index):
            return landmarks[index].x * width, landmarks[index].y * height

        result = {
            "shoulder_tilt": None,
            "torso_lean": None,
            "left_hand_raised": None,
            "right_hand_raised": None,
            "summary": "shoulders not visible",
        }
        if not _visible(landmarks, LEFT_SHOULDER, RIGHT_SHOULDER):
            return result

        lx, ly = point(LEFT_SHOULDER)
        rx, ry = point(RIGHT_SHOULDER)
        # Positive: the subject's right shoulder is lower than the left one.
        tilt = math.degrees(math.atan2(ry - ly, abs(lx - rx)))
        result["shoulder_tilt"] = round(tilt, 1)
        notes = []
        if abs(tilt) > SHOULDER_TILT_LIMIT:
            notes.append(f"{'right' if tilt > 0 else 'left'} shoulder lower")

        if _visible(landmarks, LEFT_HIP, RIGHT_HIP, threshold=HIP_MIN_VISIBILITY):
            hx = (point(LEFT_HIP)[0] + point(RIGHT_HIP)[0]) / 2
            hy = (point(LEFT_HIP)[1] + point(RIGHT_HIP)[1]) / 2
            sx, sy = (lx + rx) / 2, (ly + ry) / 2
            lean = math.degrees(math.atan2(sx - hx, hy - sy))
            result["torso_lean"] = round(lean, 1)
            if abs(lean) > TORSO_LEAN_LIMIT:
                # Image-right is the subject's left for a subject facing the camera.
                notes.append(f"leaning {'left' if lean > 0 else 'right'}")

        for side, wrist, shoulder in (
            ("left", LEFT_WRIST, LEFT_SHOULDER),
            ("right", RIGHT_WRIST, RIGHT_SHOULDER),
        ):
            if _visible(landmarks, wrist):
                raised = landmarks[wrist].y < landmarks[shoulder].y
                result[f"{side}_hand_raised"] = raised
                if raised:
                    notes.append(f"{side} hand raised")

        result["summary"] = ", ".join(notes) or "upright"
        return result
