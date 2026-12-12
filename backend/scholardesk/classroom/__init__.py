"""Classroom mode (PRODUCT Flow E, D-007): one computer (the host) runs the model; other devices on the same
network use it. Only chat requests travel to the host; documents, the library and embeddings stay on each
student's device. (The passages a question is answered from are part of the prompt, so they do reach the host.)"""

from __future__ import annotations

import secrets

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # no 0/O/1/I/L: easy to read out and type
CODE_LENGTH = 6
DEFAULT_PORT = 8766
SERVICE_TYPE = "_scholardesk-class._tcp.local."


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(code: str) -> str:
    return "".join(c for c in code.upper() if c.isalnum())
