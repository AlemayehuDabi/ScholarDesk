"""Write backend/openapi.json (the source for the generated TypeScript client)."""
from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

from scholardesk.api.app import create_app
from scholardesk.config import Settings


def build_spec() -> dict[str, object]:
    with tempfile.TemporaryDirectory() as d:
        app = create_app(Settings(data_dir=Path(d), token="openapi"))
        return app.openapi()


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / "backend" / "openapi.json"
    out.write_text(json.dumps(build_spec(), indent=2, sort_keys=True) + "\n")
    print(f"wrote {out}")
