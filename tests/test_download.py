import hashlib

from scripts.download_models import download
from src.models import ModelFile

CONTENT = b"model bytes"


def model(*urls):
    return ModelFile("m.bin", urls[0], hashlib.sha256(CONTENT).hexdigest(), urls[1:])


def test_falls_back_to_a_mirror(tmp_path):
    good = tmp_path / "good"
    good.write_bytes(CONTENT)
    bad = tmp_path / "bad"
    bad.write_bytes(b"tampered")
    target = tmp_path / "out"
    target.mkdir()

    urls = ((tmp_path / "missing").as_uri(), bad.as_uri(), good.as_uri())
    assert download(model(*urls), target)
    assert (target / "m.bin").read_bytes() == CONTENT


def test_rejects_wrong_content(tmp_path):
    bad = tmp_path / "bad"
    bad.write_bytes(b"tampered")
    assert not download(model(bad.as_uri()), tmp_path)
    assert not (tmp_path / "m.bin").exists()
    assert not (tmp_path / "m.bin.part").exists()
