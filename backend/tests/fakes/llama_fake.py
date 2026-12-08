"""A tiny stdlib-only stand-in for llama-server, used to test the runner and HTTP client.
Implements /health, /v1/chat/completions (stream, json_schema), /tokenize and --list-devices."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

API_KEY = ""
LOAD_DELAY = float(os.environ.get("FAKE_LLM_LOAD_DELAY", "0"))
TOKEN_DELAY = float(os.environ.get("FAKE_LLM_TOKEN_DELAY", "0"))
STARTED = time.time()


def sample(schema: dict[str, Any]) -> Any:
    t = schema.get("type")
    if t == "object":
        props = schema.get("properties", {})
        return {k: sample(v) for k, v in props.items()}
    if t == "array":
        return [sample(schema.get("items", {}))] if schema.get("minItems", 0) else []
    if t == "integer" or t == "number":
        return 0
    if t == "boolean":
        return True
    if "enum" in schema:
        return schema["enum"][0]
    return "x"


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a: Any) -> None:  # silence
        pass

    def _auth_ok(self) -> bool:
        return not API_KEY or self.headers.get("Authorization") == f"Bearer {API_KEY}"

    def _send(self, code: int, obj: Any) -> None:
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self) -> None:
        if self.path == "/health":
            if time.time() - STARTED < LOAD_DELAY:
                return self._send(503, {"error": {"message": "Loading model"}})
            return self._send(200, {"status": "ok"})
        if not self._auth_ok():
            return self._send(401, {"error": "unauthorized"})
        if self.path.startswith("/v1/models"):
            return self._send(200, {"data": [{"id": "fake"}]})
        self._send(404, {"error": "not found"})

    def do_POST(self) -> None:
        n = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(n) or b"{}")
        if not self._auth_ok():
            return self._send(401, {"error": "unauthorized"})
        if self.path == "/tokenize":
            return self._send(200, {"tokens": list(range(len(body.get("content", "").split())))})
        if self.path == "/v1/embeddings":
            data = []
            for i, t in enumerate(body.get("input", [])):
                h = hashlib.sha256(t.encode()).digest()
                data.append({"index": i, "embedding": [b / 255 for b in h[:8]]})
            return self._send(200, {"data": data})
        if self.path == "/v1/chat/completions":
            msgs = body.get("messages", [])
            last = msgs[-1]["content"] if msgs else ""
            rf = body.get("response_format") or {}
            if rf.get("type") == "json_schema":
                schema = rf.get("json_schema", {}).get("schema") or rf.get("schema") or {}
                text = json.dumps(sample(schema))
            else:
                text = "Echo: " + last
            if not body.get("stream"):
                return self._send(
                    200, {"choices": [{"message": {"role": "assistant", "content": text}}]}
                )
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Transfer-Encoding", "chunked")
            self.end_headers()

            def chunk(s: str) -> None:
                b = s.encode()
                self.wfile.write(f"{len(b):x}\r\n".encode() + b + b"\r\n")
                self.wfile.flush()

            try:
                for w in text.split(" "):
                    chunk(
                        "data: "
                        + json.dumps({"choices": [{"delta": {"content": w + " "}}]})
                        + "\n\n"
                    )
                    if TOKEN_DELAY:
                        time.sleep(TOKEN_DELAY)
                chunk("data: [DONE]\n\n")
                self.wfile.write(b"0\r\n\r\n")
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        self._send(404, {"error": "not found"})


def main() -> None:
    global API_KEY
    p = argparse.ArgumentParser()
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--api-key", default="")
    p.add_argument("--list-devices", action="store_true")
    a, _unknown = p.parse_known_args()
    if a.list_devices:
        print("Available devices:\n  Vulkan0: Fake GPU (4096 MiB, 4000 MiB free)")
        sys.exit(0)
    API_KEY = a.api_key
    ThreadingHTTPServer((a.host, a.port), H).serve_forever()


if __name__ == "__main__":
    main()
