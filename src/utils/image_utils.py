"""
Image processing utilities.
"""

import io

import cv2
import numpy as np
from PIL import Image, UnidentifiedImageError

from src.errors import InvalidImage

ALLOWED_FORMATS = {"JPEG", "PNG"}


def decode_image(data, max_pixels):
    """Decode JPEG/PNG bytes into an RGB array.

    The size is read from the header first, so that a small file that expands
    into a huge bitmap is rejected before it is decoded.
    """
    if not data:
        raise InvalidImage("Empty request body.")
    try:
        with Image.open(io.BytesIO(data)) as probe:
            image_format, (width, height) = probe.format, probe.size
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise InvalidImage("Not a valid image.") from None

    if image_format not in ALLOWED_FORMATS:
        raise InvalidImage("Only JPEG and PNG images are supported.")
    if width * height > max_pixels:
        raise InvalidImage("Image resolution is too large.")

    bgr = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if bgr is None:
        raise InvalidImage("Not a valid image.")
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def square_crop(image, box, margin=0.0):
    """Square crop around a pixel box (x0, y0, x1, y1), padded at the edges."""
    x0, y0, x1, y1 = box
    side = max(1, int(round(max(x1 - x0, y1 - y0) * (1 + margin))))
    left = int(round((x0 + x1) / 2 - side / 2))
    top = int(round((y0 + y1) / 2 - side / 2))
    height, width = image.shape[:2]

    pad = max(0, -left, -top, left + side - width, top + side - height)
    if pad:
        image = cv2.copyMakeBorder(image, pad, pad, pad, pad, cv2.BORDER_REPLICATE)
    return image[top + pad : top + pad + side, left + pad : left + pad + side]
