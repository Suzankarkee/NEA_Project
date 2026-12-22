# NEA Foreign Visit Management System — Scalability Testing Plan

## Overall test suite

| Test | Purpose | NEA example |
|---|---|---|
| Smoke Test | Check basic functionality under minimal load | 1 user |
| Load Test | Test expected traffic | 50–100 users |
| Stress Test | Find the breaking point | Gradually increase users |
| Spike Test | Test sudden traffic increases | 10 → 100 users quickly |
| Soak Test | Test performance over time | 100 users for 1 hour |

## Prerequisites

- Django dev server running: `cd backend && venv/bin/python manage.py runserver 127.0.0.1:8000`
- `scalability_test/.env` configured with `BASE_URL=http://127.0.0.1:8000` and `NEA_USERNAME`/`NEA_PASSWORD`
- Locust GUI: `http://localhost:8089` (use `--web-port 8090` if 8089 is busy)

## GUI commands

Run **one at a time** from `scalability_test/`:

### 1. Smoke Test (~1 user, 20s)
```bash
SMOKE_USERS=1 SMOKE_DURATION_SECONDS=20 \
  ../backend/venv/bin/locust -f smoke_test.py
```

### 2. Load Test (expected traffic, 50–100 users)
Example at 100 concurrent:
```bash
LOAD_USERS=100 LOAD_RAMP_SECONDS=60 LOAD_HOLD_SECONDS=120 \
  ../backend/venv/bin/locust -f load_test.py
```

### 3. Stress Test (breaking point)
```bash
STRESS_START_USERS=10 STRESS_STEP_USERS=10 STRESS_MAX_USERS=100 STRESS_STEP_SECONDS=30 \
  ../backend/venv/bin/locust -f stress_test.py
```

### 4. Spike Test (sudden burst 10 → 100)
```bash
SPIKE_BASE_USERS=10 SPIKE_PEAK_USERS=100 SPIKE_BASELINE_SECONDS=20 SPIKE_SECONDS=30 SPIKE_RECOVERY_SECONDS=20 \
  ../backend/venv/bin/locust -f spike_test.py
```

### 5. Soak Test (100 users for 1 hour)
```bash
SOAK_USERS=100 SOAK_RAMP_SECONDS=60 SOAK_HOLD_SECONDS=3600 \
  ../backend/venv/bin/locust -f soak_test.py
```

### 6. Manual (your own users/spawn rate)
```bash
../backend/venv/bin/locust -f locustfile.py
```
Then type users + spawn rate in the Locust GUI and click **Start**.

## What to watch in the GUI

| Metric | Good sign |
|---|---|
| Failure rate | Near 0% |
| Average / p95 / p99 response time | Low and stable |
| Requests per second (RPS) | Stable during hold |
| Charts tab | RPS flattening = capacity limit |
| Failures / Exceptions tabs | Note where first errors appear |

## Notes

- Press **Stop** / `Ctrl+C` between tests — only one Locust process at a time.
- Dev DB has limited data (~21 visits, 13 employees, 2 agencies) and Django `runserver` is single-process, so results reflect dev overhead rather than large-scale production capacity.
- For realistic production numbers, test against Gunicorn + PostgreSQL, not `runserver`.
