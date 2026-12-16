PY ?= .venv/bin/python
export STL_DATA_DIR ?= ../stl-hackathon-2026-grid-starter

SHOTS_DIR ?= web/shots
WEB_SRC := $(shell find web/src web/index.html web/vite.config.ts web/tsconfig.json web/public -type f 2>/dev/null)

.PHONY: setup etl bench test lint submit-check serve scout simulate build-web verify-ui all

setup:            ## create .venv (Python 3.14), install dev dependencies and the web toolchain
	uv venv --python 3.14 .venv
	uv pip install --python $(PY) -e ".[dev]"
	$(MAKE) web/node_modules

etl:              ## stream all GRID LoL feeds -> data/aggregates/*.json + gitignored data/cache/ (needs STL_DATA_DIR)
	$(PY) -m fearlessroom.etl.run

bench:            ## chronological backtest on data/cache/ -> bench/results.json, model weights, README metrics block
	$(PY) -m fearlessroom.backtest

test:             ## offline unit tests on synthetic fixtures (no GRID data, no network, no keys) + web typecheck
	$(PY) -m pytest -q -p no:warnings
	cd web && npm run --silent typecheck

lint:             ## ruff check + format check, TypeScript tsc --noEmit
	$(PY) -m ruff check src tests scripts api
	$(PY) -m ruff format --check src tests scripts api
	cd web && npx tsc --noEmit

submit-check:     ## license, hygiene and README <-> bench/results.json parity gate
	$(PY) scripts/submit_check.py

serve: web/dist/index.html  ## web app + REST API on http://127.0.0.1:8000 (OpenAPI docs at /docs)
	$(PY) -m fearlessroom.cli serve

web/node_modules: web/package.json web/package-lock.json
	cd web && npm ci
	@touch web/node_modules

web/dist/index.html: web/node_modules $(WEB_SRC)
	cd web && npm run build

build-web: web/node_modules  ## React + TypeScript + Vite production build -> web/dist/
	cd web && npm run build

verify-ui: build-web  ## Playwright E2E at 1440x900 and 390x844 + 5 screenshots (SHOTS_DIR=...)
	cd web && npx playwright install chromium
	SHOTS_DIR="$(abspath $(SHOTS_DIR))" node web/scripts/verify_ui.mjs

scout:
	$(PY) -m fearlessroom.cli scout --team "Cloud9 Kia"

simulate:
	$(PY) -m fearlessroom.cli simulate --team-a "Cloud9 Kia" --team-b "Team Liquid" --games 3

all: etl bench test build-web verify-ui submit-check
