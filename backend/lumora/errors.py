"""Errors whose message is safe and useful to show to the user as-is."""

from __future__ import annotations


class UserError(Exception):
    """A problem the user can understand and act on (no stack trace, no class name in the UI)."""
