"""Pydantic schemas for API request/response validation."""

from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime


# ===== Monitor Task Schemas =====

class CreateMonitorTaskRequest(BaseModel):
    target_date: str = Field(..., description="Target date in YYYY-MM-DD format")
    time_range_start: str = Field(..., description="Start time in HH:MM format")
    time_range_end: str = Field(..., description="End time in HH:MM format")
    duration: int = Field(default=2, ge=1, le=4, description="Duration in hours")
    location_preference: str = Field(default="不限", description="Location preference")
    flexible: bool = Field(default=False, description="Accept alternative courts")
    auto_pay: bool = Field(default=False, description="Auto payment")
    deadline_time: Optional[str] = Field(None, description="Deadline time in HH:MM format")
    selected_courts: List[int] = Field(default=[], description="Selected court numbers")


class MonitorTaskResponse(BaseModel):
    id: int
    target_date: str
    time_range_start: str
    time_range_end: str
    duration: int
    location_preference: str
    flexible: bool
    auto_pay: bool
    deadline_time: Optional[str] = None
    status: str
    selected_courts: List[int]
    created_at: datetime

    class Config:
        from_attributes = True


# ===== Court Availability Schemas =====

class CourtSlot(BaseModel):
    venue_name: str
    time_range: str
    status: int  # 1: available, 0: unavailable
    stock_id: str
    place_id: str
    price: float
    service_id: str


class QueryCourtsRequest(BaseModel):
    date: str = Field(..., description="Date in YYYY-MM-DD format")
    service_ids: Optional[List[str]] = Field(default=["41"], description="Service IDs")
    venues: Optional[List[str]] = Field(default=[], description="Venue name filters")
    place_ids: Optional[List[str]] = Field(default=[], description="Specific place IDs")
    time_after: Optional[str] = Field(None, description="Filter start time >= HH:MM")
    time_before: Optional[str] = Field(None, description="Filter end time <= HH:MM")


class QueryCourtsResponse(BaseModel):
    success: bool
    slots: List[CourtSlot]
    message: Optional[str] = None


# ===== Booking Schemas =====

class CreateBookingRequest(BaseModel):
    task_id: Optional[int] = None
    date: str = Field(..., description="Booking date in YYYY-MM-DD format")
    slot: CourtSlot
    service_id: str


class BookingResponse(BaseModel):
    success: bool
    booking_id: Optional[int] = None
    message: Optional[str] = None
    order_info: Optional[dict] = None


class BookingListResponse(BaseModel):
    bookings: List[dict]


# ===== Auth Schemas (Reserved) =====

class LoginRequest(BaseModel):
    username: str
    password: str


class LoginResponse(BaseModel):
    success: bool
    token: Optional[str] = None
    message: Optional[str] = None


# ===== WebSocket Notification Schemas =====

class NotificationMessage(BaseModel):
    type: str  # "task_status", "booking_success", "error"
    data: dict
    timestamp: datetime = Field(default_factory=datetime.now)
