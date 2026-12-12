"""Credential redaction in log output.

A live TomTom call authenticates with a `key` query parameter, and httpx logs
the URL it requested. Without the filter under test the API key is written to
the console on every routing request.
"""
from __future__ import annotations

import logging

import pytest

from common.logging import REDACTED, RedactCredentialsFilter, redact

FAKE_KEY = "aZ09fakeKeyValue000000000000000x"


class TestRedact:
    def test_tomtom_routing_url_key_is_removed(self):
        url = (
            "HTTP Request: GET https://api.tomtom.com/routing/1/calculateRoute/"
            f"41.8,-87.6:39.7,-86.1/json?key={FAKE_KEY}&travelMode=truck "
            '"HTTP/1.1 200 OK"'
        )
        scrubbed = redact(url)

        assert FAKE_KEY not in scrubbed
        # The parameter name survives, so the log stays diagnosable.
        assert f"key={REDACTED}" in scrubbed
        # Non-sensitive parameters are untouched.
        assert "travelMode=truck" in scrubbed
        assert "200 OK" in scrubbed

    def test_search_url_key_is_removed(self):
        url = f"https://api.tomtom.com/search/2/search/Indianapolis.json?key={FAKE_KEY}&limit=5"
        scrubbed = redact(url)
        assert FAKE_KEY not in scrubbed
        assert "limit=5" in scrubbed

    @pytest.mark.parametrize(
        "param",
        ["key", "apikey", "api_key", "token", "access_token", "password", "secret"],
    )
    def test_each_sensitive_parameter_name(self, param):
        assert FAKE_KEY not in redact(f"https://example.test/x?{param}={FAKE_KEY}")

    def test_parameter_name_matching_is_case_insensitive(self):
        assert FAKE_KEY not in redact(f"https://example.test/x?KEY={FAKE_KEY}")

    def test_bearer_token_is_removed(self):
        assert FAKE_KEY not in redact(f"Authorization: Bearer {FAKE_KEY}")

    def test_open_meteo_url_is_unchanged(self):
        """Open-Meteo needs no credential; its URLs must not be mangled."""
        url = (
            "https://api.open-meteo.com/v1/forecast?latitude=41.88&longitude=-87.63"
            "&hourly=wind_speed_10m&timezone=UTC"
        )
        assert redact(url) == url


class TestRedactCredentialsFilter:
    def _record(self, msg, args=()):
        return logging.LogRecord(
            name="httpx",
            level=logging.INFO,
            pathname=__file__,
            lineno=1,
            msg=msg,
            args=args,
            exc_info=None,
        )

    def test_message_is_scrubbed_in_place(self):
        record = self._record(f"GET https://api.tomtom.com/x?key={FAKE_KEY}")
        assert RedactCredentialsFilter().filter(record) is True
        assert FAKE_KEY not in record.getMessage()

    def test_lazy_formatting_arguments_are_scrubbed(self):
        """httpx formats with %s arguments, so the key may live in args."""
        record = self._record("GET %s", (f"https://api.tomtom.com/x?key={FAKE_KEY}",))
        RedactCredentialsFilter().filter(record)
        assert FAKE_KEY not in record.getMessage()

    def test_dict_arguments_are_scrubbed(self):
        # logging passes a mapping inside a 1-tuple, which LogRecord unwraps
        # onto record.args; constructing with a bare dict is not a real path.
        record = self._record("%(url)s", ({"url": f"https://x.test/?key={FAKE_KEY}"},))
        assert isinstance(record.args, dict)
        RedactCredentialsFilter().filter(record)
        assert FAKE_KEY not in record.getMessage()

    def test_httpx_url_object_argument_is_scrubbed(self):
        """The real httpx shape: the URL is an object, not a str.

        httpx logs ``'HTTP Request: %s %s "%s %d %s"'`` passing ``request.url``,
        an ``httpx.URL``. A filter that only inspects ``str`` arguments misses
        the key entirely, which is how this leak originally shipped.
        """
        import httpx

        url = httpx.URL(f"https://api.tomtom.com/routing/1/x?key={FAKE_KEY}&travelMode=truck")
        record = self._record(
            'HTTP Request: %s %s "%s %d %s"',
            ("GET", url, "HTTP/1.1", 200, "OK"),
        )
        assert not isinstance(url, str)

        RedactCredentialsFilter().filter(record)
        message = record.getMessage()
        assert FAKE_KEY not in message
        assert f"key={REDACTED}" in message
        # Surrounding detail is preserved.
        assert "GET" in message and "200" in message and "travelMode=truck" in message

    def test_non_string_arguments_survive(self):
        record = self._record("status %s took %s ms", (200, 14))
        RedactCredentialsFilter().filter(record)
        assert record.getMessage() == "status 200 took 14 ms"

    def test_cached_exception_text_is_scrubbed(self):
        record = self._record("boom")
        record.exc_text = f"ConnectError on https://api.tomtom.com/x?key={FAKE_KEY}"
        RedactCredentialsFilter().filter(record)
        assert FAKE_KEY not in record.exc_text

    def test_filter_never_drops_records(self):
        assert RedactCredentialsFilter().filter(self._record("plain message")) is True
