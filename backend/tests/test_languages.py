"""The shared language list (languages.json) is the only place language codes are listed."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from scholardesk import languages
from scholardesk.api.schemas import AppSettings
from scholardesk.llm.prompts import Prompt
from scholardesk.render.strings import STRINGS, is_rtl


def test_list_is_well_formed() -> None:
    langs = languages.languages()
    assert langs[0].code == "en"  # English is the reference language
    assert len({lang.code for lang in langs}) == len(langs)
    assert all(lang.dir in ("ltr", "rtl") and lang.name and lang.english_name for lang in langs)


def test_every_language_has_generated_file_labels() -> None:
    for code in languages.codes():
        assert set(STRINGS[code]) == set(STRINGS["en"]), code


def test_direction_matches_renderer_rtl_set() -> None:
    for lang in languages.languages():
        assert is_rtl(lang.code) == (lang.dir == "rtl"), lang.code


def test_settings_only_accept_listed_languages() -> None:
    for code in languages.codes():
        assert AppSettings(language=code).language == code
    with pytest.raises(ValidationError):
        AppSettings(language="xx")


def test_prompts_name_the_language_in_english() -> None:
    p = Prompt("t", "t", 1, ("language",), "text", "Write in {{ language_name }}.")
    for lang in languages.languages():
        assert p.render(language=lang.code) == f"Write in {lang.english_name}."


def test_error_catalog_covers_every_language() -> None:
    from scholardesk.i18n_errors import CATALOG

    data = json.loads(CATALOG.read_text(encoding="utf-8"))
    missing = [
        (code, m)
        for code in languages.codes()
        if code != "en"
        for m, v in data["messages"].items()
        if code not in v
    ]
    assert missing == []
