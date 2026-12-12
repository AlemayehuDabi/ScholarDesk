"""Errors whose message is safe and useful to show to the user as-is."""

from __future__ import annotations

from collections.abc import Callable


class UserError(Exception):
    """A problem the user can understand and act on (no stack trace, no class name in the UI)."""


# Set by the app: turns an English message into the user's language (identity until then).
TRANSLATE: Callable[[str], str] = lambda m: m  # noqa: E731
