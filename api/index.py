"""Vercel Python entrypoint: the FastAPI app with repo-relative data paths.

Vercel serves the built web app (`web/dist`) from its CDN and rewrites `/api/*` here. Draft sessions
survive cold instances through the `session_snapshot` the web client sends back with every call.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))

from fearlessroom.api.server import create_app  # noqa: E402

app = create_app(
    aggregates_dir=ROOT / "data" / "aggregates",
    bench_path=ROOT / "bench" / "results.json",
    web_dist=ROOT / "web" / "dist-not-bundled",  # static files come from the CDN, not this function
)
