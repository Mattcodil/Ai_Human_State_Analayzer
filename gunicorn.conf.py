"""Production server settings (gunicorn reads this file automatically)."""

import os

bind = f"0.0.0.0:{os.getenv('PORT') or '5000'}"
# Each worker loads its own copy of the models.
workers = int(os.getenv("WEB_CONCURRENCY") or 1)
# More threads than MAX_PENDING, so that health checks and pages stay responsive.
threads = 8
timeout = 60
accesslog = "-"
