"""Merge GRID partial `seriesState` objects into the latest full snapshot.

Partial states only carry what an event touched. Rules (from the GRID data contract):
- dicts merge key by key,
- lists of dicts that carry an `id` merge element-wise by that id (new ids are appended),
- other lists are replaced,
- a `None` in a partial never erases a known value (team names arrive as `None` in partials).
"""

from __future__ import annotations

from typing import Any


def merge_state(base: dict, partial: dict) -> dict:
    for key, value in partial.items():
        if value is None:
            base.setdefault(key, None)
            continue
        current = base.get(key)
        if isinstance(value, dict) and isinstance(current, dict):
            merge_state(current, value)
        elif _is_id_list(value) and isinstance(current, list):
            _merge_id_list(current, value)
        else:
            base[key] = value
    return base


def _is_id_list(value: Any) -> bool:
    return isinstance(value, list) and bool(value) and all(isinstance(v, dict) and "id" in v for v in value)


def _merge_id_list(current: list, incoming: list) -> None:
    index = {item.get("id"): item for item in current if isinstance(item, dict)}
    for item in incoming:
        existing = index.get(item["id"])
        if existing is None:
            current.append(item)
            index[item["id"]] = item
        else:
            merge_state(existing, item)


def find_by_id(items: list | None, item_id: str) -> dict | None:
    for item in items or ():
        if isinstance(item, dict) and item.get("id") == item_id:
            return item
    return None
