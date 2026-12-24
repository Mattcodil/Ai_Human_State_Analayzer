FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

# System libraries needed by OpenCV and MediaPipe
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libegl1 libgles2 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

# Models are baked into the image and checksum-verified.
COPY config.py ./
COPY src/__init__.py src/models.py ./src/
COPY scripts/download_models.py ./scripts/
RUN python scripts/download_models.py

COPY . .
RUN useradd --system --no-create-home app
USER app

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s CMD ["python", "-c", "import os,urllib.request; urllib.request.urlopen(f\"http://127.0.0.1:{os.getenv('PORT') or 5000}/healthz\")"]
CMD ["gunicorn", "wsgi:app"]
