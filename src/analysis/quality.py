"""
Is this frame good enough to analyse? The answer lets the page tell people
what to fix (more light, hold still, move closer) instead of showing wrong
readings.
"""

import cv2

from src.utils.image_utils import square_crop

# Mean brightness (0..1) of the face, or of the whole frame when no face is found.
TOO_DARK = 0.2
TOO_BRIGHT = 0.88
# Detail of a face resized to SIDE x SIDE pixels: the variance of its Laplacian
# relative to the variance of its brightness, so that dim light alone does not
# look like blur.
TOO_BLURRY = 0.04
# Without a face, a picture is judged blurry only when it has real contrast
# (a plain wall has none and would always look "blurry").
MIN_CONTRAST = 20.0
# Face width as a share of the frame width. The detector misses faces much
# smaller than this, so this warns just before they vanish.
TOO_SMALL = 0.12
SIDE = 128


def assess(frame, face_box=None):
    """Measure one RGB frame; ``face_box`` is the main face in pixels, if any.

    Brightness is judged where it matters: on the face, so that a person
    standing against a window is reported as too dark. Size needs a face. Blur
    is judged on the face; with no face, on the whole picture if it has
    contrast, because a person blurred beyond recognition is also "no face".
    """
    height, width = frame.shape[:2]
    region = square_crop(frame, face_box) if face_box else frame
    gray = cv2.cvtColor(region, cv2.COLOR_RGB2GRAY)
    gray = cv2.resize(gray, (SIDE, SIDE), interpolation=cv2.INTER_AREA)

    brightness = float(gray.mean()) / 255
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var() / max(gray.var(), 1.0))
    face_width = (face_box[2] - face_box[0]) / width if face_box else None

    issues = []
    if brightness < TOO_DARK:
        issues.append("dark")
    elif brightness > TOO_BRIGHT:
        issues.append("bright")
    elif (face_box or gray.std() > MIN_CONTRAST) and sharpness < TOO_BLURRY:
        # A dark face has no detail either; the light is the problem then.
        issues.append("blurry")
    if face_width is not None and face_width < TOO_SMALL:
        issues.append("small_face")

    return {
        "brightness": round(brightness, 3),
        "sharpness": round(sharpness, 3),
        "face_width": None if face_width is None else round(face_width, 3),
        "issues": issues,
    }
