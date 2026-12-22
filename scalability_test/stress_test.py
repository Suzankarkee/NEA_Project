"""Stress test: step the number of users upward to find the breaking point."""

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


class StressShape(BaseLoadTestShape):
    start_users = max(1, env_int("STRESS_START_USERS", 10))
    step_users = max(1, env_int("STRESS_STEP_USERS", 10))
    max_users = max(start_users, env_int("STRESS_MAX_USERS", 100))
    step_seconds = max(1, env_int("STRESS_STEP_SECONDS", 20))
    spawn_rate = max(1.0, env_float("STRESS_SPAWN_RATE", 10.0))

    def tick(self):
        elapsed = self.get_run_time()
        stage = int(elapsed // self.step_seconds)
        target = self.start_users + stage * self.step_users
        if target > self.max_users:
            return None
        return target, self.spawn_rate
