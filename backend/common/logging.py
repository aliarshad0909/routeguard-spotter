"""Logging filters that keep provider credentials out of log output.

Third-party clients log the URLs they request. ``httpx`` does this at INFO on
every call, and TomTom authenticates with a ``key`` query parameter, so an
unfiltered log stream writes the API key to the console, to any aggregator
behind it, and into CI output.

The filter below rewrites records as they are emitted. It is attached to the
handler rather than to one logger, so it applies to every library that logs a
URL, including ones added later. Quieting ``httpx`` alone would not be enough:
a traceback or a retry warning can carry the same query string.
"""
from __future__ import annotations

import logging
import re

# Query parameters whose values are credentials. Matched case-insensitively
# against the whole record, including inside exception text.
_SENSITIVE_PARAMS = (
    "key",
    "apikey",
    "api_key",
    "subscription-key",
    "token",
    "access_token",
    "password",
    "secret",
    "signature",
)

_QUERY_PATTERN = re.compile(
    r"(?i)\b(" + "|".join(re.escape(name) for name in _SENSITIVE_PARAMS) + r")=([^&\s\"'<>]+)"
)

# Also catch `Authorization: Bearer <token>` style headers.
_BEARER_PATTERN = re.compile(r"(?i)\b(bearer|basic)\s+([A-Za-z0-9\-._~+/=]{8,})")

REDACTED = "[REDACTED]"


def redact(text: str) -> str:
    """Replace credential values in ``text`` with a fixed marker.

    The parameter name is preserved so logs remain diagnosable: a reader can
    still tell that a key was sent, just not what it was.
    """
    text = _QUERY_PATTERN.sub(lambda match: f"{match.group(1)}={REDACTED}", text)
    return _BEARER_PATTERN.sub(lambda match: f"{match.group(1)} {REDACTED}", text)


class RedactCredentialsFilter(logging.Filter):
    """Scrub credentials from a record's message, arguments and exception text."""

    def filter(self, record: logging.LogRecord) -> bool:
        # The credential is usually a lazy *argument*, not part of the format
        # string: httpx logs 'HTTP Request: %s %s ...' with an ``httpx.URL``
        # object. Inspecting arguments by type therefore misses it, because a
        # URL is not a ``str``. Render the message first, then scrub the result,
        # so no argument type can slip past.
        if record.args:
            try:
                rendered = record.getMessage()
            except Exception:  # pragma: no cover - malformed format string
                return True
            scrubbed = redact(rendered)
            if scrubbed != rendered:
                # Collapse to a literal message; the values are already
                # interpolated, so the arguments must not be applied twice.
                record.msg = scrubbed
                record.args = ()
            elif isinstance(record.msg, str):
                record.msg = redact(record.msg)
        elif isinstance(record.msg, str):
            record.msg = redact(record.msg)

        # Formatted exception text is cached on the record once rendered, so a
        # handler that already rendered it would otherwise emit the original.
        if record.exc_text:
            record.exc_text = redact(record.exc_text)

        return True
