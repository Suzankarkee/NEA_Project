# NEA Foreign Visit Management System (NEA-FVMS)

A centralized web-based platform for recording, managing, and monitoring official foreign visits of Nepal Electricity Authority (NEA) employees.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Key Features](#key-features)
- [Technology Stack](#technology-stack)
- [How It Works](#how-it-works)
  - [System Workflow & User Journey](#system-workflow--user-journey)
  - [Role Comparison](#role-comparison)
  - [Data & Audit Layer](#data--audit-layer)
- [Project Structure](#project-structure)
- [API Overview](#api-overview)
- [Local Installation & Setup](#local-installation--setup)
  - [Prerequisites](#prerequisites)
  - [1. Clone the Repository](#1-clone-the-repository)
  - [2. Backend Setup (Django + PostgreSQL)](#2-backend-setup-django--postgresql)
  - [3. Frontend Setup](#3-frontend-setup)
  - [4. Running Tests](#4-running-tests)
- [Deployment Guide](#deployment-guide)
- [Documentation](#documentation)
- [Security & Disclaimer](#security--disclaimer)

---

## Project Overview

The **NEA Foreign Visit Management System (NEA-FVMS)** centralizes employee foreign visit records across NEA Directorates into a single, role-secured administrative portal. It replaces fragmented tracking with structured validation, real-time summary statistics, financial-year reporting, and automatic audit logging.

## Key Features

- **Role-Based Access Control (RBAC)**: Separate workflows and data scoping for **Admin** (`ADMIN`) and **Directorate** (`DIRECTORATE`) users enforced by the Django backend.
- **Employee Management**: Maintain employee records including Employee ID (EID), PAN number, full name, designation, working office, and assigned Directorate.
- **Foreign Visit Tracking**: Record approved and actual departure/arrival dates, destination country, purpose, sending office snapshot, visit duration (auto-calculated or manual), and multi-currency TA/DA allowances (`USD`, `NPR`, `EUR`, `GBP`, `INR`, `JPY`, `SGD`, `CNY`).
- **Validation & Integrity**: Prevents invalid date ranges (departure after arrival) and enforces role-based Directorate scoping on every API request.
- **Dashboards & Insights**: Real-time summary cards, Directorate-level statistics, visual charts, and report exports (PDF via `jsPDF` and `html2canvas`).
- **Directorate Account Administration**: Admins can create Directorate accounts, update status, and reset passwords directly from the portal.
- **Audit & Activity Logging**: Automatically records key administrative and record-level actions in `ActivityLog` for accountability.

## Technology Stack

| Layer | Technology |
|---|---|
| **Backend** | Python 3.12+, Django 5.2, Django REST Framework |
| **Database** | PostgreSQL (`psycopg[binary]`, SSL required) |
| **Auth & Security** | Django Session Authentication + CSRF Protection, `django-cors-headers` |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript |
| **Export & Charts** | `jsPDF`, `html2canvas`, custom chart rendering (`frontend/js/charts.js`) |
| **Configuration** | `python-dotenv` (`.env`) |

---

## How It Works

### System Workflow & User Journey

![NEA Foreign Visit Management System — System Workflow and User Journey](docs/images/system-workflow-architecture.png)

1. **Login (`frontend/index.html`)**: Every user signs in through a single login page. Credentials are verified server-side via `POST /api/employees/auth/login/` using Django session cookies and CSRF tokens (`/api/csrf/`).
2. **Role Routing**: On login, the backend checks the user's `UserProfile.role` (`ADMIN` or `DIRECTORATE`) and routes them to the appropriate interface:
   - **Directorate Journey (`directorate.html`, `employees.html`, `foreign-visits.html`)**:
     - View summary metrics scoped to their own Directorate.
     - Manage employees belonging to their Directorate.
     - Create, view, and update foreign visit records for their Directorate with date and duplicate/integrity validation.
   - **Admin Journey (`dashboard.html`, `insights.html`, `admin.html`, `create-directorate.html`, `activity-logs.html`)**:
     - View system-wide statistics across all Directorates and destination countries.
     - Search and inspect all employee and foreign visit records, including TA/DA details.
     - Generate insights, charts, and PDF exports.
     - Create and manage Directorate user accounts, reset passwords, and review system-wide audit logs.
3. **Logout**: Calling `POST /api/employees/auth/logout/` terminates the server session and returns the user to `index.html`.

### Role Comparison

| Capability | Directorate User (`DIRECTORATE`) | Admin User (`ADMIN`) |
|---|---|---|
| **Dashboard** | Own Directorate summary & recent activity | System-wide statistics & Directorate breakdown |
| **Employees** | Create/view/edit within own Directorate | View/manage across all Directorates |
| **Foreign Visits** | Create/view/edit within own Directorate | View/manage across all Directorates |
| **Insights & Reports** | Scoped to own Directorate | System-wide insights, charts & PDF exports |
| **Account Management** | Change own password | Create/manage Directorate accounts & reset passwords |
| **Audit Logs** | — | Full activity log visibility |

### Data & Audit Layer

All requests read from and write to a central **PostgreSQL** database organized around six core models:

- `Directorate` (`apps.employees`): Organizational units with unique name, code, and active status.
- `EmployeeIdentity` (`apps.employees`): Normalized employee identity table containing only `employee_id` and `pan_number`.
- `Employee` (`apps.employees`): Employee detail records linked 1:1 to `EmployeeIdentity` and to a `Directorate`.
- `UserProfile` (`apps.employees`): Extends Django's `User` with `role` (`ADMIN` or `DIRECTORATE`) and an enforced `directorate` constraint for Directorate users.
- `ForeignVisit` (`apps.foreign_visits`): Travel records linked to `Employee` and `Directorate`, storing approved/actual dates, duration, and TA/DA details.
- `ActivityLog` (`apps.dashboard`): Audit trail of administrative and data actions.

---

## Project Structure

```text
NEA_Project/
├── backend/
│   ├── config/
│   │   ├── settings.py          # Django, DRF, CORS/CSRF, and PostgreSQL configuration
│   │   ├── urls.py              # Root URL routing (/admin/, /api/...)
│   │   ├── wsgi.py / asgi.py    # Production server entrypoints
│   ├── apps/
│   │   ├── employees/           # Directorate, Employee, UserProfile, Auth & Directorate APIs
│   │   ├── foreign_visits/      # ForeignVisit model, validation, and CRUD APIs
│   │   └── dashboard/           # ActivityLog, summary stats, and analytics APIs
│   ├── manage.py
│   ├── requirements.txt
│   └── .env.example             # Environment variable template
│
├── frontend/
│   ├── index.html               # Login page
│   ├── dashboard.html           # Admin dashboard
│   ├── directorate.html         # Directorate dashboard
│   ├── employees.html           # Employee management
│   ├── foreign-visits.html      # Foreign visit records
│   ├── insights.html            # Insights & PDF reporting
│   ├── admin.html               # Directorate account management
│   ├── create-directorate.html  # Create Directorate account
│   ├── activity-logs.html       # Audit & activity logs
│   ├── css/styles.css
│   ├── js/                      # API client (api.js), auth, store, charts, and page scripts
│   ├── vendor/                  # Bundled jspdf.umd.min.js & html2canvas.min.js
│   └── assets/                  # NEA emblem & static assets
│
├── docs/
│   ├── requirements.md
│   ├── database-design.md
│   ├── api-documentation.md
│   ├── project-workflow.md
│   └── images/system-workflow-architecture.png
│
├── .gitignore
└── README.md
```

---

## API Overview

All API endpoints are prefixed with `/api/` (see `backend/config/urls.py`):

| Prefix | Purpose |
|---|---|
| `GET /api/csrf/` | Issues CSRF cookie for the frontend |
| `/api/employees/auth/` | `login/`, `me/`, `logout/`, `change-password/` |
| `/api/employees/` | Employee list/create and detail/update endpoints |
| `/api/employees/directorates/` | Admin-only Directorate account management & password reset |
| `/api/foreign-visits/` | Foreign visit list/create and detail/update endpoints |
| `/api/dashboard/` | `summary/`, `directorates/`, and `activities/` endpoints |
| `/admin/` | Django Admin interface |

---

## Local Installation & Setup

### Prerequisites

- **Python 3.12+**
- **PostgreSQL** (with SSL enabled, as `backend/config/settings.py` configures `'sslmode': 'require'`)
- **Git**
- A local HTTP server for static files (e.g., **VS Code Live Server** or Python's `http.server`)

### 1. Clone the Repository

```bash
git clone <your-repository-url>
cd NEA_Project
```

### 2. Backend Setup (Django + PostgreSQL)

1. Navigate to `backend/` and create a virtual environment:

   ```bash
   cd backend
   python3 -m venv venv
   source venv/bin/activate
   ```

2. Install Python dependencies:

   ```bash
   pip install -r requirements.txt
   ```

3. Create your environment file from `.env.example`:

   ```bash
   cp .env.example .env
   ```

   Update `backend/.env` with your local configuration:

   ```env
   SECRET_KEY=your-random-secret-key
   DEBUG=True
   ALLOWED_HOSTS=localhost,127.0.0.1

   DB_NAME=your_database_name
   DB_USER=your_postgresql_user
   DB_PASSWORD=your_local_database_password
   DB_HOST=localhost
   DB_PORT=5432
   ```

   > **Note:** `backend/config/settings.py` requires `SECRET_KEY`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, and `DB_PORT` to be set, and connects to PostgreSQL with `sslmode=require`.

4. Apply database migrations and create an admin superuser:

   ```bash
   python manage.py migrate
   python manage.py createsuperuser
   ```

   > **Tip:** Make sure your admin user has a `UserProfile` with `role="ADMIN"` (you can create/verify this in Django Admin at `http://127.0.0.1:8000/admin/`).

5. Start the Django development server:

   ```bash
   python manage.py runserver
   ```

   The API will be available at `http://127.0.0.1:8000/api/` and Django Admin at `http://127.0.0.1:8000/admin/`.

### 3. Frontend Setup

The frontend uses cookie-based session and CSRF authentication, so it **must be served over HTTP** (opening `.html` files directly via `file://` will prevent cookies from working).

By default, `backend/config/settings.py` allows origins on ports `5500` and `5501` (`http://127.0.0.1:5500`, `http://localhost:5500`, `http://127.0.0.1:5501`, `http://localhost:5501`).

Serve `frontend/` using either:

- **Python HTTP server** (from the project root):

  ```bash
  cd frontend
  python3 -m http.server 5500
  ```

- **VS Code Live Server**: Right-click `frontend/index.html` and select **Open with Live Server**.

Then open `http://127.0.0.1:5500/index.html` in your browser. Keep the hostname consistent (`127.0.0.1` or `localhost`) so `frontend/js/api.js` targets the matching backend host on port `8000` and session/CSRF cookies are shared properly.

### 4. Running Tests

From `backend/` with your virtual environment activated:

```bash
python manage.py test
```

---

## Deployment Guide

When deploying NEA-FVMS to a staging or production server:

1. **Environment Variables (`backend/.env`)**:
   - Set `DEBUG=False`.
   - Generate a strong, unique `SECRET_KEY`.
   - Set `ALLOWED_HOSTS` to your production domain(s) / server IP (comma-separated).
   - Configure production PostgreSQL credentials (`DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`) with SSL enabled.

2. **CORS & CSRF Configuration (`backend/config/settings.py`)**:
   - Update `CORS_ALLOWED_ORIGINS` and `CSRF_TRUSTED_ORIGINS` to include your production HTTPS frontend origin(s).

3. **Frontend API URL (`frontend/js/api.js`)**:
   - `frontend/js/api.js` currently sets `API_BASE_URL` to `${API_PROTOCOL}//${API_HOST}:8000/api`.
   - In production behind a reverse proxy on standard ports (`80`/`443`), update `API_BASE_URL` in `frontend/js/api.js` to point to your production API URL (for example, `/api` if served from the same origin via Nginx).

4. **Database & Static Files**:

   ```bash
   cd backend
   source venv/bin/activate
   python manage.py migrate
   python manage.py collectstatic --noinput
   ```

5. **Application Server & Reverse Proxy**:
   - Run the Django app using a production WSGI/ASGI server such as **Gunicorn**:

     ```bash
     gunicorn config.wsgi:application --bind 127.0.0.1:8000 --workers 3
     ```

   - Place **Nginx** (or another reverse proxy) in front to:
     - Terminate TLS/HTTPS.
     - Serve `frontend/` static files and Django `staticfiles/`.
     - Proxy `/api/` and `/admin/` requests to Gunicorn (`127.0.0.1:8000`), preserving `Host` and `X-Forwarded-Proto` headers.

---

## Documentation

Detailed project documentation is maintained in the `docs/` directory:

- [Requirements](docs/requirements.md)
- [Database Design](docs/database-design.md)
- [API Documentation](docs/api-documentation.md)
- [Project Workflow](docs/project-workflow.md)

---

## Security & Disclaimer

- Never commit `.env` files, credentials, or session cookie files (`cookies.txt`, `*_cookies.txt`) to version control.
- Real employee data must not be stored in public repositories.
- This system is intended for authorized internal administrative use by the Nepal Electricity Authority (NEA), subject to organizational policies and approval.
