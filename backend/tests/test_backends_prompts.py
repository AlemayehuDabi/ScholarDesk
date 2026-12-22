from __future__ import annotations

import pytest

from scholardesk.config import Settings
from scholardesk.llm.backends import (
    LLM_BACKENDS,
    BackendError,
    BackendStatus,
    ModelSpec,
    OllamaBackend,
    StartResult,
)
from scholardesk.llm.prompts import all_prompt_names, load_prompt, render
from scholardesk.llm.testing import ScriptedLLM
from scholardesk.models.manager import ModelError, ModelManager
from scholardesk.net import OnlineGate
from scholardesk.registry import RegistryError

from .helpers import hardware


def test_a_new_backend_is_one_class_and_a_decorator(tmp_path) -> None:  # type: ignore[no-untyped-def]
    """Extensibility proof: register a vendor without touching ModelManager or any other core code."""
    from scholardesk.llm.handle import LLMHandle

    with LLM_BACKENDS.temporary():

        @LLM_BACKENDS.register("acme", label="Acme Cloud", loads_files=False, priority=-20)
        class AcmeBackend:
            key = "acme"
            running = False

            def __init__(self, settings: Settings) -> None:
                self.settings = settings

            def detect(self) -> BackendStatus:
                return BackendStatus(True, "ok")

            def models(self) -> list[str]:
                return ["acme-large"]

            def start(self, spec: ModelSpec, hw):  # type: ignore[no-untyped-def]
                return StartResult(ScriptedLLM().when("", "hello from acme"), 2048)

            def stop(self) -> None: ...

            def log_tail(self) -> str:
                return ""

        s = Settings(data_dir=tmp_path)
        s.ensure_dirs()
        llm = LLMHandle()
        mm = ModelManager(s, OnlineGate(lambda: False), llm, hardware=lambda: hardware())
        assert "acme" in {v.key for v in mm.backend_views()}
        assert [m.id for m in mm.installed()] == [
            "acme:acme-large"
        ]  # discovered through the registry
        mm.activate("acme:acme-large")
        assert llm.model_id == "acme:acme-large" and llm.ctx_size == 2048
        assert llm.chat([{"role": "user", "content": "hi"}]).strip() == "hello from acme"
    assert "acme" not in LLM_BACKENDS


def test_the_status_says_which_model_is_still_loading(tmp_path) -> None:  # type: ignore[no-untyped-def]
    """The last model starts by itself with the app: until it is ready, nobody should be told to choose one."""
    from scholardesk.llm.handle import LLMHandle

    seen: list[tuple[str | None, str | None]] = []
    with LLM_BACKENDS.temporary():

        @LLM_BACKENDS.register("slow", label="Slow", loads_files=False, priority=-20)
        class SlowBackend:
            key = "slow"
            running = False
            fails = False

            def __init__(self, settings: Settings) -> None: ...

            def detect(self) -> BackendStatus:
                return BackendStatus(True, "ok")

            def models(self) -> list[str]:
                return ["m"]

            def start(self, spec: ModelSpec, hw):  # type: ignore[no-untyped-def]
                st = mm.engine_status()
                seen.append((st.loading, st.model_id))
                if SlowBackend.fails:
                    raise BackendError("broken file")
                return StartResult(ScriptedLLM(), 2048)

            def stop(self) -> None: ...

            def log_tail(self) -> str:
                return ""

        s = Settings(data_dir=tmp_path)
        s.ensure_dirs()
        mm = ModelManager(s, OnlineGate(lambda: False), LLMHandle(), hardware=lambda: hardware())
        assert mm.engine_status().loading is None
        mm.activate("slow:m")
        assert seen == [("slow:m", None)]
        assert (mm.engine_status().loading, mm.engine_status().model_id) == (None, "slow:m")
        SlowBackend.fails = True
        with pytest.raises(ModelError, match="broken file"):
            mm.activate("slow:m")
        assert (mm.engine_status().loading, mm.engine_status().model_id) == (None, None)


def test_backend_protocol_is_enforced() -> None:
    with LLM_BACKENDS.temporary(), pytest.raises(RegistryError, match="does not satisfy"):
        LLM_BACKENDS.register("broken", type("Broken", (), {"key": "broken"}))


def test_ollama_detection_off_by_default_in_tests(tmp_path) -> None:  # type: ignore[no-untyped-def]
    b = OllamaBackend(Settings(data_dir=tmp_path))
    assert b.detect().available is False and b.models() == []


def test_every_prompt_has_front_matter_and_renders() -> None:
    names = all_prompt_names()
    assert "free_chat" in names
    for n in names:
        p = load_prompt(n)
        assert p.purpose and p.version >= 1 and p.output
        vars = {i: "x" for i in p.inputs}
        assert p.render(**vars)


def test_prompts_use_the_users_language() -> None:
    assert "French" in render("free_chat", language="fr")
    assert "Arabic" in render("free_chat", language="ar")
    with pytest.raises(KeyError):
        load_prompt("free_chat").render()
