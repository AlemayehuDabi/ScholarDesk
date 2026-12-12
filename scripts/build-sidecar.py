"""Build the backend into a single --onedir PyInstaller bundle and name it for Tauri (D-004).

Tauri expects externalBin files named  scholardesk-backend-<target-triple>[.exe].
Usage:  python scripts/build-sidecar.py [--triple x86_64-unknown-linux-gnu]
"""
from __future__ import annotations

import argparse
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEAVY = [
    "pymupdf", "pdfplumber", "docx", "pptx", "ebooklib", "openpyxl", "matplotlib", "matplotlib.backends.backend_agg",
    "numpy", "onnxruntime", "tokenizers", "sqlite_vec", "fsrs", "psutil", "markdown_it", "bs4", "jinja2",
]


def host_triple() -> str:
    m, s = platform.machine().lower(), platform.system()
    arch = {"x86_64": "x86_64", "amd64": "x86_64", "arm64": "aarch64", "aarch64": "aarch64"}.get(m, m)
    return {
        "Linux": f"{arch}-unknown-linux-gnu",
        "Darwin": f"{arch}-apple-darwin",
        "Windows": f"{arch}-pc-windows-msvc",
    }[s]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--triple", default=host_triple())
    ap.add_argument("--full", action="store_true", help="force-include every core dependency (size spike / release)")
    ap.add_argument("--with-ocr", action="store_true", help="also bundle RapidOCR/opencv (normally an optional component, D-010)")
    args = ap.parse_args()
    dist = ROOT / "backend" / "dist"
    cmd = [
        sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir",
        "--name", "scholardesk-backend", "--distpath", str(dist), "--workpath", str(ROOT / "backend" / "build"),
        "--specpath", str(ROOT / "backend" / "build"),
        "--collect-all", "sqlite_vec", "--collect-submodules", "scholardesk",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'storage' / 'migrations'}:scholardesk/storage/migrations",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'prompts'}:scholardesk/prompts",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'schemas'}:scholardesk/schemas",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'catalog'}:scholardesk/catalog",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'fonts'}:scholardesk/fonts",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'csl'}:scholardesk/csl",
        "--add-data", f"{ROOT / 'backend' / 'scholardesk' / 'themes'}:scholardesk/themes",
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
    bindir = ROOT / "apps" / "desktop" / "src-tauri" / "binaries"
    bindir.mkdir(parents=True, exist_ok=True)
    exe = out / ("scholardesk-backend.exe" if platform.system() == "Windows" else "scholardesk-backend")
    target = bindir / (f"scholardesk-backend-{args.triple}" + (".exe" if exe.suffix == ".exe" else ""))
    shutil.copy2(exe, target)
    print(f"copied launcher to {target}  (keep the _internal/ dir next to it when bundling resources)")


if __name__ == "__main__":
    main()
