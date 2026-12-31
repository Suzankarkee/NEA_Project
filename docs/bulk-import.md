# NEA-FVMS Bulk Import Guidelines

This guide explains how to import organizational hierarchy, employees, portal users, and foreign visits in bulk via:
1. **Bulk Import API**: `POST /api/employees/org/bulk-import/` (Admin-only)
2. **Management Command**: `./venv/bin/python manage.py import_full_data --file <path>`
3. **Admin UI**: **Organization Management → Bulk Import (.xlsx / .csv / .json)**

---

## 1. Key Guarantees

- **Pre-validation**: The entire payload/file is validated before saving.
- **Dependency Order**: Records are always processed in strict dependency order:
  1. `Directorates`
  2. `Departments`
  3. `Branches`
  4. `Sub-Branches`
  5. `Employees`
  6. `Users`
  7. `Foreign Visits`
- **Idempotent Upserts (`update_or_create`)**: Re-importing the same file/payload updates existing records instead of creating duplicates.
- **Transactional (`transaction.atomic()`)**: Either all records succeed, or the entire import is rolled back so partial/broken data is never saved.
- **Dry Run (`dry_run: true`)**: Runs full validation and returns exact `created` / `updated` counts without writing anything to the database.

---

## 2. Unique Columns & Matching Rules (No Duplicates)

The bulk importer identifies existing records using the following **unique keys**:

| Entity / Table | Unique Matching Columns | Behavior on Match | Notes |
|---|---|---|---|
| **Directorate** | `name` (case-insensitive) **or** `code` (case-insensitive) | Updates `name`, `code`, `email`, `username_ref`, `sort_order`, `is_active` | If `code` is omitted on create, a unique code is auto-generated. |
| **Department** | `(directorate, name)` (case-insensitive) | Updates `code`, `unit_type`, `email`, `sort_order`, `is_active` | `directorate` is resolved by name, code, or ID. |
| **Branch** | `(department, name)` (case-insensitive) | Updates `code`, `email`, `sort_order`, `is_active` | `department` is resolved by name, code, or ID (scoped to `directorate` if provided). |
| **SubBranch** | `(branch, name)` (case-insensitive) | Updates `code`, `email`, `sort_order`, `is_active` | `branch` is resolved by name, code, or ID. |
| **Employee** | `employee_id` / `eid` (case-insensitive, normalized uppercase) | Updates `pan_number`, org assignment, `full_name`, `designation`, `email`, `phone`, `is_active` | `pan_number` must also be globally unique across `EmployeeIdentity`. |
| **User + UserProfile** | `username` (case-insensitive) | Updates `UserProfile` (`role`, org unit, `full_name`, `designation`, `email`, `phone`, `employee`, permissions); updates `password` only if provided | `password` is **required** when creating a new user, optional when updating an existing user. |
| **ForeignVisit** | `(employee, country, visit_from, visit_to)` | Updates visit metadata, dates, TA/DA providers, sending arrangement, and remarks | `country` is canonicalized (e.g., `"USA"` → `"United States"`). |

---

## 3. Column Reference by Section

### 3.1 Directorates
- **Required**: `name`
- **Optional**: `code`, `email`, `username_ref`, `sort_order` (int, default `0`), `is_active` (bool, default `true`)

### 3.2 Departments
- **Required**: `name`, `directorate` (or `directorate_name` / `directorate_code`)
- **Optional**: `code`, `unit_type` (`DEPARTMENT` | `PROVINCE` | `DIVISION` | `SECTION`), `email`, `sort_order`, `is_active`

### 3.3 Branches
- **Required**: `name`, `department` (or `department_name` / `department_code`)
- **Optional**: `directorate` (recommended if department names repeat across directorates), `code`, `email`, `sort_order`, `is_active`

### 3.4 Sub-Branches
- **Required**: `name`, `branch` (or `branch_name` / `branch_code`)
- **Optional**: `department`, `directorate`, `code`, `email`, `sort_order`, `is_active`

### 3.5 Employees
- **Required**: `employee_id` (or `eid`), `pan_number` (or `pan`), `full_name`, `designation`, and at least one org unit (`directorate`, `department`/`assigned_department`, `branch`/`assigned_branch`, or `sub_branch`/`assigned_sub_branch`)
- **Optional**: `working_office`, `department_label` (legacy department text when no assigned department row exists), `email`, `phone`, `is_active`
- **Parent auto-resolution**: Providing `sub_branch` automatically resolves `branch`, `department`, and `directorate`.

### 3.6 Users
- **Required**: `username`, `role` (`ADMIN` | `DIRECTORATE` | `DEPARTMENT` | `BRANCH` | `SUB_BRANCH`), `password` (required on create unless restoring a `password_hash` from a backup export)
- **Required for non-ADMIN**: at least one org unit (`directorate`, `department`, `branch`, or `sub_branch`)
- **Optional**: `full_name`, `designation`, `email`, `phone`, `employee_id` (links to `Employee`), `is_active`, `can_manage_employees`, `can_manage_visits`, `can_export_reports`, `can_manage_org`, `password_hash` (backup restore only; a valid Django password hash)
- **Backup restore**: `GET /api/employees/org/bulk-export/` exports password hashes so a backup can recreate existing accounts. Treat backup JSON files as sensitive credentials.

### 3.7 Foreign Visits
- **Required**: `employee_id` (or `eid`), `country`, `visit_from` (`YYYY-MM-DD`), `visit_to` (`YYYY-MM-DD`)
- **Optional**: `purpose`, `remarks`, `sending_office`, `working_office_snapshot`, `fiscal_year` (auto-derived if omitted), `actual_departure_date`, `actual_arrival_date`, `duration_days` (auto-calculated if omitted), `ta_provider` (`NEA` | `OTHER_AGENCY` | `NONE`), `da_provider` (`NEA` | `OTHER_AGENCY` | `NONE`), `ta_provided`, `da_provided`, `sending_arrangement` (`OWN_DEPARTMENT` | `ANOTHER_OFFICE` | `AGENCY`), `sending_directorate`, `sending_department`, `sending_branch`, `sending_sub_branch`, `sending_office_or_agency`, `sponsor_agency_name`, `visit_category`, `policy_reference`, `approving_authority`, `approval_reference`, `dp_rate`, `per_day_allowance`, `allowance_currency`

---

## 4. Supported Input Formats

### 4.1 JSON (API Payload or `.json` File)
Supports flat arrays and/or nested `directorates -> departments -> branches -> sub_branches`:

```json
{
  "dry_run": false,
  "directorates": [
    {
      "name": "Distribution and Consumer Services",
      "code": "DCS",
      "email": "dcs@nea.org.np",
      "departments": [
        {
          "name": "Kathmandu Regional Office",
          "unit_type": "PROVINCE",
          "branches": [
            {
              "name": "Baneshwor Distribution Center",
              "sub_branches": [
                { "name": "Koteshwor Sub-Branch" }
              ]
            }
          ]
        }
      ]
    }
  ],
  "employees": [
    {
      "employee_id": "NEA1001",
      "pan_number": "123456789",
      "full_name": "Sita Sharma",
      "designation": "Engineer",
      "sub_branch": "Koteshwor Sub-Branch",
      "email": "sita@nea.org.np"
    }
  ],
  "users": [
    {
      "username": "sita.portal",
      "password": "StrongPassword123!",
      "role": "SUB_BRANCH",
      "sub_branch": "Koteshwor Sub-Branch",
      "employee_id": "NEA1001"
    }
  ],
  "foreign_visits": [
    {
      "employee_id": "NEA1001",
      "country": "Japan",
      "visit_from": "2025-05-01",
      "visit_to": "2025-05-10",
      "purpose": "Grid modernization training",
      "ta_provider": "OTHER_AGENCY",
      "da_provider": "NEA",
      "sending_arrangement": "OWN_DEPARTMENT",
      "approving_authority": "Managing Director"
    }
  ]
}
```

### 4.2 Excel (`.xlsx`)
- **Multi-sheet workbook**: Name sheets `Directorates`, `Departments`, `Branches`, `SubBranches`, `Employees`, `Users`, `ForeignVisits`. Row 1 of each sheet must contain the column headers.
- **Single-sheet workbook**: Treated as a single table (org hierarchy cascade, employees, users, or visits depending on headers).

### 4.3 CSV (`.csv`)
- Single-entity CSV (e.g., `Employees` or `ForeignVisits` detected from headers), **or** a mixed CSV using an `entity_type` column (`directorate`, `department`, `branch`, `sub_branch`, `employee`, `user`, `foreign_visit`).

---

## 5. Usage Examples

### API (`curl`)
```bash
# Dry-run JSON payload
curl -X POST http://127.0.0.1:8000/api/employees/org/bulk-import/ \
  -H "Content-Type: application/json" \
  -H "X-CSRFToken: <token>" \
  -b cookies.txt \
  -d '{"dry_run": true, "employees": [...]}'

# Upload Excel/CSV/JSON file
curl -X POST "http://127.0.0.1:8000/api/employees/org/bulk-import/?dry_run=false" \
  -H "X-CSRFToken: <token>" \
  -b cookies.txt \
  -F "file=@company_data.xlsx"
```

### Management Command (CLI)
```bash
cd backend
./venv/bin/python manage.py import_full_data --file /path/to/company_data.xlsx --dry-run
./venv/bin/python manage.py import_full_data --file /path/to/company_data.xlsx
```

---

## 6. Response & Error Format

### Success (`200 OK`)
```json
{
  "dry_run": false,
  "created": {
    "directorates": 1,
    "departments": 1,
    "branches": 1,
    "sub_branches": 1,
    "employees": 1,
    "users": 1,
    "foreign_visits": 1
  },
  "updated": {
    "directorates": 0,
    "departments": 0,
    "branches": 0,
    "sub_branches": 0,
    "employees": 0,
    "users": 0,
    "foreign_visits": 0
  },
  "errors": []
}
```

### Validation Failure (`400 Bad Request`, Nothing Saved)
```json
{
  "dry_run": false,
  "created": { "directorates": 0, "departments": 0, "branches": 0, "sub_branches": 0, "employees": 0, "users": 0, "foreign_visits": 0 },
  "updated": { "directorates": 0, "departments": 0, "branches": 0, "sub_branches": 0, "employees": 0, "users": 0, "foreign_visits": 0 },
  "errors": [
    {
      "section": "foreign_visits",
      "row": 1,
      "field": "employee_id",
      "message": "Employee 'MISSING999' not found."
    }
  ]
}
```
