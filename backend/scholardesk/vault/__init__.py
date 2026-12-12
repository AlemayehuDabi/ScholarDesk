"""Optional encrypted vault and app lock (PRODUCT 4.8, IMPLEMENTATION §9.7).

What is protected: while the vault is LOCKED (app closed, idle, or locked by hand) the database and the original
files of the library are only on disk as AES-256-GCM files, and the plain working copies, the page-image cache and
the staging exports are deleted. The key is derived from a passphrase with Argon2id; a random data key does the
encrypting, so changing the passphrase is instant. While UNLOCKED a decrypted working copy exists in a private
folder (data_dir/runtime), like any app that has your documents open; it is re-sealed every minute so a crash
loses at most that, and any leftover from a crash is sealed again at the next unlock.

Not protected: files the user saves elsewhere (exports, backups), and what the operating system may keep (swap,
file-system journals, SSD wear levelling). The passphrase cannot be recovered: forgetting it means the data is
gone. Disk encryption of the whole drive is still recommended for a stolen-laptop threat model."""

from __future__ import annotations

import contextlib
import json
import os
import shutil
import sqlite3
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from scholardesk.errors import UserError
from scholardesk.vault import crypto

MIN_PASSPHRASE = 8
MAX_FAILS = 5
LOCKOUT_S = 30.0


class VaultError(UserError):
    pass


class Vault:
    def __init__(self, settings: Any, *, checkpoint_s: float = 60.0) -> None:
        self.settings = settings
        self.dek: bytes | None = None
        self.checkpoint_s = checkpoint_s
        self._lock = threading.RLock()
        self._fails: list[float] = []
        self._timer: threading.Timer | None = None
        self._stat: tuple[float, int] | None = None
        self.on_open: Callable[[], None] | None = (
            None  # set by the app: migrate/index after the DB opens
        )
        self._jobs: Any = None
        self._db: Any = None

    def bind(self, db: Any, jobs: Any) -> None:
        self._db, self._jobs = db, jobs

    # -- state ------------------------------------------------------------------------------------------------
    def _meta(self) -> dict[str, Any]:
        try:
            data: dict[str, Any] = json.loads(self.settings.vault_path.read_text())
            return data
        except (OSError, ValueError):
            return {}

    def _write_meta(self, meta: dict[str, Any]) -> None:
        p = self.settings.vault_path
        tmp = p.with_name(p.name + ".tmp")
        tmp.write_text(json.dumps(meta, indent=2))
        tmp.chmod(0o600)
        tmp.replace(p)

    @property
    def enabled(self) -> bool:
        return bool(self.settings.vault_enabled)

    @property
    def locked(self) -> bool:
        return self.enabled and self.dek is None

    def status(self) -> dict[str, Any]:
        m = self._meta()
        return {
            "enabled": self.enabled,
            "locked": self.locked,
            "idleMinutes": int(m.get("idleMinutes", 10)),
            "minLength": MIN_PASSPHRASE,
            "recoveryPossible": False,
        }

    def require_key(self) -> bytes:
        if self.dek is None:
            raise VaultError("The vault is locked.")
        return self.dek

    # -- paths ------------------------------------------------------------------------------------------------
    @property
    def runtime(self) -> Path:
        return Path(self.settings.runtime_dir)

    @property
    def cache(self) -> Path:
        return self.runtime / "cache"

    def _originals(self) -> Path:
        return Path(self.settings.workspace_dir / "files" / "originals")

    def _scrub(self) -> None:
        """Remove everything derived from the user's documents that is not encrypted."""
        for sub in ("files/derived", "exports"):
            d = self.settings.workspace_dir / sub
            if d.exists():
                for f in d.rglob("*"):
                    if f.is_file():
                        crypto.wipe(f)
                shutil.rmtree(d, ignore_errors=True)
            d.mkdir(parents=True, exist_ok=True)

    def _wipe_runtime(self) -> None:
        if self.runtime.exists():
            for f in self.runtime.rglob("*"):
                if f.is_file():
                    crypto.wipe(f)
            shutil.rmtree(self.runtime, ignore_errors=True)

    def _private_runtime(self) -> None:
        self.cache.mkdir(parents=True, exist_ok=True)
        for d in (self.runtime.parent, self.runtime, self.cache):
            d.chmod(0o700)

    def _rate_limit(self) -> None:
        now = time.monotonic()
        self._fails = [t for t in self._fails if now - t < LOCKOUT_S]
        if len(self._fails) >= MAX_FAILS:
            raise VaultError("Too many wrong passphrases. Wait half a minute and try again.")

    # -- sealing the database -----------------------------------------------------------------------------------
    def _seal_db(self, key: bytes) -> None:
        """Encrypt a consistent snapshot of the live database into the sealed file."""
        snap = self.runtime / "snapshot.db"
        snap.parent.mkdir(parents=True, exist_ok=True)
        with self._db._lock:
            dest = sqlite3.connect(snap)
            try:
                self._db.conn.backup(dest)
            finally:
                dest.close()
        crypto.seal_file(snap, self.settings.sealed_db_path, key)
        crypto.wipe(snap)

    def _db_signature(self) -> tuple[float, int]:
        p = Path(self._db.path)
        wal = Path(self._db.path + "-wal")
        return (
            max(p.stat().st_mtime if p.exists() else 0, wal.stat().st_mtime if wal.exists() else 0),
            wal.stat().st_size if wal.exists() else 0,
        )

    def checkpoint(self) -> bool:
        """Seal the working database if it changed since the last seal. Returns True when it sealed."""
        with self._lock:
            if self.dek is None or not self._db.is_open:
                return False
            sig = self._db_signature()
            if sig == self._stat:
                return False
            self._seal_db(self.dek)
            self._stat = self._db_signature()
            return True

    def _schedule(self) -> None:
        if self.checkpoint_s <= 0:
            return

        def tick() -> None:
            with contextlib.suppress(Exception):
                self.checkpoint()
            with self._lock:
                if self.dek is not None:
                    self._schedule()

        self._timer = threading.Timer(self.checkpoint_s, tick)
        self._timer.daemon = True
        self._timer.start()

    def _stop_timer(self) -> None:
        if self._timer is not None:
            self._timer.cancel()
            self._timer = None

    # -- turning the vault on -------------------------------------------------------------------------------------
    def enable(
        self,
        passphrase: str,
        idle_minutes: int = 10,
        progress: Callable[[float, str], None] | None = None,
    ) -> None:
        say = progress or (lambda f, m: None)
        if len(passphrase) < MIN_PASSPHRASE:
            raise VaultError(f"Use a passphrase of at least {MIN_PASSPHRASE} characters.")
        with self._lock:
            if self.enabled:
                raise VaultError("The vault is already on.")
            say(0.02, "Preparing the key")
            salt, dek = os.urandom(16), os.urandom(32)
            kek = crypto.derive_key(passphrase, salt)
            meta = {
                "version": 1,
                "enabled": True,
                "kdf": {"name": "argon2id", **crypto.KDF_DEFAULT, "salt": crypto.b64(salt)},
                "wrapped": crypto.wrap_key(kek, dek),
                "idleMinutes": max(0, min(240, idle_minutes)),
            }
            say(0.1, "Protecting the database")
            plain_db = Path(self._db.path)
            self._db.close()
            self.runtime.mkdir(parents=True, exist_ok=True)
            self._private_runtime()
            live = self.settings.runtime_dir / "scholardesk.db"
            shutil.move(str(plain_db), live)  # the working copy moves into the private folder
            for ext in ("-wal", "-shm"):
                side = Path(str(plain_db) + ext)
                if side.exists():
                    shutil.move(str(side), str(live) + ext)
            self.dek = dek  # set first: once vault.json exists the vault must not look locked
            self._write_meta(meta)  # from here db_path points at the runtime copy
            self._db.path = str(live)
            self._db.open()
            self._seal_db(dek)
            say(0.3, "Encrypting your files")
            originals = [
                f for f in self._originals().glob("*") if f.is_file() and f.suffix != ".enc"
            ]
            for i, f in enumerate(originals):
                self._protect_file(f, dek)
                say(0.3 + 0.65 * (i + 1) / max(1, len(originals)), "Encrypting your files")
            self._scrub()
            self._stat = self._db_signature()
            self._schedule()
            say(1.0, "Vault is on")

    def _protect_file(self, path: Path, key: bytes) -> None:
        """Encrypt one original next to itself and keep the plain copy only in the private cache."""
        enc = path.with_name(path.name + ".enc")
        crypto.seal_file(path, enc, key)
        self._private_runtime()
        target = self.cache / path.name
        shutil.move(str(path), target)
        target.chmod(0o600)

    # -- unlocking / locking ---------------------------------------------------------------------------------------
    def _open_key(self, passphrase: str) -> bytes:
        m = self._meta()
        if not m:
            raise VaultError("The vault is not set up.")
        self._rate_limit()
        kdf = m["kdf"]
        try:
            kek = crypto.derive_key(
                passphrase,
                crypto.unb64(kdf["salt"]),
                {"time": kdf["time"], "memory_kib": kdf["memory_kib"], "lanes": kdf["lanes"]},
            )
            return crypto.unwrap_key(kek, m["wrapped"])
        except crypto.VaultCryptoError:
            self._fails.append(time.monotonic())
            time.sleep(0.4)  # slows down guessing
            raise

    def unlock(self, passphrase: str) -> None:
        with self._lock:
            if not self.enabled:
                raise VaultError("The vault is not on.")
            if self.dek is not None:
                return
            dek = self._open_key(passphrase)
            self._fails.clear()
            self.runtime.mkdir(parents=True, exist_ok=True)
            self._private_runtime()
            live = self.runtime / "scholardesk.db"
            sealed = self.settings.sealed_db_path
            if live.exists() and sealed.exists() and live.stat().st_mtime > sealed.stat().st_mtime:
                pass  # the app was killed while unlocked: the working copy is newer, keep it and seal it below
            elif sealed.exists():
                crypto.unseal_file(sealed, live, dek)
            self._db.path = str(live)
            self._db.open()
            self.dek = dek
            if self.on_open:
                self.on_open()
            self._seal_db(dek)  # also folds in a crash leftover
            self._stat = self._db_signature()
            self._schedule()

    def lock(self, force: bool = False) -> None:
        with self._lock:
            if not self.enabled or self.dek is None:
                return
            if self._jobs is not None and self._jobs.active():
                if not force:
                    n = len(self._jobs.active())
                    raise VaultError(
                        f"{n} task(s) are still running. Wait for them to finish, or stop them and lock."
                    )
                if not self._jobs.cancel_all(10.0):
                    raise VaultError("A task did not stop in time. Try again in a moment.")
            self._stop_timer()
            self._seal_db(self.dek)
            self._db.close()
            self.dek = None
            self._stat = None
            self._wipe_runtime()
            self._scrub()

    def shutdown(self) -> None:
        """App is closing: lock (seals and wipes) so nothing readable stays on disk."""
        with contextlib.suppress(Exception):
            self.lock(force=True)

    # -- passphrase, turning off --------------------------------------------------------------------------------------
    def change_passphrase(self, old: str, new: str) -> None:
        if len(new) < MIN_PASSPHRASE:
            raise VaultError(f"Use a passphrase of at least {MIN_PASSPHRASE} characters.")
        with self._lock:
            dek = self._open_key(old)
            m = self._meta()
            salt = os.urandom(16)
            kek = crypto.derive_key(new, salt)
            m["kdf"] = {**m["kdf"], "salt": crypto.b64(salt)}
            m["wrapped"] = crypto.wrap_key(kek, dek)
            self._write_meta(m)

    def set_idle(self, minutes: int) -> None:
        m = self._meta()
        m["idleMinutes"] = max(0, min(240, minutes))
        self._write_meta(m)

    def disable(
        self, passphrase: str, progress: Callable[[float, str], None] | None = None
    ) -> None:
        say = progress or (lambda f, m: None)
        with self._lock:
            if not self.enabled:
                raise VaultError("The vault is not on.")
            dek = self._open_key(passphrase)
            if self.dek is None:  # turn it off from the locked state: open first
                self.unlock(passphrase)
            self._stop_timer()
            say(0.05, "Decrypting your files")
            encs = list(self._originals().glob("*.enc"))
            for i, enc in enumerate(encs):
                plain = enc.with_suffix("")
                crypto.unseal_file(enc, plain, dek)
                crypto.wipe(enc)
                say(0.05 + 0.8 * (i + 1) / max(1, len(encs)), "Decrypting your files")
            say(0.9, "Restoring the database")
            self._db.close()
            home = Path(self.settings.workspace_dir / "scholardesk.db")
            live = self.runtime / "scholardesk.db"
            shutil.move(str(live), home)
            for ext in ("-wal", "-shm"):
                side = Path(str(live) + ext)
                if side.exists():
                    shutil.move(str(side), str(home) + ext)
            crypto.wipe(self.settings.sealed_db_path)
            self.settings.vault_path.unlink()
            self.dek = None
            self._wipe_runtime()
            self._db.path = str(home)
            self._db.open()
            say(1.0, "Vault is off")
