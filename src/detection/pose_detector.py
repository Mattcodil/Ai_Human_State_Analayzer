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
    def __init__(self, model_path):
        options = vision.PoseLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=str(model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=1,
        )
        self._landmarker = vision.PoseLandmarker.create_from_options(options)

    def detect(self, frame):
        """Return the 33 body landmarks of one person, or an empty list."""
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame))
        result = self._landmarker.detect(image)
        if not result.pose_landmarks:
            return []
        return [Landmark(p.x, p.y, p.visibility or 0.0) for p in result.pose_landmarks[0]]

    def close(self):
        self._landmarker.close()
