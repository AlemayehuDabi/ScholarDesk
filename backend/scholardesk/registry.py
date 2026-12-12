"""Generic plugin registry. Every extension point in ScholarDesk (LLM backends, embedders, file parsers,
OCR engines, renderers, research providers, citation styles, chat modes, quick actions, API routers…)
is a `Registry`, so adding a provider is one new file with a decorator, never an edit to core code.

    PARSERS = registry("parsers", protocol=Parser)

    @PARSERS.register("pdf", mimes=("application/pdf",), exts=(".pdf",))
    class PdfParser: ...

    PARSERS.get("pdf")            # the registered object
    PARSERS.create("pdf", ...)    # instantiate (classes/factories)
    PARSERS.find(ext=".pdf")      # metadata lookup (values may be scalars or tuples)

Third parties can ship providers as packages exposing an entry point in group `scholardesk.<registry name>`;
`Registry.load_plugins()` imports them. Built-ins are discovered with `autodiscover("package.path")`.
"""

from __future__ import annotations

import importlib
import pkgutil
import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from importlib.metadata import entry_points
from typing import Any, overload


class RegistryError(KeyError):
    """Unknown key, duplicate key, or an object that does not satisfy the registry's protocol."""

    def __str__(self) -> str:  # KeyError would repr() the message
        return str(self.args[0]) if self.args else ""


@dataclass(frozen=True)
class Entry[T]:
    key: str
    obj: T
    meta: dict[str, Any] = field(default_factory=dict)
    priority: int = 0  # higher wins in find()/best()

    @property
    def label(self) -> str:
        return str(self.meta.get("label") or self.key)


class Registry[T]:
    def __init__(
        self,
        name: str,
        *,
        protocol: type | None = None,
        validate: Callable[[Any], None] | None = None,
        entry_point_group: str | None = None,
    ) -> None:
        self.name = name
        self.protocol = protocol  # a runtime_checkable Protocol, checked on register
        self._validate = validate
        self.entry_point_group = entry_point_group or f"scholardesk.{name}"
        self._entries: dict[str, Entry[T]] = {}
        self._aliases: dict[str, str] = {}
        self._lock = threading.RLock()
        self._plugins_loaded = False

    # -- registration ------------------------------------------------------------------------
    @overload
    def register(
        self,
        key: str,
        obj: T,
        *,
        aliases: tuple[str, ...] = ...,
        replace: bool = ...,
        priority: int = ...,
        **meta: Any,
    ) -> T: ...
    @overload
    def register(
        self,
        key: str,
        obj: None = ...,
        *,
        aliases: tuple[str, ...] = ...,
        replace: bool = ...,
        priority: int = ...,
        **meta: Any,
    ) -> Callable[[T], T]: ...
    def register(
        self,
        key: str,
        obj: T | None = None,
        *,
        aliases: tuple[str, ...] = (),
        replace: bool = False,
        priority: int = 0,
        **meta: Any,
    ) -> T | Callable[[T], T]:
        def do(target: T) -> T:
            self._check(target)
            with self._lock:
                if key in self._entries and not replace:
                    raise RegistryError(f"{self.name}: {key!r} is already registered")
                self._entries[key] = Entry(key, target, dict(meta), priority)
                for a in aliases:
                    self._aliases[a] = key
            return target

        return do(obj) if obj is not None else do

    def _check(self, target: Any) -> None:
        if self.protocol is not None and not _satisfies(target, self.protocol):
            raise RegistryError(
                f"{self.name}: {target!r} does not satisfy {self.protocol.__name__}"
            )
        if self._validate:
            self._validate(target)

    def unregister(self, key: str) -> None:
        with self._lock:
            self._entries.pop(self._resolve(key), None)

    # -- lookup ------------------------------------------------------------------------------
    def _resolve(self, key: str) -> str:
        return self._aliases.get(key, key)

    def entry(self, key: str) -> Entry[T]:
        self.load_plugins()
        try:
            return self._entries[self._resolve(key)]
        except KeyError:
            known = ", ".join(sorted(self._entries)) or "none"
            raise RegistryError(f"{self.name}: unknown key {key!r} (registered: {known})") from None

    def get(self, key: str) -> T:
        return self.entry(key).obj

    def get_or_none(self, key: str) -> T | None:
        try:
            return self.get(key)
        except RegistryError:
            return None

    def create(self, key: str, *args: Any, **kwargs: Any) -> Any:
        """Instantiate a registered class/factory."""
        obj = self.get(key)
        if not callable(obj):
            raise RegistryError(f"{self.name}: {key!r} is not callable")
        return obj(*args, **kwargs)

    def __contains__(self, key: object) -> bool:
        self.load_plugins()
        return isinstance(key, str) and self._resolve(key) in self._entries

    def __iter__(self) -> Iterator[str]:
        return iter(self.keys())

    def __len__(self) -> int:
        self.load_plugins()
        return len(self._entries)

    def entries(self) -> list[Entry[T]]:
        """All entries, highest priority first, then by key (stable, so UIs list consistently)."""
        self.load_plugins()
        return sorted(self._entries.values(), key=lambda e: (-e.priority, e.key))

    def keys(self) -> list[str]:
        return [e.key for e in self.entries()]

    def items(self) -> list[tuple[str, T]]:
        return [(e.key, e.obj) for e in self.entries()]

    def meta(self, key: str) -> dict[str, Any]:
        return dict(self.entry(key).meta)

    def find(
        self, predicate: Callable[[Entry[T]], bool] | None = None, **match: Any
    ) -> list[Entry[T]]:
        """Entries whose metadata matches. A metadata value that is a tuple/list/set matches if it
        contains the wanted value, e.g. find(ext=".pdf") matches meta exts=(".pdf",)."""
        out = []
        for e in self.entries():
            if predicate and not predicate(e):
                continue
            ok = True
            for k, want in match.items():
                have = e.meta.get(k) if k in e.meta else e.meta.get(k + "s")
                if isinstance(have, (tuple, list, set, frozenset)):
                    ok = want in have
                else:
                    ok = have == want
                if not ok:
                    break
            if ok:
                out.append(e)
        return out

    def best(
        self, predicate: Callable[[Entry[T]], bool] | None = None, **match: Any
    ) -> Entry[T] | None:
        found = self.find(predicate, **match)
        return found[0] if found else None

    # -- discovery ---------------------------------------------------------------------------
    def load_plugins(self) -> None:
        """Import third-party packages that advertise providers via entry points (once)."""
        if self._plugins_loaded:
            return
        self._plugins_loaded = True
        try:
            eps = entry_points(group=self.entry_point_group)
        except Exception:  # noqa: BLE001 - a broken environment must not break startup
            return
        for ep in eps:
            try:
                loaded = ep.load()
            except Exception:  # noqa: BLE001 - a bad plugin is skipped, never fatal
                continue
            if (
                ep.name not in self._entries
                and loaded is not None
                and not isinstance(loaded, type(importlib))
            ):
                try:
                    self.register(ep.name, loaded)
                except RegistryError:
                    continue

    def autodiscover(self, package: str) -> list[str]:
        """Import every submodule of `package` so their @register decorators run. Dropping a new
        file into the package is all it takes to add a provider."""
        pkg = importlib.import_module(package)
        imported: list[str] = []
        for mod in pkgutil.iter_modules(pkg.__path__, prefix=package + "."):
            importlib.import_module(mod.name)
            imported.append(mod.name)
        return imported

    # -- tests -------------------------------------------------------------------------------
    @contextmanager
    def temporary(self) -> Iterator[Registry[T]]:
        """Isolate registrations made inside the block (for tests)."""
        with self._lock:
            saved_entries, saved_aliases = dict(self._entries), dict(self._aliases)
        try:
            yield self
        finally:
            with self._lock:
                self._entries, self._aliases = saved_entries, saved_aliases


def _satisfies(target: Any, protocol: type) -> bool:
    """Classes are checked structurally by attribute, instances with isinstance (runtime protocols)."""
    attrs = getattr(protocol, "__protocol_attrs__", None)
    if attrs is None:  # not a Protocol: plain base class
        return isinstance(target, protocol) or (
            isinstance(target, type) and issubclass(target, protocol)
        )
    return all(hasattr(target, a) for a in attrs)


REGISTRIES: dict[str, Registry[Any]] = {}


def registry(
    name: str,
    *,
    protocol: type | None = None,
    validate: Callable[[Any], None] | None = None,
    entry_point_group: str | None = None,
) -> Registry[Any]:
    """Create (or return the existing) named registry and record it for introspection."""
    if name not in REGISTRIES:
        REGISTRIES[name] = Registry(
            name, protocol=protocol, validate=validate, entry_point_group=entry_point_group
        )
    return REGISTRIES[name]


def describe_registries() -> dict[str, list[dict[str, Any]]]:
    """For diagnostics and UIs: every registry and its entries' public metadata."""
    return {
        name: [
            {
                "key": e.key,
                "label": e.label,
                "priority": e.priority,
                **{
                    k: v
                    for k, v in e.meta.items()
                    if isinstance(v, (str, int, float, bool, tuple, list))
                },
            }
            for e in reg.entries()
        ]
        for name, reg in sorted(REGISTRIES.items())
    }
