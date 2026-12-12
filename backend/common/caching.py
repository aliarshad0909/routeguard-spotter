"""Caching and in-process request deduplication helpers.

No persistent database is required for RouteGuard, so the Django local-memory
cache backs both geocoding and forecast reuse. Deduplication prevents the
common case of several concurrent requests for the same forecast tile each
hitting the provider.
"""
from __future__ import annotations

import hashlib
import json
import threading
from collections.abc import Callable
from typing import Any, TypeVar

from django.core.cache import cache

T = TypeVar("T")

_locks: dict[str, threading.Lock] = {}
_locks_guard = threading.Lock()


def make_key(namespace: str, payload: Any) -> str:
    """Stable cache key from any JSON-serialisable payload."""
    serialised = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    digest = hashlib.sha256(serialised.encode("utf-8")).hexdigest()[:32]
    return f"routeguard:{namespace}:{digest}"


def _lock_for(key: str) -> threading.Lock:
    with _locks_guard:
        lock = _locks.get(key)
        if lock is None:
            lock = threading.Lock()
            _locks[key] = lock
        return lock


def get_or_set(
    key: str, producer: Callable[[], T], timeout_seconds: int | None = None
) -> T:
    """Return a cached value, computing it at most once across threads.

    The double-check inside the lock is what deduplicates concurrent callers:
    the first thread computes, the rest read the freshly cached value.
    """
    cached = cache.get(key)
    if cached is not None:
        return cached

    with _lock_for(key):
        cached = cache.get(key)
        if cached is not None:
            return cached
        value = producer()
        if value is not None:
            cache.set(key, value, timeout_seconds)
        return value
