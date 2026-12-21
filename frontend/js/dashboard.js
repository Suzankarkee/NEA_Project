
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

  function formatMoneyCompact(amount, currency) {
    var val = Math.round(Number(amount) || 0);
    var prefix = currency ? currency + " " : "";
    return prefix + val.toLocaleString("en-US");
  }

  function formatAxisMoney(val) {
    if (val >= 1000) {
      var k = val / 1000;
      return (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + "k";
    }
    return String(val);
  }

  function buildMonthlySpend(visits) {
    var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var map = {};
    for (var i = 0; i < visits.length; i++) {
      var metrics = Store.calculateVisitMetrics(visits[i]);
      if (metrics.estimatedTotal === null || metrics.estimatedTotal <= 0) continue;
      var ym = String(visits[i].visit_from || "").slice(0, 7);
      if (!ym || ym.length < 7) continue;
      map[ym] = (map[ym] || 0) + metrics.estimatedTotal;
    }
    var keys = Object.keys(map).sort().slice(-8);
    return keys.map(function (ym) {
      var parts = ym.split("-");
      var mIdx = parseInt(parts[1], 10) - 1;
      var label = (monthNames[mIdx] || parts[1]) + " '" + parts[0].slice(2);
      return { label: label, value: Math.round(map[ym]) };
    });
  }

  function groupSpend(visits, keyFn) {
    var map = {};
    for (var i = 0; i < visits.length; i++) {
      var metrics = Store.calculateVisitMetrics(visits[i]);
      if (metrics.estimatedTotal === null || metrics.estimatedTotal <= 0) continue;
      var k = keyFn(visits[i]);
      if (!k) continue;
      map[k] = (map[k] || 0) + metrics.estimatedTotal;
    }
    return Object.keys(map)
      .map(function (k) { return { label: k, value: Math.round(map[k]) }; })
      .sort(function (a, b) { return b.value - a.value; });
  }

  function renderDashboardTables(visits, db) {
    var recentBody = document.getElementById("recentVisitsBody");
    var searchEl = document.getElementById("dashSearch");
    var statusEl = document.getElementById("dashStatusFilter");

    function updateRecentTable() {
      if (!recentBody) return;
      var q = searchEl ? searchEl.value.trim().toLowerCase() : "";
      var st = statusEl ? statusEl.value : "ALL";

      var sorted = visits
        .slice()
        .sort(function (a, b) { return b.visit_from.localeCompare(a.visit_from); })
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
          '<tr><td colspan="9"><div class="empty-state"><strong>No foreign visits found</strong>Try adjusting your search or filter, or add a new visit record.</div></td></tr>';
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
            "<td>" + statusBadge(status) + "</td>" +
            "</tr>"
          );
        })
        .join("");
    }

    if (searchEl) searchEl.addEventListener("input", updateRecentTable);
    if (statusEl) statusEl.addEventListener("change", updateRecentTable);
    updateRecentTable();

    // Upcoming visits widget
    var upcomingContainer = document.getElementById("upcomingVisitsList");
    if (upcomingContainer) {
      var upcoming = visits
        .filter(function (v) { return (v.status || Store.getVisitStatus(v)) !== "Completed"; })
        .sort(function (a, b) { return a.visit_from.localeCompare(b.visit_from); })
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
      var adminFy = summary.current_fiscal_year || "";
      adminPill.textContent =
        "प्रशासन (Admin)" + (adminFy ? " • FY " + adminFy : "");
    }
    var db = {
      employees: employees,
      foreignVisits: visits,
      directorates: directorates,
      activityLogs: activityLogs
    };

    var upcomingCount = 0;
    var completedCount = 0;
    var ongoingCount = 0;
    var totalSpent = 0;
    var fundedVisitsCount = 0;
    var totalFundedDays = 0;
    var currencyCounts = {};

    for (var i = 0; i < visits.length; i++) {
      var st = Store.getVisitStatus(visits[i]);
      if (st === "Upcoming") upcomingCount++;
      else if (st === "Ongoing") ongoingCount++;
      else completedCount++;

      var metrics = Store.calculateVisitMetrics(visits[i]);
      if (metrics.estimatedTotal !== null && metrics.estimatedTotal > 0) {
        totalSpent += metrics.estimatedTotal;
        fundedVisitsCount++;
        if (metrics.eligibleDays) totalFundedDays += metrics.eligibleDays;
        var curr = metrics.currency || "USD";
        currencyCounts[curr] = (currencyCounts[curr] || 0) + 1;
      }
    }

    var primaryCurrency = "USD";
    var topCurrCount = 0;
    Object.keys(currencyCounts).forEach(function (c) {
      if (currencyCounts[c] > topCurrCount) {
        topCurrCount = currencyCounts[c];
        primaryCurrency = c;
      }
    });

    var avgSpent = fundedVisitsCount > 0 ? totalSpent / fundedVisitsCount : 0;
    var activeDirs = directorates.filter(function (d) { return d.isActive; }).length;

    document.getElementById("kpiEmployees").textContent = summary.total_employees;
    document.getElementById("kpiVisits").textContent = summary.total_foreign_visits;
    document.getElementById("kpiDirectorates").textContent = summary.total_directorates;
    document.getElementById("kpiDirectoratesSub").textContent = activeDirs + " active accounts";
    document.getElementById("kpiUpcoming").textContent = summary.upcoming_visits;
    document.getElementById("kpiUpcomingSub").textContent = summary.ongoing_visits + " currently ongoing";
    document.getElementById("kpiCompleted").textContent = summary.completed_visits;
    document.getElementById("kpiTotalSpent").textContent = formatMoneyCompact(totalSpent, primaryCurrency);
    document.getElementById("kpiTotalSpentSub").textContent = fundedVisitsCount + " funded visits • " + totalFundedDays + " days";
    document.getElementById("kpiAvgSpent").textContent = formatMoneyCompact(avgSpent, primaryCurrency);
    document.getElementById("kpiAvgSpentSub").textContent = fundedVisitsCount > 0 ? "Per funded visit" : "No allowance data yet";

    Charts.renderVerticalBarChart(document.getElementById("chartMonthly"), buildMonthlyTrends(visits));
    Charts.renderVerticalBarChart(document.getElementById("chartYearly"), buildYearlyComparison(visits), { color: "#1d4ed8" });
    Charts.renderHorizontalBars(
      document.getElementById("chartDirectorates"),
      groupCount(visits, function (v) { return v.sending_office; })
    );
    Charts.renderHorizontalBars(
      document.getElementById("chartCountries"),
      groupCount(visits, function (v) { return v.country; }).slice(0, 6),
      { color: "#059669" }
    );
    Charts.renderVerticalBarChart(
      document.getElementById("chartSpendMonthly"),
      buildMonthlySpend(visits),
      {
        color: "#0d9488",
        padLeft: 44,
        formatAxis: formatAxisMoney,
        formatValue: function (val) { return formatMoneyCompact(val, primaryCurrency); }
      }
    );
    Charts.renderHorizontalBars(
      document.getElementById("chartSpendDirectorates"),
      groupSpend(visits, function (v) { return v.sending_office; }),
      {
        color: "#0f3d73",
        formatValue: function (val) { return formatMoneyCompact(val, primaryCurrency); }
      }
    );
    Charts.renderHorizontalBars(
      document.getElementById("chartSpendCountries"),
      groupSpend(visits, function (v) { return v.country; }).slice(0, 6),
      {
        color: "#d97706",
        formatValue: function (val) { return formatMoneyCompact(val, primaryCurrency); }
      }
    );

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

    renderDashboardTables(visits, db);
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
      pill.textContent = user.directorateName + (fyLabel ? " • FY " + fyLabel : "");
    }

    var heading = document.getElementById("directorateHeading");
    if (heading) heading.textContent = user.directorateName + " Dashboard";

    var upcomingCount = 0;
    var ongoingCount = 0;
    var completedCount = 0;
    var taCount = 0;
    var daCount = 0;

    for (var i = 0; i < visits.length; i++) {
      var st = visits[i].status || Store.getVisitStatus(visits[i]);
      if (st === "Upcoming") upcomingCount++;
      else if (st === "Ongoing") ongoingCount++;
      else completedCount++;
      if (visits[i].ta_provider) taCount++;
      if (visits[i].da_provider) daCount++;
    }

    document.getElementById("kpiDirVisits").textContent = summary.total_foreign_visits;
    document.getElementById("kpiDirEmployees").textContent = summary.total_employees;
    document.getElementById("kpiDirUpcoming").textContent = summary.upcoming_visits;
    document.getElementById("kpiDirOngoing").textContent = summary.ongoing_visits;
    document.getElementById("kpiDirCompleted").textContent = summary.completed_visits;
    document.getElementById("kpiDirTaDa").textContent = taCount + " / " + daCount;

    Charts.renderVerticalBarChart(document.getElementById("chartDirMonthly"), buildMonthlyTrends(visits));
    Charts.renderHorizontalBars(
      document.getElementById("chartDirCountries"),
      groupCount(visits, function (v) { return v.country; }),
      { color: "#059669" }
    );
    Charts.renderTaDaSummary(document.getElementById("chartDirTaDa"), visits);

    renderDashboardTables(visits, db);
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var pageType = document.body.getAttribute("data-page");

    if (pageType === "admin-dashboard") {
      await initAdminDashboard();
    }

    if (pageType === "directorate-dashboard") {
      await initDirectorateDashboard();
    }
  });

})(window);
