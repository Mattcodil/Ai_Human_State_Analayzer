import cv2
import numpy as np
import pytest

from src.analysis.quality import assess

RNG = np.random.default_rng(1)


def textured(value=140, size=(480, 640)):
    """A frame full of sharp edges, like a face in focus."""
    frame = np.full((*size, 3), value, np.uint8)
    for _ in range(300):
        x, y = RNG.integers(0, size[1] - 40), RNG.integers(0, size[0] - 40)
        w, h = RNG.integers(5, 40, 2)
        shade = np.clip(value + RNG.integers(-100, 90, 3), 0, 255)
        frame[y : y + h, x : x + w] = shade
    return frame


def box_for(frame, share=0.3):
    height, width = frame.shape[:2]
    side = width * share
    x0, y0 = (width - side) / 2, (height - side) / 2
    return (x0, y0, x0 + side, y0 + side)


def test_good_frame_has_no_issues():
    frame = textured()
    assert assess(frame, box_for(frame))["issues"] == []


def test_dark_face():
    frame = textured(20)
    assert assess(frame, box_for(frame))["issues"] == ["dark"]


def test_bright_face():
    frame = textured(245)
    assert assess(frame, box_for(frame))["issues"] == ["bright"]


def test_dark_wins_over_blurry():
    frame = cv2.GaussianBlur(textured(20), (0, 0), 6)
    assert assess(frame, box_for(frame))["issues"] == ["dark"]


def test_blurry_face():
    frame = cv2.GaussianBlur(textured(), (0, 0), 6)
    assert assess(frame, box_for(frame))["issues"] == ["blurry"]


def test_dim_but_sharp_is_not_blurry():
    # Less light scales detail and brightness alike; it must not read as blur.
    frame = (textured(140).astype(np.float32) * 0.45).astype(np.uint8)
    assert "blurry" not in assess(frame, box_for(frame))["issues"]


def test_small_face():
    frame = textured()
    result = assess(frame, box_for(frame, share=0.08))
    assert result["issues"] == ["small_face"]
    assert result["face_width"] == pytest.approx(0.08, abs=0.01)


def test_without_a_face_light_and_blur_are_judged_but_not_size():
    plain = np.full((480, 640, 3), 120, np.uint8)  # a flat wall is not "blurry"
    assert assess(plain)["issues"] == []
    assert assess(np.zeros((480, 640, 3), np.uint8))["issues"] == ["dark"]
    assert assess(plain)["face_width"] is None
    scene = textured()
    # A dark half next to a bright one, so the picture has real contrast.
    scene[:, :320] = np.clip(scene[:, :320].astype(int) - 90, 0, 255)
    assert assess(scene)["issues"] == []
    assert assess(cv2.GaussianBlur(scene, (0, 0), 8))["issues"] == ["blurry"]
