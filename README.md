# NEA Foreign Visit Management System (NEA-FVMS)

A centralized, role-based web application for recording, validating, analyzing, and reporting official foreign visits of **Nepal Electricity Authority (NEA)** employees.

---

## Table of Contents

- [Overview](#overview)
- [Key Features](#key-features)
- [Using the Portal](#using-the-portal)
  - [Signing In and Account Basics](#signing-in-and-account-basics)
  - [Admin Quick Path](#admin-quick-path)
  - [Directorate Quick Path](#directorate-quick-path)
  - [Recording a Foreign Visit](#recording-a-foreign-visit)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
  - [Request Flow](#request-flow)
  - [Roles and Permissions](#roles-and-permissions)
  - [Data Model](#data-model)
  - [Bulk Import & Backup Guidelines](#bulk-import--backup-guidelines)
- [Project Structure](#project-structure)
- [API Overview](#api-overview)
  - [Authentication and CSRF](#authentication-and-csrf)
  - [Endpoints](#endpoints)
  - [Filtering, Pagination, and Exports](#filtering-pagination-and-exports)
- [Local Setup](#local-setup)
  - [Prerequisites](#prerequisites)
  - [1. Clone the Repository](#1-clone-the-repository)
  - [2. Create the PostgreSQL Database](#2-create-the-postgresql-database)
  - [3. Configure the Backend](#3-configure-the-backend)
  - [4. Run Migrations and Create an Admin](#4-run-migrations-and-create-an-admin)
  - [5. Start the Application](#5-start-the-application)
  - [6. Optional: Frontend Dev Server](#6-optional-frontend-dev-server)
  - [7. Optional: Cloudflare Quick Tunnel](#7-optional-cloudflare-quick-tunnel)
- [Running Tests](#running-tests)
- [Scalability Testing](#scalability-testing)
- [Deployment Guide](#deployment-guide)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)
- [Security and Data Privacy](#security-and-data-privacy)

---

## Overview

**NEA-FVMS** replaces fragmented spreadsheets and manual registers with a single secure portal for managing employee foreign travel records across NEA Directorates. The system combines structured data validation, role-based data scoping, normalized agency records, financial-year reporting, dashboards, exports, and audit logging.

The backend is a **Django + Django REST Framework** application with a **PostgreSQL** database. The frontend is a lightweight **HTML/CSS/vanilla JavaScript** single-page-per-module interface served either directly by Django or by a separate static server such as VS Code Live Server or Python's `http.server`.

---

## Key Features

- **Role-based access control (RBAC)**
  - Separate workflows for **Admin (`ADMIN`)** and **Directorate (`DIRECTORATE`)** users.
  - Directorate accounts are tied to a specific active Directorate, and all data access is scoped server-side — not just hidden in the UI.

- **4-Level Organizational Hierarchy & Bulk Import**
  - Manage **Directorates → Departments / Provinces → Branches / Offices → Sub-Branches** in `org-management.html`.
  - Automated transactional bulk import via `POST /api/employees/org/bulk-import/` (JSON API, `.json`, `.xlsx`, `.csv`), the `import_full_data` management command, and the Admin UI upload modal with `dry_run` validation.
  - Admins can create Directorate accounts, update account details, activate/deactivate accounts, reset passwords, and delete accounts that are no longer in use.
  - Users can change their own password from the portal.

- **Employee management**
  - Maintain employee master records with Employee ID (EID), PAN number, full name, designation, department, working office, email, phone, Directorate, and active status.
  - Admins manage employees across all Directorates; Directorate users manage employees only within their own Directorate.
  - Employees with existing foreign visit records are protected from deletion.

- **Foreign visit management**
  - Record approved travel dates, actual departure/arrival dates, duration (auto-calculated or manually supplied), destination country, purpose, fiscal year, approval details, and remarks.
  - Conditional sending-arrangement logic:
    - **Own Office** — the **Sending Office** field is auto-filled from the employee's working office and remains editable.
    - **Another Office** — captures the name of the sending office.
    - **Another Agency** — captures an Agency / Sponsor.
  - **Agency / Sponsor type-ahead** links to the central Agency master when an exact match exists, while still allowing a manually typed agency name when the agency is not listed.
  - **TA/DA provider tracking** records whether TA and DA are provided by NEA, an agency, or self-sponsored, with six confirmed provider-pair categories and agency names shown alongside provider labels.
  - Validation covers required fields, date ordering, duplicate/integrity checks, provider-pair consistency, and country name normalization.

- **Agency master and analytics**
  - Central directory of agencies with type, country, contact person, email, phone, website, address, description, and active status.
  - Visit counts and employee counts are attached to each agency, with Directorate users seeing analytics scoped only to their own Directorate.
  - Agencies referenced by foreign visits are protected from deletion.

- **Dashboards and business intelligence**
  - Admin dashboard with system-wide summaries, Directorate breakdowns, recent visits, and activity.
  - Directorate dashboard scoped to the user's own Directorate.
  - Employee-wise BI page with search, per-employee visit history, category/agency breakdowns, and charts.
  - Insights & Reporting page with filters and visual summaries by country, fiscal year, Directorate, agency, TA/DA category, visit type, sending arrangement, and spending/allowance records.
  - Nepali (Bikram Sambat) date-picker helpers and fiscal-year handling.

- **Reporting and exports**
  - Filter foreign visit records from the UI.
  - Export filtered records as **CSV** or **Excel-compatible `.xls`** from the backend.
  - Generate **PDF** reports in the browser using bundled `jsPDF` and `html2canvas`, or print the report view.

- **Audit trail**
  - Key actions are recorded in `ActivityLog`, including logins/logouts, password changes, and create/update/delete operations for employees, Directorates, foreign visits, and agencies.
  - Admins can review the full activity log; Directorate users see recent activity for users in their own Directorate.

- **Cloudflare Tunnel support**
  - `run-cloudflare.sh` starts Django on port `8000` and opens a `cloudflared` quick tunnel for demos and remote testing.

- **Scalability test suite**
  - Separate Locust-based suite for smoke, load, stress, spike, and soak testing with HTML/CSV reports.

---

## Using the Portal

For step-by-step click-through instructions, validation messages, and role checklists, see the [NEA-FVMS User Manual](docs/user-manual.md). The quick paths below summarize the main portal journeys.

### Signing In and Account Basics

1. Open the portal and select the login role that matches your account: **प्रशासन (Admin Portal)** or **निर्देशनालय (Directorate Portal)**.
2. Enter your username and password, then click **Sign In**. Admins land on the Admin Dashboard; Directorate users land on the Directorate Dashboard.
3. Use **Change Password** at the bottom of the sidebar to update your own password (minimum 8 characters), and **Logout** to end the session.
4. A wrong portal selection is rejected. If your Directorate account is inactive or you forgot your password, contact an Admin to reactivate or reset the account.

### Admin Quick Path

1. **Directorate Accounts** — create Directorate logins, edit details, reset passwords, activate/deactivate accounts, and delete unused accounts.
2. **Employees** — add and maintain employees across all Directorates.
3. **Agencies** — maintain the central agency master; visit forms can still accept an unlisted agency name as free text.
4. **Foreign Visits** — record, filter, view, edit, delete, and export visit records.
5. **Employee BI** and **Insights & Reports** — review employee-wise and system-wide analytics, then export PDF, Excel, or CSV reports.
6. **Activity Logs** — review the audit trail of portal actions.

### Directorate Quick Path

1. **Directorate Dashboard** — view summary cards, charts, and upcoming, ongoing, and recent visits for your Directorate.
2. **Office Employees** — manage employees belonging to your own Directorate.
3. **Agencies** — browse the master directory in read-only mode and open agency history scoped to your Directorate.
4. **Foreign Visits** — record and manage visits for employees in your Directorate and export filtered records.
5. **Employee BI** and **Office Insights & Reports** — view Directorate-scoped analytics and exports.
6. **Change Password** and **Logout** — available in the sidebar footer on every page.

### Recording a Foreign Visit

1. **Employee** — type an EID or name and pick the matching employee from the suggestions.
2. **Sending Office (Directorate)** — Admins choose the sending Directorate, which must match the employee's Directorate; Directorate users are fixed to their own Directorate.
3. **Sending Arrangement** — choose the sender:
   - **Own Office** — the **Sending Office** field is auto-filled from the employee's working office and remains editable.
   - **Another Office** — enter the name of the NEA office that sent the employee.
   - **Another Agency** — enter the external agency in **Agency / Sponsor**.
4. **Agency / Sponsor** — shown for **Another Agency** or when TA/DA Provider is **Agency**. Pick a master agency or type the name manually; an exact master match is linked automatically.
5. **Destination and dates** — enter the real destination country, then approved and optional actual dates in **AD** or **BS** calendar mode. Approved dates are required and must be in order.
6. **TA / DA Providers** — choose a valid pair from `NEA`, `Agency`, and `None (Self-sponsored)`. The visit category is derived automatically; if either provider is **Agency**, enter **Agency / Sponsor**.
7. **Fiscal year, duration, and allowance** — the Nepali Fiscal Year and duration can auto-calculate from dates and remain editable; optional legacy allowance fields update the **Travel Allowance Summary**. Complete the purpose and save the record.

---

## Technology Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3.12+, Django 5.2, Django REST Framework |
| **Database** | PostgreSQL (`psycopg[binary]`, SSL required by settings) |
| **Authentication** | Django session authentication + CSRF protection |
| **API security** | Role-based permissions, server-side queryset scoping, `django-cors-headers` |
| **Frontend** | HTML5, CSS3, vanilla JavaScript |
| **Charts and exports** | Custom chart renderer (`frontend/js/charts.js`), `jsPDF`, `html2canvas` |
| **Nepali date support** | `bikram-sambat`, custom Nepali date helpers/picker |
| **Configuration** | `python-dotenv` (`backend/.env`) |
| **Testing** | Django test suite, Locust scalability tests |

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────┐
│  Browser                                                     │
│  HTML/CSS/JS pages (frontend/)                               │
│  Session cookie + CSRF token                                 │
└──────────────────────────────┬───────────────────────────────┘
                               │ fetch("/api/...")
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  Django 5.2 + Django REST Framework                          │
│  ├── apps.employees       Accounts, roles, employees,        │
│  │                         Directorates, auth, permissions    │
│  ├── apps.foreign_visits  Agencies, foreign visits,          │
│  │                         validation, analytics, export     │
│  └── apps.dashboard       Activity logs, summaries, BI       │
└──────────────────────────────┬───────────────────────────────┘
                               │ Django ORM
                               ▼
┌──────────────────────────────────────────────────────────────┐
│  PostgreSQL                                                  │
└──────────────────────────────────────────────────────────────┘
```

![NEA Foreign Visit Management System — System Workflow and User Journey](docs/images/system-workflow-architecture.png)

The frontend calls the API through `frontend/js/api.js`. When the app is served from ports `5500` or `5501`, API requests target the same host on port `8000`. When served directly by Django or behind a reverse proxy/tunnel, API requests use the same origin (`/api`).

### Request Flow

1. The browser requests `GET /api/csrf/` to obtain a CSRF cookie.
2. Credentials are submitted to `POST /api/employees/auth/login/` using Django session authentication.
3. `GET /api/employees/auth/me/` returns the authenticated username, role, and assigned Directorate.
4. The frontend routes the user to the appropriate dashboard:
   - `ADMIN` → `dashboard.html`
   - `DIRECTORATE` → `directorate.html`
5. Every API request is authorized on the server. Directorate users only receive records belonging to their own active Directorate.
6. Unauthenticated or unauthorized requests are rejected with standard HTTP error responses; the frontend redirects back to `index.html`.

### Roles and Permissions

| Capability | Admin (`ADMIN`) | Directorate (`DIRECTORATE`) |
|---|---|---|
| **Dashboard** | System-wide statistics, Directorate breakdowns, recent activity | Own Directorate summary and recent activity |
| **Employees** | View/manage all employees | View/manage employees in own Directorate only |
| **Foreign visits** | View/manage all visit records | View/manage visits in own Directorate only |
| **Agencies** | Manage agency master records and view analytics | Read-only directory access with analytics scoped to own Directorate |
| **Insights & Reports** | System-wide filters, charts, exports | Own Directorate filters, charts, exports |
| **Employee BI** | Any employee | Employees in own Directorate only |
| **Directorate accounts** | Create, update, activate/deactivate, reset password, delete | No access |
| **Activity logs** | Full audit trail | Recent activity for own Directorate users |
| **Own password** | Can change own password | Can change own password |

Permissions are enforced by reusable DRF permission classes in `backend/apps/employees/permissions.py`, with queryset-level scoping in the employees, foreign visits, agencies, and dashboard views.

All requests read from and write to a central **PostgreSQL** database organized around the 4-level organizational hierarchy and core travel models:

- `Directorate`, `Department`, `Branch`, `SubBranch` (`apps.employees`): 4-level NEA organizational hierarchy.
- `EmployeeIdentity` (`apps.employees`): Normalized employee identity table containing `employee_id` (PK) and `pan_number`.
- `Employee` & `EmployeeAssignment` (`apps.employees`): Employee detail records linked 1:1 to `EmployeeIdentity`, assigned to the 4-level org hierarchy with assignment history.
- `UserProfile` (`apps.employees`): Extends Django's `User` with `role` (`ADMIN`, `DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`), org scoping, and granular permissions.
- `ForeignVisit` (`apps.foreign_visits`): Travel records linked to `Employee` and assigned/sending org units, storing approved/actual dates, duration, TA/DA providers, and letter documents.
- `ActivityLog` (`apps.dashboard`): Audit trail of administrative and data actions.

---

## Bulk Import & Backup Guidelines

Admins can bulk-import full company data (`.json`, `.xlsx`, `.csv`, or JSON API body) and download full JSON backups:

- **API Endpoints (Admin only)**:
  - `POST /api/employees/org/bulk-import/` (supports `?dry_run=true` or `"dry_run": true`)
  - `GET /api/employees/org/bulk-export/?download=1` (full backup including `department`, `branch`, `sub_branch` columns)
- **CLI Command**:
  ```bash
  cd backend
  ./venv/bin/python manage.py import_full_data --file ../docs/examples/sample_full_data.json --dry-run
  ./venv/bin/python manage.py import_full_data --file ../docs/examples/sample_full_data.json
  ```
- **Admin UI**: **Organization Management → Bulk Import (.xlsx / .csv / .json)** & **Backup Data (.json)**.
- **Dependency Order & Transactional Safety**:
  1. `Directorates` → `Departments` → `Branches` → `Sub-Branches` → `Employees` → `Users` → `Foreign Visits`
  2. Wrapped in `transaction.atomic()` — all records are pre-validated and either everything imports or nothing is saved.
  3. Parent relations are resolved automatically by name/code, and `employee_count` is dynamically computed at every org level.
- **Unique Matching Columns (No Duplicates on Re-Import)**:
  - **Directorate**: `name` or `code`
  - **Department**: `(directorate, name)`
  - **Branch**: `(department, name)`
  - **Sub-Branch**: `(branch, name)`
  - **Employee**: `employee_id` / `eid` (`pan_number` must also be unique)
  - **User**: `username` (`password` required on create, optional on update)
  - **Foreign Visit**: `(employee, country, visit_from, visit_to)`
- **Full Database Disaster-Recovery Backup (`pg_dump` — includes passwords, activity logs, and uploaded letter binaries)**:
  ```bash
  # Backup
  pg_dump -h 127.0.0.1 -U nea_user -Fc nea_db > nea_db_$(date +%F).dump
  # Restore
  pg_restore -h 127.0.0.1 -U nea_user -d nea_db --clean --if-exists nea_db_YYYY-MM-DD.dump
  ```

See [`docs/bulk-import.md`](docs/bulk-import.md) and sample files in [`docs/examples/sample_full_data.json`](docs/examples/sample_full_data.json) and [`docs/examples/sample_employees.csv`](docs/examples/sample_employees.csv).

---

## Project Structure

```text
NEA_Project/
├── backend/
│   ├── config/
│   │   ├── settings.py          # Django, DRF, database, CORS/CSRF, env config
│   │   ├── urls.py              # API routes, admin, and frontend serving
│   │   ├── wsgi.py
│   │   └── asgi.py
│   ├── apps/
│   │   ├── employees/           # Auth, roles, employees, Directorate accounts
│   │   │   ├── models.py
│   │   │   ├── auth_views.py
│   │   │   ├── directorate_views.py
│   │   │   ├── views.py
│   │   │   ├── serializers.py
│   │   │   ├── permissions.py
│   │   │   ├── urls.py
│   │   │   └── migrations/
│   │   ├── foreign_visits/      # Agencies, foreign visits, validation, exports
│   │   │   ├── models.py
│   │   │   ├── serializers.py
│   │   │   ├── views.py
│   │   │   ├── agency_views.py
│   │   │   ├── agency_urls.py
│   │   │   ├── utils.py
│   │   │   ├── nepali_date.py
│   │   │   ├── urls.py
│   │   │   └── migrations/
│   │   └── dashboard/           # Activity logs, summary stats, analytics
│   │       ├── models.py
│   │       ├── views.py
│   │       ├── utils.py
│   │       ├── urls.py
│   │       └── migrations/
│   ├── manage.py
│   ├── requirements.txt
│   ├── .env.example
│   └── venv/                    # Local virtual environment (ignored)
│
├── frontend/
│   ├── index.html               # Login
│   ├── dashboard.html           # Admin dashboard
│   ├── directorate.html         # Directorate dashboard
│   ├── employees.html           # Employee management
│   ├── foreign-visits.html      # Foreign visit records and forms
│   ├── agencies.html            # Agency master and historical analytics
│   ├── employee-bi.html         # Employee-wise business intelligence
│   ├── insights.html            # Insights, charts, and report exports
│   ├── admin.html               # Directorate account management
│   ├── create-directorate.html  # Create Directorate account
│   ├── activity-logs.html       # System activity log
│   ├── assets/                  # NEA emblem and static assets
│   ├── css/styles.css
│   ├── js/                      # API client, auth, charts, page controllers
│   └── vendor/                  # Bundled jsPDF and html2canvas
│
├── docs/
│   ├── user-manual.md
│   ├── project-workflow.md
│   ├── images/
│   │   └── system-workflow-architecture.png
│   └── ...                      # Extended documentation
│
├── scalability_test/            # Locust smoke/load/stress/spike/soak tests
│   ├── scripts/
│   ├── common.py
│   ├── locustfile.py
│   ├── smoke_test.py
│   ├── load_test.py
│   ├── stress_test.py
│   ├── spike_test.py
│   ├── soak_test.py
│   └── README.md
│
├── run-cloudflare.sh            # Starts Django + Cloudflare quick tunnel
├── README.md
└── .gitignore
```

---

## API Overview

All API endpoints are prefixed with `/api/`. Responses are JSON unless an export endpoint is called. Unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) require a valid CSRF token in addition to an authenticated session.

### Authentication and CSRF

| Method | Endpoint | Access | Description |
|---|---|---|---|
| `GET` | `/api/csrf/` | Public | Sets the `csrftoken` cookie used by the frontend. |
| `POST` | `/api/employees/auth/login/` | Public | Signs in with `username` and `password`, starts a Django session, and logs the login. |
| `GET` | `/api/employees/auth/me/` | Authenticated | Returns username, role, superuser flag, and assigned Directorate. |
| `POST` | `/api/employees/auth/logout/` | Authenticated | Ends the session and logs the logout. |
| `POST` | `/api/employees/auth/change-password/` | Authenticated | Changes the current user's password after validating the old password. |

### Endpoints

| Resource | Methods | Endpoint(s) | Notes |
|---|---|---|---|
| **Employees** | `GET`, `POST` | `/api/employees/` | List/search or create employees. Results are role-scoped. |
| | `GET`, `PUT`, `PATCH`, `DELETE` | `/api/employees/<id>/` | Retrieve, update, or delete an employee. Deletion returns `409` if visits reference the employee. |
| | `GET` | `/api/employees/<id>/analytics/` | Employee-wise visit history and aggregated analytics. |
| **Directorate accounts** | `GET`, `POST` | `/api/employees/directorates/` | Admin-only list/create of Directorate accounts. |
| | `GET`, `PUT`, `PATCH`, `DELETE` | `/api/employees/directorates/<id>/` | Admin-only detail, update, activation changes, and deletion. |
| | `POST` | `/api/employees/directorates/<id>/reset-password/` | Admin-only password reset for the Directorate account. |
| **Foreign visits** | `GET`, `POST` | `/api/foreign-visits/` | List/filter or create visit records. |
| | `GET`, `PUT`, `PATCH`, `DELETE` | `/api/foreign-visits/<id>/` | Retrieve, update, or delete a visit record. |
| | `GET` | `/api/foreign-visits/options/` | Returns configured dropdown/reference options, countries, and related data. |
| | `GET` | `/api/foreign-visits/export/` | Exports filtered records with `format=csv` or `format=xls`. |
| **Agencies** | `GET`, `POST` | `/api/agencies/` | List/search agencies with visit and employee counts, or create an agency. |
| | `GET`, `PUT`, `PATCH`, `DELETE` | `/api/agencies/<id>/` | Retrieve, update, or delete an agency. Agencies with linked visits cannot be deleted (`409`). |
| | `GET` | `/api/agencies/<id>/analytics/` | Historical analytics for an agency, scoped to the caller's role. |
| **Dashboard and BI** | `GET` | `/api/dashboard/summary/` | Dashboard summary metrics for the caller's scope. |
| | `GET` | `/api/dashboard/analytics/` | Organization/directorate analytics with filter support. |
| | `GET` | `/api/dashboard/metadata/` | Filter metadata: directorates, countries, fiscal years, offices, and option values. |
| | `GET` | `/api/dashboard/directorates/` | Directorate-wise statistics (admin view system-wide; Directorate view scoped). |
| | `GET` | `/api/dashboard/activities/` | Recent activity log entries (`limit` supported). |
| **Django Admin** | — | `/admin/` | Built-in admin interface for low-level data administration. |

### Filtering, Pagination, and Exports

- List endpoints support query-string filtering. Foreign visits support filters such as `search`, `employee`, `employee_id`, `employee_name`, `directorate`, `agency`, `agency_type`, `agency_name`, `working_office`, `sending_office`, `country`, `country_exact`, `fiscal_year`, `date_from`, `date_to`, `status`, `sending_arrangement`, `sending_office_or_agency`, `ta_provider`, `da_provider`, `ta_da_category`, `visit_type`, `visit_category`, `policy_reference`, `approving_authority`, `approval_reference`, `duration_threshold`, `min_duration`, `max_duration`, `ordering`, and `sort`.
- Pagination is **opt-in** for backward compatibility. Pass `page` and/or `page_size`, or `paginate=1`, to receive a paginated envelope with `count`, `page`, `page_size`, `total_pages`, `next`, and `previous`. Default page size is `20`; maximum is `200`. Without pagination parameters, list endpoints return a flat JSON array with an `X-Total-Count` response header.
- Export endpoint example:

  ```text
  GET /api/foreign-visits/export/?format=csv&fiscal_year=2082/83
  GET /api/foreign-visits/export/?format=xls&directorate=1
  ```

- Typical status codes: `200` success, `201` created, `204` deleted, `400` validation error, `401`/`403` authentication or permission failure, `404` not found, and `409` conflict/protected deletion.

---

## Local Setup

### Prerequisites

- **Python 3.12+**
- **PostgreSQL** with SSL enabled (the project uses `sslmode=require` in `backend/config/settings.py`)
- **Git**
- Optional: **Node.js** for JavaScript syntax checks
- Optional: **cloudflared** for the Cloudflare Tunnel helper script
- Optional: **Locust** for scalability tests

### 1. Clone the Repository

```bash
git clone https://github.com/Suzankarkee/NEA_Project.git
cd NEA_Project
```

### 2. Create the PostgreSQL Database

Using `psql` as a PostgreSQL superuser, create a database and user:

```sql
CREATE USER nea_user WITH PASSWORD 'your-password';
CREATE DATABASE nea_fvms OWNER nea_user;
```

Or from the shell:

```bash
psql -U postgres -c "CREATE USER nea_user WITH PASSWORD 'your-password';"
psql -U postgres -c "CREATE DATABASE nea_fvms OWNER nea_user;"
```

Ensure your PostgreSQL server accepts SSL connections, because the Django database configuration requires `sslmode=require`.

### 3. Configure the Backend

```bash
cd backend
python3 -m venv venv
source venv/bin/activate          # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` with your local settings:

```env
SECRET_KEY=replace-with-a-long-random-secret-key
DEBUG=True

DB_NAME=nea_fvms
DB_USER=nea_user
DB_PASSWORD=your-password
DB_HOST=localhost
DB_PORT=5432
```

Optional configuration variables:

| Variable | Purpose |
|---|---|
| `ALLOWED_HOSTS` | Comma-separated hostnames accepted by Django. Defaults include `localhost`, `127.0.0.1`, and `.trycloudflare.com`. |
| `CORS_ALLOWED_ORIGINS` | Comma-separated frontend origins allowed to call the API. Defaults include ports `5500` and `5501` on `localhost`/`127.0.0.1`. |
| `CSRF_TRUSTED_ORIGINS` | Comma-separated origins trusted for CSRF-protected requests. |
| `FOREIGN_VISIT_CATEGORIES` | Comma-separated visit category options. |
| `FOREIGN_VISIT_POLICY_REFERENCES` | Comma-separated policy/regulation reference options. |
| `FOREIGN_VISIT_APPROVING_AUTHORITIES` | Comma-separated approving authority options. |
| `FOREIGN_VISIT_APPROVAL_REFERENCES` | Comma-separated approval reference options. |

> Never commit `.env`, credentials, or session cookie files. They are ignored by `.gitignore`.

### 4. Run Migrations and Create an Admin

From `backend/` with the virtual environment active:

```bash
python manage.py migrate
python manage.py createsuperuser
```

Creating a Django superuser automatically creates or synchronizes an `ADMIN` `UserProfile`. Directorate portal accounts can then be created from the Admin UI (`admin.html` / `create-directorate.html`) or the API.

### 5. Start the Application

```bash
python manage.py runserver 127.0.0.1:8000
```

Then open:

- **Application UI:** `http://127.0.0.1:8000/`
- **API base:** `http://127.0.0.1:8000/api/`
- **Django Admin:** `http://127.0.0.1:8000/admin/`

Django serves the `frontend/` pages and assets directly in addition to the API, so cookies and CSRF work on the same origin.

### 6. Optional: Frontend Dev Server

To work on the frontend separately, serve `frontend/` on port `5500` or `5501`:

```bash
cd frontend
python3 -m http.server 5500
```

Open `http://127.0.0.1:5500/index.html` (or use VS Code Live Server). When the page runs on port `5500`/`5501`, `frontend/js/api.js` automatically targets the backend at the same hostname on port `8000`.

> Do **not** open the HTML files directly with `file://`. Session cookies and CSRF only work over HTTP, and the hostname (`127.0.0.1` vs `localhost`) should stay consistent.

### 7. Optional: Cloudflare Quick Tunnel

For a quick remote demo, `run-cloudflare.sh` starts Django on port `8000` and opens a `cloudflared` tunnel to it:

```bash
# Requires ./backend/venv and cloudflared
./run-cloudflare.sh
```

Django settings already allow `.trycloudflare.com` hosts and trusted origins. Use this only for temporary demos, not production.

---

## Running Tests

The Django test suite lives alongside each app (`apps.employees`, `apps.foreign_visits`, `apps.dashboard`).

```bash
cd backend
source venv/bin/activate
python manage.py test
```

For the test runner to create its temporary test database, the PostgreSQL user needs `CREATEDB` permission:

```sql
ALTER USER nea_user CREATEDB;
```

Optional JavaScript syntax check (requires Node.js):

```bash
for f in frontend/js/*.js; do node --check "$f"; done
```

---

## Scalability Testing

A separate **Locust** test suite is included in `scalability_test/`. It covers public pages/assets, authentication, and the same read APIs used by the frontend, without creating/modifying application data. The suite's `README.md` documents full details, tuning variables, and report interpretation.

Quick start:

```bash
cd scalability_test
cp .env.example .env
../backend/venv/bin/pip install -r requirements.txt
# Set NEA_USERNAME / NEA_PASSWORD in .env for authenticated API traffic
./scripts/run_smoke.sh
./scripts/run_load.sh
./scripts/run_stress.sh
./scripts/run_spike.sh
./scripts/run_soak.sh
```

Reports are written to `scalability_test/reports/` as HTML and CSV files.

---

## Deployment Guide

When deploying to a staging or production environment:

1. **Environment (`backend/.env`)**
   - Set `DEBUG=False`.
   - Use a strong, unique `SECRET_KEY`.
   - Set `ALLOWED_HOSTS` to your production domain(s).
   - Configure production PostgreSQL credentials with SSL enabled.
   - Set `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` to your HTTPS frontend/API origin(s).

2. **Database migrations**

   ```bash
   cd backend
   source venv/bin/activate
   python manage.py migrate
   ```

3. **Application server**
   - Run Django with a production WSGI server such as Gunicorn:

     ```bash
     pip install gunicorn
     gunicorn config.wsgi:application --bind 127.0.0.1:8000 --workers 3
     ```

4. **Reverse proxy and static files**
   - Terminate HTTPS at Nginx or another reverse proxy.
   - Serve `frontend/` as static files or route requests to Django depending on your deployment layout.
   - Proxy `/api/` and `/admin/` to Gunicorn, preserving `Host` and `X-Forwarded-Proto`.
   - Ensure `frontend/js/api.js` uses the right API origin. Same-origin deployments use `/api` automatically; separate static servers on ports `5500`/`5501` target port `8000`.

5. **Operational checks**
   - Confirm login works over HTTPS and cookies are set correctly.
   - Verify admin-only endpoints reject Directorate accounts with `403`.
   - Run a smoke test or health check against `/api/csrf/` and the login endpoint.
   - Back up PostgreSQL regularly and avoid committing production data or secrets.

---

## Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `403 Forbidden` on login or API write | CSRF token missing or origin mismatch. Open the UI over HTTP/HTTPS (not `file://`), keep the hostname consistent, and add the origin to `CSRF_TRUSTED_ORIGINS`/`CORS_ALLOWED_ORIGINS` if using a custom domain. |
| Frontend cannot reach the API | Start Django on port `8000`. If using a dev server, use port `5500` or `5501` so `api.js` targets the backend correctly. |
| `permission denied to create database` during tests | The DB user needs `CREATEDB`: run `ALTER USER nea_user CREATEDB;` as a PostgreSQL superuser. |
| PostgreSQL SSL error | `backend/config/settings.py` uses `sslmode: require`. Enable SSL on your PostgreSQL server or adjust only for a controlled local development environment. |
| `409 Conflict` when deleting | Employees with foreign visits, agencies with visits, and Directorates with employees/visits are protected from accidental deletion. |
| `403` after opening a Cloudflare tunnel | Ensure the tunnel hostname is covered by `ALLOWED_HOSTS` and `CSRF_TRUSTED_ORIGINS` (the defaults allow `*.trycloudflare.com`). |
| Blank charts or missing data | Confirm you are logged in and that the backend is running; some modules also depend on filter selections returning at least one record. |

---

## Documentation

- [`docs/database-design.md`](docs/database-design.md) — PostgreSQL schema, 4-level org hierarchy tables, relationships, and constraints.
- [`docs/api-documentation.md`](docs/api-documentation.md) — complete REST API endpoint reference, role scoping, and error responses.
- [`docs/bulk-import.md`](docs/bulk-import.md) — Bulk Import API, CLI (`import_full_data`), unique matching columns, `dry_run`, and `.xlsx`/`.csv`/`.json` guidelines.
- [`docs/user-manual.md`](docs/user-manual.md) — step-by-step Admin and Directorate user guide with validation messages and checklists.
- [`docs/project-workflow.md`](docs/project-workflow.md) — role-based workflow and module overview.
- [`docs/employee-bi.md`](docs/employee-bi.md) — Employee-wise Business Intelligence documentation.
- This README — setup, architecture, testing, deployment, and troubleshooting.

---

## Security and Data Privacy

- All access control is enforced by the backend; hiding UI elements is not a security boundary.
- Session cookies are used for authentication, and CSRF tokens protect state-changing requests.
- Passwords are validated and hashed by Django's authentication framework.
- Never commit `.env` files, credentials, or session cookie files. `.gitignore` excludes them, but verify before pushing.
- Do not store real employee personal data in public repositories or demo databases.
- In production, always use HTTPS, configure trusted origins explicitly, and restrict database and API access to authorized networks/users.
- This system is intended for authorized administrative use by the Nepal Electricity Authority, subject to its organizational policies and data-protection requirements.
