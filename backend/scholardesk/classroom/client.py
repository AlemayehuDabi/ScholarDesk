"""Student side of Classroom: join a host with a code, then let the normal LLM layer talk to it. Only the
model location changes; the library, documents and embeddings stay on this device."""

from __future__ import annotations

import contextlib
import json
from typing import Any

import httpx

from scholardesk.api.deps import AppContext
from scholardesk.classroom.host import ClassroomError
from scholardesk.net import OnlineDisabled, is_private_host


def _state_path(ctx: AppContext) -> Any:
    return ctx.settings.data_dir / "classroom.json"


def load_state(ctx: AppContext) -> dict[str, Any] | None:
    p = _state_path(ctx)
    if not p.exists():
        return None
    try:
        data: dict[str, Any] = json.loads(p.read_text())
        return data if data.get("url") and data.get("token") else None
    except (ValueError, OSError):
        return None


def _save(ctx: AppContext, state: dict[str, Any] | None) -> None:
    p = _state_path(ctx)
    if state is None:
        p.unlink(missing_ok=True)
        return
    p.write_text(json.dumps(state))
    p.chmod(0o600)  # the token lets anyone with the file use the host's model


def join(ctx: AppContext, host: str, port: int, code: str, name: str) -> dict[str, Any]:
    host = host.strip()
    if not host or not is_private_host(host):
        raise ClassroomError(
            "Use the address your teacher gave you (a computer on your own network)."
        )
    url = f"http://{host}:{port}"
    try:
        with ctx.services["gate"].client(
            "lan", user_initiated=True, timeout=8.0, transport=ctx.services.get("lan_transport")
        ) as http:
            r = http.post(f"{url}/classroom/join", json={"code": code, "name": name})
    except OnlineDisabled as exc:
        raise ClassroomError(str(exc)) from exc
    except httpx.HTTPError as exc:
        raise ClassroomError(
            "Could not reach that computer. Check the address and that you are on the same network."
        ) from exc
    if r.status_code != 200:
        detail = ""
        with contextlib.suppress(ValueError):
            detail = str(r.json().get("detail", ""))
        raise ClassroomError(detail or f"The host refused the connection ({r.status_code}).")
    info = r.json()
    ctx.services["models"].connect_remote(url, info["token"], None, int(info.get("ctxSize", 4096)))
    state = {
        "url": url,
        "token": info["token"],
        "name": name,
        "hostName": info.get("hostName", host),
        "model": info.get("model", ""),
    }
    _save(ctx, state)
    return {k: v for k, v in state.items() if k != "token"}


def leave(ctx: AppContext) -> None:
    if load_state(ctx):
        ctx.services["models"].deactivate()
    _save(ctx, None)


def reconnect(ctx: AppContext) -> dict[str, Any]:
    """Use the saved host again (after the app was restarted). A host that no longer knows our token (it was
    restarted, or removed us) means joining again with the code."""
    state = load_state(ctx)
    if state is None:
        raise ClassroomError("You are not connected to a class.")
    try:
        with ctx.services["gate"].client(
            "lan", user_initiated=True, timeout=6.0, transport=ctx.services.get("lan_transport")
        ) as http:
            r = http.get(
                f"{state['url']}/v1/models", headers={"Authorization": f"Bearer {state['token']}"}
            )
    except (httpx.HTTPError, OnlineDisabled) as exc:
        raise ClassroomError(
            "The class is not reachable right now. Check that you are on the same network."
        ) from exc
    if r.status_code == 401:
        _save(ctx, None)
        raise ClassroomError(
            "The class does not know this device any more. Join again with the code."
        )
    ctx.services["models"].connect_remote(state["url"], state["token"], None, 4096)
    return {k: v for k, v in state.items() if k != "token"}


def status(ctx: AppContext) -> dict[str, Any]:
    state = load_state(ctx)
    connected = (
        bool(state)
        and ctx.services["models"].active_backend == "remote"
        and bool(
            ctx.services["llm"].model_id and str(ctx.services["llm"].model_id).startswith("remote:")
        )
    )
    return {
        "saved": bool(state),
        "connected": connected,
        **({k: v for k, v in (state or {}).items() if k != "token"}),
    }
