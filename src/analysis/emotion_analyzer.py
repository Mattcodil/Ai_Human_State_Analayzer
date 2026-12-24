"""
Facial expression analysis and emotion classification.

The emotion is an estimate of how the face *looks* (FER+ model). It does not
measure what a person actually feels.
"""

import cv2
import numpy as np

from src.utils.image_utils import square_crop

# Output order of the FER+ model.
EMOTIONS = (
    "neutral",
    "happiness",
    "surprise",
    "sadness",
    "anger",
    "disgust",
    "fear",
    "contempt",
)


class EmotionAnalyzer:
    def __init__(self, model_path):
        self._net = cv2.dnn.readNetFromONNX(str(model_path))

    def analyze(self, frame, box):
        """Classify the face found at ``box`` in an RGB frame."""
        face = square_crop(frame, box)
        gray = cv2.cvtColor(face, cv2.COLOR_RGB2GRAY)
        gray = cv2.resize(gray, (64, 64), interpolation=cv2.INTER_AREA)
        self._net.setInput(gray.astype(np.float32)[None, None, :, :])
        logits = self._net.forward()[0]

        scores = np.exp(logits - logits.max())
        scores /= scores.sum()
        best = int(scores.argmax())
        return {
            "label": EMOTIONS[best],
            "confidence": round(float(scores[best]), 3),
            "scores": {name: round(float(s), 3) for name, s in zip(EMOTIONS, scores, strict=True)},
        }


def describe_expression(blendshapes):
    """Observable facial actions derived from MediaPipe blendshapes."""

    def mean(*names):
        return sum(blendshapes.get(name, 0.0) for name in names) / len(names)

    return {
        "smiling": mean("mouthSmileLeft", "mouthSmileRight") > 0.4,
        "eyes_closed": mean("eyeBlinkLeft", "eyeBlinkRight") > 0.5,
        "mouth_open": blendshapes.get("jawOpen", 0.0) > 0.35,
        "brows_raised": mean("browInnerUp", "browOuterUpLeft", "browOuterUpRight") > 0.4,
    }
