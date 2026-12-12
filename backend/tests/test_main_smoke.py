"""Starts the real sidecar entry point exactly as the Tauri core does and talks to it over HTTP."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx


def test_sidecar_prints_ready_line_and_serves_health(tmp_path: Path) -> None:
    env = {**os.environ, "SCHOLARDESK_TOKEN": "smoke-token"}
    proc = subprocess.Popen(
        [sys.executable, "-m", "scholardesk.main", "--data-dir", str(tmp_path)],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        env=env,
    )
    try:
        assert proc.stdout is not None
        line = proc.stdout.readline()
        assert line.startswith("SCHOLARDESK_READY "), line
        info = json.loads(line.removeprefix("SCHOLARDESK_READY "))
        assert info["host"] == "127.0.0.1" and info["port"] > 0
        base = f"http://{info['host']}:{info['port']}/api/v1"
        deadline = time.monotonic() + 15
        while True:
            try:
                r = httpx.get(f"{base}/health", timeout=2)
                break
            except httpx.HTTPError:
                assert time.monotonic() < deadline, "server never came up"
                time.sleep(0.1)
        assert r.status_code == 200 and r.json()["status"] == "ok"
        assert httpx.get(f"{base}/settings").status_code == 401
        assert (
            httpx.get(
                f"{base}/settings", headers={"Authorization": "Bearer smoke-token"}
            ).status_code
            == 200
        )
        assert (tmp_path / "workspaces" / "default" / "scholardesk.db").exists()
    finally:
        proc.terminate()
        proc.wait(timeout=10)
