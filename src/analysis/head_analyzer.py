"""
Head pose analysis.

Angles are in degrees and described from the subject's own point of view:
  yaw   > 0  turned to their left
  pitch > 0  looking down
  roll  > 0  tilted towards their right shoulder
"""

import math

import numpy as np

YAW_LIMIT = 15.0
PITCH_LIMIT = 18.0
ROLL_LIMIT = 12.0


class HeadAnalyzer:
    def analyze(self, transform):
        """Estimate head orientation from a 4x4 facial transform matrix."""
        rotation = np.asarray(transform, dtype=float)[:3, :3]
        rotation = rotation / np.linalg.norm(rotation, axis=0)  # remove scale

        # Decomposition of R = Ry(yaw) * Rx(pitch) * Rz(roll)
        pitch = math.degrees(math.asin(float(np.clip(-rotation[1, 2], -1.0, 1.0))))
        yaw = math.degrees(math.atan2(rotation[0, 2], rotation[2, 2]))
        roll = math.degrees(math.atan2(rotation[1, 0], rotation[1, 1]))

        directions = []
        if abs(yaw) > YAW_LIMIT:
            directions.append("turned left" if yaw > 0 else "turned right")
        if abs(pitch) > PITCH_LIMIT:
            directions.append("looking down" if pitch > 0 else "looking up")
        if abs(roll) > ROLL_LIMIT:
            directions.append("tilted right" if roll > 0 else "tilted left")

        return {
            "yaw": round(yaw, 1),
            "pitch": round(pitch, 1),
            "roll": round(roll, 1),
            "direction": ", ".join(directions) or "facing forward",
        }
