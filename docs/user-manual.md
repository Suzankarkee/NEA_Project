# NEA-FVMS User Manual

A step-by-step guide for using the **NEA Foreign Visit Management System** portal as an **Admin** or **Directorate** user. For installation, architecture, API reference, testing, and deployment details, see the [README](../README.md).

---

## Contents

- [1. Roles at a Glance](#1-roles-at-a-glance)
- [2. Accessing the Portal](#2-accessing-the-portal)
  - [2.1 Sign In](#21-sign-in)
  - [2.2 Change Your Password](#22-change-your-password)
  - [2.3 Sign Out](#23-sign-out)
- [3. Navigation Overview](#3-navigation-overview)
- [4. Admin Guide](#4-admin-guide)
  - [4.1 Admin Dashboard](#41-admin-dashboard)
  - [4.2 Directorate Account Management](#42-directorate-account-management)
  - [4.3 Employee Management](#43-employee-management)
  - [4.4 Agency Master and History](#44-agency-master-and-history)
  - [4.5 Foreign Visit Records](#45-foreign-visit-records)
  - [4.6 Employee-wise Business Intelligence](#46-employee-wise-business-intelligence)
  - [4.7 Insights and Reports](#47-insights-and-reports)
  - [4.8 Activity Logs](#48-activity-logs)
- [5. Directorate User Guide](#5-directorate-user-guide)
- [6. Validation Rules and Common Messages](#6-validation-rules-and-common-messages)
- [7. Quick Checklist](#7-quick-checklist)

---

## 1. Roles at a Glance

| Role | Portal selection on login | Access scope |
|---|---|---|
| **Admin** | प्रशासन (Admin Portal) | All Directorates, employees, foreign visits, agencies, analytics, reports, and audits |
| **Directorate** | निर्देशनालय (Directorate Portal) | Employees, foreign visits, agency history, and reports for their own Directorate only |

Your role is assigned by the system administrator. Selecting the wrong portal on the login page will be rejected even if the username and password are correct.

---

## 2. Accessing the Portal

### 2.1 Sign In

1. Open the portal URL provided by your system administrator (for local development, typically `http://127.0.0.1:8000/` or the frontend dev-server address).
2. Under **Login As**, select the portal that matches your account:
   - **प्रशासन (Admin Portal)** for Admin accounts.
   - **निर्देशनालय (Directorate Portal)** for Directorate accounts.
3. Enter your **Username** and **Password**.
4. Click **Sign In**.
5. After successful authentication:
   - Admins are taken to the **Admin Dashboard**.
   - Directorate users are taken to the **Directorate Dashboard**.

> **Trouble signing in?**
> - Make sure the selected portal matches your role.
> - Directorate accounts must be linked to an **active** Directorate. If your Directorate was deactivated, contact an Admin.
> - If you forgot your password, ask an Admin to reset it from Directorate Account Management.

### 2.2 Change Your Password

1. Open the sidebar at the bottom of any portal page.
2. Click **Change Password**.
3. Enter your **Current Password**.
4. Enter a **New Password** (minimum 8 characters).
5. Re-enter the new password in **Confirm New Password**.
6. Click **Update Password**.

Password rules are validated by Django's password validators, so extremely common or numeric-only passwords may be rejected.

### 2.3 Sign Out

1. Open the sidebar.
2. Click **Logout**.

Always log out on shared computers. The session is ended on the server and you are returned to the login page.

---

## 3. Navigation Overview

The sidebar shows different links depending on your role.

| Page | Admin | Directorate | Purpose |
|---|---|---|---|
| **Dashboard** | Admin Dashboard | Directorate Dashboard | Summary cards, charts, and recent records |
| **Directorate Accounts** (`admin.html`) | Yes | No | Create and manage Directorate portal accounts |
| **Create Directorate** (`create-directorate.html`) | Yes | No | Create a new Directorate login account |
| **Employees** (`employees.html`) | Yes | Yes (own Directorate) | Add, search, view, edit, and delete employees |
| **Agencies** (`agencies.html`) | Yes | Yes (read-only + scoped history) | Agency master and historical analytics |
| **Foreign Visits** (`foreign-visits.html`) | Yes | Yes (own Directorate) | Add, search, view, edit, delete, and export visits |
| **Employee BI** (`employee-bi.html`) | Yes | Yes (own Directorate) | Employee-wise visit analytics and history |
| **Insights & Reports** (`insights.html`) | Yes | Yes (own Directorate) | Filtered charts and PDF/Excel/CSV exports |
| **Activity Logs** (`activity-logs.html`) | Yes | No | Full system audit trail |

Directorate users cannot open Admin-only pages even by entering the URL directly.

---

## 4. Admin Guide

### 4.1 Admin Dashboard

The Admin Dashboard gives a system-wide overview:

- **Summary cards:** total employees, foreign visits, Directorates, upcoming/ongoing visits, completed visits, and allowance/expenditure totals.
- **Charts:** monthly visit trends, yearly comparison, Directorate comparison, country distribution, monthly allowance spending, spending by Directorate, and top spending countries.
- **Upcoming & ongoing visits:** visits in progress or starting soon.
- **Recent system activities:** latest audit log entries.
- **Recent foreign visits:** searchable table with quick status filtering.

Use the **Quick Actions** links to jump directly to creating a Directorate account, managing employees, recording a visit, opening Insights & Reports, or viewing Activity Logs.

### 4.2 Directorate Account Management

Open **Directorate Accounts** from the sidebar or **Create Directorate Account** from the dashboard.

#### Create a Directorate Account

1. Click **+ Create Directorate Account** (or **+ New Account** on the accounts page).
2. Complete the form:
   - **Directorate / Office Name** (required)
   - **Office Code** (optional, up to 12 characters)
   - **Username** (required)
   - **Temporary Password** (minimum 8 characters)
   - **Confirm Password**
3. Click **Create Directorate Account**.

The new account is linked to the Directorate and can sign in through the **Directorate Portal** once created. Share the temporary password through a secure channel and ask the user to change it after first login.

#### Find and Manage Accounts

On the Directorate Accounts page (`admin.html`):

- Use the search box to find by Directorate name, code, or username.
- Filter by **All Statuses**, **Active Only**, or **Deactivated Only**.
- Summary cards show total, active, and inactive account counts.
- Row actions:
  - **Edit** — update Directorate name, code, or username.
  - **Reset Password** — set a new temporary password for the account.
  - **Deactivate / Activate** — disable or restore portal access. Deactivated Directorates cannot sign in or be used in new records.
  - **Delete** — remove the account. Deletion is blocked if the Directorate still has assigned employees, foreign visits, or linked user profiles.

### 4.3 Employee Management

Open **Employees** from the sidebar.

#### Add an Employee

1. In the **Add Employee** card, fill in:
   - **Employee ID (EID)** (required; converted to uppercase)
   - **PAN Number** (required; up to 10 characters)
   - **Full Name** (required)
   - **Designation** (required)
   - **Working Office** (required)
   - **Assigned Directorate** (required)
2. Click **Add Employee**.

EID and PAN are unique across the system (case-insensitive). Duplicate entries are rejected.

#### Search, View, Edit, and Delete

- Search by **EID, PAN, or employee name**.
- Filter by **designation** or **working office**.
- Each row provides:
  - **View** — shows employee details and the number of linked foreign visits.
  - **Edit** — updates the employee's details and Directorate.
  - **Delete** — removes the employee. Deletion is blocked with an error if the employee has existing foreign visit records.

### 4.4 Agency Master and History

Open **Agencies** from the sidebar and use **History** on any row to view analytics. Admins see the **Add Agency** card and edit/delete controls. Directorate users see the same directory and scoped history in read-only mode.

#### Add an Agency

1. Complete the **Add Agency** card:
   - **Agency Name** (required; must be unique)
   - **Agency Type** (Donor Agency, Government / Ministry, International Organization, Private Company / Vendor, University / Research Institute, Consulting Firm, NGO / INGO, or Other)
   - **Agency Country**
   - **Contact Person**
   - **Email**
   - **Phone**
   - **Website**
   - **Description / Notes**
2. Click **Add Agency**.

Agency names are checked case-insensitively; a duplicate name is rejected. Use a real country name (not a placeholder such as "Other Countries").

#### Directory, Filters, and History

- Search by agency name, country, contact, or description.
- Filter by **agency type** and **country**.
- Click **History** to open the agency profile:
  - Visit count, total days, unique employees, and countries
  - TA/DA sponsorship history chart
  - Fiscal-year-wise visits chart
  - Associated employees (clickable to Employee BI)
  - Previous visit records
- **Edit** (Admin) — update agency details, status, and description.
- **Delete** (Admin) — allowed only if the agency has no linked foreign visit records.

### 4.5 Foreign Visit Records

Open **Foreign Visits** from the sidebar. The page has two tabs: **+ Add Visit Record** and **Visit Records**.

#### Add a Foreign Visit

1. Open the **+ Add Visit Record** tab.
2. **Employee:** type an EID or name and select the matching employee from the suggestions. Only existing employees can be selected.
3. **Sending Office (Directorate):** Admins choose the sending Directorate. It must match the selected employee's Directorate.
4. **Sending Arrangement:** choose one of:
   - **Own Office** — the visit was sent by the employee's own working office. The sender field is auto-filled from the employee's working office and remains editable.
   - **Another Office** — the visit was arranged by another NEA office. Enter the **Sending Office** name.
   - **Another Agency** — an external agency sent or sponsored the visit. Enter the **Agency / Sponsor** name.
5. **Agency / Sponsor:** this field appears when:
   - Sending Arrangement is **Another Agency**, or
   - TA Provider or DA Provider is set to **Agency**.
   - Choose an agency from the master list when possible, or type the name manually if it is not listed. A matching master record is linked automatically; an unlisted name is saved as a manual agency/sponsor name.
6. **Destination Country:** type and select/enter the actual destination country. Placeholder values such as "Other Countries" are rejected.
7. **Duration (Days):** leave blank to auto-calculate from dates, or enter a non-negative whole number manually.
8. **Nepali Fiscal Year:** automatically derived when possible; you can edit it (for example, `2083/84`).
9. **Purpose of Visit** (required) and **Remarks** (optional).
10. **Dates:**
    - Switch between **AD (English)** and **BS (नेपाली)** calendar input using the date calendar toggle.
    - **Approved Departure Date** and **Approved Arrival Date** are required. Approved arrival cannot be earlier than approved departure.
    - **Actual Departure Date** and **Actual Arrival Date** are optional. If both are entered, actual arrival cannot be earlier than actual departure.
11. **TA / DA Providers:**
    - Select a **TA Provider** and a **DA Provider** from the suggestions: `NEA`, `Agency`, or `None (Self-sponsored)`.
    - Only valid provider pairs are accepted. The system identifies the visit type/category automatically:
      - **Category 1:** TA NEA / DA NEA
      - **Category 2:** TA Agency / DA NEA
      - **Category 3:** TA Agency / DA Agency
      - **Category 4:** TA Self / DA NEA
      - **Category 5:** TA NEA / DA Self
      - **Category 6:** TA Self / DA Self
    - If either provider is **Agency**, the **Agency / Sponsor** field is required.
12. **Legacy allowance details (optional):** DP (Daily Per Diem), Per Day Allowance, and Allowance Currency (`USD`, `NPR`, `EUR`, `GBP`, `INR`, `JPY`, `SGD`, `CNY`). Per-day allowance cannot be negative. The **Travel Allowance Summary** updates automatically.
13. Click **Save Foreign Visit**.

> If validation fails, the message above the form explains what to correct (for example, missing required fields, an invalid date range, an invalid TA/DA pair, or a missing Agency / Sponsor).

#### Browse, Filter, Edit, and Export Visits

Open the **Visit Records** tab:

- Search by EID, employee, PAN, office, country, or purpose.
- Filter by fiscal year, status (upcoming, ongoing, completed), employee, destination country, sending office (Directorate), working office, Directorate, sending arrangement, sending office name, sponsor agency, visit type, TA/DA category, TA provider, DA provider, duration condition, and date range.
- Use the date filter calendar toggle to enter filter dates in **AD** or **BS**.
- Choose sorting options and reset all filters with **Reset Filters**.
- Use **Export CSV** or **Export Excel (.xls)** to download all records matching the current filters (all pages, not just the visible page).
- Row actions:
  - **View** — full visit details.
  - **Edit** — update the visit. The same conditional sender/agency and validation rules apply.
  - **Delete** — permanently remove the visit after confirmation.

### 4.6 Employee-wise Business Intelligence

Open **Employee BI** from the sidebar.

1. Search in **Search & Select Employee** by employee name, **EID**, PAN, designation, or department.
2. Optionally choose a **Nepali Fiscal Year** to restrict the analytics.
3. Click **Search** to list matching employees.
4. Click an employee in the results to load their analytics:
   - Total visits, total days, unique countries, and top destination
   - Fiscal-year-wise visit chart
   - Country-wise visit chart
   - TA/DA category and provider breakdowns
   - Previous sending offices and agency-wise visit history
   - Complete foreign visit history table

Admins can search employees across all Directorates. Directorate users can load only employees in their own Directorate.

### 4.7 Insights and Reports

Open **Insights & Reports** from the sidebar.

1. Apply any combination of report filters:
   - Nepali Fiscal Year
   - Date range (AD or BS calendar)
   - Duration condition
   - Employee
   - Directorate (Admin only; Directorate users are locked to their own Directorate)
   - Sending office and working office
   - Destination country
   - Agency / Sponsor
   - TA/DA category, TA provider, and DA provider
2. The report refreshes with:
   - Executive insight cards and KPIs
   - Allowance/expenditure trend and breakdown charts
   - Country, Directorate, fiscal-year, duration, monthly, and annual visit charts
   - TA/DA, visit type, provider, status, sending arrangement, and office breakdowns
   - Top sponsor agencies and top destinations
   - Data quality/completeness panel
   - Upcoming and ongoing visit analysis
   - Searchable foreign visit log table with pagination
3. Use **Reset Filters** to return to the full authorized dataset.
4. Export or print the current filtered report:
   - **Export PDF** — captures the report view as a PDF.
   - **Export Excel (.xls)** — downloads filtered records from the backend.
   - **Export CSV** — downloads filtered records from the backend.
   - **Print / Save PDF** — opens the browser print dialog using the print-friendly report layout.

Directorate users see only their own Directorate data; Admin-only comparison cards are hidden or scoped accordingly.

### 4.8 Activity Logs

Open **Activity Logs** from the sidebar (Admin only).

- Search by username, action, or description.
- Filter by category: **All Categories**, **Directorate Accounts**, **Password Events**, **Employee Changes**, **Foreign Visits**, or **Login / Logout**.
- Logged events include logins/logouts, password changes, and create/update/delete actions for employees, Directorates, foreign visits, and agencies.

Directorate users do not have access to the Activity Logs page; their dashboard shows recent activity for users in their own Directorate only.

---

## 5. Directorate User Guide

Directorate accounts operate inside their assigned Directorate. The sidebar omits Admin-only pages, and API responses are scoped to your own Directorate.

### 5.1 Directorate Dashboard

- View summary cards for your Directorate: total visits, employees, upcoming visits, ongoing visits, completed visits, and TA/DA statistics.
- View monthly visit trends, country distribution, and TA/DA charts scoped to your Directorate.
- Review upcoming/ongoing office visits and recent foreign visits.
- Use **Office Actions** to record a visit, view office employees, or open office reports.

### 5.2 Employees (Own Directorate Only)

- Add employees to your own Directorate. The **Assigned Directorate** is fixed to your Directorate.
- View, search, filter, edit, and delete only your own Directorate's employees.
- Deleting an employee with linked foreign visits is blocked.

### 5.3 Agencies (Read-Only)

- Browse and search the agency master directory.
- Click **History** to view agency analytics scoped only to your Directorate's visits and employees.
- Add, edit, and delete controls are hidden because agency master management is restricted to Admins.

### 5.4 Foreign Visits (Own Directorate Only)

- **Employee:** you can select only employees from your Directorate.
- **Sending Office:** fixed to your Directorate.
- Complete the rest of the form using the same conditional sending-arrangement, agency/sponsor, date, TA/DA, and legacy allowance rules described in [4.5 Foreign Visit Records](#45-foreign-visit-records).
- Search, filter, view, edit, and delete only visits belonging to your Directorate.
- Export CSV or Excel for your filtered visits.

### 5.5 Employee BI and Reports (Own Directorate Only)

- **Employee BI:** search and view analytics only for employees in your Directorate.
- **Insights & Reports:** charts, tables, and exports are limited to your Directorate. Admin-only cross-Directorate comparison views are hidden.

### 5.6 Password and Logout

Use **Change Password** and **Logout** in the sidebar footer, as described in [Section 2](#2-accessing-the-portal).

---

## 6. Validation Rules and Common Messages

| Message / situation | What it means | What to do |
|---|---|---|
| "This account belongs to Admin Portal…" / "…Directorate Portal" | The selected login portal does not match the account role. | Select the correct portal and sign in again. |
| "Please select a valid employee…" | The employee text was not selected from the suggestions. | Type the EID/name and click the matching suggestion. |
| "Selected sending office must match the employee's directorate." | The sending Directorate and employee belong to different Directorates. | Choose the employee's own Directorate as the sending office. |
| "Select or type the Agency / Sponsor name…" | The arrangement is Another Agency, or a TA/DA provider is Agency, but no agency/sponsor was entered. | Choose from the list or type the agency name. |
| "Approved Arrival Date cannot precede Approved Departure Date." | The approved date range is reversed. | Correct the dates. |
| "Actual Arrival Date cannot precede Actual Departure Date." | The actual date range is reversed. | Correct the dates, or leave actual dates blank. |
| "Invalid TA/DA provider combination…" | The chosen TA and DA provider pair is not one of the six supported categories. | Choose a valid combination from `NEA`, `Agency`, or `None (Self-sponsored)`. |
| "Duration must be a non-negative whole number…" | Duration is negative, fractional, or not a number. | Enter a whole number ≥ 0 or leave it blank to auto-calculate. |
| "Per Day Allowance must be a non-negative number." | The allowance value is negative or invalid. | Enter 0 or a positive number, or leave blank. |
| "Enter the actual destination country…" | A placeholder country was entered. | Enter the real destination country. |
| Cannot delete employee / agency / Directorate | The record is still referenced (employees or foreign visits, depending on the record). | Remove dependent records first if deletion is genuinely required; agencies and Directorates can be deactivated instead. |
| "You do not have permission to access that page." | You tried to open a page outside your role or Directorate scope. | Return to your dashboard using the sidebar. |

---

## 7. Quick Checklist

### For Admins

1. Create the Directorate account and share the temporary password securely.
2. Add the Directorate's employees (or ask the Directorate user to add them).
3. Add agencies to the master directory as needed; users can still type unlisted agency names manually.
4. Record foreign visits with correct sending arrangement, dates, TA/DA providers, and agency/sponsor.
5. Use **Employee BI** and **Insights & Reports** to review trends and export PDF/Excel/CSV reports.
6. Review **Activity Logs** for audit history.

### For Directorate Users

1. Sign in through the **Directorate Portal**.
2. Maintain employees in your own Directorate.
3. Record foreign visits, using the conditional sender/agency fields and allowed TA/DA provider pairs.
4. Review your office analytics in **Employee BI** and **Insights & Reports**.
5. Export reports as needed and keep your password secure.
