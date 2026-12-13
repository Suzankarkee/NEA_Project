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

![NEA Foreign Visit Management System — System Workflow and User Journey](docs/images/system-workflow-architecture.png)

The diagram above shows the complete workflow of the NEA Foreign Visit Management System. Every user starts from a single login page, is verified by the Django backend, and is then routed to the dashboard matching their role. The **Directorate user** journey (left side, steps 4A–8A) is limited to data entry and records for their own Directorate, while the **Admin user** journey (right side, steps 4B–8B) covers system-wide monitoring, reporting, and user management. Both journeys read from and write to one central PostgreSQL database with automatic audit logging, and both end with a secure logout that redirects back to the login page.

#### Common Authentication Flow

1. **Login Page (`index.html`)** — The user enters their username and password.
2. **Backend Authentication Check** — Django verifies the credentials on the server. Invalid credentials show an error message and return the user to the login page; authentication is never handled on the frontend alone.
3. **Check User Role** — A valid user's role is checked to decide which dashboard they can access: Directorate (निर्देशनालय) or Admin (प्रशासन).

#### Directorate User Journey — Entry & Records (4A–8A)

- **4A. Directorate Dashboard** — Displays summary cards: Total Visits, Total Employees, and Current Financial Year Visits.
- **5A. Add Foreign Visit Form** — Captures Employee ID (EID), Name, PAN, Designation, Office, Country, Purpose, Departure/Return Dates, TA/DA, and Remarks. Two validation checks run before saving: the departure date must not be later than the return date, and duplicate records are prevented.
- **6A. View & Edit Records** — Scoped access: users can view and edit only the records belonging to their assigned Directorate.
- **7A. Search & Scoped Reports** — Users can filter records and export data for their own Directorate only.
- **8A. Secure Logout** — Ends the session and redirects to the login page.

#### Admin User Journey — Full Administration (4B–8B)

- **4B. Admin Dashboard** — Shows system-wide summary cards: Total System Visits, Total Employees, Total Directorates, and Total Countries.
- **5B. Global Records & Search** — Admins can view records from all Directorates, open an individual employee's visit history, and see complete visit details including TA/DA.
- **6B. Generate Reports & Export** — Produces Directorate-wise, Country-wise, Employee history, Financial Year, and TA/DA reports, exported to Excel or PDF.
- **7B. User & Account Management** — Admins create Directorate user accounts, activate/deactivate users, reset passwords, and view audit logs.
- **8B. Secure Logout** — Ends the session and redirects to the login page.

#### Data & Audit Storage Layer

Both journeys share a single **central PostgreSQL database** with five core tables: **Users, Directorates, Employees, Foreign Visits, and Audit Logs**. The Directorate form saves and retrieves records (`Saved / Retrieved Records`), while record creation and modification are captured automatically through audit logging (`Created / Modified by`), keeping a complete trail of who created or changed each record.

| Aspect | Directorate User | Admin User |
|---|---|---|
| Dashboard | Own Directorate statistics | System-wide statistics |
| Records | Own Directorate only | All Directorates |
| Reports | Scoped to own Directorate | All report types, Excel/PDF export |
| Account management | — | Create, activate/deactivate, reset passwords |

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
