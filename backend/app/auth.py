"""Authentication module.

Stage 1: Simple API Key auth (optional in dev mode).
Stage 2: JWT-based auth with per-user identity.

In dev mode (enable_auth=False), the X-Api-Key header is entirely optional
and all requests are treated as the default user (user_id=1).
"""

from fastapi import Header, HTTPException, status
from typing import Optional
from app.config import settings

# Default user ID for Stage 1 (single-user mode)
DEFAULT_USER_ID = 1


def verify_api_key(
    x_api_key: Optional[str] = Header(None),
) -> int:
    """Verify API key from request header.

    Returns:
        user_id — always DEFAULT_USER_ID in Stage 1.

    Stage 1: When enable_auth=True, validates the API key string.
             When enable_auth=False, header is optional and always passes.
    Stage 2: Replace with JWT validation via verify_jwt_token().
    """
    if not settings.enable_auth:
        return DEFAULT_USER_ID

    if not x_api_key or x_api_key != settings.api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
        )

    return DEFAULT_USER_ID


# Reserved: JWT authentication for multi-user stage
def create_jwt_token(username: str, user_id: int) -> str:
    """Create JWT token for authenticated user."""
    # TODO: Implement JWT creation with python-jose
    pass


def verify_jwt_token(token: str) -> dict:
    """Verify and decode JWT token."""
    # TODO: Implement JWT verification
    pass
