"""FastAPI application entry point."""

import asyncio
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import engine, Base, SessionLocal
from app.api.routes import router


# Ensure logs directory exists
os.makedirs("logs", exist_ok=True)

# Configure logging
logging.basicConfig(
    level=getattr(logging, settings.log_level.upper()),
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
    handlers=[
        logging.FileHandler("logs/app.log"),
        logging.StreamHandler(),
    ],
)

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan events."""
    # Startup: create database tables
    logger.info("Creating database tables...")
    Base.metadata.create_all(bind=engine, checkfirst=True)
    logger.info("Database tables created successfully")

    # Restore monitoring tasks that were active before shutdown
    from app.models import MonitorTask
    from app.services.monitor_task import task_manager

    db = SessionLocal()
    try:
        active_tasks = db.query(MonitorTask).filter(
            MonitorTask.status == "monitoring"
        ).all()
        for task in active_tasks:
            logger.info(f"Restoring monitor task {task.id} for user {task.user_id}")
            task_manager.active_tasks[task.id] = asyncio.create_task(
                task_manager._monitor_task(task.id, task.user_id)
            )
        if active_tasks:
            logger.info(f"Restored {len(active_tasks)} active monitor task(s)")
    finally:
        db.close()

    # Start court pool background polling (queries next 4 days every 2 min)
    from app.services.court_pool import court_pool
    await court_pool.start()

    yield

    # Shutdown: stop court pool polling
    from app.services.court_pool import court_pool
    await court_pool.stop()

    # Cancel all active monitoring tasks
    logger.info("Cancelling active monitor tasks...")
    for task_id, asyncio_task in task_manager.active_tasks.items():
        asyncio_task.cancel()
    # Wait for tasks to finish
    if task_manager.active_tasks:
        await asyncio.gather(*task_manager.active_tasks.values(), return_exceptions=True)
    task_manager.active_tasks.clear()
    logger.info("Shutdown complete")


# Create FastAPI application
app = FastAPI(
    title="Badminton Court Helper API",
    description="API for XJTU badminton court booking automation",
    version="1.0.0",
    lifespan=lifespan,
)

# Add CORS middleware for frontend access
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000"],  # Vite default ports
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API routes
app.include_router(router)


@app.get("/")
def root():
    """Root endpoint."""
    return {
        "service": "Badminton Court Helper API",
        "version": "1.0.0",
        "docs": "/docs",
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.debug,
        log_level=settings.log_level.lower(),
    )
