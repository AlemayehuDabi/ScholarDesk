import runpy
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent.parent / "scholardesk"


def test_every_folder_of_modules_is_a_package() -> None:
    """PyInstaller leaves a folder without `__init__.py` out of the installed app, where the
    registries then find nothing: no file readers, no export formats."""
    folders = {path.parent for path in PACKAGE.rglob("*.py")}
    missing = sorted(str(f.relative_to(PACKAGE)) for f in folders if not (f / "__init__.py").exists())
    assert missing == []


def test_the_installed_app_gets_every_data_file() -> None:
    named = runpy.run_path(str(PACKAGE.parents[1] / "scripts" / "build-sidecar.py"))["DATA"]
    files = [f for f in PACKAGE.rglob("*") if f.is_file() and f.suffix not in (".py", ".pyc")]
    left_out = sorted(
        str(f.relative_to(PACKAGE))
        for f in files
        if not any(f == PACKAGE / name or PACKAGE / name in f.parents for name in named)
    )
    assert left_out == []
