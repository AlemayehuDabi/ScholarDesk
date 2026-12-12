from __future__ import annotations

from fastapi.testclient import TestClient

from scholardesk.api.app import create_app
from scholardesk.config import Settings


def test_health_is_public_and_reports_schema(settings: Settings) -> None:
    with TestClient(create_app(settings)) as c:
        r = c.get("/api/v1/health")
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "ok"
        assert body["schema_version"] >= 1
        assert body["vector_search"] is True


def test_everything_else_requires_token(settings: Settings) -> None:
    with TestClient(create_app(settings)) as c:
        assert c.get("/api/v1/settings").status_code == 401
        assert (
            c.get("/api/v1/settings", headers={"Authorization": "Bearer nope"}).status_code == 401
        )
        assert (
            c.get("/api/v1/settings", headers={"Authorization": "Bearer test-token"}).status_code
            == 200
        )


def test_settings_roundtrip_and_online_off_by_default(client: TestClient) -> None:
    got = client.get("/api/v1/settings").json()
    assert got["online_enabled"] is False and got["telemetry"] is False and got["language"] == "en"
    got["language"] = "ar"
    got["text_scale"] = 1.25
    assert client.put("/api/v1/settings", json=got).status_code == 200
    again = client.get("/api/v1/settings").json()
    assert again["language"] == "ar" and again["text_scale"] == 1.25


def test_settings_validation(client: TestClient) -> None:
    bad = client.get("/api/v1/settings").json()
    bad["text_scale"] = 3
    assert client.put("/api/v1/settings", json=bad).status_code == 422
