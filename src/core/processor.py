"""
Main AI processing pipeline.
"""

import threading

from src import models
from src.analysis.emotion_analyzer import EmotionAnalyzer, describe_expression
from src.analysis.head_analyzer import HeadAnalyzer
from src.analysis.matching import match
from src.analysis.pose_analyzer import MIN_VISIBILITY, PoseAnalyzer
from src.analysis.quality import assess
from src.detection.face_detector import FaceDetector
from src.detection.pose_detector import PoseDetector
from src.errors import ModelUnavailable


class HumanStateProcessor:
    def __init__(self, model_dir, max_people=4):
        missing = [m.name for m in models.ALL if not models.is_valid(m, model_dir)]
        if missing:
            raise ModelUnavailable(
                f"Missing or corrupt model files: {', '.join(missing)}. "
                "Run: python scripts/download_models.py"
            )
        self._faces = FaceDetector(model_dir / models.FACE.name, max_people)
        self._poses = PoseDetector(model_dir / models.POSE.name, max_people)
        self._emotions = EmotionAnalyzer(model_dir / models.EMOTION.name)
        self._head = HeadAnalyzer()
        self._posture = PoseAnalyzer()
        # Neither MediaPipe tasks nor cv2.dnn are safe to call concurrently.
        self._lock = threading.Lock()

    def process(self, frame, with_pose=True):
        """Analyze one RGB frame. Coordinates in the result are normalised.

        ``with_pose=False`` skips the body detector, which makes the frame
        cheaper; every person then has ``pose`` None. Pages that need the body
        only every few frames use this in between.

        ``people`` lists everyone found, from left to right, each with a
        ``face`` and a ``pose`` (either may be None). ``face`` and ``pose`` at
        the top level repeat those of the main person: the one with the
        largest face. ``quality`` says whether the picture is good enough
        (see ``analysis.quality``).
        """
        height, width = frame.shape[:2]
        with self._lock:
            faces = self._faces.detect(frame)
            emotions = [self._emotions.analyze(frame, face.box) for face in faces]
            bodies = self._poses.detect(frame) if with_pose else []

        people = []
        for f, b in match([face.box for face in faces], bodies, width, height):
            face = self._face(faces[f], emotions[f], width, height) if f is not None else None
            pose = self._pose(bodies[b], width, height) if b is not None else None
            people.append({"face": face, "pose": pose, "_area": faces[f].area if face else 0})

        people.sort(key=_left_to_right(width))
        main = max(people, key=lambda person: person["_area"], default=None)
        for person in people:
            del person["_area"]
        biggest = max(faces, key=lambda face: face.area, default=None)
        return {
            "face": main["face"] if main else None,
            "pose": main["pose"] if main else None,
            "people": people,
            "quality": assess(frame, biggest.box if biggest else None),
        }

    def _face(self, face, emotion, width, height):
        x0, y0, x1, y1 = face.box
        return {
            "box": [round(v, 4) for v in (x0 / width, y0 / height, x1 / width, y1 / height)],
            "emotion": emotion,
            "expression": describe_expression(face.blendshapes),
            "head": self._head.analyze(face.transform),
        }

    def _pose(self, landmarks, width, height):
        pose = self._posture.analyze(landmarks, width, height)
        pose["landmarks"] = [
            [round(p.x, 4), round(p.y, 4)] if p.visibility >= MIN_VISIBILITY else None
            for p in landmarks
        ]
        return pose


def _left_to_right(width):
    """Sort key: the horizontal position of the face, or else of the body."""

    def key(person):
        if person["face"]:
            x0, _, x1, _ = person["face"]["box"]
            return (x0 + x1) / 2
        xs = [p[0] for p in person["pose"]["landmarks"] if p]
        return sum(xs) / len(xs) if xs else 0.5

    return key
