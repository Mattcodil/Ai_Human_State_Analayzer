import math

import numpy as np
import pytest

from src.analysis.emotion_analyzer import describe_expression
from src.analysis.head_analyzer import HeadAnalyzer
from src.analysis.pose_analyzer import PoseAnalyzer
from src.detection.pose_detector import Landmark
from src.utils.image_utils import square_crop


def rotation(axis, degrees):
    c, s = math.cos(math.radians(degrees)), math.sin(math.radians(degrees))
    matrix = np.eye(4)
    i, j = {"x": (1, 2), "y": (2, 0), "z": (0, 1)}[axis]
    matrix[i, i], matrix[i, j], matrix[j, i], matrix[j, j] = c, -s, s, c
    return matrix


@pytest.mark.parametrize(
    "axis, key, degrees, direction",
    [
        ("y", "yaw", 30, "turned left"),
        ("y", "yaw", -30, "turned right"),
        ("x", "pitch", 30, "looking down"),
        ("x", "pitch", -30, "looking up"),
        ("z", "roll", 30, "tilted right"),
        ("z", "roll", -30, "tilted left"),
    ],
)
def test_head_angles(axis, key, degrees, direction):
    result = HeadAnalyzer().analyze(rotation(axis, degrees) * 2)  # scale is ignored
    assert result[key] == pytest.approx(degrees, abs=0.1)
    assert result["direction"] == direction


def test_head_forward():
    assert HeadAnalyzer().analyze(np.eye(4))["direction"] == "facing forward"


def skeleton(**points):
    """33 invisible landmarks, with the given indices (p11=(x, y)) visible."""
    landmarks = [Landmark(0.5, 0.5, 0.0) for _ in range(33)]
    for name, (x, y) in points.items():
        landmarks[int(name[1:])] = Landmark(x, y, 0.99)
    return landmarks


def test_upright_posture():
    result = PoseAnalyzer().analyze(
        skeleton(p11=(0.6, 0.4), p12=(0.4, 0.4), p23=(0.57, 0.8), p24=(0.43, 0.8)), 640, 480
    )
    assert result["summary"] == "upright"
    assert result["torso_lean"] == 0.0
    assert result["left_hand_raised"] is None


def test_tilt_and_raised_hand():
    result = PoseAnalyzer().analyze(
        skeleton(p11=(0.6, 0.4), p12=(0.4, 0.5), p15=(0.7, 0.2)), 640, 480
    )
    assert result["summary"] == "right shoulder lower, left hand raised"
    assert result["torso_lean"] is None


def test_posture_without_shoulders():
    assert PoseAnalyzer().analyze(skeleton(), 640, 480)["summary"] == "shoulders not visible"
    assert PoseAnalyzer().analyze([], 640, 480) is None


def test_expression_flags():
    flags = describe_expression({"jawOpen": 0.9, "eyeBlinkLeft": 0.8, "eyeBlinkRight": 0.8})
    assert flags == {
        "smiling": False,
        "eyes_closed": True,
        "mouth_open": True,
        "brows_raised": False,
    }


def test_square_crop_pads_outside_the_frame():
    image = np.zeros((10, 20, 3), np.uint8)
    assert square_crop(image, (-5, -5, 5, 5)).shape == (10, 10, 3)
    assert square_crop(image, (0, 0, 20, 10)).shape == (20, 20, 3)
