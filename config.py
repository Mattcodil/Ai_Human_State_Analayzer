"""
Project configuration. Every setting can be overridden with an environment
variable (or a local .env file, see .env.example).
"""

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")


def _bool(name, default=False):
    return os.getenv(name, str(default)).strip().lower() in {"1", "true", "yes", "on"}


def _int(name, default, minimum=1):
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise ValueError(f"{name} must be an integer, got {raw!r}") from None
    if value < minimum:
        raise ValueError(f"{name} must be >= {minimum}, got {value}")
    return value


MODEL_DIR = Path(os.getenv("MODEL_DIR") or BASE_DIR / "models")

HOST = os.getenv("HOST", "127.0.0.1")
PORT = _int("PORT", 5000)
# Never enable on a reachable host: the Flask debugger can execute code.
DEBUG = _bool("DEBUG", False)
LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO").upper()

# Request limits
MAX_UPLOAD_BYTES = _int("MAX_UPLOAD_BYTES", 2 * 1024 * 1024)
MAX_IMAGE_PIXELS = _int("MAX_IMAGE_PIXELS", 4_000_000)
# How many people are analysed per frame (each one costs extra time).
MAX_PEOPLE = _int("MAX_PEOPLE", 4)
# Frames that may be processed or waiting at once; more get HTTP 503.
MAX_PENDING = _int("MAX_PENDING", 4)
