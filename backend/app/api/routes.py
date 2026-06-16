"""API routes for badminton court booking system."""

import asyncio

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session
from typing import List
import logging

from app.database import get_db
from app.api.schemas import (
    CreateMonitorTaskRequest,
    MonitorTaskResponse,
    QueryCourtsRequest,
    QueryCourtsResponse,
    CourtSlot,
    CreateBookingRequest,
    BookingResponse,
    BookingListResponse,
)
from app.models import MonitorTask, Booking
from app.services.xjtu_client import xjtu_service
from app.services.monitor_task import task_manager
from app.services.ws import ws_manager
from app.services.court_pool import court_pool
from app.auth import verify_api_key

logger = logging.getLogger(__name__)

router = APIRouter()


# ===== Health Check =====

@router.get("/health")
def health_check():
    """Health check endpoint."""
    return {"status": "ok", "service": "badminton-court-helper"}


# ===== Monitor Tasks =====

@router.post("/api/monitor/create", response_model=MonitorTaskResponse)
async def create_monitor_task(
    request: CreateMonitorTaskRequest,
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """Create a new monitor task and start background polling."""
    try:
        task_data = request.model_dump()
        task_data["user_id"] = user_id
        task = await task_manager.create_task(db, task_data)

        # Notify via WebSocket
        await ws_manager.broadcast(user_id, {
            "type": "task_status",
            "data": {"task_id": task.id, "status": "monitoring"},
        })

        return task
    except Exception as e:
        logger.error(f"Failed to create task: {e}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/api/monitor/{task_id}/cancel")
async def cancel_monitor_task(
    task_id: int,
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """Cancel a monitor task."""
    success = await task_manager.cancel_task(db, task_id, user_id)
    if not success:
        raise HTTPException(status_code=404, detail="Task not found")

    await ws_manager.broadcast(user_id, {
        "type": "task_status",
        "data": {"task_id": task_id, "status": "cancelled"},
    })

    return {"success": True, "message": "Task cancelled"}


@router.get("/api/monitor/list", response_model=List[MonitorTaskResponse])
def list_monitor_tasks(
    status: str = None,
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """List all monitor tasks for the current user."""
    query = db.query(MonitorTask).filter(MonitorTask.user_id == user_id)
    if status:
        query = query.filter(MonitorTask.status == status)
    return query.order_by(MonitorTask.created_at.desc()).all()


# ===== Court Availability =====

@router.post("/api/courts/query", response_model=QueryCourtsResponse)
async def query_courts(
    request: QueryCourtsRequest,
    user_id: int = Depends(verify_api_key),
):
    """Query available court slots from XJTU sports system."""
    try:
        slots = xjtu_service.query_available_courts(
            date=request.date,
            service_ids=request.service_ids or ["41"],
            venues=request.venues or [],
            place_ids=request.place_ids or [],
            time_after=request.time_after,
            time_before=request.time_before,
            user_id=user_id,
        )

        return QueryCourtsResponse(
            success=True,
            slots=[CourtSlot(**slot) for slot in slots],
        )

    except Exception as e:
        logger.error(f"Query failed: {e}")
        return QueryCourtsResponse(
            success=False,
            slots=[],
            message=str(e),
        )


# ===== Bookings =====

@router.post("/api/booking/create", response_model=BookingResponse)
async def create_booking(
    request: CreateBookingRequest,
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """Create a booking for a court slot."""
    try:
        result = xjtu_service.create_booking(
            slots=[request.slot.model_dump()],
            service_id=request.service_id,
            user_id=user_id,
        )

        if result["success"]:
            booking = Booking(
                user_id=user_id,
                task_id=request.task_id,
                date=request.date,
                time=request.slot.time_range,
                location=request.slot.venue_name,
                source="auto",
                price=request.slot.price,
            )
            db.add(booking)
            db.commit()
            db.refresh(booking)

            return BookingResponse(
                success=True,
                booking_id=booking.id,
                message=result["message"],
                order_info=result.get("order_info"),
            )
        else:
            return BookingResponse(
                success=False,
                message=result["message"],
            )

    except Exception as e:
        logger.error(f"Booking failed: {e}")
        return BookingResponse(
            success=False,
            message=f"Booking failed: {str(e)}",
        )


@router.get("/api/booking/list", response_model=BookingListResponse)
def list_bookings(
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """List all bookings for the current user."""
    bookings = db.query(Booking).filter(
        Booking.user_id == user_id
    ).order_by(Booking.booked_at.desc()).all()
    return {
        "bookings": [
            {
                "id": b.id,
                "date": b.date,
                "time": b.time,
                "location": b.location,
                "source": b.source,
                "status": b.status,
                "price": b.price,
                "xjtu_detail_status": b.xjtu_detail_status,
                "booked_at": b.booked_at,
            }
            for b in bookings
        ]
    }


@router.get("/api/booking/sync")
async def sync_bookings(
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """Sync bookings from XJTU sports system, full replace each time."""
    try:
        orders = xjtu_service.get_my_orders(user_id=user_id)

        # Delete all existing synced bookings for this user
        db.query(Booking).filter(
            Booking.user_id == user_id,
            Booking.source == "sync",
        ).delete()

        sync_count = 0
        for order in orders:
            order_id = str(order.get("orderid", ""))
            for detail in order.get("orderdetail", []):
                detail_id = str(detail.get("id", ""))
                composite_id = f"{order_id}-{detail_id}"

                stock = detail.get("stock", {}) or {}
                service = detail.get("service", {}) or {}
                stock_detail = detail.get("stockdetail", {}) or {}

                date = stock.get("s_date", "")
                time_no = stock.get("time_no", "")
                venue_name = service.get("name", "")
                court_name = stock_detail.get("sname", "")
                location = f"{venue_name} {court_name}".strip()
                price = detail.get("price") or stock.get("price")

                detail_status = detail.get("status")  # 1=预订成功, 3=已使用

                booking = Booking(
                    user_id=user_id,
                    date=date,
                    time=time_no,
                    location=location,
                    source="sync",
                    status="confirmed",
                    price=float(price) if price else None,
                    xjtu_order_id=composite_id,
                    xjtu_detail_status=detail_status,
                )
                db.add(booking)
                sync_count += 1

        db.commit()

        # Return updated full booking list
        bookings = db.query(Booking).filter(
            Booking.user_id == user_id
        ).order_by(Booking.booked_at.desc()).all()

        return {
            "success": True,
            "synced": sync_count,
            "bookings": [
                {
                    "id": b.id,
                    "date": b.date,
                    "time": b.time,
                    "location": b.location,
                    "source": b.source,
                    "status": b.status,
                    "price": b.price,
                    "xjtu_detail_status": b.xjtu_detail_status,
                    "booked_at": b.booked_at,
                }
                for b in bookings
            ],
        }

    except Exception as e:
        logger.error(f"Booking sync failed: {e}")
        raise HTTPException(status_code=500, detail=f"Sync failed: {e}")


@router.post("/api/booking/{booking_id}/cancel")
async def cancel_booking(
    booking_id: int,
    db: Session = Depends(get_db),
    user_id: int = Depends(verify_api_key),
):
    """Cancel a booking.

    For synced bookings (source='sync', with xjtu_order_id), calls the XJTU
    cancel API first. Only updates local status after remote succeeds.
    For local bookings, updates status directly.
    """
    booking = db.query(Booking).filter(
        Booking.id == booking_id,
        Booking.user_id == user_id,
    ).first()
    if not booking:
        raise HTTPException(status_code=404, detail="Booking not found")

    # Synced bookings: cancel on XJTU first
    if booking.source == "sync" and booking.xjtu_order_id:
        result = await asyncio.to_thread(
            xjtu_service.cancel_booking,
            booking.xjtu_order_id,
            user_id,
        )
        if not result.get("success"):
            raise HTTPException(
                status_code=400,
                detail=result.get("message", "取消失败"),
            )

    booking.status = "cancelled"
    db.commit()

    return {"success": True, "message": "预约已取消"}


# ===== Admin / Migration =====

@router.post("/api/admin/migrate")
def run_migration(db: Session = Depends(get_db)):
    """Run database migration: add xjtu_detail_status column if not exists."""
    try:
        db.execute(
            "ALTER TABLE bookings ADD COLUMN xjtu_detail_status INTEGER"
        )
        db.commit()
        return {"success": True, "message": "迁移成功：已添加 xjtu_detail_status 列"}
    except Exception as e:
        err_msg = str(e)
        # SQLite returns error if column already exists
        if "duplicate column" in err_msg.lower() or "already exists" in err_msg.lower():
            return {"success": True, "message": "列已存在，无需迁移"}
        logger.error(f"Migration failed: {e}")
        raise HTTPException(status_code=500, detail=f"迁移失败: {err_msg}")


# ===== 空场池 (Court Pool) =====

@router.get("/api/court-pool/query")
def query_court_pool():
    """返回缓存的空场数据（未来 4 天），无需参数，后端自动轮询维护。"""
    return {
        "success": True,
        "slots": court_pool.get_cached_slots(),
        "updated_at": (
            court_pool.get_last_update_time().isoformat()
            if court_pool.get_last_update_time() else None
        ),
    }


@router.post("/api/court-pool/refresh")
async def refresh_court_pool():
    """触发一次即时查询并返回最新空场数据。"""
    try:
        slots = await court_pool.refresh_now()
        return {
            "success": True,
            "slots": slots,
            "updated_at": court_pool.get_last_update_time().isoformat(),
        }
    except Exception as e:
        logger.error(f"Court pool refresh failed: {e}")
        return {
            "success": False,
            "slots": [],
            "message": str(e),
        }


# ===== WebSocket =====

@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """WebSocket endpoint for real-time task status updates.

    Stage 1: all connections are assigned to user_id=1.
    Stage 2: authenticate via query param or first message.
    """
    # Stage 1: default user
    user_id = 1
    await ws_manager.connect(websocket, user_id)
    try:
        while True:
            # Keep connection alive; handle optional client messages
            data = await websocket.receive_text()
            # Could handle ping/pong or client commands here
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket, user_id)
