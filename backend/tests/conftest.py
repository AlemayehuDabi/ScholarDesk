from __future__ import annotations

import os
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from lumora.api.app import API_PREFIX, create_app
from lumora.config import Settings

# Tests must not depend on the host: never detect a real Ollama unless a test opts in.
os.environ["LUMORA_OLLAMA_URL"] = ""
os.environ["LUMORA_NO_AUTOSTART"] = "1"

TOKEN = "test-token"


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return Settings(data_dir=tmp_path, token=TOKEN)


@pytest.fixture()
def client(settings: Settings) -> Iterator[TestClient]:
    app = create_app(settings)
    with TestClient(
        app, base_url="http://127.0.0.1", headers={"Authorization": f"Bearer {TOKEN}"}
    ) as c:
        c.api = API_PREFIX  # type: ignore[attr-defined]
        yield c
