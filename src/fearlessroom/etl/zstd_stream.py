"""Line-by-line streaming of `.jsonl.zst` feeds. Nothing is ever decompressed to disk."""

from __future__ import annotations

import io
import json
from collections.abc import Iterator
from pathlib import Path

try:  # Python 3.14+
    from compression import zstd as _zstd

    def _open_text(path: Path) -> io.TextIOBase:
        return _zstd.open(path, "rt", encoding="utf-8")

except ImportError:  # pragma: no cover - exercised only on Python < 3.14
    import zstandard as _zstandard

    def _open_text(path: Path) -> io.TextIOBase:
        return _zstandard.open(path, "rt", encoding="utf-8")


def iter_envelopes(path: Path) -> Iterator[dict]:
    with _open_text(path) as fh:
        for line in fh:
            if line.strip():
                yield json.loads(line)
