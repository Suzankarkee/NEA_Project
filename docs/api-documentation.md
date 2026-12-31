# NEA Foreign Visit Management System — API Documentation

All API endpoints are prefixed with `/api/` (see `backend/config/urls.py`). Authentication uses Django session cookies + CSRF tokens. Mutating requests (`POST`, `PUT`, `PATCH`, `DELETE`) require the `X-CSRFToken` header obtained from `GET /api/csrf/`.

Base URL (local dev, separate frontend server):
```
http://127.0.0.1:8000/api
```
When served same-origin by Django, endpoints are relative: `/api/...`.

---

## 1. Authentication & Profile

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/csrf/` | Issues CSRF cookie | Public |
| POST | `/api/employees/auth/login/` | Log in, set session cookie | Public |
| GET | `/api/employees/auth/me/` | Current user & profile | Authenticated |
| GET/PATCH | `/api/employees/auth/profile/` | View or update own profile | Authenticated |
| POST | `/api/employees/auth/logout/` | Log out, clear session | Authenticated |
| POST | `/api/employees/auth/change-password/` | Change own password | Authenticated |

### Login request body
```json
{
  "username": "string",
  "password": "string"
}
```
> Note: The login UI (`frontend/index.html`) also displays a portal selector (`Admin Portal` / `Directorate Portal`) and verifies the user's role via `GET /api/employees/auth/me/` after sign-in.

---

## 2. Organization Hierarchy & Bulk Import

| Method | Endpoint | Description | Access |
|---|---|---|---|
| POST | `/api/employees/org/bulk-import/` | Bulk import org hierarchy, employees, users, and visits (`.xlsx`, `.csv`, `.json`, or JSON body) | Admin only |
| GET | `/api/employees/org/bulk-export/` | Export full JSON backup (`?download=1` to download file) | Admin only |
| GET/POST | `/api/employees/org/directorates/` | List or create Directorates | Authenticated / Admin |
| GET/PUT/PATCH/DELETE | `/api/employees/org/directorates/<pk>/` | Directorate detail / update / delete | Authenticated / Admin |
| GET/POST | `/api/employees/org/departments/` | List or create Departments | Authenticated / Scoped |
| GET/PUT/PATCH/DELETE | `/api/employees/org/departments/<pk>/` | Department detail / update / delete | Authenticated / Scoped |
| GET/POST | `/api/employees/org/branches/` | List or create Branches | Authenticated / Scoped |
| GET/PUT/PATCH/DELETE | `/api/employees/org/branches/<pk>/` | Branch detail / update / delete | Authenticated / Scoped |
| GET/POST | `/api/employees/org/sub-branches/` | List or create Sub-Branches | Authenticated / Scoped |
| GET/PUT/PATCH/DELETE | `/api/employees/org/sub-branches/<pk>/` | Sub-Branch detail / update / delete | Authenticated / Scoped |

See [Bulk Import Guidelines](./bulk-import.md) for full payload schemas, unique matching columns, `dry_run`, and error format.

---

## 3. User & Directorate Account Management (Admin only)

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET/POST | `/api/employees/users/` | List or create portal user accounts | Admin only |
| GET/PUT/PATCH/DELETE | `/api/employees/users/<pk>/` | User account detail / update / delete | Admin only |
| POST | `/api/employees/users/<pk>/reset-password/` | Reset user password | Admin only |
| GET/POST | `/api/employees/directorates/` | List or create legacy Directorate accounts | Admin only |
| GET/PUT/PATCH/DELETE | `/api/employees/directorates/<pk>/` | Directorate account detail / update / delete | Admin only |
| POST | `/api/employees/directorates/<pk>/reset-password/` | Reset Directorate password | Admin only |

---

## 4. Employees

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/employees/` | List employees (search, filter, paginate) | Authenticated (scoped) |
| POST | `/api/employees/` | Create employee | Authenticated (scoped) |
| GET | `/api/employees/<pk>/` | Employee detail | Authenticated (scoped) |
| PUT/PATCH/DELETE | `/api/employees/<pk>/` | Update or delete employee | Authenticated (scoped) |
| GET | `/api/employees/<pk>/analytics/` | Employee BI analytics | Authenticated (scoped) |

Query parameters (list): `search`, `page`, `page_size`, `ordering`, `directorate`, `department`, `branch`, `sub_branch`, `is_active`.

---

## 5. Foreign Visits

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/foreign-visits/` | List visits (search, filter, paginate) | Authenticated (scoped) |
| POST | `/api/foreign-visits/` | Create visit | Authenticated (scoped) |
| GET | `/api/foreign-visits/<pk>/` | Visit detail | Authenticated (scoped) |
| PUT/PATCH/DELETE | `/api/foreign-visits/<pk>/` | Update or delete visit | Authenticated (scoped) |
| GET | `/api/foreign-visits/<pk>/documents/<document>/` | Download nomination/approval letter | Authenticated (scoped) |
| GET | `/api/foreign-visits/options/` | Fiscal years, countries, options | Authenticated (scoped) |
| GET | `/api/foreign-visits/export/` | Export filtered visits (`format=csv` or `format=xls`) | Authenticated (scoped) |

---

## 6. Dashboard

| Method | Endpoint | Description | Access |
|---|---|---|---|
| GET | `/api/dashboard/summary/` | Summary statistics | Authenticated (scoped) |
| GET | `/api/dashboard/analytics/` | Organization analytics | Authenticated (scoped) |
| GET | `/api/dashboard/metadata/` | Dashboard metadata | Authenticated (scoped) |
| GET | `/api/dashboard/directorates/` | Directorate statistics | Authenticated (scoped) |
| GET | `/api/dashboard/activities/` | Recent activity log (`limit` supported; Admin sees all, scoped org users see own Directorate) | Authenticated (scoped) |

---

## 7. Role Scoping & Error Responses

- **ADMIN** (`role="ADMIN"`, `directorate=null` or superuser): organization-wide access across all directorates, departments, branches, sub-branches, employees, users, visits, and logs.
- **Scoped Portal Users** (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`): access restricted to their assigned organizational unit (and visits where their unit is the assigned or sending unit).

Standard HTTP status codes:
- `200` / `201`: Success
- `400`: Validation error (field-level errors or bulk import `errors` list)
- `401`: Authentication required
- `403`: Permission denied
- `404`: Resource not found
- `409`: Conflict (e.g., deleting an employee or org unit that still has dependent records)
