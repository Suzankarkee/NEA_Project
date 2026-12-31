# NEA Foreign Visit Management System — Database Design

This document describes the database schema, core models, relationships, unique constraints, and rules of NEA-FVMS.

---

## 1. Entity Relationship Overview

```text
Directorate 1──< Department 1──< Branch 1──< SubBranch
     │               │             │             │
     └───────────────┴─────────────┴─────────────┴──< Employee 1──< ForeignVisit
                                                       │    │
                                                  1:1  │    └──< EmployeeAssignment
                                                       ▼
                                              EmployeeIdentity (employee_id, pan_number)

Django User 1──1 UserProfile ──> (Directorate / Department / Branch / SubBranch / Employee)
```

### Core Tables & What Each Table Stores

| Model | PostgreSQL Table | What It Stores |
|---|---|---|
| `Directorate` | `employees_directorate` | Top-level NEA Directorates (Level 1), e.g. *Distribution and Consumer Services*, *Transmission Directorate*, with official email and active status. |
| `Department` | `employees_department` | Departments, Provincial/Division Offices, Divisions, or Sections (Level 2) belonging to a Directorate, e.g. *Kathmandu Regional Office*. |
| `Branch` | `employees_branch` | Branches or Distribution Centers (Level 3) belonging to a Department, e.g. *Baneshwor Distribution Center*. |
| `SubBranch` | `employees_subbranch` | Sub-Branches (Level 4) belonging to a Branch, e.g. *Koteshwor Sub-Branch*. |
| `EmployeeIdentity` | `employees_employeeidentity` | Normalized unique employee identifiers: `employee_id` (EID, primary key) and `pan_number` (PAN). Prevents duplicate employees. |
| `Employee` | `employees_employee` | Employee master records (full name, designation, email, phone, working office, active status) linked 1:1 to `EmployeeIdentity` and assigned to the 4-level org hierarchy. |
| `EmployeeAssignment` | `employees_employeeassignment` | Audit/history of organizational placements (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`) for each employee, keeping one `is_current=True` row. |
| `UserProfile` | `employees_userprofile` | Portal login profiles extending Django's `auth_user` with `role` (`ADMIN`, `DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`), org scoping, and granular permissions. |
| `ForeignVisit` | `foreign_visits_foreignvisit` | Official foreign travel records for employees: country, purpose, approved & actual dates, duration, fiscal year, TA/DA providers, sending arrangement/office, approving authority, and letter files (plus DB binary backups). |
| `ActivityLog` | `dashboard_activitylog` | Audit trail of all system actions (logins, password changes, org/employee/user/visit creates, updates, deletes, and bulk imports). |

---

## 2. Models & Tables

### 2.1 `Directorate` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BigAutoField | PK | Auto-generated primary key |
| `name` | CharField(255) | **unique**, not null | Directorate name |
| `code` | CharField(20) | **unique**, not null | Short code (auto-generated if omitted in import) |
| `email` | CharField(255) | blank, default=`""` | Official email |
| `username_ref` | CharField(255) | blank, default=`""` | Reference username / email |
| `sort_order` | PositiveIntegerField | default=`0` | Display ordering |
| `is_active` | BooleanField | default=`True` | Active status |

Ordering: `("sort_order", "name")`.

---

### 2.2 `Department` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BigAutoField | PK | Auto-generated primary key |
| `directorate` | FK → `Directorate` | PROTECT, not null | Parent directorate (`related_name="departments"`) |
| `name` | CharField(255) | not null | Department / Province / Division name |
| `code` | CharField(30) | blank, default=`""` | Optional unit code |
| `unit_type` | CharField(20) | choices, default=`"DEPARTMENT"` | `DEPARTMENT`, `PROVINCE`, `DIVISION`, `SECTION` |
| `email` | CharField(255) | blank, default=`""` | Official email |
| `sort_order` | PositiveIntegerField | default=`0` | Display ordering |
| `is_active` | BooleanField | default=`True` | Active status |

Unique Constraints:
- `department_directorate_name_unique`: unique `(directorate, name)`

Ordering: `("directorate__name", "sort_order", "name")`.

---

### 2.3 `Branch` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BigAutoField | PK | Auto-generated primary key |
| `department` | FK → `Department` | PROTECT, not null | Parent department (`related_name="branches"`) |
| `name` | CharField(255) | not null | Branch / Office name |
| `code` | CharField(30) | blank, default=`""` | Optional branch code |
| `email` | CharField(255) | blank, default=`""` | Official email |
| `sort_order` | PositiveIntegerField | default=`0` | Display ordering |
| `is_active` | BooleanField | default=`True` | Active status |

Unique Constraints:
- `branch_department_name_unique`: unique `(department, name)`

Ordering: `("department__name", "sort_order", "name")`.

---

### 2.4 `SubBranch` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BigAutoField | PK | Auto-generated primary key |
| `branch` | FK → `Branch` | PROTECT, not null | Parent branch (`related_name="sub_branches"`) |
| `name` | CharField(255) | not null | Sub-Branch name |
| `code` | CharField(30) | blank, default=`""` | Optional sub-branch code |
| `email` | CharField(255) | blank, default=`""` | Official email |
| `sort_order` | PositiveIntegerField | default=`0` | Display ordering |
| `is_active` | BooleanField | default=`True` | Active status |

Unique Constraints:
- `subbranch_branch_name_unique`: unique `(branch, name)`

Ordering: `("branch__name", "sort_order", "name")`.

---

### 2.5 `EmployeeIdentity` (`apps.employees`)

Normalized identity table storing unique employee identifiers.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `employee_id` | CharField(20) | **PK**, unique (case-insensitive) | Employee ID (EID), normalized uppercase |
| `pan_number` | CharField(10) | **unique** (case-insensitive) | PAN number |

Unique Constraints:
- `employee_employee_id_ci_unique`: unique `Lower("employee_id")`
- `employee_pan_ci_unique`: unique `Lower("pan_number")`
- `employee_eid_pan_ci_unique`: unique `(Lower("employee_id"), Lower("pan_number"))`

---

### 2.6 `Employee` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BigAutoField | PK | Auto-generated primary key |
| `identity` | OneToOne → `EmployeeIdentity` | CASCADE, not null | Links employee to EID/PAN |
| `directorate` | FK → `Directorate` | PROTECT, not null | Assigned directorate |
| `assigned_department` | FK → `Department` | PROTECT, null, blank | Optional assigned department |
| `assigned_branch` | FK → `Branch` | PROTECT, null, blank | Optional assigned branch |
| `assigned_sub_branch` | FK → `SubBranch` | PROTECT, null, blank | Optional assigned sub-branch |
| `full_name` | CharField(255) | not null | Employee full name |
| `designation` | CharField(100) | db_index, not null | Job designation |
| `department` | CharField(255) | blank, default=`""` | Department label |
| `working_office` | CharField(255) | blank, default=`""` | Working office label |
| `email` | EmailField(255) | blank, default=`""` | Email address |
| `phone` | CharField(30) | blank, default=`""` | Phone number |
| `is_active` | BooleanField | db_index, default=`True` | Active status |

Indexes: `full_name`, `working_office`, `department`, `designation`, `is_active`.

---

### 2.7 `EmployeeAssignment` (`apps.employees`)

Tracks current and historical organizational placements for an `Employee`.

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `employee` | FK → `Employee` | CASCADE, not null | Related name `assignments` |
| `directorate` | FK → `Directorate` | PROTECT, not null | Assigned directorate |
| `department` | FK → `Department` | PROTECT, null, blank | Assigned department |
| `branch` | FK → `Branch` | PROTECT, null, blank | Assigned branch |
| `sub_branch` | FK → `SubBranch` | PROTECT, null, blank | Assigned sub-branch |
| `assignment_level` | CharField(20) | choices | `DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH` |
| `effective_from` | DateField | null, blank | Start date |
| `effective_to` | DateField | null, blank | End date |
| `is_current` | BooleanField | default=`True` | Only one `is_current=True` per employee |
| `remarks` | CharField(255) | blank, default=`""` | Remarks |
| `created_at` | DateTimeField | auto_now_add | Creation timestamp |

Constraint:
- `employeeassignment_one_current_per_employee`: unique `(employee)` where `is_current=True`.

---

### 2.8 `UserProfile` (`apps.employees`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `user` | OneToOne → `auth.User` | CASCADE, related_name=`profile` | Django auth user (`username` is unique) |
| `role` | CharField(20) | choices, not null | `ADMIN`, `DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH` |
| `directorate` | FK → `Directorate` | PROTECT, null, blank | Null for `ADMIN`; required for all other roles |
| `department` | FK → `Department` | PROTECT, null, blank | Optional department scope |
| `branch` | FK → `Branch` | PROTECT, null, blank | Optional branch scope |
| `sub_branch` | FK → `SubBranch` | PROTECT, null, blank | Optional sub-branch scope |
| `full_name` | CharField(255) | blank, default=`""` | Portal user full name |
| `designation` | CharField(100) | blank, default=`""` | Designation |
| `email` | EmailField(255) | blank, default=`""` | Email |
| `phone` | CharField(30) | blank, default=`""` | Phone |
| `employee` | OneToOne → `Employee` | SET_NULL, null, blank | Optional linked employee |
| `can_manage_employees` | BooleanField | default=`True` | Permission flag |
| `can_manage_visits` | BooleanField | default=`True` | Permission flag |
| `can_export_reports` | BooleanField | default=`True` | Permission flag |
| `can_manage_org` | BooleanField | default=`False` | Permission flag |

Check Constraint `userprofile_role_directorate_consistency`:
- `role == "ADMIN"` → `directorate IS NULL`
- `role != "ADMIN"` → `directorate IS NOT NULL`

---

### 2.9 `ForeignVisit` (`apps.foreign_visits`)

| Field | Type | Constraints | Notes |
|---|---|---|---|
| `employee` | FK → `Employee` | PROTECT, not null | Related name `foreign_visits` |
| `directorate` | FK → `Directorate` | PROTECT, not null | Visit's assigned directorate snapshot |
| `assigned_department` | FK → `Department` | PROTECT, null, blank | Assigned department snapshot |
| `assigned_branch` | FK → `Branch` | PROTECT, null, blank | Assigned branch snapshot |
| `assigned_sub_branch` | FK → `SubBranch` | PROTECT, null, blank | Assigned sub-branch snapshot |
| `sending_directorate` | FK → `Directorate` | PROTECT, null, blank | Independent sending directorate |
| `sending_department` | FK → `Department` | PROTECT, null, blank | Independent sending department |
| `sending_branch` | FK → `Branch` | PROTECT, null, blank | Independent sending branch |
| `sending_sub_branch` | FK → `SubBranch` | PROTECT, null, blank | Independent sending sub-branch |
| `sending_office` | CharField(255) | not null | Directorate name snapshot |
| `working_office_snapshot` | CharField(255) | blank, default=`""` | Working office at time of visit |
| `sending_arrangement` | CharField(20) | choices, blank | `OWN_DEPARTMENT`, `ANOTHER_OFFICE`, `AGENCY` |
| `sponsor_agency_name` | CharField(255) | blank, default=`""` | Manual sponsor/agency name |
| `sending_office_or_agency` | CharField(255) | blank, default=`""` | Free-text sending office/agency |
| `visit_category` | CharField(255) | blank, default=`""` | Visit category |
| `policy_reference` | CharField(255) | blank, default=`""` | Policy/regulation reference |
| `approving_authority` | CharField(255) | blank, default=`""` | Approving authority |
| `approval_reference` | CharField(255) | blank, default=`""` | Approval reference / document number |
| `nomination_letter` | FileField | null, blank | Nomination letter file |
| `departure_approval_letter` | FileField | null, blank | Departure approval letter file |
| `nomination_letter_data` | BinaryField | null, blank | DB fallback copy |
| `departure_approval_letter_data` | BinaryField | null, blank | DB fallback copy |
| `country` | CharField(100) | not null | Destination country (canonicalized) |
| `purpose` | TextField | blank, default=`""` | Visit purpose |
| `fiscal_year` | CharField(20) | blank, default=`""` | Nepali fiscal year (auto-derived if omitted) |
| `visit_from` | DateField | not null | Approved departure date |
| `visit_to` | DateField | db_index, not null | Approved arrival date |
| `actual_departure_date` | DateField | null, blank | Actual departure date |
| `actual_arrival_date` | DateField | null, blank | Actual arrival date |
| `duration_days` | PositiveIntegerField | null, blank | Auto-calculated if omitted |
| `ta_provider` | CharField(20) | choices, blank | `NEA`, `OTHER_AGENCY`, `NONE` |
| `da_provider` | CharField(20) | choices, blank | `NEA`, `OTHER_AGENCY`, `NONE` |
| `ta_provided` | BooleanField | not null | Legacy boolean (synced with `ta_provider`) |
| `da_provided` | BooleanField | not null | Legacy boolean (synced with `da_provider`) |
| `dp_rate` | CharField(100) | blank, default=`""` | Legacy DP rate |
| `per_day_allowance` | DecimalField(12,2) | null, blank, `>= 0` | Allowance amount |
| `allowance_currency` | CharField(3) | choices, default=`"USD"` | `USD`, `NPR`, `EUR`, `GBP`, `INR`, `JPY`, `SGD`, `CNY` |
| `remarks` | TextField | not null | Remarks |

Check Constraints:
- `foreignvisit_visit_to_after_visit_from`: `visit_to >= visit_from`
- `foreignvisit_actual_arrival_after_departure`: `actual_arrival_date >= actual_departure_date` (when both set)
- `foreignvisit_per_day_allowance_non_negative`: `per_day_allowance >= 0` (when set)
- `foreignvisit_valid_tada_provider_pair`: only confirmed TA/DA provider combinations allowed

---

### 2.10 `ActivityLog` (`apps.dashboard`)

Audit trail recording user actions (`LOGIN`, `CREATE_EMPLOYEE`, `BULK_IMPORT`, `CREATE_VISIT`, etc.) with `user`, `action`, `model_name`, `object_id`, `description`, and `timestamp`.

---

## 3. Migrations

```bash
cd backend
./venv/bin/python manage.py migrate
```
