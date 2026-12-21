"""Shared Locust configuration and user classes for NEA-FVMS performance tests.

By default tests target http://127.0.0.1:8000 because Django serves both the
frontend and the API on that port. Override the target with BASE_URL in the
environment or in scalability_test/.env.

Authenticated API traffic only runs when NEA_USERNAME and NEA_PASSWORD are set.
"""

from __future__ import annotations

import logging
import os
import random
from pathlib import Path

from locust import HttpUser, between, tag, task
from locust.exception import StopUser

logger = logging.getLogger(__name__)


def _load_dotenv(path: Path) -> None:
    """Load simple KEY=VALUE lines from .env without overriding real env vars."""
    if not path.is_file():
        return
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        return
    for raw_line in lines:
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv(Path(__file__).resolve().parent / ".env")


def env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


DEFAULT_HOST = (
    os.getenv("BASE_URL")
    or os.getenv("TARGET_URL")
    or "http://127.0.0.1:8000"
).rstrip("/")

USERNAME = (os.getenv("NEA_USERNAME") or os.getenv("LOCUST_USERNAME") or "").strip()
PASSWORD = os.getenv("NEA_PASSWORD") or os.getenv("LOCUST_PASSWORD") or ""
AUTH_ENABLED = bool(USERNAME and PASSWORD)

WAIT_MIN = max(0.1, env_float("WAIT_TIME_MIN", 1.0))
WAIT_MAX = max(WAIT_MIN, env_float("WAIT_TIME_MAX", 3.0))

PUBLIC_WEIGHT = max(1, env_int("PUBLIC_WEIGHT", 1))
AUTH_WEIGHT = max(1, env_int("AUTH_WEIGHT", 4))

LOGIN_PAGE_ASSETS = (
    "/",
    "/css/styles.css",
    "/js/store.js",
    "/js/api.js",
    "/js/auth.js",
    "/assets/nea-emblem.png",
)

APP_PAGES = (
    "/dashboard.html",
    "/directorate.html",
    "/employees.html",
    "/foreign-visits.html",
    "/insights.html",
    "/admin.html",
    "/create-directorate.html",
    "/activity-logs.html",
    "/agencies.html",
    "/employee-bi.html",
)

STATIC_ASSETS = (
    "/css/styles.css",
    "/js/api.js",
    "/js/auth.js",
    "/js/dashboard.js",
    "/js/employees.js",
    "/js/foreign-visits.js",
    "/js/insights.js",
    "/js/agencies.js",
    "/js/employee-bi.js",
    "/js/charts.js",
    "/js/nepali-date.js",
    "/js/main.js",
    "/vendor/jspdf.umd.min.js",
    "/vendor/html2canvas.min.js",
    "/assets/nea-emblem.png",
)


class PublicUser(HttpUser):
    """Anonymous visitor: login page, static frontend assets and CSRF cookie."""

    weight = PUBLIC_WEIGHT
    wait_time = between(WAIT_MIN, WAIT_MAX)
    host = DEFAULT_HOST

    @tag("public", "pages")
    @task(4)
    def login_page(self):
        for path in LOGIN_PAGE_ASSETS:
            self.client.get(path)

    @tag("public", "pages")
    @task(2)
    def browse_app_page(self):
        self.client.get(random.choice(APP_PAGES))

    @tag("public", "assets")
    @task(2)
    def static_asset(self):
        self.client.get(random.choice(STATIC_ASSETS))

    @tag("public", "api")
    @task(1)
    def csrf_bootstrap(self):
        self.client.get("/api/csrf/")


class AuthenticatedUser(HttpUser):
    """Logged-in Admin/Directorate user following realistic read-only flows."""

    abstract = not AUTH_ENABLED
    weight = AUTH_WEIGHT
    wait_time = between(WAIT_MIN, WAIT_MAX)
    host = DEFAULT_HOST

    def on_start(self):
        self.is_admin = False
        self._login()

    def _login(self):
        base = self.host.rstrip("/")
        # Include same-origin headers so Django's HTTPS CSRF referer/origin
        # checks pass when testing a Cloudflare tunnel or HTTPS deployment.
        self.client.headers.update(
            {
                "Referer": f"{base}/",
                "Origin": base,
            }
        )

        csrf_response = self.client.get("/api/csrf/", name="/api/csrf/ [auth]")
        token = self.client.cookies.get("csrftoken")
        if csrf_response.status_code != 200 or not token:
            logger.error(
                "Could not obtain CSRF token from %s/api/csrf/ (HTTP %s)",
                base,
                csrf_response.status_code,
            )
            raise StopUser()

        login_ok = False
        with self.client.post(
            "/api/employees/auth/login/",
            json={"username": USERNAME, "password": PASSWORD},
            headers={"X-CSRFToken": token},
            name="/api/employees/auth/login/ [auth]",
            catch_response=True,
        ) as response:
            if response.status_code == 200:
                login_ok = True
            else:
                response.failure(
                    f"Login failed (HTTP {response.status_code}): "
                    f"{response.text[:200]}"
                )

        if not login_ok:
            logger.error("Login failed for user %s on %s", USERNAME, base)
            raise StopUser()

        # Django rotates the CSRF cookie on login.
        token = self.client.cookies.get("csrftoken") or token
        self.client.headers.update({"X-CSRFToken": token})

        me_ok = False
        with self.client.get(
            "/api/employees/auth/me/",
            name="/api/employees/auth/me/ [auth]",
            catch_response=True,
        ) as response:
            if response.status_code == 200:
                me_ok = True
                try:
                    data = response.json()
                except ValueError:
                    data = {}
                role = data.get("role")
                self.is_admin = bool(data.get("is_superuser")) or (
                    role == "ADMIN" and not data.get("directorate")
                )
            else:
                response.failure(
                    f"Session check failed (HTTP {response.status_code}): "
                    f"{response.text[:200]}"
                )

        if not me_ok:
            raise StopUser()

    @tag("auth", "dashboard")
    @task(4)
    def dashboard_summary(self):
        self.client.get("/api/dashboard/summary/")

    @tag("auth", "dashboard")
    @task(2)
    def dashboard_metadata(self):
        self.client.get("/api/dashboard/metadata/")

    @tag("auth", "dashboard", "analytics", "heavy")
    @task(2)
    def dashboard_analytics(self):
        self.client.get("/api/dashboard/analytics/")

    @tag("auth", "employees")
    @task(3)
    def employees_list(self):
        self.client.get("/api/employees/")

    @tag("auth", "employees")
    @task(2)
    def employees_paginated(self):
        self.client.get(
            "/api/employees/?page=1&page_size=20&paginate=1",
            name="/api/employees/?page=1&page_size=20&paginate=1",
        )

    @tag("auth", "visits")
    @task(3)
    def foreign_visits_list(self):
        self.client.get("/api/foreign-visits/")

    @tag("auth", "visits")
    @task(3)
    def foreign_visits_paginated(self):
        page = random.randint(1, 3)
        self.client.get(
            f"/api/foreign-visits/?page={page}&page_size=20&paginate=1",
            name="/api/foreign-visits/?page=1..3&page_size=20&paginate=1",
        )

    @tag("auth", "visits", "metadata")
    @task(2)
    def foreign_visit_options(self):
        self.client.get("/api/foreign-visits/options/")

    @tag("auth", "dashboard")
    @task(2)
    def dashboard_activities(self):
        self.client.get("/api/dashboard/activities/?limit=10")

    @tag("auth", "logs")
    @task(1)
    def activity_logs(self):
        self.client.get("/api/dashboard/activities/?limit=1000")

    @tag("auth", "agencies")
    @task(1)
    def agencies_list(self):
        self.client.get("/api/agencies/?page=1&page_size=20")

    @tag("auth", "admin")
    @task(1)
    def directorate_accounts(self):
        if not self.is_admin:
            return
        self.client.get("/api/employees/directorates/")
