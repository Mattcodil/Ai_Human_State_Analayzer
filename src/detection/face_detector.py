"""
Face detection, landmarks, blendshapes and 3D head transform (MediaPipe).
"""

from dataclasses import dataclass

import mediapipe as mp
import numpy as np
from mediapipe.tasks import python
from mediapipe.tasks.python import vision


@dataclass
class Face:
    box: tuple  # pixels: x0, y0, x1, y1
    blendshapes: dict  # name -> 0..1
    transform: np.ndarray  # 4x4 head transform


class FaceDetector:
    def __init__(self, model_path):
        # IMAGE mode keeps no tracking state, so frames from different
        # visitors can never influence each other.
        options = vision.FaceLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=str(model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_faces=1,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=True,
        )
        self._landmarker = vision.FaceLandmarker.create_from_options(options)

    def detect(self, frame):
        """Return the most prominent face in an RGB frame, or None."""
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame))
        result = self._landmarker.detect(image)
        if not result.face_landmarks:
            return None

        height, width = frame.shape[:2]
        xs = [point.x * width for point in result.face_landmarks[0]]
        ys = [point.y * height for point in result.face_landmarks[0]]
        return Face(
            box=(min(xs), min(ys), max(xs), max(ys)),
            blendshapes={c.category_name: c.score for c in result.face_blendshapes[0]},
            transform=np.asarray(result.facial_transformation_matrixes[0]),
        )

    def close(self):
        self._landmarker.close()
