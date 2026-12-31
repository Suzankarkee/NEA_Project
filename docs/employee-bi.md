# Employee BI Module — Documentation

The Employee BI module (`frontend/employee-bi.html` + `frontend/js/employee-bi.js`) provides per-employee foreign-visit business intelligence: KPI summary cards, charts/tables by fiscal year, month, duration, country, working office, TA/DA category and provider, sending offices, sponsor agency stats, and a complete visit history table.

---

## 1. Page Overview

| Element | ID | Purpose |
|---------|----|---------|
| Role pill | `empBiRolePill` | Shows user role + current fiscal year |
| Search input | `empBiSearch` | Search employees by name, EID, PAN, designation, department |
| Fiscal year select | `empBiFiscalYear` | Filter analytics by Nepali fiscal year |
| Search button | `btnEmpBiSearch` | Trigger employee search |
| Clear button | `btnEmpBiClear` | Clear search & reset |
| Results meta | `empBiSearchMeta` | "Showing X of Y ..." hint text |
| Results box | `empBiSearchResults` | Employee search result list |
| Pagination | `empBiSearchPagination` | Prev/Next page controls |
| Placeholder | `empBiPlaceholder` | Shown when no employee selected |
| Analytics section | `empBiAnalyticsSection` | Shown after an employee is selected |
| Profile banner | `empBiProfileBanner` | Employee name, EID, active badge |
| History count pill | `biHistoryCount` | "N visit(s)" |

---

## 2. KPI Summary Cards

| Card | Element ID | Source |
|------|------------|--------|
| Total Foreign Visits | `biTotalVisits` | `summary.total_visits` |
| Total Days Abroad | `biTotalDays` | `summary.total_days_abroad` |
| Unique Countries | `biUniqueCountries` | `summary.unique_countries_visited` |
| Avg Duration | `biAvgDuration` | `summary.avg_duration_days` |
| Median Duration | `biMedianDuration` | `summary.median_duration_days` |
| Max Duration | `biMaxDuration` | `summary.max_duration_days` |
| Upcoming / Ongoing | `biUpcomingCount` | `summary.upcoming_visits + summary.ongoing_visits` |
| Completed Visits | `biCompletedCount` | `summary.completed_visits` |
| Top Visited Country | `biTopCountry` | `summary.most_visited_country.country` |
| Top Country Sub | `biTopCountrySub` | visit count + total days, or "No visits recorded" |

Delta chips (`kpi-delta`) are rendered for Total Visits, Total Days, and Unique Countries via `setKpiDelta()` comparing current FY vs. previous FY.

---

## 3. Charts & Tables

| Section | Element ID | Renderer | Data Source |
|---------|------------|----------|-------------|
| Fiscal-year stats | `biFiscalYearChart` | `Charts.renderVerticalBarChart` | `data.fiscal_year_stats` |
| Monthly trends | `biMonthlyChart` | `Charts.renderLineChart` | `data.monthly_trends` |
| Fiscal-month seasonality | `biFiscalMonthChart` | `Charts.renderLineChart` | `data.fiscal_month_trends` |
| Duration distribution | `biDurationChart` | `Charts.renderHistogram` | `data.duration_buckets` |
| Country-wise stats | `biCountryChart` | `renderCountryTable()` | `data.country_stats` |
| Working office | `biWorkingOfficeChart` | `Charts.renderHorizontalBars` | `data.working_office_distribution` |
| TA/DA category | `biTaDaCategoryChart` | `Charts.renderTaDaCategories` | `data.ta_da_distribution` |
| TA provider | `biTaProviderBreakdown` | `Charts.renderHorizontalBars` | `data.ta_provider_distribution` |
| DA provider | `biDaProviderBreakdown` | `Charts.renderHorizontalBars` | `data.da_provider_distribution` |
| Sending offices | `biSendingOfficesContainer` | `renderSendingOfficesTable()` | `data.sending_offices` |
| Sponsor agency stats | `biAgencyStatsContainer` | `renderAgencyTable()` | `data.agency_stats` |
| Visit status | `biStatusChart` | `Charts.renderVerticalBarChart` | derived from completed/ongoing/upcoming |
| Visit history table | `biHistoryTableBody` | inline rows | `data.visit_history` |

Empty states are shown when a dataset has no rows.

---

## 4. User Flow

1. Page loads → `requireAuth(["ADMIN", "DIRECTORATE"])` → load fiscal year options + run employee search.
2. User types in search → debounced (250 ms) → `GET /api/employees/?search=...&page=...&page_size=10`.
3. User clicks an employee result → `loadEmployeeAnalytics(empId)` → `GET /api/employees/<id>/analytics/?fiscal_year=...` → `renderAnalytics(data)`.
4. Placeholder hides, analytics section shows, KPIs/charts/history render.
5. URL `?id=<empId>` is updated via `history.replaceState` so the page can be bookmarked/shared.
6. Changing the fiscal year (when an employee is selected) reloads analytics for that employee.

---

## 5. Backend Endpoint

`GET /api/employees/<id>/analytics/`

Query params: `fiscal_year` (optional Nepali FY).

Returns the employee object plus `summary`, `comparison`, and all distribution arrays listed in section 3. Access is role/directorate-scoped: Directorate users can only view employees/visits within their own directorate; Admins can view all.

---

## 6. Known Fix — Null Element Bug (v=4)

**Symptom:** Clicking an employee with a recorded "most visited country" threw:
```
Cannot set properties of null (setting 'textContent')
```

**Cause:** `renderAnalytics()` in `employee-bi.js` referenced `document.getElementById("biTopCountry")` and `document.getElementById("biTopCountrySub")`, but those elements did not exist in `employee-bi.html`. `getElementById()` returned `null`, so assigning `.textContent` failed.

**Fix:** Added the missing KPI card to `employee-bi.html`:

```html
<div class="stat-card kpi-card">
  <span>Top Visited Country</span>
  <strong id="biTopCountry">-</strong>
  <span class="stat-sub">Most frequent destination</span>
  <span class="kpi-delta" id="biTopCountrySub"></span>
</div>
```

All `getElementById()` calls in `employee-bi.js` were cross-checked against `employee-bi.html`; every referenced ID now exists in the DOM.

---

## 7. Assets & Scripts

Loaded in `employee-bi.html` (in order):
- `js/nepali-date.js`
- `js/store.js`
- `js/main.js?v=36`
- `js/i18n.js?v=1`
- `js/api.js?v=6`
- `js/auth.js?v=8`
- `js/charts.js?v=3`
- `js/employee-bi.js?v=5`

Styles: `css/styles.css?v=37`.
