# NEA Foreign Visit Management System — Requirements

This document captures the functional and non-functional requirements of the NEA Foreign Visit Management System (NEA-FVMS).

---

## 1. Purpose

NEA-FVMS is a centralized, role-secured web portal for recording, managing, and monitoring official foreign visits of Nepal Electricity Authority (NEA) employees. It replaces fragmented tracking with structured validation, Nepali fiscal-year reporting, summary statistics, visual charts, report export (PDF/Excel), and automatic audit logging.

---

## 2. Functional Requirements

### 2.1 Authentication & Authorization

| ID | Requirement |
|----|-------------|
| AUTH-01 | Single login page (`frontend/index.html`) authenticates all users against the Django backend via `POST /api/employees/auth/login/`. |
| AUTH-02 | Server-side session authentication with Django CSRF protection; no frontend-only auth. |
| AUTH-03 | Five roles enforced via `UserProfile`: `ADMIN` (central, all directorates) and scoped organizational roles (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`). |
| AUTH-04 | `UserProfile.role` and `directorate` constraint validated server-side: `ADMIN`s have no directorate; scoped organizational users must be assigned an active directorate (and optional department, branch, or sub-branch). |
| AUTH-05 | Role-based redirection after login: Admin → Admin Dashboard; Directorate → Directorate Dashboard. |
| AUTH-06 | Unauthorized URL access blocked server-side per role/directorate scoping. |
| AUTH-07 | `GET /api/employees/auth/me/` returns the current authenticated user and profile. |
| AUTH-08 | `POST /api/employees/auth/logout/` terminates the server session. |
| AUTH-09 | `POST /api/employees/auth/change-password/` lets users change their own password. |

### 2.2 Employee Management

| ID | Requirement |
|----|-------------|
| EMP-01 | Maintain a normalized employee identity table containing only Employee ID (EID) and PAN number, linked 1:1 to employee detail records (full name, designation, department, working office, email, phone, directorate, active status). |
| EMP-02 | EID and PAN are unique (case-insensitive) and normalized to uppercase / trimmed on save. |
| EMP-03 | CRUD endpoints: `GET/POST /api/employees/`, `GET/PUT/PATCH /api/employees/<id>/`. |
| EMP-04 | Employee search supports filtering by name, EID, PAN, designation, department, working office, directorate. |
| EMP-05 | Paginated employee list with visit counts. |
| EMP-06 | Directorate users can manage only employees within their own directorate; Admins manage all. |

### 2.3 Foreign Visit Tracking

| ID | Requirement |
|----|-------------|
| FV-01 | Record foreign visits: employee, directorate, sending office snapshot, working office snapshot, sending arrangement, manual sponsor agency name, visit category, policy reference, approving authority, approval reference, country, purpose, fiscal year, approved/actual departure and arrival dates, duration, TA/DA providers, allowance fields, remarks. |
| FV-02 | Date integrity: approved arrival ≥ approved departure; actual arrival ≥ actual departure (when both provided). Enforced by DB check constraints and frontend validation. |
| FV-03 | Duration auto-calculated from actual dates first, then approved dates (arrival − departure, non-inclusive) when not manually provided. |
| FV-04 | Fiscal year auto-derived from departure date using Nepali calendar conversion when omitted. |
| FV-05 | Visit status derived: Upcoming (departure in future), Completed (return in past), Ongoing (otherwise). |
| FV-06 | TA/DA provider pairs restricted to confirmed categories (1–6); no new monetary amount fields may be added. |
| FV-07 | CRUD endpoints: `GET/POST /api/foreign-visits/`, `GET/PUT/PATCH /api/foreign-visits/<id>/`, `GET /api/foreign-visits/options/`, `GET /api/foreign-visits/export/`. |
| FV-08 | Directorate scoping: users only see/create visits for their own directorate; Admins see all. |
| FV-09 | Employee must belong to the selected directorate (validated on save). |

### 2.4 Dashboards & Insights

| ID | Requirement |
|----|-------------|
| DSH-01 | Admin dashboard: system-wide summary cards (total visits, employees, directorates, countries), directorate breakdown, recent activities. |
| DSH-02 | Directorate dashboard: summary cards scoped to own directorate (total visits, total employees, current FY visits). |
| DSH-03 | Insights page: charts and filters across dates, employee, sponsor agency, directorate; PDF/Excel export. |
| DSH-04 | Employee BI page (`employee-bi.html`): per-employee foreign-visit analytics — KPIs, fiscal-year/monthly/duration/country/office/TA-DA/provider distributions, sending offices, sponsor agency stats, full visit history. |
| DSH-05 | Data restricted by role/directorate on every API request. |

### 2.5 Directorate Account Administration (Admin only)

| ID | Requirement |
|----|-------------|
| DIR-01 | Create Directorate user accounts (`/api/employees/directorates/`). |
| DIR-02 | View, activate/deactivate Directorate accounts (`/api/employees/directorates/<pk>/`). |
| DIR-03 | Reset Directorate user passwords (`/api/employees/directorates/<pk>/reset-password/`). |
| DIR-04 | Admin-only endpoints; Directorate users cannot access. |

### 2.6 Audit & Activity Logging

| ID | Requirement |
|----|-------------|
| AUD-01 | `ActivityLog` model records key administrative and record-level actions (create/update/delete, login, password reset, directorate account changes). |
| AUD-02 | `GET /api/dashboard/activities/` exposes recent activity; Admins have full visibility, and scoped organizational users see activities by users in their own directorate. |

### 2.7 Reporting & Export

| ID | Requirement |
|----|-------------|
| RPT-01 | Report filters: EID, name, Directorate, offices, country, date range, fiscal year. |
| RPT-02 | Report types: Directorate-wise, employee-wise history, country-wise, fiscal-year-wise, TA/DA, date range. |
| RPT-03 | Export as CSV and Excel (`.xls`) from the backend (`ForeignVisitExportAPIView`), and PDF in-browser on `insights.html` via bundled `jsPDF`. |
| RPT-04 | Exports respect user permissions/directorate scoping. |

---

## 3. Non-Functional Requirements

| Category | Requirement |
|----------|-------------|
| **Performance** | Opt-in paginated lists (default page size `20`, max `200`); indexed fields on `Employee` and `ForeignVisit` for search/filter/sort. |
| **Security** | Django session auth + CSRF; `sslmode=require` for PostgreSQL; `.env` never committed; role/directorate scoping on every request. |
| **Reliability** | Model-level `full_clean()` on every save; DB check constraints for date ranges, allowance non-negativity, valid TA/DA pairs. |
| **Usability** | Frontend served over HTTP (cookie/CSRF require HTTP, not `file://`); debounced search input (250 ms); empty states and loading toasts. |
| **Localization** | Nepali fiscal year (Bikram Sambat) support via `nepali-date.js` / `nepali-date.py`; Nepali month labels. |
| **Maintainability** | Vanilla JS modules (`api.js`, `auth.js`, `store.js`, `charts.js`, per-page scripts); Django REST Framework serializers; separated backend apps (`employees`, `foreign_visits`, `dashboard`). |
| **Deployability** | Gunicorn + Nginx reverse proxy; environment variables via `.env`; `collectstatic` for static files. |

---

## 4. User Roles & Capabilities

| Capability | ADMIN | Scoped Org Roles (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`) |
|------------|-------|----------------------------------------------------------------------|
| Dashboard | System-wide | Own organizational scope only |
| Org Hierarchy & Bulk Import | Full CRUD + Bulk Import/Export | Read-only view of own organization (`my-organization.html`) |
| Employees | All directorates | Own organizational scope |
| Foreign Visits | All directorates | Own organizational scope |
| Insights & Export | System-wide | Own organizational scope |
| User & Directorate accounts | Full CRUD + password reset | None |
| Audit logs | Full visibility | Own directorate users (via dashboard recent activity) |
| Own profile & password | Yes | Yes |

---

## 5. Out of Scope

- No monetary TA/DA amounts are stored or computed (only provider/category references).
- No approval workflows, eligibility rules, or monetary limits are enforced; `visit_category`, `policy_reference`, `approving_authority`, `approval_reference` are stored as supplied.
- No email/SMS notifications.
- No SSO/OIDC; Django session auth only.
