"""
Human body pose detection (MediaPipe).
"""

from dataclasses import dataclass

import mediapipe as mp
import numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision


@dataclass
class Landmark:
    x: float  # normalised 0..1 relative to frame width
    y: float  # normalised 0..1 relative to frame height
    visibility: float


class PoseDetector:
    def __init__(self, model_path, max_poses=1):
        options = vision.PoseLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=str(model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=max_poses,
        )
        self._landmarker = vision.PoseLandmarker.create_from_options(options)

    def detect(self, frame):
        """Return the 33 body landmarks of each person found (possibly none)."""
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame))
        result = self._landmarker.detect(image)
        return [
            [Landmark(p.x, p.y, p.visibility or 0.0) for p in person]
            for person in result.pose_landmarks
        ]

    def close(self):
        self._landmarker.close()
