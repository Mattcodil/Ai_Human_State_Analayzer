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
    result = processor.process(frame)
    assert (result["face"], result["pose"], result["people"]) == (None, None, [])
    assert result["quality"]["issues"] == ["dark"]


def test_pose_can_be_skipped(processor):
    result = processor.process(load(), with_pose=False)
    assert result["face"]["emotion"]["label"] == "happiness"
    assert result["pose"] is None
    assert [person["pose"] for person in result["people"]] == [None]


def test_quality_is_reported(processor):
    quality = processor.process(load())["quality"]
    assert quality["issues"] == []
    assert 0.1 < quality["face_width"] < 0.3


def test_two_people_keep_their_own_face_and_body(processor):
    # The portrait next to its mirror image. The crop keeps the faces large:
    # the face detector misses faces smaller than about a tenth of the width.
    crop = load()[20:400, 100:400]
    result = processor.process(np.ascontiguousarray(np.hstack([crop, crop[:, ::-1]])))

    left, right = result["people"]  # ordered from left to right
    assert left["face"]["box"][2] < 0.5 < right["face"]["box"][0]
    for person in (left, right):
        assert person["face"]["emotion"]["label"] == "happiness"
        nose = person["pose"]["landmarks"][0]
        x0, y0, x1, y1 = person["face"]["box"]
        assert x0 <= nose[0] <= x1 and y0 <= nose[1] <= y1
    assert result["face"] in (left["face"], right["face"])


def test_one_person_is_listed_once(processor):
    result = processor.process(load())
    assert len(result["people"]) == 1
    assert result["people"][0] == {"face": result["face"], "pose": result["pose"]}
