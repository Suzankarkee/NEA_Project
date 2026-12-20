"""Smoke test: a couple of users for a short period to confirm the site works."""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from locust import LoadTestShape as BaseLoadTestShape  # noqa: E402
from common import (  # noqa: E402,F401
    AuthenticatedUser,
    PublicUser,
    env_float,
    env_int,
)


class SmokeShape(BaseLoadTestShape):
    users = max(1, env_int("SMOKE_USERS", 2))
    duration_seconds = max(1, env_int("SMOKE_DURATION_SECONDS", 20))
    spawn_rate = max(1.0, env_float("SMOKE_SPAWN_RATE", 2.0))

    def tick(self):
        if self.get_run_time() < self.duration_seconds:
            return self.users, self.spawn_rate
        return None
