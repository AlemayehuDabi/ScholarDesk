"""The shared language list (languages.json) is the only place language codes are listed."""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from scholardesk import languages
from scholardesk.api.schemas import AppSettings
from scholardesk.llm.prompts import Prompt
from scholardesk.render.strings import STRINGS, is_rtl, strings_for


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


def test_resolve_maps_tags_to_shipped_codes() -> None:
    assert languages.resolve("pt") == "pt-BR"
    assert languages.resolve("pt_br") == "pt-BR"
    assert languages.resolve("zh-CN") == "zh-Hans"
    assert languages.resolve("fr-CA") == "fr"
    assert languages.resolve("xx") is None


def test_renderer_labels_follow_the_document_language() -> None:
    assert strings_for("pt")["references"] == STRINGS["pt-BR"]["references"]
    assert strings_for("zh-CN")["contents"] == STRINGS["zh-Hans"]["contents"]
    assert strings_for("xx") == STRINGS["en"]


def test_every_language_translates_the_not_found_replies() -> None:
    from scholardesk.rag.qa import NO_DOCUMENTS, NOT_COVERED

    for table in (NOT_COVERED, NO_DOCUMENTS):
        assert set(table) == set(languages.codes())


def test_script_fonts_put_the_documents_own_script_first() -> None:
    from scholardesk.render.fonts import script_fonts

    assert script_fonts("ja")[0] == "Noto Sans CJK JP"
    assert script_fonts("ko")[0] == "Noto Sans CJK KR"
    assert script_fonts("zh-Hans")[0] == "Noto Sans CJK SC"
    assert script_fonts("hi")[0] == "Noto Sans Devanagari"
    assert set(script_fonts("en")) == set(
        script_fonts("ja")
    )  # mixed-language text still has a font


def test_chunker_splits_chinese_and_japanese_sentences_without_spaces() -> None:
    from scholardesk.ingest.chunker import _SENTENCE

    parts = [p for p in _SENTENCE.split("今日は晴れです。明日は雨です。") if p]
    assert parts == ["今日は晴れです。", "明日は雨です。"]


def test_token_estimate_is_not_optimistic_for_other_scripts() -> None:
    from scholardesk.llm.client import estimate_tokens

    latin = estimate_tokens("a" * 100)
    for text in ("я" * 100, "あ" * 100, "한" * 100, "中" * 100, "ह" * 100):
        assert estimate_tokens(text) > latin


def test_every_language_has_a_translation_eval_case() -> None:
    from pathlib import Path

    cases = json.loads(
        (Path(__file__).resolve().parents[2] / "evals" / "refine" / "cases.json").read_text(
            encoding="utf-8"
        )
    )
    ids = {c["id"] for c in cases}
    missing = [
        f"translate_{c}" for c in languages.codes() if c != "en" and f"translate_{c}" not in ids
    ]
    assert missing == []
