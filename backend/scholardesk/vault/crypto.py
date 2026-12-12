"""Vault cryptography: Argon2id (passphrase -> key), AES-256-GCM (data). Nothing here is clever on purpose:
a random data key encrypts everything, the passphrase only unlocks that key, so changing the passphrase never
means re-encrypting gigabytes.

File format (`LMRV1`): magic(5) | nonce_prefix(8) | chunks. Each chunk is AES-GCM(ciphertext+tag) of up to
1 MiB, with nonce = prefix + 4-byte chunk number and associated data = b"\\x01" for the last chunk else b"\\x00",
so chunks cannot be reordered, dropped or cut off without the authentication tag failing."""

from __future__ import annotations

import base64
import os
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id

from scholardesk.errors import UserError

MAGIC = b"LMRV1"
CHUNK = 1 << 20
TAG = 16
KDF_DEFAULT = {"time": 3, "memory_kib": 65536, "lanes": 2}


class VaultCryptoError(UserError):
    pass


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def unb64(s: str) -> bytes:
    return base64.b64decode(s)


def derive_key(passphrase: str, salt: bytes, params: dict[str, int] | None = None) -> bytes:
    p = {**KDF_DEFAULT, **(params or {})}
    kdf = Argon2id(
        salt=salt,
        length=32,
        iterations=int(p["time"]),
        lanes=int(p["lanes"]),
        memory_cost=int(p["memory_kib"]),
    )
    return kdf.derive(passphrase.encode("utf-8"))


def wrap_key(kek: bytes, dek: bytes) -> str:
    nonce = os.urandom(12)
    return b64(nonce + AESGCM(kek).encrypt(nonce, dek, b"scholardesk-dek"))


def unwrap_key(kek: bytes, wrapped: str) -> bytes:
    raw = unb64(wrapped)
    try:
        return AESGCM(kek).decrypt(raw[:12], raw[12:], b"scholardesk-dek")
    except InvalidTag as exc:
        raise VaultCryptoError("That passphrase is not right.") from exc


def seal_stream(src: BinaryIO, dst: BinaryIO, key: bytes) -> None:
    aes = AESGCM(key)
    prefix = os.urandom(8)
    dst.write(MAGIC + prefix)
    n = 0
    cur = src.read(CHUNK)
    while True:
        nxt = src.read(CHUNK)
        last = not nxt
        dst.write(aes.encrypt(prefix + n.to_bytes(4, "big"), cur, b"\x01" if last else b"\x00"))
        if last:
            return
        cur, n = nxt, n + 1


def unseal_stream(src: BinaryIO, dst: BinaryIO, key: bytes) -> None:
    head = src.read(len(MAGIC) + 8)
    if len(head) != len(MAGIC) + 8 or head[: len(MAGIC)] != MAGIC:
        raise VaultCryptoError("This file is not an encrypted ScholarDesk file, or it is damaged.")
    prefix = head[len(MAGIC) :]
    aes = AESGCM(key)
    n = 0
    cur = src.read(CHUNK + TAG)
    if not cur:
        raise VaultCryptoError("This encrypted file is empty or cut short.")
    while True:
        nxt = src.read(CHUNK + TAG)
        last = not nxt
        try:
            dst.write(aes.decrypt(prefix + n.to_bytes(4, "big"), cur, b"\x01" if last else b"\x00"))
        except InvalidTag as exc:
            raise VaultCryptoError("An encrypted file was changed or damaged.") from exc
        if last:
            return
        cur, n = nxt, n + 1


def seal_file(src: Path, dst: Path, key: bytes) -> None:
    """Encrypt `src` into `dst` atomically (a half-written file is never left at `dst`)."""
    tmp = dst.with_name(dst.name + ".part")
    try:
        with src.open("rb") as fi, tmp.open("wb") as fo:
            seal_stream(fi, fo, key)
            fo.flush()
            os.fsync(fo.fileno())
        tmp.replace(dst)
    finally:
        tmp.unlink(missing_ok=True)


def unseal_file(
    src: Path, dst: Path, key: bytes, on_done: Callable[[], None] | None = None
) -> None:
    tmp = dst.with_name(dst.name + ".part")
    try:
        with src.open("rb") as fi, tmp.open("wb") as fo:
            unseal_stream(fi, fo, key)
        tmp.chmod(0o600)
        tmp.replace(dst)
    finally:
        tmp.unlink(missing_ok=True)
    if on_done:
        on_done()


def wipe(path: Path) -> None:
    """Overwrite then delete a file. (On SSDs and journalling filesystems this is best effort; the real
    protection is that nothing sensitive is on disk unencrypted while locked.)"""
    try:
        size = path.stat().st_size
        with path.open("r+b") as f:
            f.write(b"\x00" * min(size, 8 << 20))
            f.flush()
            os.fsync(f.fileno())
    except OSError:
        pass
    path.unlink(missing_ok=True)
