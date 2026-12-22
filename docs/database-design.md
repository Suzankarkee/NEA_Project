# NEA Foreign Visit Management System — Database Design

This document describes the PostgreSQL schema, core models, relationships, and constraints of NEA-FVMS.

---

## 1. Entity Relationship Overview

```text
Directorate 1──< Employee 1──< ForeignVisit
                 ↑              ↑
            UserProfile        Agency (optional FK, 1──<)
                  │
                  │ 1:1
                  ▼
                Django User
```

- `Directorate` — organizational unit (e.g. Transmission, Distribution).
- `Employee` — master record linked to one `Directorate`.
- `UserProfile` — extends Django `User` with `role` (`ADMIN`/`DIRECTORATE`) and an enforced `directorate`.
- `ForeignVisit` — travel record linked to `Employee`, `Directorate`, and optionally `Agency`.
- `Agency` — central master of sponsoring/travel agencies.
- `ActivityLog` — audit trail of administrative and data actions.

---

## 2. Models

### 2.1 `Directorate` (`apps.employees`)

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `name` | CharField(255) | unique | Directorate name |
| `code` | CharField(20) | unique | Directorate code |
| `is_active` | BooleanField | default=True | Active status |

Ordering: by `name`.

---

### 2.2 `Employee` (`apps.employees`)

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `employee_id` | CharField(20) | unique (case-insensitive) | Employee ID (EID), normalized uppercase |
| `directorate` | FK → Directorate | PROTECT, not null | Assigned directorate |
| `pan_number` | CharField(10) | unique (case-insensitive) | PAN number |
| `full_name` | CharField(255) | not null | Employee full name |
| `designation` | CharField(100) | not null | Job designation |
| `department` | CharField(255) | blank, default='' | Department |
| `working_office` | CharField(255) | not null | Working office |
| `email` | EmailField(255) | blank | Email |
| `phone` | CharField(30) | blank | Phone |
| `is_active` | BooleanField | default=True | Active status |

Indexes: `full_name`, `working_office`, `department`.

Constraints:
- Unique EID (case-insensitive): `employee_employee_id_ci_unique`
- Unique PAN (case-insensitive): `employee_pan_ci_unique`

`clean()` normalizes `employee_id` to uppercase/trim and `pan_number` to trim; raises validation errors for duplicates.

---

### 2.3 `UserProfile` (`apps.employees`)

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | OneToOne → Django User | CASCADE, related_name=`profile` | Auth user |
| `role` | CharField(20) | choices: `ADMIN`, `DIRECTORATE` | User role |
| `directorate` | FK → Directorate | PROTECT, null, blank | Required for DIRECTORATE; null for ADMIN |

Constraint `userprofile_role_directorate_consistency`:
- `ADMIN` → `directorate IS NULL`
- `DIRECTORATE` → `directorate IS NOT NULL`

`save()` calls `full_clean()` (unless raw) to enforce validation.

---

### 2.4 `Agency` (`apps.foreign_visits`)

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `name` | CharField(255) | unique (case-insensitive) | Agency name |
| `agency_type` | CharField(30) | choices, default=`OTHER` | Donor / Government / INTL_ORG / PRIVATE_VENDOR / UNIVERSITY / CONSULTANT / NGO / OTHER |
| `country` | CharField(100) | blank | Canonicalized country |
| `email` | EmailField(255) | blank | |
| `phone` | CharField(50) | blank | Must include country code (e.g. `+977 9841000000`) |
| `website` | URLField(255) | blank | |
| `address` | TextField | blank | |
| `description` | TextField | blank | |
| `is_active` | BooleanField | default=True | |
| `created_at` | DateTimeField | auto_now_add | |
| `updated_at` | DateTimeField | auto_now | |

Ordering: by `name`. Indexes: `agency_type`, `country`.

---

### 2.5 `ForeignVisit` (`apps.foreign_visits`)

Key fields:

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `employee` | FK → Employee | PROTECT, not null | Related name `foreign_visits` |
| `agency` | FK → Agency | PROTECT, null, blank | Optional central agency link |
| `directorate` | FK → Directorate | PROTECT, not null | Visit's own directorate (for scoping) |
| `sending_office` | CharField(255) | not null | Snapshot of sending directorate name |
| `working_office_snapshot` | CharField(255) | blank | Employee's working office at time of visit |
| `sending_arrangement` | CharField(20) | choices, blank | Own Office / Another Office / Another Agency |
| `sponsor_agency_name` | CharField(255) | blank | Manual sponsor name when not in Agency master |
| `sending_office_or_agency` | CharField(255) | blank | Free-text sending office/agency |
| `visit_category` | CharField(255) | blank | Configurable category |
| `policy_reference` | CharField(255) | blank | Policy/regulation reference |
| `approving_authority` | CharField(255) | blank | Approving authority |
| `approval_reference` | CharField(255) | blank | Approval reference / doc number |
| `country` | CharField(100) | not null | Destination country (canonicalized) |
| `purpose` | TextField | blank | Visit purpose |
| `fiscal_year` | CharField(20) | blank | Nepali fiscal year (auto-derived) |
| `visit_from` | DateField | not null | Approved departure |
| `visit_to` | DateField | not null | Approved arrival |
| `actual_departure_date` | DateField | null, blank | Actual departure |
| `actual_arrival_date` | DateField | null, blank | Actual arrival |
| `duration_days` | PositiveIntegerField | null, blank | Auto-calculated if omitted |
| `ta_provider` | CharField(20) | choices, blank | NEA / OTHER_AGENCY / NONE |
| `da_provider` | CharField(20) | choices, blank | NEA / OTHER_AGENCY / NONE |
| `ta_provided` | BooleanField | not null | Legacy boolean |
| `da_provided` | BooleanField | not null | Legacy boolean |
| `dp_rate` | CharField(100) | blank | Daily per diem rate (legacy) |
| `per_day_allowance` | DecimalField(12,2) | null, blank, ≥0 | Allowance amount |
| `allowance_currency` | CharField(3) | choices, default=`USD` | USD / NPR / EUR / GBP / INR / JPY / SGD / CNY |
| `remarks` | TextField | not null | Remarks |

Ordering: `-visit_from`, `-id`.

Check constraints:
- `foreignvisit_visit_to_after_visit_from`: `visit_to >= visit_from`
- `foreignvisit_actual_arrival_after_departure`: actual arrival ≥ actual departure (when both set)
- `foreignvisit_per_day_allowance_non_negative`: `per_day_allowance >= 0` (when set)
- `foreignvisit_valid_tada_provider_pair`: only confirmed TA/DA provider combinations allowed

Indexes: `country`, `sending_office`, `visit_from`, `fiscal_year`, `working_office_snapshot`, `ta_provider`+`da_provider`, `sending_arrangement`, `sending_office_or_agency`, `visit_category`, `policy_reference`.

Derived properties:
- `status`: Upcoming / Ongoing / Completed (based on today's date vs. visit dates)
- `ta_da_category` / `ta_da_category_label`: Category 1–6 or Unclassified/Legacy
- `visit_type` / `visit_type_label`
- `sending_arrangement_label`
- `display_purpose`: purpose or remarks fallback
- `calculate_duration()`: actual dates first, then approved dates

`save()` auto-fills `sending_office`, `working_office_snapshot`, `duration_days`, `fiscal_year`, synchronizes TA/DA providers/legacy booleans, and calls `full_clean()`.

---

### 2.6 `ActivityLog` (`apps.dashboard`)

Audit trail model (see `apps/dashboard/models.py`). Records administrative and data actions with actor, action type, object reference, and timestamp.

---

## 3. Relationships Summary

| Parent | Child | Type | Notes |
|--------|-------|------|-------|
| Directorate | Employee | 1:N | `Directorate.employees` |
| Directorate | UserProfile | 1:N | `Directorate.users` |
| Directorate | ForeignVisit | 1:N | `Directorate.foreign_visits` |
| Django User | UserProfile | 1:1 | `user.profile` |
| Employee | ForeignVisit | 1:N | `Employee.foreign_visits` |
| Agency | ForeignVisit | 1:N | `Agency.foreign_visits` (optional) |

---

## 4. Migrations

Migrations live in each app's `migrations/` directory. Apply with:

```bash
cd backend
python manage.py migrate
```

Create a superuser (ensure a `UserProfile` with `role="ADMIN"` exists):

```bash
python manage.py createsuperuser
```
