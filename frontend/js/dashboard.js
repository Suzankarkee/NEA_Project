
// Shared Dashboard controller for both Admin (dashboard.html) and Directorate (directorate.html).

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Charts = window.NEACharts;
  var Api = window.NEAApi;

  function showLoadError(error) {
    console.error("Unable to load dashboard data:", error);
    if (window.NEAUI && window.NEAUI.showToast) {
      window.NEAUI.showToast(
        error.message || "Unable to load dashboard data. Please try again.",
        "error"
      );
    }
  }

  function statusBadge(status) {
    if (status === "Upcoming") return '<span class="badge badge-upcoming">Upcoming</span>';
    if (status === "Ongoing") return '<span class="badge badge-ongoing">Ongoing</span>';
    return '<span class="badge badge-completed">Completed</span>';
  }

  function resolveMediaUrl(url) {
    var raw = String(url || "").trim();
    if (!raw) return "";
    if (/^(https?:)?\/\//i.test(raw) || /^(blob|data):/i.test(raw)) return raw;
    var base = Api && Api.baseUrl ? String(Api.baseUrl) : "";
    if (/^https?:\/\//i.test(base)) {
      var origin = base.replace(/\/api\/?$/, "");
      return origin + (raw.charAt(0) === "/" ? raw : "/" + raw);
    }
    return raw;
  }

  function documentUrl(visit, field) {
    if (!visit) return "";
    return visit[field + "_download_url"] || visit[field] || "";
  }

  function documentLinksHtml(visit) {
    var links = [];
    var nominationUrl = documentUrl(visit, "nomination_letter");
    if (nominationUrl) {
      links.push(
        '<a class="doc-link" href="' +
          Store.escapeHtml(resolveMediaUrl(nominationUrl)) +
          '" target="_blank" rel="noopener">Nomination Letter</a>'
      );
    }
    var departureUrl = documentUrl(visit, "departure_approval_letter");
    if (departureUrl) {
      links.push(
        '<a class="doc-link" href="' +
          Store.escapeHtml(resolveMediaUrl(departureUrl)) +
          '" target="_blank" rel="noopener">Departure Approval Letter</a>'
      );
    }
    if (!links.length) return "-";
    return '<div class="doc-links">' + links.join("") + "</div>";
  }

  function providerLabel(v, code, label) {
    if (String(code || "").toUpperCase() === "OTHER_AGENCY" && v) {
      var agency = String(
        v.agency_name || v.sponsor_agency_name || v.sending_office_or_agency || ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (agency) return agency;
    }
    if (label) return label;
    if (code === "NEA") return "NEA";
    if (code === "OTHER_AGENCY") return "Agency";
    if (code === "NONE") return "None (Self-sponsored)";
    return "Not specified";
  }

  function groupCount(items, keyFn) {
    var map = {};
    for (var i = 0; i < items.length; i++) {
      var k = keyFn(items[i]);
      if (!k) continue;
      map[k] = (map[k] || 0) + 1;
    }
    return Object.keys(map)
      .map(function (k) { return { label: k, value: map[k] }; })
      .sort(function (a, b) { return b.value - a.value; });
  }

  function buildMonthlyTrends(visits) {
    var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var map = {};
    for (var i = 0; i < visits.length; i++) {
      var ym = String(visits[i].visit_from || "").slice(0, 7);
      if (!ym || ym.length < 7) continue;
      map[ym] = (map[ym] || 0) + 1;
    }
    var keys = Object.keys(map).sort().slice(-8);
    return keys.map(function (ym) {
      var parts = ym.split("-");
      var mIdx = parseInt(parts[1], 10) - 1;
      var label = (monthNames[mIdx] || parts[1]) + " '" + parts[0].slice(2);
      return { label: label, value: map[ym] };
    });
  }

  function buildYearlyComparison(visits) {
    var map = {};
    for (var i = 0; i < visits.length; i++) {
      var yr = String(visits[i].visit_from || "").slice(0, 4);
      if (!yr) continue;
      map[yr] = (map[yr] || 0) + 1;
    }
    return Object.keys(map)
      .sort()
      .map(function (yr) { return { label: yr, value: map[yr] }; });
  }

  function visitFiscalYear(visit) {
    return (
      (visit && visit.fiscal_year) ||
      (Store.deriveNepaliFiscalYear ? Store.deriveNepaliFiscalYear(visit && visit.visit_from) : "") ||
      "Unknown"
    );
  }

  function updateFiscalYearHint(selectEl, hintEl) {
    if (!hintEl) return;
    var val = selectEl ? selectEl.value : "ALL";
    var NDL = window.NepaliDateLib;
    if (!val || val === "ALL" || !NDL || !NDL.getFiscalYearBounds) {
      hintEl.textContent = "";
      return;
    }
    var bounds = NDL.getFiscalYearBounds(val);
    hintEl.textContent = bounds
      ? "BS: " + bounds.startBs + " to " + bounds.endBs + " • AD: " + bounds.startAd + " to " + bounds.endAd
      : "";
  }

  function populateFiscalYearFilter(selectEl, hintEl, visits, currentFy) {
    if (!selectEl) return;
    var years = [];
    (visits || []).forEach(function (v) {
      var fy = visitFiscalYear(v);
      if (fy && fy !== "Unknown" && years.indexOf(fy) === -1) years.push(fy);
    });
    if (currentFy && years.indexOf(currentFy) === -1) years.push(currentFy);
    years.sort();
    selectEl.innerHTML =
      '<option value="ALL">All Fiscal Years</option>' +
      years
        .map(function (fy) {
          return '<option value="' + Store.escapeHtml(fy) + '">FY ' + Store.escapeHtml(fy) + "</option>";
        })
        .join("");
    selectEl.value = "ALL";
    updateFiscalYearHint(selectEl, hintEl);
  }

  function filterVisitsByFiscalYear(visits, fiscalYear) {
    if (!fiscalYear || fiscalYear === "ALL") return visits || [];
    return (visits || []).filter(function (v) {
      return visitFiscalYear(v) === fiscalYear;
    });
  }

  function createDashboardTablesRenderer(db) {
    var recentBody = document.getElementById("recentVisitsBody");
    var searchEl = document.getElementById("dashSearch");
    var statusEl = document.getElementById("dashStatusFilter");
    var upcomingContainer = document.getElementById("upcomingVisitsList");
    var currentVisits = [];

    function updateRecentTable() {
      if (!recentBody) return;
      var q = searchEl ? searchEl.value.trim().toLowerCase() : "";
      var st = statusEl ? statusEl.value : "ALL";

      var sorted = currentVisits
        .slice()
        .sort(function (a, b) {
          return String(b.visit_from || "").localeCompare(String(a.visit_from || ""));
        })
        .filter(function (v) {
          var emp = Store.findEmployeeById(v.employeeId, db);
          var status = v.status || Store.getVisitStatus(v);
          if (st !== "ALL" && status !== st) return false;
          if (!q) return true;
          var haystack = [
            emp ? emp.employee_id : "",
            emp ? emp.full_name : "",
            v.country,
            v.sending_office,
            v.remarks
          ].join(" ").toLowerCase();
          return haystack.indexOf(q) !== -1;
        });

      var slice = sorted.slice(0, 8);
      if (slice.length === 0) {
        recentBody.innerHTML =
          '<tr><td colspan="10"><div class="empty-state"><strong>No foreign visits found</strong>Try adjusting your search or filter, or add a new visit record.</div></td></tr>';
        return;
      }

      recentBody.innerHTML = slice
        .map(function (v) {
          var emp = Store.findEmployeeById(v.employeeId, db);
          var status = v.status || Store.getVisitStatus(v);
          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(emp ? emp.employee_id : "-") + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp ? emp.pan_number : "-") + "</td>" +
            "<td>" + Store.escapeHtml(emp ? emp.full_name + " (" + emp.designation + ")" : "Unknown") + "</td>" +
            "<td>" + Store.escapeHtml(emp ? emp.working_office : "-") + "</td>" +
            "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
            '<td><span class="' + (v.ta_provider ? "yes" : "no") + '">TA: ' +
            Store.escapeHtml(providerLabel(v, v.ta_provider, v.ta_provider_label)) +
            '</span><br /><span class="' + (v.da_provider ? "yes" : "no") + '">DA: ' +
            Store.escapeHtml(providerLabel(v, v.da_provider, v.da_provider_label)) +
            "</span></td>" +
            "<td>" + Store.escapeHtml(v.country) + "</td>" +
            "<td>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
            "<td>" + documentLinksHtml(v) + "</td>" +
            "<td>" + statusBadge(status) + "</td>" +
            "</tr>"
          );
        })
        .join("");
    }

    function renderUpcomingVisits() {
      if (!upcomingContainer) return;
      var upcoming = currentVisits
        .filter(function (v) { return (v.status || Store.getVisitStatus(v)) !== "Completed"; })
        .sort(function (a, b) { return String(a.visit_from || "").localeCompare(String(b.visit_from || "")); })
        .slice(0, 5);

      if (upcoming.length === 0) {
        upcomingContainer.innerHTML = '<div class="empty-state"><strong>No upcoming or ongoing visits</strong>All recorded visits are completed.</div>';
      } else {
        upcomingContainer.innerHTML =
          '<div class="table-box"><table><thead><tr><th>Employee</th><th>Country</th><th>Dates</th><th>Status</th></tr></thead><tbody>' +
          upcoming
            .map(function (v) {
              var emp = Store.findEmployeeById(v.employeeId, db);
              var st = v.status || Store.getVisitStatus(v);
              return (
                "<tr>" +
                "<td><strong>" + Store.escapeHtml(emp ? emp.full_name : "-") + "</strong><br /><span style='color:#64748b;font-size:11px;'>" +
                Store.escapeHtml(v.sending_office) + "</span></td>" +
                "<td>" + Store.escapeHtml(v.country) + "</td>" +
                "<td>" + Store.escapeHtml(v.visit_from + " - " + v.visit_to) + "</td>" +
                "<td>" + statusBadge(st) + "</td>" +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }
    }

    if (searchEl) searchEl.addEventListener("input", updateRecentTable);
    if (statusEl) statusEl.addEventListener("change", updateRecentTable);

    return function render(visits) {
      currentVisits = visits || [];
      updateRecentTable();
      renderUpcomingVisits();
    };
  }

  // Admin dashboard
  async function initAdminDashboard() {
    var user = await window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;

    var results;
    try {
      results = await Promise.all([
        Api.get("/dashboard/summary/"),
        Api.get("/employees/"),
        Api.get("/foreign-visits/"),
        Api.get("/employees/directorates/"),
        Api.get("/dashboard/activities/?limit=10")
      ]);
    } catch (error) {
      showLoadError(error);
      return;
    }

    var summary = results[0];
    var employees = results[1].map(Api.mapEmployee);
    var visits = results[2].map(Api.mapVisit);
    var directorates = results[3].map(Api.mapDirectorate);
    var activityLogs = results[4].map(Api.mapActivity);

    var adminPill = document.getElementById("adminRolePill");
    if (adminPill) {
      adminPill.textContent = "Admin Dashboard";
    }
    var db = {
      employees: employees,
      foreignVisits: visits,
      directorates: directorates,
      activityLogs: activityLogs
    };
    var renderTables = createDashboardTablesRenderer(db);
    var fySelect = document.getElementById("dashFiscalYearFilter");
    var fyHint = document.getElementById("dashFiscalYearHint");
    populateFiscalYearFilter(fySelect, fyHint, visits, summary.current_fiscal_year);
    var activeDirs = directorates.filter(function (d) { return d.isActive; }).length;

    function renderAdminDashboard() {
      var fyVal = fySelect ? fySelect.value : "ALL";
      var filtered = filterVisitsByFiscalYear(visits, fyVal);

      var upcomingCount = 0;
      var completedCount = 0;
      var ongoingCount = 0;

      for (var i = 0; i < filtered.length; i++) {
        var st = filtered[i].status || Store.getVisitStatus(filtered[i]);
        if (st === "Upcoming") upcomingCount++;
        else if (st === "Ongoing") ongoingCount++;
        else completedCount++;
      }

      document.getElementById("kpiEmployees").textContent = summary.total_employees;
      document.getElementById("kpiVisits").textContent = filtered.length;
      document.getElementById("kpiDirectorates").textContent = summary.total_directorates;
      document.getElementById("kpiDirectoratesSub").textContent = activeDirs + " active accounts";
      document.getElementById("kpiUpcoming").textContent = upcomingCount;
      document.getElementById("kpiUpcomingSub").textContent = ongoingCount + " currently ongoing";
      document.getElementById("kpiCompleted").textContent = completedCount;

      Charts.renderVerticalBarChart(document.getElementById("chartMonthly"), buildMonthlyTrends(filtered));
      Charts.renderVerticalBarChart(document.getElementById("chartYearly"), buildYearlyComparison(filtered), { color: "#1d4ed8" });
      Charts.renderHorizontalBars(
        document.getElementById("chartDirectorates"),
        groupCount(filtered, function (v) { return v.sending_office; })
      );
      Charts.renderHorizontalBars(
        document.getElementById("chartCountries"),
        groupCount(filtered, function (v) { return v.country; }).slice(0, 6),
        { color: "#059669" }
      );

      renderTables(filtered);
      updateFiscalYearHint(fySelect, fyHint);
    }

    if (fySelect) fySelect.addEventListener("change", renderAdminDashboard);
    renderAdminDashboard();

    // Recent activity feed
    var activityList = document.getElementById("recentActivitiesList");
    if (activityList) {
      var recentLogs = activityLogs.slice(0, 6);
      if (recentLogs.length === 0) {
        activityList.innerHTML = '<div class="empty-state"><strong>No recent activity</strong>Actions performed in the portal will appear here.</div>';
      } else {
        activityList.innerHTML =
          '<div class="table-box"><table><thead><tr><th>User</th><th>Action</th><th>Description</th><th>Time</th></tr></thead><tbody>' +
          recentLogs
            .map(function (log) {
              return (
                "<tr>" +
                "<td><strong>@" + Store.escapeHtml(log.user) + "</strong></td>" +
                '<td><span class="badge badge-role">' + Store.escapeHtml(log.action) + "</span></td>" +
                "<td>" + Store.escapeHtml(log.description) + "</td>" +
                "<td style='white-space:nowrap;color:#64748b;'>" + Store.escapeHtml(Store.formatDateTime(log.timestamp)) + "</td>" +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }
    }

  }

  // Directorate dashboard
  async function initDirectorateDashboard() {
    var user = await window.NEAAuth.requireAuth(["DIRECTORATE"]);
    if (!user) return;

    var results;
    try {
      results = await Promise.all([
        Api.get("/dashboard/summary/"),
        Api.get("/employees/"),
        Api.get("/foreign-visits/")
      ]);
    } catch (error) {
      showLoadError(error);
      return;
    }

    var summary = results[0];
    var employees = results[1].map(Api.mapEmployee);
    var visits = results[2].map(Api.mapVisit);
    var db = {
      employees: employees,
      foreignVisits: visits,
      directorates: [],
      activityLogs: []
    };

    var pill = document.getElementById("directoratePill");
    if (pill) {
      var fyLabel = summary.current_fiscal_year || "";
      pill.textContent = "Directorate Dashboard" + (fyLabel ? " • FY " + fyLabel : "");
    }

    var heading = document.getElementById("directorateHeading");
    if (heading) heading.textContent = user.directorateName + " Dashboard";

    var renderTables = createDashboardTablesRenderer(db);
    var fySelect = document.getElementById("dashFiscalYearFilter");
    var fyHint = document.getElementById("dashFiscalYearHint");
    populateFiscalYearFilter(fySelect, fyHint, visits, summary.current_fiscal_year);

    function renderDirectorateDashboard() {
      var fyVal = fySelect ? fySelect.value : "ALL";
      var filtered = filterVisitsByFiscalYear(visits, fyVal);

      var upcomingCount = 0;
      var ongoingCount = 0;
      var completedCount = 0;
      var taCount = 0;
      var daCount = 0;

      for (var i = 0; i < filtered.length; i++) {
        var st = filtered[i].status || Store.getVisitStatus(filtered[i]);
        if (st === "Upcoming") upcomingCount++;
        else if (st === "Ongoing") ongoingCount++;
        else completedCount++;
        if (filtered[i].ta_provider) taCount++;
        if (filtered[i].da_provider) daCount++;
      }

      document.getElementById("kpiDirVisits").textContent = filtered.length;
      document.getElementById("kpiDirEmployees").textContent = summary.total_employees;
      document.getElementById("kpiDirUpcoming").textContent = upcomingCount;
      document.getElementById("kpiDirOngoing").textContent = ongoingCount;
      document.getElementById("kpiDirCompleted").textContent = completedCount;
      document.getElementById("kpiDirTaDa").textContent = taCount + " / " + daCount;

      Charts.renderVerticalBarChart(document.getElementById("chartDirMonthly"), buildMonthlyTrends(filtered));
      Charts.renderHorizontalBars(
        document.getElementById("chartDirCountries"),
        groupCount(filtered, function (v) { return v.country; }),
        { color: "#059669" }
      );
      Charts.renderTaDaSummary(document.getElementById("chartDirTaDa"), filtered);

      renderTables(filtered);
      updateFiscalYearHint(fySelect, fyHint);
    }

    if (fySelect) fySelect.addEventListener("change", renderDirectorateDashboard);
    renderDirectorateDashboard();
  }

  // Nepal real-time clock (UTC+05:45).
  // We take the current UTC instant, add the +05:45 offset, then read UTC
  // components from that shifted instant so the result is Nepal local time
  // regardless of the browser's own timezone.
  function nepalNow() {
    var now = new Date();
    var nepalMs = now.getTime() + 20700 * 1000; // 5h45m in ms
    var d = new Date(nepalMs);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      date: d.getUTCDate(),
      day: d.getUTCDay(),
      hours: d.getUTCHours(),
      minutes: d.getUTCMinutes(),
      seconds: d.getUTCSeconds()
    };
  }

  function formatNepalClock() {
    var d = nepalNow();
    var days = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
    var months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
    var h = d.hours;
    var m = String(d.minutes).padStart(2,"0");
    var sec = String(d.seconds).padStart(2,"0");
    var ampm = h >= 12 ? "PM" : "AM";
    h = h % 12 || 12;
    h = String(h).padStart(2,"0");
    return days[d.day] + ", " + months[d.month] + " " + d.date + " " + d.year +
      " • " + h + ":" + m + ":" + sec + " " + ampm + " (NPT)";
  }

  function startNepalClock() {
    var el = document.getElementById("nepalClock");
    if (!el) return;
    function tick() { el.textContent = formatNepalClock(); }
    tick();
    setInterval(tick, 1000);
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var pageType = document.body.getAttribute("data-page");

    if (pageType === "admin-dashboard") {
      await initAdminDashboard();
    }

    if (pageType === "directorate-dashboard") {
      await initDirectorateDashboard();
    }

    startNepalClock();
  });

})(window);
