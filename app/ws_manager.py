from typing import Dict, Set
from fastapi import WebSocket


class ConnectionManager:
    """Tracks live WebSocket connections per user (supports multiple tabs)."""

    def __init__(self) -> None:
        self.active: Dict[int, Set[WebSocket]] = {}

    async def connect(self, user_id: int, websocket: WebSocket) -> bool:
        """Accept and register a socket. Returns True if user just came online."""
        await websocket.accept()
        was_offline = user_id not in self.active or len(self.active[user_id]) == 0
        self.active.setdefault(user_id, set()).add(websocket)
        return was_offline

    def disconnect(self, user_id: int, websocket: WebSocket) -> bool:
        """Remove a socket. Returns True if user is now completely offline."""
        sockets = self.active.get(user_id)
        if not sockets:
            return False
        sockets.discard(websocket)
        if not sockets:
            self.active.pop(user_id, None)
            return True
        return False

    def is_online(self, user_id: int) -> bool:
        return bool(self.active.get(user_id))

    def online_user_ids(self) -> list[int]:
        return list(self.active.keys())

    async def send_to_user(self, user_id: int, payload: dict) -> None:
        sockets = list(self.active.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)

    async def broadcast(self, payload: dict, exclude_user_id: int | None = None) -> None:
        for uid in list(self.active.keys()):
            if exclude_user_id is not None and uid == exclude_user_id:
                continue
            await self.send_to_user(uid, payload)


manager = ConnectionManager()
