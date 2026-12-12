"""
Human State Analyzer
Main application entry point.
"""

import argparse
import logging
import threading

from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

import config
from src.core.processor import HumanStateProcessor
from src.errors import InvalidImage, ModelUnavailable
from src.utils.image_utils import decode_image
from src.utils.logger import setup_logging

log = logging.getLogger(__name__)

SECURITY_HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; "
        "form-action 'none'; frame-ancestors 'none'"
    ),
    "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}


def create_app(processor=None):
    """Application factory. Pass ``processor`` to replace the models in tests."""
    setup_logging(config.LOG_LEVEL)
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = config.MAX_UPLOAD_BYTES

    if processor is None:
        try:
            processor = HumanStateProcessor(config.MODEL_DIR)
        except ModelUnavailable as error:
            log.error("%s", error)

    slots = threading.BoundedSemaphore(config.MAX_PENDING)

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/healthz")
    def health():
        if processor is None:
            return jsonify(status="models unavailable"), 503
        return jsonify(status="ok")

    @app.post("/api/analyze")
    def analyze():
        # A non-form content type forces a CORS preflight, which other
        # origins fail, so third-party pages cannot post frames here.
        if request.mimetype not in {"image/jpeg", "image/png"}:
            return jsonify(error="Send a JPEG or PNG image as the request body."), 415
        if processor is None:
            return jsonify(error="The server is not ready: model files are missing."), 503
        if not slots.acquire(blocking=False):
            return jsonify(error="The server is busy, try again."), 503, {"Retry-After": "1"}
        try:
            frame = decode_image(request.get_data(cache=False), config.MAX_IMAGE_PIXELS)
            return jsonify(processor.process(frame))
        except InvalidImage as error:
            return jsonify(error=str(error)), 400
        finally:
            slots.release()

    @app.errorhandler(HTTPException)
    def http_error(error):
        if request.path.startswith("/api/"):
            return jsonify(error=error.description), error.code
        return error

    @app.errorhandler(Exception)
    def unexpected_error(error):
        log.exception("Unhandled error")
        return jsonify(error="Internal server error."), 500

    @app.after_request
    def add_headers(response):
        response.headers.update(SECURITY_HEADERS)
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    return app


def main():
    parser = argparse.ArgumentParser(description="Human State Analyzer (development server)")
    parser.add_argument("--host", default=config.HOST)
    parser.add_argument("--port", type=int, default=config.PORT)
    parser.add_argument(
        "--https",
        action="store_true",
        help="self-signed HTTPS, needed to use the camera from a phone "
        "(requires: pip install cryptography)",
    )
    args = parser.parse_args()

    debug = config.DEBUG
    if debug and args.host not in {"127.0.0.1", "localhost", "::1"}:
        log.warning("DEBUG is ignored because the server is reachable from the network.")
        debug = False

    create_app().run(
        host=args.host,
        port=args.port,
        debug=debug,
        ssl_context="adhoc" if args.https else None,
    )


if __name__ == "__main__":
    main()
