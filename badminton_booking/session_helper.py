"""Convenience helpers for obtaining the sports SESSION cookie.

This module borrows the existing `XJTUClient` implementation, exposing a
single function that logs in and returns the SESSION value so other scripts
can reuse the login bootstrap without copying CLI logic from `main.py`.
"""
from __future__ import annotations

import os
from typing import Optional

from main import DEFAULT_CONFIG_PATH, XJTUClient, load_config

ENV_USERNAME = "XJTU_USERNAME"
ENV_PASSWORD = "XJTU_PASSWORD"


def fetch_sports_session(username: Optional[str] = None, password: Optional[str] = None) -> str:
    """Login with the supplied credentials and return the sports SESSION cookie."""
    config_path = os.environ.get("XJTU_CONFIG", DEFAULT_CONFIG_PATH)
    config = load_config(config_path)
    account_cfg = config.get("account", {})
    username = username or os.environ.get(ENV_USERNAME)
    password = password or os.environ.get(ENV_PASSWORD)
    username = username or account_cfg.get("username")
    password = password or account_cfg.get("password")
    if not username or not password:
        raise ValueError(
            "username/password required; pass arguments, set env vars, or provide config file account"
        )

    client = XJTUClient()
    client.login(username, password)
    return client.bootstrap_sports_session()


__all__ = ["fetch_sports_session"]
