"""Build the backend into a --onedir PyInstaller folder, check that it starts, and put it where Tauri bundles it (D-004).

The whole folder goes into the app: the launcher does not run without the `_internal` folder beside it.
Usage:  python scripts/build-sidecar.py --full
"""
from __future__ import annotations

import argparse
import importlib.util
import platform
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEAVY = [
    "pymupdf", "pdfplumber", "docx", "pptx", "ebooklib", "openpyxl", "matplotlib", "matplotlib.backends.backend_agg",
    "numpy", "onnxruntime", "tokenizers", "sqlite_vec", "fsrs", "psutil", "markdown_it", "bs4", "jinja2",
]


# What the code reads from disk, as paths under backend/scholardesk. PyInstaller only takes what is named here.
DATA = [
    "storage/migrations", "prompts", "schemas", "catalog", "fonts", "csl", "themes", "languages.json", "create/samples",
]


# python-docx and python-pptx open "<folder of the module>/../templates/…", which only works on Linux and macOS when
# that folder exists on disk. PyInstaller keeps modules in an archive, so these are copied as they are.
WALKED_THROUGH = {"docx": ["parts"], "pptx": ["oxml", "shapes"]}


def walked_through() -> list[str]:
    return [
        arg
        for package, folders in WALKED_THROUGH.items()
        for folder in folders
        for root in (importlib.util.find_spec(package).submodule_search_locations or [])
        for arg in ("--add-data", f"{Path(root) / folder}:{package}/{folder}")
    ]


def add_data(name: str) -> str:
    source = ROOT / "backend" / "scholardesk" / name
    inside = Path("scholardesk") / name
    return f"{source}:{(inside.parent if source.is_file() else inside).as_posix()}"


def check_it_starts(exe: Path) -> None:
    """A module or file that PyInstaller left out shows up when the engine starts: fail here, not on someone's computer."""
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as data:
        engine = subprocess.Popen(
            [str(exe), "--data-dir", data], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace",
        )
        deadline = threading.Timer(120, engine.kill)
        deadline.start()
        said: list[str] = []
        try:
            for line in engine.stdout or []:
                if line.startswith("SCHOLARDESK_READY"):
                    print("check: the built engine starts")
                    return
                said.append(line)
            sys.exit("The built engine does not start:\n" + "".join(said[-30:]))
        finally:
            deadline.cancel()
            engine.kill()
            engine.wait()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", action="store_true", help="force-include every core dependency (size spike / release)")
    ap.add_argument("--with-ocr", action="store_true", help="also bundle RapidOCR/opencv (normally an optional component, D-010)")
    args = ap.parse_args()
    dist = ROOT / "backend" / "dist"
    cmd = [
        sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir",
        "--name", "scholardesk-backend", "--distpath", str(dist), "--workpath", str(ROOT / "backend" / "build"),
        "--specpath", str(ROOT / "backend" / "build"),
        "--collect-all", "sqlite_vec", "--collect-submodules", "scholardesk",
        *(arg for name in DATA for arg in ("--add-data", add_data(name))),
        *walked_through(),
        "--exclude-module", "tkinter", "--exclude-module", "pytest",
        str(ROOT / "backend" / "scholardesk" / "main.py"),
    ]
    if args.full:
        for mod in HEAVY:
            cmd[-1:-1] = ["--hidden-import", mod]
        # citeproc_styles ships ~10,000 CSL files (90 MB); we bundle only the styles we offer (scholardesk/csl).
        for pkg in ("citeproc", "typst", "libzim"):
            cmd[-1:-1] = ["--collect-all", pkg]
    if args.with_ocr:
        cmd[-1:-1] = ["--collect-all", "rapidocr_onnxruntime"]
    else:
        for mod in ("cv2", "rapidocr_onnxruntime", "citeproc_styles", "shapely", "pyclipper"):
            cmd[-1:-1] = ["--exclude-module", mod]
    subprocess.run(cmd, check=True, cwd=ROOT / "backend")
    out = dist / "scholardesk-backend"
    size = sum(f.stat().st_size for f in out.rglob("*") if f.is_file()) / 1e6
    print(f"bundle: {out} ({size:.0f} MB uncompressed)")
    check_it_starts(out / ("scholardesk-backend.exe" if platform.system() == "Windows" else "scholardesk-backend"))
    engine = ROOT / "apps" / "desktop" / "src-tauri" / "binaries" / "engine"
    engine.mkdir(parents=True, exist_ok=True)
    for old in engine.iterdir():
        if old.name != ".gitkeep":
            shutil.rmtree(old) if old.is_dir() else old.unlink()
    shutil.copytree(out, engine, dirs_exist_ok=True)
    print(f"copied the engine to {engine}")


if __name__ == "__main__":
    main()
