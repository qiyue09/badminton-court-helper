from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    """Application configuration with environment variable support."""

    # XJTU Account
    xjtu_username: str = ""
    xjtu_password: str = ""

    # Authentication
    api_key: str = "dev-api-key-change-in-production"
    enable_auth: bool = False  # Set to True for production

    # Database
    database_url: str = "sqlite:///./data.db"

    # Notification (Email)
    notify_smtp_host: str = "smtp.163.com"
    notify_smtp_port: int = 465
    notify_sender_email: str = ""
    notify_password: str = ""
    notify_to_email: str = ""

    # Monitor Task Polling
    poll_interval: float = 5.0  # seconds between polling attempts
    max_poll_attempts: int = 0  # 0 = infinite

    # Application
    debug: bool = True
    log_level: str = "INFO"

    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"
        case_sensitive = False


settings = Settings()
