from src.analysis.matching import head_center, match
from src.detection.pose_detector import Landmark

SIZE = 1000  # the frame is 1000 x 1000 pixels


def face_box(cx, cy, size=100):
    return (cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2)


def body(cx, cy, head_visible=True):
    """A body whose head landmarks surround the pixel (cx, cy)."""
    landmarks = [Landmark(0.5, 0.9, 0.0) for _ in range(33)]
    for i in range(11):
        landmarks[i] = Landmark(
            (cx + (i - 5) * 4) / SIZE, (cy + (i % 3 - 1) * 4) / SIZE, 0.9 if head_visible else 0.1
        )
    return landmarks


def pairs(faces, bodies):
    return sorted(match(faces, bodies, SIZE, SIZE), key=str)


def test_each_face_gets_its_own_body_whatever_the_order():
    faces = [face_box(200, 300), face_box(700, 320)]
    bodies = [body(705, 325), body(198, 298)]  # listed right-to-left
    assert pairs(faces, bodies) == [(0, 1), (1, 0)]


def test_unpaired_people_are_kept():
    # One face with no body near it, and one body with no face near it.
    assert pairs([face_box(200, 200)], [body(800, 800)]) == [(0, None), (None, 0)]


def test_closest_body_wins_when_two_are_near_one_face():
    faces = [face_box(500, 500)]
    result = match(faces, [body(540, 500), body(505, 500)], SIZE, SIZE)
    assert (0, 1) in result
    assert (None, 0) in result


def test_body_with_hidden_head_is_never_paired():
    assert pairs([face_box(500, 500)], [body(500, 500, head_visible=False)]) == [
        (0, None),
        (None, 0),
    ]
    assert head_center(body(500, 500, head_visible=False), SIZE, SIZE) is None


def test_nothing_detected():
    assert match([], [], SIZE, SIZE) == []
