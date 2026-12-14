# AI Human State Analyzer

A web app that analyses what a camera sees: facial expression, estimated emotion,
head orientation and body posture. It runs in the phone or desktop browser; the
analysis runs on your own Flask server, on CPU.

## Features

| Feature | How |
| --- | --- |
| Face detection | MediaPipe Face Landmarker (one face) |
| Expression: smile, eyes closed, mouth open, raised brows | Face blendshapes |
| Emotion: 8 classes with confidence | FER+ (ONNX, run by OpenCV) |
| Head pose: yaw, pitch, roll | Facial transformation matrix |
| Posture: shoulder tilt, torso lean, raised hands | MediaPipe Pose (one person) |

## Pages

The interface is Persian (right to left).

| URL | Page |
| --- | --- |
| `/` | Home |
| `/camera` | Live camera analysis |
| `/photo` | Analyse a photo |
| `/guide` | Help and troubleshooting |
| `/about` | About and limitations |
| `/privacy` | Privacy |
| `/api-docs` | API reference |

Unknown addresses and server errors have their own pages.

## Using the site

- Live camera: smoothed readings, all emotion scores, a head-direction indicator,
  a session timeline with summary and CSV export, snapshots, pause and camera choice.
- "I am sitting straight" calibration and a reminder after a long slouch.
- Photo analysis by file picker, drag and drop or paste; save the annotated
  picture or the JSON.
- Light and dark themes; can be added to a phone's home screen.

The font is [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (OFL, see
`static/fonts/OFL.txt`).

## Quick start

On Windows you can simply double-click `run.bat`.

Requires Python 3.12 or newer.

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python scripts/download_models.py  # about 45 MB, checksum-verified
python app.py
```

Open <http://localhost:5000>. On Linux you may also need
`libgl1 libegl1 libgles2`.

### Testing from a phone on the same Wi-Fi

Browsers only allow the camera over HTTPS (or on `localhost`):

```bash
python app.py --host 0.0.0.0 --https
```

Open `https://<computer-ip>:5000` and accept the self-signed certificate warning.
This is for testing only, and anyone on that network can reach the server.

## Production

```bash
docker build -t human-state .
docker run -d --restart unless-stopped -p 127.0.0.1:5000:5000 human-state
```

Put an HTTPS reverse proxy in front of it (see `deploy/Caddyfile.example`).
Without Docker (Linux/macOS): `gunicorn wsgi:app`.

The server has **no login and no per-user rate limit**. It caps upload size,
resolution and the number of frames in progress, but before exposing it publicly
add authentication or rate limiting at the proxy.

`GET /healthz` returns 200 when the models are loaded.

## API

`POST /api/analyze` with a JPEG or PNG as the raw request body and the matching
`Content-Type`.

```bash
curl -H "Content-Type: image/jpeg" --data-binary @photo.jpg http://localhost:5000/api/analyze
```

`face` and `pose` are `null` when nothing is detected. Coordinates are normalised
to 0..1. Angles are in degrees, from the subject's point of view.

## Configuration

Environment variables or a `.env` file; see `.env.example`.

## Development

```bash
ruff check . && ruff format --check .
pytest
node --test tests/js/*.test.js
```

The tests that use the real models are skipped if the models are not downloaded.

## Privacy and responsible use

- Frames are processed in memory and are not stored or logged.
- MediaPipe is pinned to 0.10.33: newer releases send usage metrics to Google
  with no off switch.
- Tell people they are being analysed and get their consent. Face data is
  sensitive personal data under laws such as the GDPR.
- The emotion label describes how a face looks, not what a person feels. Accuracy
  varies with lighting, angle and the person. Do not use it for hiring, grading,
  policing, medical or similar decisions. The EU AI Act prohibits most emotion
  recognition in workplaces and schools.

## Known limits

One face and one person at a time; thresholds were tuned on very little data;
if several people are visible, face and body may belong to different people.
Posture is the least reliable output: on close-up shots the model guesses where
the hips are, so torso lean is only meaningful when the whole upper body is in view.

## Third-party models

[MediaPipe models](https://ai.google.dev/edge/mediapipe) (Apache-2.0) and
[Emotion FER+](https://github.com/onnx/models/tree/main/validated/vision/body_analysis/emotion_ferplus)
(MIT).
