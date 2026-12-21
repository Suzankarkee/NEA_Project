# Locust GUI Dashboard Test Guide

Run these commands to see **live charts and stats** in your browser.

All commands run from:

```bash
cd /home/samiee/NEA_Project/scalability_test
```

Make sure your `.env` has `BASE_URL` and admin credentials set (`NEA_USERNAME`, `NEA_PASSWORD`).

---

## How to open the GUI

After starting any command below, open:

```text
http://localhost:8089
```

Then click **Start** in the Locust web UI to begin the test.

If port 8089 is already in use:

```bash
--web-port 8090
```

Then open `http://localhost:8090`.

---

## 1. Smoke Test (2 users, 20 seconds)

Quick check that everything works with your admin account before bigger tests.

```bash
../backend/venv/bin/locust -f smoke_test.py
```

- **Duration:** ~20 seconds
- **Users:** 2
- **What to check:** 0 failures, fast response times on all main pages/APIs

---

## 2. Load Test (120 users — your main overall test)

Ramps up to 120 concurrent users over 60 seconds, holds for 120 seconds, then stops.

```bash
LOAD_USERS=120 LOAD_RAMP_SECONDS=60 LOAD_HOLD_SECONDS=120 \
  ../backend/venv/bin/locust -f load_test.py
```

- **Duration:** ~3 minutes
- **Users:** 120 concurrent at peak
- **What to check in GUI:**
  - Failure rate stays at **0%**
  - p95 response time stays low (ideally under ~500 ms)
  - Requests per second (RPS) stays stable while holding at 120 users

---

## 3. Stress Test (20 → 200 users — find the breaking point)

Steps users up by 20 every 30 seconds until it hits 200 users.

```bash
STRESS_START_USERS=20 STRESS_STEP_USERS=20 STRESS_MAX_USERS=200 STRESS_STEP_SECONDS=30 \
  ../backend/venv/bin/locust -f stress_test.py
```

- **Duration:** ~5 minutes total (5 steps)
- **Users:** 20 → 40 → 60 → 80 → 100 → ... → 200
- **What to check in GUI:**
  - Watch when errors/failures first appear
  - Watch when p95/p99 response time jumps sharply
  - That user count is your approximate practical limit

Stop early if failures spike — press **Stop** in the GUI or `Ctrl+C` in terminal.

---

## 4. Spike Test (sudden traffic burst)

Baseline traffic → sudden burst → recovery.

```bash
SPIKE_BASE_USERS=10 SPIKE_PEAK_USERS=120 SPIKE_BASELINE_SECONDS=20 \
SPIKE_SECONDS=30 SPIKE_RECOVERY_SECONDS=20 \
  ../backend/venv/bin/locust -f spike_test.py
```

- **Duration:** ~70 seconds
- **Users:** 10 → 120 → 10
- **What to check:** Does the site survive the sudden burst without failures?

---

## 5. Soak Test (long-run stability)

Sustained load for a long period to catch memory leaks or slowdowns over time.

```bash
SOAK_USERS=50 SOAK_RAMP_SECONDS=30 SOAK_HOLD_SECONDS=1800 \
  ../backend/venv/bin/locust -f soak_test.py
```

- **Duration:** 30 minutes
- **Users:** 50 sustained after ramp
- **What to check:** Response times should not slowly climb over time; memory/CPU should stay stable

Press **Stop** early if you don't need the full 30 minutes.

---

## 6. Manual Test (pick your own users in GUI)

If you want to choose user count and spawn rate manually in the dashboard:

```bash
../backend/venv/bin/locust -f locustfile.py
```

Then set values in the Locust web UI at `http://localhost:8089` and click **Start**.

---

## What to watch in the GUI dashboard

| Metric | Good sign |
|--------|-----------|
| Failure rate | Near **0%** |
| Average response time | Low and stable |
| p95 / p99 response time | No sharp spikes |
| Requests per second | Stable during hold phase |

---

## After each test

If you ran headless (`run_*.sh`), open the saved HTML report:

```bash
xdg-open "$(ls -t reports/load_*.html | head -1)"
```

Replace `load_` with `stress_`, `spike_`, `soak_`, or `smoke_` as needed.

---

## Reminder

- Run only **one** Locust process at a time. Press `Ctrl+C` to stop before starting another.
- For real production numbers, test against Gunicorn + PostgreSQL, not Django `runserver`.
