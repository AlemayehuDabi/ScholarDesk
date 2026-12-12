"""Thin wrapper over python-libzim: open an archive, search it, read an article as sections."""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any

from libzim.reader import Archive
from libzim.search import Query, Searcher
from libzim.suggestion import SuggestionSearcher

from scholardesk.errors import UserError
from scholardesk.packs.html import Section, clean_text, extract

_open: dict[str, Archive] = {}
_lock = threading.Lock()


class PackError(UserError):
    pass


def open_zim(path: Path) -> Archive:
    key = str(path)
    with _lock:
        if key not in _open:
            try:
                _open[key] = Archive(path)
            except Exception as exc:  # noqa: BLE001 - libzim raises RuntimeError for damaged files
                raise PackError("This file is not a valid knowledge pack (ZIM) file.") from exc
        return _open[key]


def close_zim(path: Path) -> None:
    """Forget a handle (before a pack file is deleted or replaced)."""
    with _lock:
        _open.pop(str(path), None)


def metadata(path: Path) -> dict[str, Any]:
    z = open_zim(path)

    def meta(k: str) -> str:
        try:
            return bytes(z.get_metadata(k)).decode("utf-8", "replace")
        except Exception:  # noqa: BLE001 - optional keys are simply absent
            return ""

    return {
        "title": meta("Title"),
        "description": meta("Description"),
        "language": meta("Language"),
        "articles": int(z.article_count),
        "fulltext": bool(z.has_fulltext_index),
    }


def _resolve(z: Archive, path: str) -> Any | None:
    try:
        e = z.get_entry_by_path(path)
    except KeyError:
        return None
    for _ in range(5):
        if not e.is_redirect:
            break
        e = e.get_redirect_entry()
    return None if e.is_redirect else e


def _subsets(tokens: list[str]) -> list[list[str]]:
    """Query variants, strictest first: every word, then each word left out, then single words (longest, so
    most specific, first). The pack's full-text search requires all words of a query, so a natural-language
    question needs this relaxation to find anything."""
    out = [tokens]
    if len(tokens) > 2:
        out += [tokens[:i] + tokens[i + 1 :] for i in range(len(tokens))]
    out += [[t] for t in sorted(tokens, key=len, reverse=True)]
    return out


def search(path: Path, query: str, limit: int = 6) -> list[tuple[str, str]]:
    """(article path, title), best first. Uses the pack's full-text index when it has one and its title index
    as a second source; redirects are followed and duplicates removed."""
    from scholardesk.rag.retrieve import content_tokens

    z = open_zim(path)
    tokens = list(dict.fromkeys(content_tokens(query)))[:8]
    paths: list[str] = []
    if z.has_fulltext_index and tokens:
        for words in _subsets(tokens):
            res = Searcher(z).search(Query().set_query(" ".join(words)))
            paths += [r.path for r in res.get_results(0, limit)]
            if len(dict.fromkeys(paths)) >= limit * 2:
                break
    if z.has_title_index and tokens:
        for t in [" ".join(tokens), *sorted(tokens, key=len, reverse=True)[:3]]:
            stem = (
                t[:-2] if len(t) >= 7 and " " not in t else t
            )  # "mitochondria" must find "Mitochondrion"
            sug = SuggestionSearcher(z).suggest(stem)
            paths += [r if isinstance(r, str) else r.path for r in sug.get_results(0, limit)]
    out: list[tuple[str, str]] = []
    seen: set[str] = set()
    for p in paths:
        e = _resolve(z, p)
        if e is None or e.path in seen:
            continue
        item = e.get_item()
        if not str(item.mimetype).startswith("text/html"):
            continue
        seen.add(e.path)
        out.append((e.path, e.title))
        if len(out) >= limit:
            break
    return out


def article(path: Path, article_path: str) -> tuple[str, list[Section]]:
    """(title, sections) with footnote markers removed. Raises PackError when the article is not there."""
    z = open_zim(path)
    e = _resolve(z, article_path)
    if e is None:
        raise PackError("That article is not in this pack.")
    item = e.get_item()
    if not str(item.mimetype).startswith("text/html"):
        raise PackError("That entry is not an article.")
    title, sections = extract(bytes(item.content).decode("utf-8", "replace"))
    title = e.title or title
    out = [
        Section(
            "" if s.heading.strip().lower() == title.strip().lower() else s.heading,
            clean_text(s.text),
        )
        for s in sections
    ]
    return title, [s for s in out if s.text]
