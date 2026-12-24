import threading
from html.parser import HTMLParser

import pytest

import config
from app import PAGES, create_app
from conftest import image_bytes


class FakeProcessor:
    def process(self, frame, with_pose=True):
        return {"face": None, "pose": None, "shape": list(frame.shape), "with_pose": with_pose}


@pytest.fixture
def client():
    return create_app(FakeProcessor()).test_client()


def post(client, data, content_type="image/jpeg"):
    return client.post("/api/analyze", data=data, content_type=content_type)


PATHS = [url for url, _, _ in PAGES]


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name in {"href", "src", "data-api"}:
                self.found.append(value)


@pytest.mark.parametrize("path", PATHS)
def test_page(client, path):
    response = client.get(path)
    assert response.status_code == 200
    page = response.get_data(as_text=True)
    assert '<html lang="fa" dir="rtl">' in page
    # The CSP forbids inline code and styles.
    assert "style=" not in page and "onclick=" not in page and "<script>" not in page


@pytest.mark.parametrize("path", PATHS + ["/nope"])
def test_internal_links_resolve(client, path):
    parser = Links()
    parser.feed(client.get(path).get_data(as_text=True))
    for link in parser.found:
        if link.startswith("/") and link != "/api/analyze":
            assert client.get(link.split("#")[0]).status_code == 200, link
    assert set(PATHS) <= set(parser.found)


def test_error_pages(client):
    missing = client.get("/nope")
    assert missing.status_code == 404
    assert "صفحه پیدا نشد" in missing.get_data(as_text=True)
    wrong = client.post("/about")
    assert wrong.status_code == 405
    assert "GET" in wrong.headers["Allow"]
    assert "درخواست مجاز نیست" in wrong.get_data(as_text=True)


def test_page_crash_shows_error_page(client, monkeypatch):
    import app as module

    real = module.render_template

    def fail(name, **context):
        if name == "about.html":
            raise RuntimeError("secret detail")
        return real(name, **context)

    monkeypatch.setattr(module, "render_template", fail)
    response = client.get("/about")
    assert response.status_code == 500
    assert "خطای داخلی" in response.get_data(as_text=True)
    assert b"secret detail" not in response.data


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


def test_pose_can_be_skipped(client):
    assert post(client, image_bytes()).json["with_pose"] is True
    skipped = client.post("/api/analyze?pose=0", data=image_bytes(), content_type="image/jpeg")
    assert skipped.json["with_pose"] is False


def test_wrong_method_and_unknown_page(client):
    assert client.get("/api/analyze").status_code == 405
    assert client.get("/nope").status_code == 404


def test_busy_server_returns_503(monkeypatch):
    monkeypatch.setattr(config, "MAX_PENDING", 1)
    entered, release = threading.Event(), threading.Event()

    class Slow:
        def process(self, frame, with_pose=True):
            entered.set()
            release.wait(5)
            return {}

    app = create_app(Slow())
    first = threading.Thread(target=post, args=(app.test_client(), image_bytes()))
    first.start()
    assert entered.wait(5)
    try:
        response = post(app.test_client(), image_bytes())
        assert (response.status_code, response.json["code"]) == (503, "busy")
    finally:
        release.set()
        first.join()
    assert post(app.test_client(), image_bytes()).status_code == 200


def test_internal_errors_are_not_leaked():
    class Broken:
        def process(self, frame, with_pose=True):
            raise RuntimeError("secret detail")

    response = post(create_app(Broken()).test_client(), image_bytes())
    assert response.status_code == 500
    assert b"secret detail" not in response.data


def test_missing_models(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MODEL_DIR", tmp_path)
    client = create_app().test_client()
    assert client.get("/").status_code == 200
    assert client.get("/healthz").status_code == 503
    response = post(client, image_bytes())
    assert response.status_code == 503
    assert response.json["code"] == "no_models"
