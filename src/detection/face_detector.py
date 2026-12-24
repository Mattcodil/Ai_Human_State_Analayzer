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

    @property
    def area(self):
        x0, y0, x1, y1 = self.box
        return (x1 - x0) * (y1 - y0)


class FaceDetector:
    def __init__(self, model_path, max_faces=1):
        # IMAGE mode keeps no tracking state, so frames from different
        # visitors can never influence each other.
        options = vision.FaceLandmarkerOptions(
            base_options=python.BaseOptions(model_asset_path=str(model_path)),
            running_mode=vision.RunningMode.IMAGE,
            num_faces=max_faces,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=True,
        )
        self._landmarker = vision.FaceLandmarker.create_from_options(options)

    def detect(self, frame):
        """Return every face found in an RGB frame (possibly none)."""
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(frame))
        result = self._landmarker.detect(image)

        height, width = frame.shape[:2]
        faces = []
        for landmarks, blendshapes, transform in zip(
            result.face_landmarks,
            result.face_blendshapes,
            result.facial_transformation_matrixes,
            strict=True,
        ):
            xs = [point.x * width for point in landmarks]
            ys = [point.y * height for point in landmarks]
            faces.append(
                Face(
                    box=(min(xs), min(ys), max(xs), max(ys)),
                    blendshapes={c.category_name: c.score for c in blendshapes},
                    transform=np.asarray(transform),
                )
            )
        return faces

    def close(self):
        self._landmarker.close()
