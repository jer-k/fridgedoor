"""Rebuild the benchmark using only the pinned public documents."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import pypdfium2 as pdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1] / "build" / "real"


def source(case):
    path = ROOT / "pdf" / (case["id"] + ".pdf")
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as temp:
        candidate = path
        if not path.exists():
            candidate = Path(temp) / "source.pdf"
            subprocess.run(
                [
                    "curl",
                    "--fail",
                    "--silent",
                    "--show-error",
                    "--location",
                    "--proto",
                    "=https",
                    "--max-time",
                    "60",
                    "--retry",
                    "2",
                    "--max-filesize",
                    "8000000",
                    "--output",
                    str(candidate),
                    case["url"],
                ],
                check=True,
            )
        with candidate.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != case["sha256"]:
                raise ValueError(
                    f"{case['id']} changed. Restore the pinned PDF before scoring."
                )
        if candidate != path:
            candidate.replace(path)
    return path


def prepare(split):
    directory = ROOT / split
    directory.mkdir(parents=True, exist_ok=True)
    inputs = []
    for case in json.loads((HERE / f"{split}.json").read_text()):
        path = source(case)
        with pdf.PdfDocument(path) as document:
            page = document[case["page"] - 1]
            bitmap = page.render(scale=1600 / max(page.get_size()))
            image = directory / (case["id"] + ".png")
            bitmap.to_pil().save(image)
        inputs.append({"id": case["id"], "image": image.name})
    (directory / "inputs.json").write_text(json.dumps(inputs, indent=2))
    print(f"{len(inputs)} verified {split} pages in {directory}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("split", choices=["dev", "test"], default="dev", nargs="?")
    prepare(parser.parse_args().split)
