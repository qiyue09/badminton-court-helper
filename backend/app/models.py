"""Database models.

Stage 1: user_id defaults to 1 for single-user mode.
Stage 2: user_id will reference a proper User table with FK constraint.
"""

from sqlalchemy import Column, Integer, String, DateTime, Boolean, JSON, Float, ForeignKey
from sqlalchemy.sql import func
from app.database import Base


class MonitorTask(Base):
    __tablename__ = "monitor_tasks"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, nullable=False, default=1, index=True)
    target_date = Column(String(20), nullable=False, index=True)
    time_range_start = Column(String(10), nullable=False)
    time_range_end = Column(String(10), nullable=False)
    duration = Column(Integer, default=2)
    location_preference = Column(String(50), default="不限")
    flexible = Column(Boolean, default=False)
    auto_pay = Column(Boolean, default=False)
    deadline_time = Column(String(10))
    status = Column(String(20), default="monitoring")  # monitoring, success, expired, cancelled
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Store selected courts as JSON array: [1, 3, 5]
    selected_courts = Column(JSON, default=list)


class Booking(Base):
    __tablename__ = "bookings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, nullable=False, default=1, index=True)
    task_id = Column(Integer, ForeignKey("monitor_tasks.id"), nullable=True)
    date = Column(String(20), nullable=False)
    time = Column(String(30), nullable=False)
    location = Column(String(100), nullable=False)
    source = Column(String(20), default="auto")  # plan, temp, flexible, auto, sync
    status = Column(String(20), default="confirmed")  # confirmed, cancelled
    price = Column(Float, nullable=True)
    xjtu_order_id = Column(String(50), nullable=True, index=True)  # XJTU orderdetail.id for dedup
    xjtu_detail_status = Column(Integer, nullable=True)  # XJTU detail.status: 1=预订成功, 3=已使用
    booked_at = Column(DateTime(timezone=True), server_default=func.now())


class UserConfig(Base):
    """User configuration table - reserved for multi-user stage."""
    __tablename__ = "user_configs"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(50), unique=True, nullable=False)
    xjtu_account = Column(String(50))
    xjtu_password_encrypted = Column(String(255))
    preferences = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
