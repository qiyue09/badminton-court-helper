"""XJTU Sports API Client - Wrapper for badminton_booking/main.py logic.

Manages per-user XJTUClient instances for future multi-user support.
Stage 1: all users share global .env credentials.
Stage 2: look up per-user credentials from UserConfig table.
"""

import sys
import os
import datetime as dt
import logging
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional

# Add backend root and badminton_booking to path
backend_root = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)

badminton_path = os.path.join(backend_root, 'badminton_booking')
if badminton_path not in sys.path:
    sys.path.insert(0, badminton_path)

from badminton_booking.main import XJTUClient, LoginError, CourtSlot, filter_slots
from app.config import settings

logger = logging.getLogger(__name__)


@dataclass
class _UserClientState:
    """Holds an XJTUClient and its login state for a specific user."""
    user_id: int
    client: XJTUClient = field(default_factory=XJTUClient)
    is_logged_in: bool = False


class XJTUService:
    """Per-user XJTU client manager.

    Maintains a pool of XJTUClient instances keyed by user_id.
    Stage 1: single user with global credentials from .env.
    Stage 2: per-user credentials from UserConfig table.
    """

    def __init__(self):
        self._clients: Dict[int, _UserClientState] = {}
        self._default_username = settings.xjtu_username
        self._default_password = settings.xjtu_password

    def get_client_state(self, user_id: int = 1) -> _UserClientState:
        """Get or create a client state for a given user."""
        if user_id not in self._clients:
            self._clients[user_id] = _UserClientState(user_id=user_id)
        return self._clients[user_id]

    def invalidate(self, user_id: int = 1) -> None:
        """Reset login state for a user, forcing re-auth on next call."""
        state = self._clients.get(user_id)
        if state:
            state.is_logged_in = False
            state.client = XJTUClient()
            logger.info(f"Invalidated XJTU client for user {user_id}")

    def _get_credentials(self, user_id: int) -> tuple:
        """Get XJTU credentials for a user.

        Stage 1: always return global .env credentials.
        Stage 2: look up UserConfig table for per-user credentials.
        """
        return self._default_username, self._default_password

    def ensure_login(self, user_id: int = 1) -> None:
        """Ensure user is logged in (both XJTU auth + sports SESSION cookie)."""
        state = self.get_client_state(user_id)
        if state.is_logged_in:
            return

        username, password = self._get_credentials(user_id)
        if not username or not password:
            raise LoginError("XJTU credentials not configured (set XJTU_USERNAME / XJTU_PASSWORD)")

        try:
            state.client.login(username, password)
            state.client.bootstrap_sports_session()
            state.is_logged_in = True
            logger.info(f"XJTU login successful for user {user_id}")
        except Exception as e:
            state.is_logged_in = False
            raise LoginError(f"Login failed: {e}")

    def query_available_courts(
        self,
        date: str,
        service_ids: List[str] = None,
        venues: List[str] = None,
        place_ids: List[str] = None,
        time_after: str = None,
        time_before: str = None,
        user_id: int = 1,
    ) -> List[Dict[str, Any]]:
        """Query available court slots from XJTU sports system.

        Args:
            date: Date in YYYY-MM-DD format
            service_ids: List of service IDs (e.g., ["41", "42"])
            venues: Venue name keyword filters
            place_ids: Specific place ID filters
            time_after: Filter start time >= HH:MM
            time_before: Filter end time <= HH:MM
            user_id: User context (default 1 for Stage 1)

        Returns:
            List of available court slot dicts (only available slots).
        """
        self.ensure_login(user_id)
        state = self.get_client_state(user_id)

        try:
            target_date = dt.datetime.strptime(date, "%Y-%m-%d").date()
            ids = service_ids or ["41"]

            all_slots: List[CourtSlot] = []
            for sid in ids:
                slots = state.client.get_availability(target_date, sid)
                all_slots.extend(slots)

            # Apply filters using the crawler's filter_slots function
            # filter_slots(slots, venue_keywords, place_ids, time_ranges, time_after, time_before)
            filtered = filter_slots(
                all_slots,
                venue_keywords=venues or [],
                place_ids=place_ids or [],
                time_ranges=[],
                time_after=time_after,
                time_before=time_before,
            )

            # Only return available slots
            available = [s for s in filtered if s.is_available]
            logger.debug(f"Query {date}: {len(all_slots)} total, {len(available)} available")
            return [self._slot_to_dict(s) for s in available]

        except LoginError:
            raise
        except Exception as e:
            logger.error(f"Query failed for user {user_id}: {e}")
            raise Exception(f"Query failed: {e}")

    def create_booking(
        self,
        slots: List[Dict[str, Any]],
        service_id: str,
        user_id: int = 1,
    ) -> Dict[str, Any]:
        """Create a booking for selected court slots.

        Note: XJTUClient.create_order already handles captcha + payment internally.

        Args:
            slots: List of court slot dictionaries
            service_id: Service ID for the booking
            user_id: User context

        Returns:
            Dict with success status, order_info, and message.
        """
        self.ensure_login(user_id)
        state = self.get_client_state(user_id)

        try:
            court_slots = [self._dict_to_slot(s) for s in slots]
            result = state.client.create_order(court_slots, service_id)
            return {
                "success": True,
                "order_info": result,
                "message": "Booking successful",
            }
        except LoginError as e:
            self.invalidate(user_id)
            return {"success": False, "message": f"Login expired: {e}"}
        except Exception as e:
            logger.error(f"Booking failed for user {user_id}: {e}")
            return {"success": False, "message": f"Booking failed: {e}"}

    def get_my_orders(self, user_id: int = 1) -> List[Dict[str, Any]]:
        """Fetch all orders from XJTU sports system, keep only valid bookings.

        Detail status: 0=预订中, 1=预订成功, 2=预订取消, 3=已使用.
        Only detail.status in (1, 3) items are kept.

        Returns:
            List of order dicts with orderdetail filtered to status in (1, 3).
        """
        self.ensure_login(user_id)
        state = self.get_client_state(user_id)

        try:
            all_orders = state.client.fetch_all_orders(rows_per_page=20)
            result = []
            for o in all_orders:
                # Keep detail items with status=1 (预订成功) or status=3 (已使用)
                valid_details = [
                    d for d in (o.get("orderdetail") or [])
                    if d.get("status") in (1, 3)
                ]
                if valid_details:
                    o["orderdetail"] = valid_details
                    result.append(o)
            return result
        except LoginError:
            raise
        except Exception as e:
            logger.error(f"Failed to fetch orders for user {user_id}: {e}")
            raise Exception(f"Failed to fetch orders: {e}")

    def cancel_booking(self, xjtu_order_id: str, user_id: int = 1) -> Dict[str, Any]:
        """Cancel a booking on XJTU sports system.

        Args:
            xjtu_order_id: Composite id in format "orderid-detailid".
                           Only the orderid part is sent to the XJTU API.
            user_id: User context.

        Returns:
            Dict with success status and message.
        """
        self.ensure_login(user_id)
        state = self.get_client_state(user_id)

        # Composite format: "orderid-detailid"; XJTU API only needs orderid
        order_id = xjtu_order_id.split("-")[0]

        try:
            result = state.client.cancel_order(order_id)
            if str(result.get("result")) == "1":
                return {"success": True, "message": result.get("message", "取消订单成功")}
            return {
                "success": False,
                "message": result.get("message") or result.get("reason") or "取消失败",
            }
        except LoginError as e:
            self.invalidate(user_id)
            return {"success": False, "message": f"登录已过期: {e}"}
        except Exception as e:
            logger.error(f"Cancel failed for user {user_id}: {e}")
            return {"success": False, "message": f"取消失败: {e}"}

    @staticmethod
    def _slot_to_dict(slot: CourtSlot) -> Dict[str, Any]:
        """Convert CourtSlot dataclass to dictionary."""
        return {
            "venue_name": slot.venue_name,
            "time_range": slot.time_range,
            "status": slot.status,
            "stock_id": slot.stock_id,
            "place_id": slot.place_id,
            "price": slot.price,
            "service_id": slot.service_id,
        }

    @staticmethod
    def _dict_to_slot(data: Dict[str, Any]) -> CourtSlot:
        """Convert dictionary to CourtSlot dataclass."""
        return CourtSlot(
            venue_name=data["venue_name"],
            time_range=data["time_range"],
            status=data["status"],
            stock_id=data["stock_id"],
            place_id=data["place_id"],
            price=data["price"],
            service_id=data["service_id"],
        )


# Singleton instance (manages per-user client pool internally)
xjtu_service = XJTUService()
