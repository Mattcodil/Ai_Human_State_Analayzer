"""
Main AI processing pipeline.
"""

import threading

from src import models
from src.analysis.emotion_analyzer import EmotionAnalyzer, describe_expression
from src.analysis.head_analyzer import HeadAnalyzer
from src.analysis.pose_analyzer import MIN_VISIBILITY, PoseAnalyzer
from src.detection.face_detector import FaceDetector
from src.detection.pose_detector import PoseDetector
from src.errors import ModelUnavailable


class HumanStateProcessor:
    def __init__(self, model_dir):
        missing = [m.name for m in models.ALL if not models.is_valid(m, model_dir)]
        if missing:
            raise ModelUnavailable(
                f"Missing or corrupt model files: {', '.join(missing)}. "
                "Run: python scripts/download_models.py"
            )
        self._faces = FaceDetector(model_dir / models.FACE.name)
        self._poses = PoseDetector(model_dir / models.POSE.name)
        self._emotions = EmotionAnalyzer(model_dir / models.EMOTION.name)
        self._head = HeadAnalyzer()
        self._posture = PoseAnalyzer()
        # Neither MediaPipe tasks nor cv2.dnn are safe to call concurrently.
        self._lock = threading.Lock()

    def process(self, frame):
        """Analyze one RGB frame. Coordinates in the result are normalised."""
        height, width = frame.shape[:2]
        with self._lock:
            face = self._faces.detect(frame)
            emotion = self._emotions.analyze(frame, face.box) if face else None
            landmarks = self._poses.detect(frame)

        result = {"face": None, "pose": None}
        if face:
            x0, y0, x1, y1 = face.box
            result["face"] = {
                "box": [round(v, 4) for v in (x0 / width, y0 / height, x1 / width, y1 / height)],
                "emotion": emotion,
                "expression": describe_expression(face.blendshapes),
                "head": self._head.analyze(face.transform),
            }
        if landmarks:
            result["pose"] = self._posture.analyze(landmarks, width, height)
            result["pose"]["landmarks"] = [
                [round(p.x, 4), round(p.y, 4)] if p.visibility >= MIN_VISIBILITY else None
                for p in landmarks
            ]
        return result
