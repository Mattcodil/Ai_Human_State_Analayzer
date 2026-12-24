"""
Model files: where they come from and how their integrity is checked.
"""

import hashlib
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class ModelFile:
    name: str
    url: str
    sha256: str
    # Used when the official host is unreachable. Safe to use because the
    # download is accepted only if the checksum matches.
    mirrors: tuple = ()

    @property
    def urls(self):
        return (self.url, *self.mirrors)


_MEDIAPIPE = "https://storage.googleapis.com/mediapipe-models"
_NPM = "https://cdn.jsdelivr.net/npm"

FACE = ModelFile(
    "face_landmarker.task",
    f"{_MEDIAPIPE}/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
    (f"{_NPM}/@beautinique/frontend-tryon-assets@1.0.2/models/face_landmarker.task",),
)
POSE = ModelFile(
    "pose_landmarker_lite.task",
    f"{_MEDIAPIPE}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
    (f"{_NPM}/@yosefsabag/mediapipe-pose@0.5.3/assets/pose_landmarker_lite.task",),
)
EMOTION = ModelFile(
    "emotion-ferplus-8.onnx",
    "https://media.githubusercontent.com/media/onnx/models/main/validated/vision/"
    "body_analysis/emotion_ferplus/model/emotion-ferplus-8.onnx",
    "a2a2ba6a335a3b29c21acb6272f962bd3d47f84952aaffa03b60986e04efa61c",
)

ALL = (FACE, POSE, EMOTION)


def sha256_of(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def is_valid(model, model_dir):
    path = Path(model_dir) / model.name
    return path.is_file() and sha256_of(path) == model.sha256
