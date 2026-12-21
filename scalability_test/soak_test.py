"""Soak/endurance test: sustained moderate load to catch leaks or slowdowns."""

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


class SoakShape(BaseLoadTestShape):
    users = max(1, env_int("SOAK_USERS", 20))
    ramp_seconds = max(1, env_int("SOAK_RAMP_SECONDS", 30))
    hold_seconds = max(1, env_int("SOAK_HOLD_SECONDS", 600))
    spawn_rate = max(
        1.0,
        env_float("SOAK_SPAWN_RATE", max(1.0, users / ramp_seconds)),
    )

    def tick(self):
        elapsed = self.get_run_time()
        if elapsed < self.ramp_seconds:
            target = max(1, int(self.users * elapsed / self.ramp_seconds))
            return target, self.spawn_rate
        if elapsed < self.ramp_seconds + self.hold_seconds:
            return self.users, self.spawn_rate
        return None
