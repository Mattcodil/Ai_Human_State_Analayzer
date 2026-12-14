"""End-to-end tests with the real models.

fixtures/astronaut.jpg is a NASA portrait of Eileen Collins (public domain),
as distributed with scikit-image.
"""

import cv2
import numpy as np

import config
from conftest import FIXTURES
from src.utils.image_utils import decode_image


def load():
    return decode_image((FIXTURES / "astronaut.jpg").read_bytes(), config.MAX_IMAGE_PIXELS)


def test_portrait(processor):
    result = processor.process(load())
    face = result["face"]
    assert face["emotion"]["label"] == "happiness"
    assert face["expression"]["smiling"]
    assert abs(face["head"]["yaw"]) < 10
    x0, y0, x1, y1 = face["box"]
    assert 0.3 < x0 < x1 < 0.6 and 0.1 < y0 < y1 < 0.4
    assert len(result["pose"]["landmarks"]) == 33


def test_head_roll_follows_image_rotation(processor):
    upright = processor.process(load())["face"]["head"]["roll"]
    # A counter-clockwise turn of 20 degrees tilts the subject to their right.
    matrix = cv2.getRotationMatrix2D((256, 256), 20, 1)
    rotated = cv2.warpAffine(load(), matrix, (512, 512), borderMode=cv2.BORDER_REPLICATE)
    assert 12 < processor.process(rotated)["face"]["head"]["roll"] - upright < 30


def test_empty_frame(processor):
    frame = np.zeros((480, 640, 3), np.uint8)
    assert processor.process(frame) == {"face": None, "pose": None}
