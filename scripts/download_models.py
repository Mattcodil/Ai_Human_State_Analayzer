"""Download the model files and verify their SHA-256 checksums."""

import shutil
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import config  # noqa: E402
from src import models  # noqa: E402


def download(model, model_dir):
    target = model_dir / model.name
    if models.is_valid(model, model_dir):
        print(f"ok       {model.name}")
        return True

    partial = target.with_name(target.name + ".part")
    try:
        for url in model.urls:
            print(f"download {model.name} from {urlsplit(url).hostname}")
            try:
                with (
                    urllib.request.urlopen(url, timeout=60) as response,
                    open(partial, "wb") as out,
                ):
                    shutil.copyfileobj(response, out)
            except OSError as error:
                print(f"ERROR    {model.name}: {error}", file=sys.stderr)
                continue
            if models.sha256_of(partial) != model.sha256:
                print(f"ERROR    checksum mismatch for {model.name}", file=sys.stderr)
                continue
            partial.replace(target)
            return True
        return False
    finally:
        partial.unlink(missing_ok=True)


def main():
    config.MODEL_DIR.mkdir(parents=True, exist_ok=True)
    results = [download(model, config.MODEL_DIR) for model in models.ALL]
    return 0 if all(results) else 1


if __name__ == "__main__":
    raise SystemExit(main())
