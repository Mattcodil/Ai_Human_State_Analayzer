"""
Pairing faces with bodies, so that every person's face and posture belong together.
"""

import math

# MediaPipe pose landmarks 0..10: nose, eyes, ears and mouth.
HEAD_POINTS = range(11)
MIN_VISIBILITY = 0.5
MIN_HEAD_POINTS = 3
# A body belongs to a face when its head lies this close to the face centre,
# measured in face sizes.
MAX_DISTANCE = 0.6


def head_center(landmarks, width, height):
    """Pixel centre of the visible head landmarks of a body, or None."""
    if len(landmarks) < len(HEAD_POINTS):
        return None
    points = [
        (landmarks[i].x * width, landmarks[i].y * height)
        for i in HEAD_POINTS
        if landmarks[i].visibility >= MIN_VISIBILITY
        and 0.0 <= landmarks[i].x <= 1.0
        and 0.0 <= landmarks[i].y <= 1.0
    ]
    if len(points) < MIN_HEAD_POINTS:
        return None
    return (
        sum(x for x, _ in points) / len(points),
        sum(y for _, y in points) / len(points),
    )


def match(face_boxes, bodies, width, height):
    """Pair face boxes (pixels) with bodies (landmark lists).

    Returns (face_index, body_index) pairs. A face without a body, or a body
    without a face, appears with None in place of the missing one, so nobody
    who was detected gets lost. The closest pairs are assigned first.
    """
    centers = [head_center(body, width, height) for body in bodies]
    candidates = []
    for f, (x0, y0, x1, y1) in enumerate(face_boxes):
        size = max(x1 - x0, y1 - y0, 1.0)
        for b, center in enumerate(centers):
            if center is None:
                continue
            distance = math.hypot((x0 + x1) / 2 - center[0], (y0 + y1) / 2 - center[1]) / size
            if distance <= MAX_DISTANCE:
                candidates.append((distance, f, b))

    pairs, used_faces, used_bodies = [], set(), set()
    for _, f, b in sorted(candidates):
        if f not in used_faces and b not in used_bodies:
            pairs.append((f, b))
            used_faces.add(f)
            used_bodies.add(b)
    pairs += [(f, None) for f in range(len(face_boxes)) if f not in used_faces]
    pairs += [(None, b) for b in range(len(bodies)) if b not in used_bodies]
    return pairs
