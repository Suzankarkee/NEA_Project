"""Spike test: low baseline traffic, a sudden burst, then recovery."""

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


class SpikeShape(BaseLoadTestShape):
    base_users = max(1, env_int("SPIKE_BASE_USERS", 5))
    peak_users = max(base_users, env_int("SPIKE_PEAK_USERS", 100))
    baseline_seconds = max(1, env_int("SPIKE_BASELINE_SECONDS", 20))
    spike_seconds = max(1, env_int("SPIKE_SECONDS", 30))
    recovery_seconds = max(1, env_int("SPIKE_RECOVERY_SECONDS", 20))
    spike_spawn_rate = max(
        1.0,
        env_float("SPIKE_SPAWN_RATE", max(10.0, peak_users / 5.0)),
    )

    def tick(self):
        elapsed = self.get_run_time()
        if elapsed < self.baseline_seconds:
            return self.base_users, max(1.0, self.base_users / self.baseline_seconds)
        if elapsed < self.baseline_seconds + self.spike_seconds:
            return self.peak_users, self.spike_spawn_rate
        if elapsed < self.baseline_seconds + self.spike_seconds + self.recovery_seconds:
            return self.base_users, max(1.0, self.base_users / self.recovery_seconds)
        return None
