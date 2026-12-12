import threading

import pytest

import config
from app import create_app
from conftest import image_bytes


class FakeProcessor:
    def process(self, frame):
        return {"face": None, "pose": None, "shape": list(frame.shape)}


@pytest.fixture
def client():
    return create_app(FakeProcessor()).test_client()


def post(client, data, content_type="image/jpeg"):
    return client.post("/api/analyze", data=data, content_type=content_type)


def test_index_and_static_files(client):
    page = client.get("/")
    assert page.status_code == 200
    assert b"Human State Analyzer" in page.data
    assert client.get("/static/js/camera.js").status_code == 200
    assert client.get("/static/css/style.css").status_code == 200


def test_security_headers(client):
    headers = client.get("/").headers
    assert "default-src 'self'" in headers["Content-Security-Policy"]
    assert headers["Permissions-Policy"].startswith("camera=(self)")
    assert headers["X-Content-Type-Options"] == "nosniff"


@pytest.mark.parametrize("fmt", ["JPEG", "PNG"])
def test_analyze(client, fmt):
    response = post(client, image_bytes(fmt=fmt), f"image/{fmt.lower()}")
    assert response.status_code == 200
    assert response.json["shape"] == [48, 64, 3]
    assert response.headers["Cache-Control"] == "no-store"


@pytest.mark.parametrize("data", [b"", b"not an image", image_bytes(fmt="GIF")])
def test_rejects_bad_images(client, data):
    assert post(client, data).status_code == 400


def test_rejects_huge_resolution(client, monkeypatch):
    monkeypatch.setattr(config, "MAX_IMAGE_PIXELS", 1000)
    assert post(client, image_bytes()).status_code == 400


def test_rejects_large_upload(monkeypatch):
    monkeypatch.setattr(config, "MAX_UPLOAD_BYTES", 100)
    client = create_app(FakeProcessor()).test_client()
    response = post(client, image_bytes())
    assert response.status_code == 413
    assert "error" in response.json


@pytest.mark.parametrize(
    "content_type", ["text/plain", "multipart/form-data", "application/x-www-form-urlencoded"]
)
def test_rejects_form_like_content_types(client, content_type):
    assert post(client, image_bytes(), content_type).status_code == 415


def test_wrong_method_and_unknown_page(client):
    assert client.get("/api/analyze").status_code == 405
    assert client.get("/nope").status_code == 404


def test_busy_server_returns_503(monkeypatch):
    monkeypatch.setattr(config, "MAX_PENDING", 1)
    entered, release = threading.Event(), threading.Event()

    class Slow:
        def process(self, frame):
            entered.set()
            release.wait(5)
            return {}

    app = create_app(Slow())
    first = threading.Thread(target=post, args=(app.test_client(), image_bytes()))
    first.start()
    assert entered.wait(5)
    try:
        assert post(app.test_client(), image_bytes()).status_code == 503
    finally:
        release.set()
        first.join()
    assert post(app.test_client(), image_bytes()).status_code == 200


def test_internal_errors_are_not_leaked():
    class Broken:
        def process(self, frame):
            raise RuntimeError("secret detail")

    response = post(create_app(Broken()).test_client(), image_bytes())
    assert response.status_code == 500
    assert b"secret detail" not in response.data


def test_missing_models(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MODEL_DIR", tmp_path)
    client = create_app().test_client()
    assert client.get("/").status_code == 200
    assert client.get("/healthz").status_code == 503
    assert post(client, image_bytes()).status_code == 503
