"""Pydantic models shared by several routers."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

from scholardesk.languages import is_supported


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    version: str
    schema_version: int
    vector_search: bool
    embed_model: str | None = None


class JobRef(BaseModel):
    jobId: str


class JobInfo(BaseModel):
    id: str
    kind: str
    status: Literal["queued", "running", "done", "error", "cancelled"]
    progress: float
    message: str = ""
    result: Any | None = None
    error: str | None = None


class AppSettings(BaseModel):
    language: str = "en"  # a code from languages.json
    theme: Literal["light", "dark", "system"] = "system"
    text_scale: float = Field(1.0, ge=0.9, le=1.5)
    dyslexia_font: bool = False
    online_enabled: bool = True  # D-023: online first (PRODUCT 4.5); the user can switch it off
    contact_email: str = ""  # optional, only sent to providers that ask for it
    default_citation_style: Literal["apa", "mla", "ieee", "harvard"] = "apa"
    onboarding_done: bool = False
    ui_language_confirmed: bool = False
    telemetry: bool = False
    feature_flags: dict[str, bool] = Field(default_factory=dict)

    @field_validator("language")
    @classmethod
    def _known_language(cls, value: str) -> str:
        if not is_supported(value):
            raise ValueError(f"unsupported language: {value}")
        return value


class ErrorBody(BaseModel):
    detail: str


class ModelIdBody(BaseModel):
    id: str


class ImportBody(BaseModel):
    path: str
    name: str | None = None


class ConnectBody(BaseModel):
    url: str
    token: str = ""
    model: str | None = None


class ChatCreate(BaseModel):
    mode: str = "free"
    scope: dict[str, Any] = Field(default_factory=dict)
    title: str | None = None
    project_id: str | None = None


class MessageBody(BaseModel):
    text: str = Field(min_length=1, max_length=20000)


class ProjectBody(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class Project(BaseModel):
    id: str
    name: str
    created_at: str
