"""The installed MediaPipe library must not contain a usage-metrics uploader."""

from pathlib import Path

import mediapipe

ENDPOINTS = (b"play.googleapis.com", b"odml.pa.googleapis.com")


def test_mediapipe_has_no_telemetry_endpoint():
    libraries = [
        path
        for path in Path(mediapipe.__file__).parent.rglob("*")
        if path.suffix in {".so", ".dylib", ".dll", ".pyd"}
    ]
    assert libraries
    for library in libraries:
        data = library.read_bytes()
        assert not any(endpoint in data for endpoint in ENDPOINTS), library.name
