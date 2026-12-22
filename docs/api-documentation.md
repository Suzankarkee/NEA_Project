# NEA Foreign Visit Management System — API Documentation

All API endpoints are prefixed with `/api/` (see `backend/config/urls.py`). Authentication uses Django session cookies + CSRF tokens. The frontend obtains the CSRF cookie via `GET /api/csrf/` before mutating requests.

Base URL (local dev, frontend on separate Live Server port 5500/5501):
```
http://127.0.0.1:8000/api
```
When frontend is served from the same origin as Django (production), endpoints are relative: `/api/...`.

---

## 1. Authentication

| Method | Endpoint | Description | Access |
|--------|----------|-------------|--------|
| GET | `/api/csrf/` | Issues CSRF cookie | Public |
| POST | `/api/employees/auth/login/` | Log in, set session cookie | Public |
| GET | `/api/employees/auth/me/` | Current user & profile | Authenticated |
| POST | `/api/employees/auth/logout/` | Log out, clear session | Authenticated |
| POST | `/api/employees/auth/change-password/` | Change own password | Authenticated |

### Login request body
```json
{
  "username": "string",
  "password": "string",
  "role": "ADMIN | DIRECTORATE"
}
```

### Login response
```json
{
  "user": { "id": 1, "username": "..." },
  "profile": { "role": "ADMIN", "directorate": null, "directorateName": null }
}
```

---

## 2. Employees

| Method | Endpoint | Description | Access |
|--------|----------|-------------|--------|
| GET | `/api/employees/` | List employees (search, filter, paginate) | Authenticated (scoped) |
| POST | `/api/employees/` | Create employee | Authenticated (scoped) |
| GET | `/api/employees/<id>/` | Employee detail | Authenticated (scoped) |
| PUT/PATCH | `/api/employees/<id>/` | Update employee | Authenticated (scoped) |
| GET | `/api/employees/<id>/analytics/` | Employee BI analytics | Authenticated (scoped) |

### Query parameters (list)
`search`, `page`, `page_size`, `ordering`, `directorate`, `is_active`

### Employee list response
```json
{
  "items": [
    {
      "id": 1,
      "employee_id": "EID-001",
      "full_name": "Name",
      "designation": "...",
      "department": "...",
      "working_office": "...",
      "directorate_name": "...",
      "visit_count": 5
    }
  ],
  "meta": { "page": 1, "total_pages": 3, "count": 25 }
}
```

### Employee analytics response (`/<id>/analytics/`)
```json
{
  "employee": {
    "id": 1,
    "employee_id": "EID-001",
    "full_name": "...",
    "designation": "...",
    "department": "...",
    "working_office": "...",
    "directorate_name": "...",
    "pan_number": "...",
    "email": "...",
    "phone": "...",
    "is_active": true
  },
  "summary": {
    "total_visits": 5,
    "total_days_abroad": 22,
    "unique_countries_visited": 3,
    "avg_duration_days": 4.4,
    "median_duration_days": 4,
    "max_duration_days": 7,
    "upcoming_visits": 1,
    "ongoing_visits": 0,
    "completed_visits": 4,
    "most_visited_country": { "country": "India", "visit_count": 2, "total_days": 10 }
  },
  "comparison": {
    "previous_fiscal_year": "2081/82",
    "deltas": { "total_visits_pct": 25.0, "total_days_pct": 10.0, "unique_countries_pct": 0.0 },
    "previous": { "total_visits": 4, "total_days": 20, "unique_countries": 3 }
  },
  "fiscal_year_stats": [...],
  "monthly_trends": [...],
  "fiscal_month_trends": [...],
  "duration_buckets": [...],
  "country_stats": [...],
  "working_office_distribution": [...],
  "ta_da_distribution": [...],
  "ta_provider_distribution": [...],
  "da_provider_distribution": [...],
  "sending_offices": [...],
  "agency_stats": [...],
  "visit_history": [...]
}
```

---

## 3. Directorate Account Management (Admin only)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/employees/directorates/` | List Directorate accounts |
| POST | `/api/employees/directorates/` | Create Directorate account |
| GET | `/api/employees/directorates/<pk>/` | Directorate account detail |
| PUT/PATCH | `/api/employees/directorates/<pk>/` | Update (activate/deactivate) |
| POST | `/api/employees/directorates/<pk>/reset-password/` | Reset password |

---

## 4. Foreign Visits

| Method | Endpoint | Description | Access |
|--------|----------|-------------|--------|
| GET | `/api/foreign-visits/` | List visits (search, filter, paginate) | Authenticated (scoped) |
| POST | `/api/foreign-visits/` | Create visit | Authenticated (scoped) |
| GET | `/api/foreign-visits/<id>/` | Visit detail | Authenticated (scoped) |
| PUT/PATCH | `/api/foreign-visits/<id>/` | Update visit | Authenticated (scoped) |
| GET | `/api/foreign-visits/options/` | Fiscal years, countries, options | Authenticated (scoped) |
| GET | `/api/foreign-visits/export/` | Export visits (Excel/PDF) | Authenticated (scoped) |

---

## 5. Agencies

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/agencies/` | List agencies |
| POST | `/api/agencies/` | Create agency |
| GET | `/api/agencies/<pk>/` | Agency detail |
| PUT/PATCH | `/api/agencies/<pk>/` | Update agency |
| GET | `/api/agencies/<pk>/analytics/` | Agency analytics |

---

## 6. Dashboard

| Method | Endpoint | Description | Access |
|--------|----------|-------------|--------|
| GET | `/api/dashboard/summary/` | Summary statistics | Authenticated (scoped) |
| GET | `/api/dashboard/analytics/` | Organization analytics | Authenticated (scoped) |
| GET | `/api/dashboard/metadata/` | Dashboard metadata | Authenticated (scoped) |
| GET | `/api/dashboard/directorates/` | Directorate statistics | Authenticated (scoped) |
| GET | `/api/dashboard/activities/` | Recent activity log | Authenticated (Admin) |

---

## 7. Django Admin

| Endpoint | Description |
|----------|-------------|
| `/admin/` | Django Admin interface (manage models directly) |

---

## 8. Role Scoping Rules

- `ADMIN` / superuser: organization-wide access to all employees, visits, directorates, activities.
- `DIRECTORATE`: access limited to their assigned `directorate_id`; visits require both `foreign_visits__directorate_id` and `employee__directorate_id` to match.

Every API request enforces scoping server-side (see `get_user_profile`, `get_employee_queryset`, `get_dashboard_querysets`).

---

## 9. Error Responses

Validation errors return HTTP 400 with field-level detail:
```json
{
  "employee_id": ["An employee with EID 'EID-001' already exists."],
  "visit_to": ["Approved arrival date cannot be earlier than departure date."]
}
```

Authentication failures return HTTP 401; authorization failures return HTTP 403; not found returns HTTP 404.
