from __future__ import annotations

from dataclasses import dataclass


@dataclass
class RealtimeSessionState:
    session_id: str
    active_request_id: str | None = None

