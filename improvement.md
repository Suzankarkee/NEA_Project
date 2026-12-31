# NEA_ProjectII Optimization & Refactoring Log

> Tracking completed optimizations, verified checks, and remaining tasks so any future AI session can continue seamlessly.

---

## Completed

### 1. Critical Backend Bugs & Security Fixes
- **Removed unauthenticated media exposure** (`backend/config/urls.py`): Removed `re_path(r'^media/(?P<path>.+)$', serve, ...)` so uploaded `nomination_letter` and `departure_approval_letter` documents are served exclusively via the authenticated, directorate-scoped `ForeignVisitDocumentAPIView` (`/api/foreign-visits/<pk>/documents/<document>/`).
- **Fixed `ImportError` on employee fiscal-year filter** (`backend/apps/employees/views.py`): Replaced non-existent `get_fiscal_year_ad_bounds` import with `get_fiscal_year_bounds` from `apps.foreign_visits.nepali_date`.
- **Aligned RBAC for scoped organizational roles (`DIRECTORATE`, `DEPARTMENT`, `BRANCH`, `SUB_BRANCH`)**:
  - `backend/apps/employees/views.py`: `EmployeeListAPIView.post` and `EmployeeDetailAPIView.put/patch` now scope all non-`ADMIN` organizational profiles to their `directorate_id` (and assigned sub-unit on create).
  - `backend/apps/foreign_visits/views.py`: `ForeignVisitListAPIView.post` and `ForeignVisitDetailAPIView.put/patch` now scope all non-`ADMIN` organizational profiles consistently.
  - `backend/apps/dashboard/views.py`: `RecentActivityAPIView.get` now serves directorate-scoped logs to all active organizational roles (`role != "ADMIN"`), not just `DIRECTORATE`.
- **Hardened document upload & serving** (`backend/apps/foreign_visits/serializers.py`, `backend/apps/foreign_visits/views.py`):
  - Added `ALLOWED_DOCUMENT_EXTENSIONS` validation (`.pdf`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.doc`, `.docx`) on `nomination_letter` and `departure_approval_letter`.
  - Restricted `as_attachment=False` (inline rendering) in `ForeignVisitDocumentAPIView` to `application/pdf` and safe raster images (`image/png`, `image/jpeg`, `image/webp`).
- **Verified**: `manage.py check` passed with `0` issues.

### 2. Backend & DB Optimization
- **Eliminated N+1 queries in org hierarchy serialization** (`backend/apps/employees/org_views.py`): Replaced eager `getattr(obj, "count_attr", obj.rel.count())` calls with `_annotated_count(obj, attr, relation_name)` so already-annotated counts do not trigger `COUNT(*)` queries per row.
- **Unified metadata/options endpoints & cut 10 queries to 1** (`backend/apps/foreign_visits/utils.py`, `backend/apps/foreign_visits/views.py`, `backend/apps/dashboard/views.py`): Extracted `build_visit_metadata(visits_qs)` which gathers countries, fiscal years, sponsor agencies, policy options, sending offices, and working office snapshots in a single `values_list(...)` query, removing ~280 lines of duplicated dict construction across `ForeignVisitOptionsAPIView` and `DashboardMetadataAPIView`.
- **Added justified database indexes** (`backend/apps/employees/models.py`, `backend/apps/foreign_visits/models.py`, plus new migrations): Added `db_index=True` to `Employee.designation`, `Employee.is_active`, and `ForeignVisit.visit_to` (frequently used in status/date/filter/sort queries).
- **Removed unused files & dependencies**: Deleted orphaned `backend/models.py` and removed unused `bikram-sambat>=0.2.0` from `backend/requirements.txt` (`nepali_date.py` implements BS conversion with zero external dependencies).
- **Verified**: `makemigrations` and `manage.py check` passed with `0` issues.

### 3. Frontend Dead Code Removal & Shared Helpers
- **Removed unused vendor library**: Deleted `frontend/vendor/html2canvas.min.js` (`195 KB`), which was never loaded or called anywhere.
- **Cleaned dead localStorage/demo auth code** (`frontend/js/store.js`, `frontend/index.html`, `frontend/js/auth.js`): Removed `hashPassword`, `createSeedData`, `loadData`, `saveData`, `resetDemoData`, `nextId`, `addActivityLog`, `getScopedEmployees`, `getScopedVisits`, and `#resetDemoBtn` (including hardcoded `admin123`/`nea@123` demo password hashes).
- **Removed unused function**: Deleted unused `renderFyScorecard` in `frontend/js/employee-bi.js`.
- **Standardized HTML escaping & shared UI helpers** (`frontend/js/main.js`, `frontend/js/org-combo.js`): Unified `escapeHtml` on `NEAStore.escapeHtml` (fixing missing `'` escaping in `org-combo.js` and `main.js`) and centralized `debounce`, `showLoadError`, `showFormMsg`, `statusBadge`, `providerLabel`, `formatProviderWithAgency`, `resolveMediaUrl`, `documentUrl`, and `downloadBlobResponse` into `window.NEAUI`, eliminating duplicates across `activity-logs.js`, `dashboard.js`, `directorates.js`, `employees.js`, `foreign-visits.js`, and `insights.js`.

### 4. Frontend Rendering & API Optimizations
- **Eliminated O(n²) render/filter lookups**:
  - `frontend/js/dashboard.js`: Indexed employees into `employeeById` once in `createDashboardTablesRenderer` instead of calling `Store.findEmployeeById` inside `.filter()` and `.map()`.
  - `frontend/js/employees.js`: Indexed `directorateById` and `visitCountByEmployeeId` once per render instead of calling `Store.findDirectorateById` and `foreignVisits.filter(...)` per row; fixed `colspan="7"` -> `colspan="11"` error fallback.
- **Debounced search & form `input` handlers**: Applied `NEAUI.debounce` to search/filter inputs in `dashboard.js`, `employees.js`, `activity-logs.js`, `directorates.js`, `insights.js`, and the wizard stepper preview in `foreign-visits.js`.
- **Parallelized org-combo preselection** (`frontend/js/org-combo.js`): Updated `setSelection` to fetch departments, branches, and sub-branches concurrently with `Promise.all` instead of sequential `await`s.
- **Reduced `i18n.js` `MutationObserver` work** (`frontend/js/i18n.js`): Only calls `mountToggle()` when `#langToggle` is missing from the DOM.

---

## In Progress / Remaining

- [x] **Step 3: Frontend Dead Code Removal & Shared Helpers**
- [x] **Step 4: Frontend Modularization & Rendering Optimization**
  - *(Note: `insights.js` PDF engine already lazy-loads `vendor/jspdf.umd.min.js` on demand; extracting `insights-pdf.js` and consolidating `styles.css` `@media` blocks remain optional low-risk cleanups.)*
- [x] **Step 5: Benchmarking & Regression Testing**
  - **Frontend asset sizes**:
    - `frontend/vendor/`: `560 KB` -> `364 KB` (-196 KB by removing unused `html2canvas.min.js`).
    - `frontend/js/`: `656 KB` total (includes `~48 KB` of inline HTML scripts extracted from `my-organization.html`, `org-management.html`, `users.html`, and `settings.html`, plus lazy-loaded `insights-pdf.js` so `insights.js` initial load dropped by `1,570` lines).
  - **JS syntax verification**: `node --check frontend/js/*.js` passed across all JS files.
  - **Django system check**: `manage.py check --settings=config.test_settings` passed with `0` issues.
  - **Django test suite**: `103` tests in `2.120s` (down from `2.400s` baseline); exact same `17` failures and `1` error pre-existing in the uncommitted working tree, `0` new regressions introduced.

### 6. Additional Backend & Frontend Consolidations Completed
- **Shared BI analytics helpers** (`backend/apps/dashboard/analytics.py`, `backend/apps/employees/views.py`, `backend/apps/dashboard/views.py`): Extracted `compute_agency_distribution` and `compute_fiscal_year_comparison`, removing duplicated loops from `EmployeeAnalyticsAPIView` and `OrganizationAnalyticsAPIView`.
- **Shared org-unit scoping helper** (`backend/apps/employees/permissions.py`): Extracted `is_central_admin` and `get_org_unit_scope_filters`, replacing 3 duplicated `sub_branch -> branch -> department` scoping cascades in `employees/views.py`, `foreign_visits/views.py`, and `dashboard/views.py`.
- **Lazy-loaded Insights PDF module** (`frontend/js/insights.js`, `frontend/js/insights-pdf.js`): Extracted `1,570` lines of PDF generation into `insights-pdf.js`, loaded on demand when exporting PDF.
- **Externalized inline HTML `<script>` blocks** (`my-organization.html`, `org-management.html`, `users.html`, `settings.html` -> `js/my-organization.js`, `js/org-management.js`, `js/users.js`, `js/settings.js`): Moved `946` lines of inline JS into cacheable external files with debounced search inputs.
- **Consolidated CSS `@media` blocks** (`frontend/css/styles.css`): Merged `13` scattered `@media` blocks into `7` ordered responsive/print blocks (`1000px` -> `900px` -> `760px` -> `700px` -> `640px` -> `550px` -> `print`).

---

## Remaining Optimization Opportunities (For Future Sessions)
1. **Combine remaining BI analytics queries**: `OrganizationAnalyticsAPIView` and `EmployeeAnalyticsAPIView` still issue ~15+ separate aggregate queries per request that can be batched where they share grouping keys.
2. **Simplify `org_views.py` CRUD boilerplate**: The 8 `Org*ListAPIView` / `Org*DetailAPIView` classes can share a lightweight mixin/base class.
3. **Pre-existing test alignment**: Update `foreign_visits/test_bi.py` (which uses old `ANOTHER_AGENCY` and omits now-required `approving_authority`) and `employees/tests.py` (`test_employee_identity_is_visible_in_admin` expecting PAN hidden in `EmployeeAdmin.list_display`) once the uncommitted feature changes are finalized.
