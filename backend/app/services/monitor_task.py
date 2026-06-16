"""Monitor task management service.

Implements the background polling loop that bridges the FastAPI backend
with the XJTU crawler. Each active monitor task periodically queries
court availability, auto-books matching slots, and notifies the frontend
via WebSocket.
"""

import asyncio
import datetime as dt
import logging
from typing import Dict, List

from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import MonitorTask, Booking
from app.services.xjtu_client import xjtu_service
from app.services.ws import ws_manager
from app.config import settings

logger = logging.getLogger(__name__)


class TaskManager:
    """Manages monitor tasks with concurrency control and background polling."""

    def __init__(self):
        self.active_tasks: Dict[int, asyncio.Task] = {}
        self.lock = asyncio.Lock()

    async def create_task(
        self,
        db: Session,
        task_data: dict,
    ) -> MonitorTask:
        """Create a new monitor task and start background polling."""
        async with self.lock:
            user_id = task_data.get("user_id", 1)

            # Check concurrent task limit per user
            active_count = db.query(MonitorTask).filter(
                MonitorTask.user_id == user_id,
                MonitorTask.status == "monitoring",
            ).count()

            if active_count >= 5:
                raise Exception("Maximum concurrent tasks reached (5)")

            # Create task in database
            new_task = MonitorTask(
                user_id=user_id,
                target_date=task_data["target_date"],
                time_range_start=task_data["time_range_start"],
                time_range_end=task_data["time_range_end"],
                duration=task_data.get("duration", 2),
                location_preference=task_data.get("location_preference", "不限"),
                flexible=task_data.get("flexible", False),
                auto_pay=task_data.get("auto_pay", False),
                deadline_time=task_data.get("deadline_time"),
                selected_courts=task_data.get("selected_courts", []),
                status="monitoring",
            )

            db.add(new_task)
            db.commit()
            db.refresh(new_task)

            # Start background polling
            self.active_tasks[new_task.id] = asyncio.create_task(
                self._monitor_task(new_task.id, user_id)
            )
            logger.info(f"Created monitor task {new_task.id} for user {user_id}")

            return new_task

    async def cancel_task(self, db: Session, task_id: int, user_id: int = 1) -> bool:
        """Cancel a monitor task."""
        task = db.query(MonitorTask).filter(
            MonitorTask.id == task_id,
            MonitorTask.user_id == user_id,
        ).first()
        if not task:
            return False

        task.status = "cancelled"
        db.commit()

        # Stop background polling
        if task_id in self.active_tasks:
            self.active_tasks[task_id].cancel()
            del self.active_tasks[task_id]
            logger.info(f"Cancelled monitor task {task_id}")

        return True

    async def _monitor_task(self, task_id: int, user_id: int = 1):
        """Background polling loop: query -> filter -> book -> notify.

        Runs in a separate asyncio task. Uses its own DB session because
        the route handler's session is closed after the HTTP response.
        Wraps synchronous crawler calls in asyncio.to_thread to avoid
        blocking the event loop.
        """
        poll_interval = settings.poll_interval
        max_attempts = settings.max_poll_attempts
        db = SessionLocal()
        attempt = 0

        try:
            task = db.query(MonitorTask).filter(MonitorTask.id == task_id).first()
            if not task:
                logger.warning(f"Monitor task {task_id} not found, aborting")
                return

            logger.info(f"Starting poll for task {task_id}: date={task.target_date}, "
                        f"time={task.time_range_start}-{task.time_range_end}")

            while True:
                # Refresh task status (might have been cancelled externally)
                db.refresh(task)
                if task.status != "monitoring":
                    logger.info(f"Task {task_id} status is {task.status}, stopping")
                    break

                # Check deadline
                if self._is_past_deadline(task.deadline_time):
                    task.status = "expired"
                    db.commit()
                    await ws_manager.broadcast(user_id, {
                        "type": "task_status",
                        "data": {"task_id": task_id, "status": "expired"},
                    })
                    logger.info(f"Task {task_id} expired (past deadline)")
                    break

                # Check max attempts
                attempt += 1
                if max_attempts > 0 and attempt > max_attempts:
                    task.status = "expired"
                    db.commit()
                    await ws_manager.broadcast(user_id, {
                        "type": "task_status",
                        "data": {"task_id": task_id, "status": "expired", "reason": "max_attempts"},
                    })
                    logger.info(f"Task {task_id} expired (max attempts reached)")
                    break

                try:
                    # 1. Query availability (sync crawler in thread pool)
                    slots = await asyncio.to_thread(
                        xjtu_service.query_available_courts,
                        date=task.target_date,
                        service_ids=["41", "42"],
                        venues=self._parse_venue_filters(task),
                        place_ids=self._parse_place_ids(task),
                        time_after=task.time_range_start,
                        time_before=task.time_range_end,
                        user_id=user_id,
                    )

                    logger.debug(f"Task {task_id} attempt {attempt}: found {len(slots)} available slots")

                    # 2. Notify frontend of available courts
                    if slots:
                        await ws_manager.broadcast(user_id, {
                            "type": "courts_available",
                            "data": {
                                "task_id": task_id,
                                "date": task.target_date,
                                "slots": slots,
                            },
                        })

                    # 3. Select slots and attempt booking
                    if slots:
                        from badminton_booking.main import select_slots_for_booking

                        court_slots = [xjtu_service._dict_to_slot(s) for s in slots]
                        to_book = select_slots_for_booking(
                            court_slots,
                            count=task.duration,
                            allow_same_time=task.flexible,
                        )

                        if to_book:
                            logger.info(f"Task {task_id}: booking {len(to_book)} slot(s)")

                            # Group by service_id
                            by_service: dict = {}
                            for s in to_book:
                                by_service.setdefault(s.service_id, []).append(s)

                            booking_success = False
                            for service_id, group in by_service.items():
                                slot_dicts = [xjtu_service._slot_to_dict(s) for s in group]
                                result = await asyncio.to_thread(
                                    xjtu_service.create_booking,
                                    slots=slot_dicts,
                                    service_id=service_id,
                                    user_id=user_id,
                                )

                                if result["success"]:
                                    # 4. Save bookings to DB
                                    for slot in group:
                                        booking = Booking(
                                            user_id=user_id,
                                            task_id=task_id,
                                            date=task.target_date,
                                            time=slot.time_range,
                                            location=slot.venue_name,
                                            source="auto",
                                            price=slot.price,
                                        )
                                        db.add(booking)

                                    booking_success = True
                                else:
                                    logger.warning(f"Task {task_id}: booking failed - {result['message']}")

                            if booking_success:
                                db.commit()
                                task.status = "success"
                                db.commit()

                                # 5. Notify frontend
                                await ws_manager.broadcast(user_id, {
                                    "type": "booking_success",
                                    "data": {
                                        "task_id": task_id,
                                        "slots": [xjtu_service._slot_to_dict(s) for s in to_book],
                                    },
                                })
                                logger.info(f"Task {task_id}: booking successful!")
                                break

                except Exception as e:
                    logger.error(f"Task {task_id} attempt {attempt} error: {e}")
                    # Re-auth on session/login errors
                    error_msg = str(e).lower()
                    if "session" in error_msg or "login" in error_msg or "unauthorized" in error_msg:
                        xjtu_service.invalidate(user_id)
                        logger.info(f"Task {task_id}: invalidated client, will re-auth next attempt")

                # Sleep with cancellation support
                try:
                    await asyncio.sleep(poll_interval)
                except asyncio.CancelledError:
                    logger.info(f"Task {task_id}: cancelled during sleep")
                    break

        except asyncio.CancelledError:
            logger.info(f"Task {task_id}: polling cancelled")
        except Exception as e:
            logger.error(f"Task {task_id}: unexpected error: {e}", exc_info=True)
        finally:
            db.close()
            if task_id in self.active_tasks:
                del self.active_tasks[task_id]
            logger.info(f"Task {task_id}: polling ended")

    @staticmethod
    def _is_past_deadline(deadline_time: str) -> bool:
        """Check if current time is past the deadline."""
        if not deadline_time:
            return False
        try:
            h, m = map(int, deadline_time.split(":"))
            now = dt.datetime.now()
            deadline = now.replace(hour=h, minute=m, second=0, microsecond=0)
            return now > deadline
        except (ValueError, AttributeError):
            return False

    @staticmethod
    def _parse_venue_filters(task: MonitorTask) -> List[str]:
        """Convert location_preference to venue keyword filters."""
        pref = task.location_preference
        if not pref or pref == "不限":
            return []
        # "一楼" -> ["一楼"], "三楼" -> ["三楼"]
        return [pref]

    @staticmethod
    def _parse_place_ids(task: MonitorTask) -> List[str]:
        """Convert selected_courts to place_id filters."""
        # selected_courts stores court numbers like [1, 3, 5]
        # The actual place_id format from the XJTU API may differ;
        # for now we pass empty to rely on venue + time filtering.
        # Stage 2: map court numbers to actual place_ids.
        return []

    def get_active_tasks(self) -> List[int]:
        """Get list of active task IDs."""
        return list(self.active_tasks.keys())


# Singleton instance
task_manager = TaskManager()
