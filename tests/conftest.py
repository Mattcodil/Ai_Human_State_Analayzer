import io
from pathlib import Path

import pytest
from PIL import Image

import config
from src import models

FIXTURES = Path(__file__).parent / "fixtures"


def image_bytes(size=(64, 48), fmt="JPEG"):
    buffer = io.BytesIO()
    Image.new("RGB", size, (120, 90, 60)).save(buffer, format=fmt)
    return buffer.getvalue()


@pytest.fixture(scope="session")
def processor():
    """The real pipeline; skipped when the model files were not downloaded."""
    if not all(models.is_valid(m, config.MODEL_DIR) for m in models.ALL):
        pytest.skip("model files missing: run python scripts/download_models.py")
    from src.core.processor import HumanStateProcessor

    return HumanStateProcessor(config.MODEL_DIR)
