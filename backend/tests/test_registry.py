from __future__ import annotations

from typing import Protocol, runtime_checkable

import pytest

from scholardesk.registry import REGISTRIES, Registry, RegistryError, describe_registries, registry


@runtime_checkable
class Greeter(Protocol):
    def greet(self) -> str: ...


def make() -> Registry[type]:
    return Registry("greeters", protocol=Greeter)


def test_register_as_decorator_and_direct() -> None:
    r = make()

    @r.register("en", label="English", langs=("en",))
    class En:
        def greet(self) -> str:
            return "hello"

    class Fr:
        def greet(self) -> str:
            return "bonjour"

    r.register("fr", Fr, aliases=("francais",), priority=5)
    assert r.get("en") is En and r.get("francais") is Fr
    assert r.create("fr").greet() == "bonjour"
    assert r.keys() == ["fr", "en"]  # priority first, then key
    assert "francais" in r and "de" not in r and len(r) == 2


def test_unknown_and_duplicate_keys_are_clear_errors() -> None:
    r = make()
    r.register("a", type("A", (), {"greet": lambda s: "x"}))
    with pytest.raises(RegistryError, match="unknown key 'b'.*registered: a"):
        r.get("b")
    with pytest.raises(RegistryError, match="already registered"):
        r.register("a", type("A2", (), {"greet": lambda s: "y"}))
    r.register("a", type("A3", (), {"greet": lambda s: "z"}), replace=True)
    assert r.get_or_none("zzz") is None


def test_protocol_is_enforced_on_register() -> None:
    r = make()
    with pytest.raises(RegistryError, match="does not satisfy Greeter"):
        r.register("bad", type("Bad", (), {}))


def test_find_by_metadata_scalars_and_collections() -> None:
    r: Registry[object] = Registry("parsers")
    r.register("pdf", object(), exts=(".pdf",), mimes=("application/pdf",), cost=1)
    r.register("txt", object(), exts=(".txt", ".md"), cost=1)
    r.register("ocr", object(), exts=(".png", ".jpg"), cost=9, priority=2)
    assert [e.key for e in r.find(ext=".md")] == ["txt"]
    assert [e.key for e in r.find(mime="application/pdf")] == ["pdf"]
    assert [e.key for e in r.find(cost=1)] == ["pdf", "txt"]
    assert r.best(ext=".png").key == "ocr"  # type: ignore[union-attr]
    assert r.best(ext=".zzz") is None
    assert [e.key for e in r.find(lambda e: e.meta["cost"] > 5)] == ["ocr"]


def test_temporary_isolates_registrations() -> None:
    r: Registry[object] = Registry("x")
    r.register("keep", object())
    with r.temporary():
        r.register("tmp", object())
        assert "tmp" in r
    assert "tmp" not in r and "keep" in r


def test_autodiscover_imports_every_module(tmp_path, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    pkg = tmp_path / "plug_pkg"
    pkg.mkdir()
    (pkg / "__init__.py").write_text("")
    (pkg / "one.py").write_text(
        "from scholardesk.registry import registry\nregistry('auto').register('one', 1)\n"
    )
    (pkg / "two.py").write_text(
        "from scholardesk.registry import registry\nregistry('auto').register('two', 2)\n"
    )
    monkeypatch.syspath_prepend(str(tmp_path))
    reg = registry("auto")
    assert sorted(reg.autodiscover("plug_pkg")) == ["plug_pkg.one", "plug_pkg.two"]
    assert reg.keys() == ["one", "two"]
    REGISTRIES.pop("auto")


def test_describe_registries_lists_public_metadata() -> None:
    r = registry("describe_me")
    r.register("k", object(), label="Nice", kind="demo", secret=object())
    d = describe_registries()["describe_me"][0]
    assert d["label"] == "Nice" and d["kind"] == "demo" and "secret" not in d
    REGISTRIES.pop("describe_me")


def test_entry_point_plugins_are_loaded_once_and_bad_ones_skipped(monkeypatch) -> None:  # type: ignore[no-untyped-def]
    import scholardesk.registry as mod

    class EP:
        def __init__(self, name: str, value: object, fail: bool = False) -> None:
            self.name, self._v, self._fail = name, value, fail

        def load(self) -> object:
            if self._fail:
                raise ImportError("broken plugin")
            return self._v

    calls = {"n": 0}

    def fake_entry_points(group: str):  # type: ignore[no-untyped-def]
        calls["n"] += 1
        assert group == "scholardesk.thirdparty"
        return [EP("good", "G"), EP("bad", None, fail=True)]

    monkeypatch.setattr(mod, "entry_points", fake_entry_points)
    r: Registry[str] = Registry("thirdparty")
    assert r.get("good") == "G" and "bad" not in r
    r.keys()
    assert calls["n"] == 1
