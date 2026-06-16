# Badminton Court Helper - Backend

FastAPI backend service for XJTU badminton court booking automation.

## Setup

### 1. Install Dependencies

```bash
cd backend
pip install -r requirements.txt
```

### 2. Configure Environment

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Edit `.env`:
```env
XJTU_USERNAME=your_student_id
XJTU_PASSWORD=your_password
API_KEY=generate-a-random-string-here
```

### 3. Run Development Server

```bash
python app/main.py
```

Or with uvicorn directly:
```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Server will start at `http://localhost:8000`

## API Documentation

Once running, visit:
- Swagger UI: http://localhost:8000/docs
- ReDoc: http://localhost:8000/redoc

## Project Structure

```
backend/
├── app/
│   ├── main.py              # FastAPI entry point
│   ├── config.py            # Configuration management
│   ├── database.py          # Database connection
│   ├── models.py            # SQLAlchemy models
│   ├── auth.py              # Authentication module
│   ├── api/
│   │   ├── routes.py        # API endpoints
│   │   └── schemas.py       # Pydantic schemas
│   └── services/
│       ├── xjtu_client.py   # XJTU API wrapper
│       └── monitor_task.py  # Task management
├── badminton_booking/       # Original booking script
├── logs/                    # Application logs
├── .env                     # Environment variables (gitignored)
├── .env.example             # Example environment file
└── requirements.txt         # Python dependencies
```

## API Endpoints

### Health Check
- `GET /health` - Service health status

### Monitor Tasks
- `POST /api/monitor/create` - Create a new monitor task
- `POST /api/monitor/{task_id}/cancel` - Cancel a task
- `GET /api/monitor/list` - List all tasks

### Court Query
- `POST /api/courts/query` - Query available courts

### Bookings
- `POST /api/booking/create` - Create a booking
- `GET /api/booking/list` - List all bookings
- `POST /api/booking/{id}/cancel` - Cancel a booking

## Development Notes

### Stage 1: Single User (Current)
- SQLite database
- Simple API key authentication (can be disabled)
- Hardcoded account from `.env`

### Stage 2: Add Security
- Enable `ENABLE_AUTH=true`
- Implement JWT tokens
- Add user login endpoint

### Stage 3: Multi-User
- Migrate to PostgreSQL
- Full authentication system
- Celery task queue for concurrency

## Logging

Logs are stored in `logs/app.log`. View in real-time:
```bash
tail -f logs/app.log
```

## Database

SQLite database file `data.db` is created automatically on first run.

To reset:
```bash
rm data.db
python app/main.py  # Recreates tables
```
