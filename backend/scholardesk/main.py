"""Sidecar entry point. The Tauri core spawns this and reads the READY line from stdout."""

from __future__ import annotations

import argparse
import json
import socket
import sys

import uvicorn

from scholardesk.api.app import create_app
from scholardesk.config import Settings


def free_port(host: str) -> int:
    with socket.socket() as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="scholardesk-backend")
    p.add_argument("--port", type=int, default=0, help="0 = pick a free port")
    p.add_argument("--data-dir", default=None)
    p.add_argument("--host", default="127.0.0.1")
    args = p.parse_args(argv)

    settings = Settings(host=args.host)
    if args.data_dir:
        from pathlib import Path

        settings.data_dir = Path(args.data_dir)
    settings.port = args.port or free_port(settings.host)
    app = create_app(settings)
    # One machine-readable line so the supervisor knows where and when we are ready.
    print(
        "SCHOLARDESK_READY " + json.dumps({"host": settings.host, "port": settings.port}),
        flush=True,
    )
    sys.stdout.flush()
    uvicorn.run(app, host=settings.host, port=settings.port, log_level="warning")


if __name__ == "__main__":
    main()
