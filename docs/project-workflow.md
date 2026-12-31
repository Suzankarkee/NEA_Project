# NEA Foreign Visit Management System

A centralized system to record, manage, monitor, and report foreign visits made by NEA employees.

Single login portal supporting central Admin and scoped organizational roles (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`):

| Role | Portal / Access | Scope |
| --- | --- | --- |
| `ADMIN` | प्रशासन (Admin Portal) | All Directorates, Departments, Branches, Sub-Branches, users, and records |
| `DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH` | निर्देशनालय (Directorate / Scoped Org Portal) | Own assigned organizational unit records only |

---

## Workflow

```
Login Page (index.html)
        │
        ▼
Authentication (Django backend)
        │
        ▼
Role Verification
        │
        ├──────────────► Admin Dashboard (प्रशासन)
        │                    ├── View all Directorate records
        │                    ├── Search & filter employees
        │                    ├── View employee visit history
        │                    ├── Generate reports
        │                    ├── Export Excel / PDF
        │                    └── Manage Directorate accounts
        │
        └──────────────► Directorate Dashboard (निर्देशनालय)
                             ├── Dashboard summary cards
                             ├── Add Foreign Visit
                             ├── Foreign Visit Records
                             ├── Search Records
                             ├── Reports
                             └── View own Directorate statistics
        │
        ▼
Central Database (PostgreSQL)
        │
        ▼
Search and Reporting
        │
        ▼
Excel / PDF Export
        │
        ▼
Secure Logout
```

### Login Flow

1. User opens the login page and selects their role.
2. Credentials are verified by the Django backend (never frontend-only).
3. The server checks the user's role and assigned Directorate.
4. The user is redirected to the correct dashboard:
   - Admin → Admin Dashboard
   - Directorate Entry → Directorate Dashboard
5. Unauthorized URL access is blocked server-side.
6. Logout is handled securely.

### Directorate Entry Flow

1. Login → Directorate Dashboard.
2. View summary cards: Total Foreign Visits, Total Employees, Current Financial Year Visits.
3. Add a new foreign visit record:
   - **Employee:** EID, Name, PAN, Designation
   - **Office:** Working Office, Sending Office, Directorate
   - **Visit:** Country, Purpose, Departure Date, Return Date, TA/DA Details, Remarks
4. Validate required fields and date order (departure ≤ return).
5. Save the record to the central database.
6. Search, view, and edit records belonging to their own Directorate only.

### Admin Flow

1. Login → Admin Dashboard.
2. View summary cards: Total Foreign Visits, Total Employees, Total Directorates, Total Countries Visited.
3. View the complete foreign visit records table.
4. Search and filter by EID, name, Directorate, offices, country, date range, financial year.
5. Open an employee's full visit history and TA/DA details.
6. Generate and export reports (Excel / PDF).
7. Create, activate/deactivate, and reset Directorate user accounts.

### Reporting Flow

1. Apply search filters (EID, name, Directorate, offices, country, dates, financial year).
2. Generate the required report:
   - Directorate-wise
   - Employee-wise history
   - Country-wise
   - Financial Year-wise
   - TA/DA
   - Date Range
3. Export as Excel or PDF.
4. Reports respect user permissions.

---

## Tools Used

| Layer | Tools |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript (served as static files by Django or a dev server) |
| Backend | Python, Django |
| Database | PostgreSQL |
| Authentication | Django Authentication (role-based authorization) |
| Reporting / Export | Excel and PDF export |
| Version Control | Git, GitHub |

---

## Modules

- Authentication, User & Profile Management
- 4-Level Organization Hierarchy (`Directorate → Department → Branch → Sub-Branch`) & Bulk Import/Export
- Employee Management
- Foreign Visit Management & Letter Documents
- Search, Business Intelligence & Reporting
- Audit Logging
