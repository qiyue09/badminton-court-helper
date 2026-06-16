"""WebSocket connection manager.

Manages WebSocket connections scoped per user_id for real-time notifications.
Stage 1: single user (user_id=1).
Stage 2: per-user scoping with JWT-authenticated connections.
"""

import asyncio
import logging
from fastapi import WebSocket
from typing import Dict, List

logger = logging.getLogger(__name__)


class WebSocketManager:
    """Manages WebSocket connections scoped per user_id."""

    def __init__(self):
        # user_id -> list of active connections
        self._connections: Dict[int, List[WebSocket]] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, user_id: int = 1):
        """Accept and register a WebSocket connection for a user."""
        await websocket.accept()
        async with self._lock:
            if user_id not in self._connections:
                self._connections[user_id] = []
            self._connections[user_id].append(websocket)
        logger.info(f"WebSocket connected: user {user_id} (total: {len(self._connections.get(user_id, []))})")

    async def disconnect(self, websocket: WebSocket, user_id: int = 1):
        """Remove a WebSocket connection for a user."""
        async with self._lock:
            if user_id in self._connections:
                self._connections[user_id] = [
                    ws for ws in self._connections[user_id] if ws != websocket
                ]
                if not self._connections[user_id]:
                    del self._connections[user_id]
        logger.info(f"WebSocket disconnected: user {user_id}")

    async def broadcast(self, user_id: int, message: dict):
        """Send a JSON message to all connections for a specific user."""
        async with self._lock:
            connections = list(self._connections.get(user_id, []))

        if not connections:
            return

        dead: List[WebSocket] = []
        for ws in connections:
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)

        # Clean up dead connections
        if dead:
            async with self._lock:
                if user_id in self._connections:
                    self._connections[user_id] = [
                        ws for ws in self._connections[user_id] if ws not in dead
                    ]
                    if not self._connections[user_id]:
                        del self._connections[user_id]

    async def broadcast_all(self, message: dict):
        """Send a JSON message to all connected users (admin use)."""
        async with self._lock:
            user_ids = list(self._connections.keys())
        for uid in user_ids:
            await self.broadcast(uid, message)


# Singleton instance
ws_manager = WebSocketManager()
