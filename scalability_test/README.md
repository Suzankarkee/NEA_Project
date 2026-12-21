# Scalability & Performance Testing (Locust)

A separate folder for testing the performance of the NEA-FVMS site with
[Locust](https://locust.io/). The old `backend/locustfile.py` is left untouched.

The tests are **read-only** (no employees, visits or agencies are created,
updated or deleted). Logging in does write one `ActivityLog` row per simulated
authenticated user (`LOGIN`), which is normal application behaviour.

## Folder contents

| File | Purpose |
|---|---|
| `common.py` | Shared config and Locust user classes (`PublicUser` and `AuthenticatedUser`) |
| `locustfile.py` | Default mixed test: public pages/assets + login + realistic API reads |
| `smoke_test.py` | Quick sanity check: a couple of users for a short time |
| `load_test.py` | Ramp up to target users, hold steady, then stop |
| `stress_test.py` | Step users upward to find the breaking point |
| `spike_test.py` | Baseline traffic -> sudden burst -> recovery |
| `soak_test.py` | Sustained moderate load for a long period (memory leaks/slowdowns) |
| `scripts/run_*.sh` | One-command headless runs that save HTML + CSV reports |
| `reports/` | Generated reports (created automatically, ignored by git) |

### What traffic is generated

- **`PublicUser`** (anonymous):
  - Login page and its CSS/JS/image assets
  - Random frontend pages (`dashboard.html`, `employees.html`, etc.)
  - Random static JS/vendor assets
  - `GET /api/csrf/`
- **`AuthenticatedUser`** (uses `NEA_USERNAME` / `NEA_PASSWORD`):
  - Handles CSRF cookie + session login + `/api/employees/auth/me/`
  - Auto-detects ADMIN vs DIRECTORATE from the logged-in profile
  - Calls the same read endpoints the frontend uses:
    - `/api/dashboard/summary/`, `metadata/`, `analytics/`, `activities/`
    - `/api/employees/` and paginated employees
    - `/api/foreign-visits/`, paginated visits, `options/`
    - `/api/agencies/`
    - `/api/employees/directorates/` (only for admin users)

If credentials are **not** set, only `PublicUser` runs. Every runner script
prints a note reminding you of this.

## 1. Setup

The backend virtualenv already has Locust installed. If needed, install from
this folder instead:

```bash
cd /home/samiee/NEA_Project/scalability_test
# Using the project virtualenv (recommended):
../backend/venv/bin/pip install -r requirements.txt
```

Create your local test settings:

```bash
cp .env.example .env
nano .env
```

Example `.env`:

```env
BASE_URL=http://127.0.0.1:8000
NEA_USERNAME=your_test_username
NEA_PASSWORD=your_test_password
```

> Use a dedicated test account and never commit `.env` (it is gitignored).
> For a Directorate-only account, admin-only `/api/employees/directorates/` is
> skipped automatically. Admin accounts test everything.

Make sure the site is running. For example:

```bash
# Terminal 1: from the backend folder
cd /home/samiee/NEA_Project/backend
venv/bin/python manage.py runserver 127.0.0.1:8000
```

To test through a Cloudflare tunnel instead, run `./run-cloudflare.sh` from the
project root and set `BASE_URL=https://your-name.trycloudflare.com` in `.env`.

## 2. Run the tests

All runner scripts use `BASE_URL` from `.env` (or the already-set `BASE_URL`
environment variable), run Locust headless, print a final summary, and save
reports to `scalability_test/reports/`.

```bash
cd /home/samiee/NEA_Project/scalability_test

./scripts/run_smoke.sh     # ~20 seconds, 2 users - check everything works
./scripts/run_load.sh      # ramp to 50 users over 60s, hold 180s
./scripts/run_stress.sh    # 10 -> 100 users in steps of 10 every 20s
./scripts/run_spike.sh     # 5 -> 100 -> 5 users
./scripts/run_soak.sh      # 20 users held for 10 minutes
```

Make scripts executable if needed:

```bash
chmod +x scripts/*.sh
```

### Tuning scenarios with environment variables

```bash
# Light local load test
LOAD_USERS=20 LOAD_RAMP_SECONDS=20 LOAD_HOLD_SECONDS=60 ./scripts/run_load.sh

# Stress test up to 150 users
STRESS_MAX_USERS=150 STRESS_STEP_SECONDS=30 ./scripts/run_stress.sh

# Shorter spike test
SPIKE_PEAK_USERS=80 SPIKE_SECONDS=20 ./scripts/run_spike.sh

# 5 minute soak test
SOAK_USERS=20 SOAK_HOLD_SECONDS=300 ./scripts/run_soak.sh

# Different target
BASE_URL=https://your-name.trycloudflare.com ./scripts/run_smoke.sh
```

You can also pass Locust options through the runner scripts, for example:

```bash
./scripts/run_load.sh --tags auth
./scripts/run_load.sh --exclude-tags heavy
```

### Interactive Locust web UI

If you prefer selecting users/spawn rate in the browser:

```bash
cd /home/samiee/NEA_Project/scalability_test
../backend/venv/bin/locust -f locustfile.py --host http://127.0.0.1:8000
```

Then open `http://localhost:8089`.

## 3. Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `BASE_URL` | `http://127.0.0.1:8000` | Target site (Django host serving frontend + API) |
| `NEA_USERNAME` / `NEA_PASSWORD` | empty | Credentials for authenticated API traffic |
| `PUBLIC_WEIGHT` / `AUTH_WEIGHT` | `1` / `4` | Relative share of anonymous vs logged-in users |
| `WAIT_TIME_MIN` / `WAIT_TIME_MAX` | `1` / `3` | Think time between tasks (seconds) |
| `SMOKE_USERS` / `SMOKE_DURATION_SECONDS` | `2` / `20` | Smoke test size/duration |
| `LOAD_USERS` / `LOAD_RAMP_SECONDS` / `LOAD_HOLD_SECONDS` | `50` / `60` / `180` | Load test shape |
| `LOAD_SPAWN_RATE` | `users / ramp_seconds` | Max users spawned per second |
| `STRESS_START_USERS` / `STRESS_STEP_USERS` / `STRESS_MAX_USERS` | `10` / `10` / `100` | Stress steps |
| `STRESS_STEP_SECONDS` / `STRESS_SPAWN_RATE` | `20` / `10` | Time per step / spawn rate |
| `SPIKE_BASE_USERS` / `SPIKE_PEAK_USERS` | `5` / `100` | Spike baseline and peak |
| `SPIKE_BASELINE_SECONDS` / `SPIKE_SECONDS` / `SPIKE_RECOVERY_SECONDS` | `20` / `30` / `20` | Spike phases |
| `SPIKE_SPAWN_RATE` | `max(10, peak / 5)` | Burst spawn rate |
| `SOAK_USERS` / `SOAK_RAMP_SECONDS` / `SOAK_HOLD_SECONDS` | `20` / `30` / `600` | Soak shape |

Task tags you can filter with `--tags` / `--exclude-tags`:
`public`, `pages`, `assets`, `api`, `auth`, `dashboard`, `analytics`,
`employees`, `visits`, `metadata`, `agencies`, `logs`, `admin`, `heavy`.

## 4. Reports and what to look for

Each run creates:

```text
reports/<scenario>_<timestamp>.html            # Visual Locust report (open in browser)
reports/<scenario>_<timestamp>_stats.csv       # Per-endpoint summary
reports/<scenario>_<timestamp>_failures.csv    # Failed requests + error messages
reports/<scenario>_<timestamp>_stats_history.csv
```

Things to check in the report:

- **Failure rate** - ideally 0% (or near 0%) for the target load.
- **Response time percentiles** - compare p50, p95 and p99, not just average.
- **Requests per second (RPS)** - see where throughput stops increasing as users grow.
- **Slowest endpoints** - often the heavy dashboard/analytics/list endpoints.
- **During stress** - find the user count where errors/timeouts begin or p95 climbs sharply.
- **During soak** - watch for response times slowly increasing over time.

Locust exits with code `1` if any request fails, but the reports are still
written. Check `*_failures.csv` for details.

## Important notes

- Use a production-like stack (e.g. Gunicorn + PostgreSQL + Nginx) when you need
  meaningful scalability numbers. The Django development server (`runserver`)
  is single-process/limited and will not reflect production capacity.
- Start with `run_smoke.sh`, then `run_load.sh`, before running stress/spike
  tests. Never run stress/spike tests against production without permission;
  use a staging/local environment.
- If you test a separate static frontend port (`5500`), `/api/...` does not
  exist there. Point `BASE_URL` at the backend (`http://127.0.0.1:8000`) which
  serves both frontend and API.
- For a custom HTTPS domain, ensure it is allowed in `ALLOWED_HOSTS` /
  `CSRF_TRUSTED_ORIGINS` in `backend/.env`; otherwise login may return 403.
- Login failures / 403 CSRF errors usually mean wrong credentials, wrong host,
  or the domain is missing from Django's trusted origins.
