# NEA Foreign Visit Management System (NEA-FVMS)

A centralized web-based system for managing and monitoring official foreign visits of Nepal Electricity Authority (NEA) employees.

## Project Overview

The NEA Foreign Visit Management System (NEA-FVMS) aims to simplify the recording, management, and monitoring of employee foreign visits through a centralized administrative platform.

The system is intended to help authorized administrators maintain employee visit records, monitor expected return dates, and generate useful reports.

## Objectives

- Maintain employee information.
- Record and manage official foreign visits.
- Track departure and expected return dates.
- Monitor employee foreign visit status.
- Provide a centralized administrative dashboard.
- Generate foreign visit reports.
- Maintain records of administrative activities.

## Technology Stack

| Component | Technology |
|---|---|
| Backend | Python, Django |
| API Development | Django REST Framework |
| Database | PostgreSQL |
| Frontend | HTML, CSS, JavaScript |
| Version Control | Git and GitHub |
| API Testing | Postman |

## Overall Architecture

### System Workflow & User Journey (Django + PostgreSQL)

![NEA Foreign Visit Management System — Overall Architecture](docs/images/system-workflow-architecture.png)

**Common steps**

1. **Login Page (`index.html`)** — user enters username & password.
2. **Backend Authentication Check** — credentials verified by Django; incorrect credentials show an error message.
3. **Check User Role** — valid users are routed by role: Admin (प्रशासन) or Directorate (निर्देशनालय).

**Directorate user (Entry & Records)**

- **4A. Directorate Dashboard** — summary cards: Total Visits, Total Employees, Current FY Visits.
- **5A. Form: Add Foreign Visit** — EID, Name, PAN, Designation, Office, Country, Purpose, Dates, TA/DA, Remarks; with date check (Departure ≤ Return) and duplicate prevention.
- **6A. View & Edit Records** — scoped access to own assigned Directorate only.
- **7A. Search & Scoped Reports** — filter and export own Directorate data.
- **8A. Secure Logout** — redirect to login.

**Admin user (Full Administration)**

- **4B. Admin Dashboard** — Total System Visits, Total Employees, Total Directorates, Total Countries.
- **5B. Global Records & Search** — all Directorates, employee visit history, full TA/DA.
- **6B. Generate Reports & Export** — Directorate-wise, Country-wise, Employee history, Financial Year, TA/DA → Excel / PDF.
- **7B. User & Account Management** — create Directorate accounts, activate/deactivate, reset passwords, view audit logs.
- **8B. Secure Logout** — redirect to login.

**Data & Audit Storage Layer**

Central PostgreSQL database with 5 core tables: Users, Directorates, Employees, Foreign Visits, Audit Logs. Records are saved/retrieved with automatic audit logging (created/modified by).

## Proposed Project Structure

```text
NEA_Project/
├── backend/
│   ├── config/
│   ├── apps/
│   │   ├── employees/
│   │   ├── foreign_visits/
│   │   └── dashboard/
│   ├── manage.py
│   ├── requirements.txt
│   └── .env.example
│
├── frontend/
│   ├── css/
│   ├── js/
│   └── assets/
│
├── docs/
│   ├── requirements.md
│   ├── database-design.md
│   ├── api-documentation.md
│   └── project-workflow.md
│
├── .gitignore
└── README.md
```

## Core Modules

### 1. Employee Management
- Employee information management.
- Employee identification and designation.
- Office and level information.

### 2. Foreign Visit Management
- Create foreign visit records.
- Update and manage visit details.
- Record departure and expected return dates.
- Track visit status.

### 3. Dashboard
- Total foreign visit records.
- Employees currently abroad.
- Upcoming returns.
- Overdue returns.
- Monthly visit statistics.

### 4. Administration
- Authorized administrator access.
- Secure authentication.
- Administrative activity tracking.

## Development Setup

### Prerequisites

- Python 3.12+
- PostgreSQL
- Git
- Ubuntu / Linux / Windows with WSL

### Backend Setup

```bash
cd backend

python3 -m venv venv
source venv/bin/activate

pip install -r requirements.txt
```

Configure environment variables using `.env.example` as a reference.

After Django project configuration is completed:

```bash
python manage.py migrate
python manage.py runserver
```

Open:

`http://127.0.0.1:8000/`

## Documentation

Project documentation is maintained in the `docs/` directory.

- Requirements: `docs/requirements.md`
- Database Design: `docs/database-design.md`
- API Documentation: `docs/api-documentation.md`
- Workflow: `docs/project-workflow.md`

## Project Status

**Currently in initial development and project setup.**

Features and modules will be implemented incrementally as requirements are finalized.

## Security

- Credentials and environment variables must not be committed.
- Real employee information must not be stored in public repositories.
- Database access must be restricted to authorized users.
- Sensitive NEA information must be handled according to organizational policies.

## Disclaimer

This project is intended for authorized internal administrative use. Its implementation and deployment are subject to NEA requirements and approval.# NEA_Project
