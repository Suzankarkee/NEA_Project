// Insights and Reporting module (insights.html) with date/directorate/country filters
// and CSV / Excel / Print-PDF export.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Charts = window.NEACharts;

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

  function buildMonthly(visits) {
    var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var map = {};
    visits.forEach(function (v) {
      var ym = String(v.visit_from || "").slice(0, 7);
      if (ym.length === 7) map[ym] = (map[ym] || 0) + 1;
    });
    return Object.keys(map)
      .sort()
      .map(function (ym) {
        var parts = ym.split("-");
        return { label: (monthNames[parseInt(parts[1], 10) - 1] || parts[1]) + " '" + parts[0].slice(2), value: map[ym] };
      });
  }

  function buildAnnual(visits) {
    var map = {};
    visits.forEach(function (v) {
      var yr = String(v.visit_from || "").slice(0, 4);
      if (yr) map[yr] = (map[yr] || 0) + 1;
    });
    return Object.keys(map)
      .sort()
      .map(function (yr) { return { label: yr, value: map[yr] }; });
  }

  window.addEventListener("DOMContentLoaded", function () {
    var user = window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("insightsRolePill");
    if (pill) {
      pill.textContent = user.role === "ADMIN" ? "System-Wide Analytics • Admin" : user.directorateName + " Analytics";
    }

    var fromInput = document.getElementById("repFromDate");
    var toInput = document.getElementById("repToDate");
    var dirSelect = document.getElementById("repDirectorateFilter");
    var countrySelect = document.getElementById("repCountryFilter");
    var dirCompareCard = document.getElementById("repDirCompareCard");
    var reportBody = document.getElementById("repTableBody");

    if (user.role === "DIRECTORATE") {
      if (dirSelect) dirSelect.style.display = "none";
      if (dirCompareCard) dirCompareCard.style.display = "none";
    }

    function populateFilters(db, scopedVisits) {
      if (user.role === "ADMIN" && dirSelect) {
        var curDir = dirSelect.value;
        dirSelect.innerHTML = '<option value="ALL">All Directorates</option>';
        db.directorates.forEach(function (d) {
          var opt = document.createElement("option");
          opt.value = String(d.id);
          opt.textContent = d.name;
          dirSelect.appendChild(opt);
        });
        if (curDir) dirSelect.value = curDir;
      }

      if (countrySelect) {
        var curCountry = countrySelect.value;
        var seen = {};
        scopedVisits.forEach(function (v) {
          if (v.country) seen[v.country] = true;
        });
        countrySelect.innerHTML = '<option value="ALL">All Countries</option>';
        Object.keys(seen).sort().forEach(function (c) {
          var opt = document.createElement("option");
          opt.value = c;
          opt.textContent = c;
          countrySelect.appendChild(opt);
        });
        if (seen[curCountry]) countrySelect.value = curCountry;
      }
    }

    var lastFiltered = [];
    var lastDb = null;

    function applyFiltersAndRender() {
      var db = Store.loadData();
      var scoped = Store.getScopedVisits(user, db);
      lastDb = db;

      var fromVal = fromInput ? fromInput.value : "";
      var toVal = toInput ? toInput.value : "";
      var dVal = user.role === "ADMIN" && dirSelect ? dirSelect.value : "ALL";
      var cVal = countrySelect ? countrySelect.value : "ALL";

      var filtered = scoped
        .filter(function (v) {
          if (fromVal && v.visit_from < fromVal) return false;
          if (toVal && v.visit_to > toVal) return false;
          if (dVal !== "ALL" && String(v.directorateId) !== dVal) return false;
          if (cVal !== "ALL" && v.country !== cVal) return false;
          return true;
        })
        .sort(function (a, b) { return b.visit_from.localeCompare(a.visit_from); });

      lastFiltered = filtered;

      var upcomingCount = filtered.filter(function (v) { return Store.getVisitStatus(v) === "Upcoming"; }).length;
      var ongoingCount = filtered.filter(function (v) { return Store.getVisitStatus(v) === "Ongoing"; }).length;
      var completedCount = filtered.filter(function (v) { return Store.getVisitStatus(v) === "Completed"; }).length;
      var uniqueCountries = Object.keys(filtered.reduce(function (acc, v) { acc[v.country] = true; return acc; }, {})).length;

      document.getElementById("repTotalVisits").textContent = filtered.length;
      document.getElementById("repCountriesCount").textContent = uniqueCountries;
      document.getElementById("repUpcomingCount").textContent = upcomingCount + ongoingCount;
      document.getElementById("repCompletedCount").textContent = completedCount;

      Charts.renderVerticalBarChart(document.getElementById("repMonthlyChart"), buildMonthly(filtered));
      Charts.renderVerticalBarChart(document.getElementById("repAnnualChart"), buildAnnual(filtered), { color: "#1d4ed8" });
      Charts.renderHorizontalBars(
        document.getElementById("repCountryChart"),
        groupCount(filtered, function (v) { return v.country; }),
        { color: "#059669" }
      );
      if (user.role === "ADMIN") {
        Charts.renderHorizontalBars(
          document.getElementById("repDirChart"),
          groupCount(filtered, function (v) { return v.sending_office; })
        );
      }
      Charts.renderTaDaSummary(document.getElementById("repTaDaChart"), filtered);

      // Employee visit frequency
      var freqItems = groupCount(filtered, function (v) {
        var emp = Store.findEmployeeById(v.employeeId, db);
        return emp ? emp.employee_id + " — " + emp.full_name : "Unknown";
      }).slice(0, 8);
      Charts.renderHorizontalBars(document.getElementById("repEmployeeFreqChart"), freqItems, { color: "#2563eb" });

      // Upcoming visit analysis
      var upcomingBody = document.getElementById("repUpcomingContainer");
      var upcomingList = filtered.filter(function (v) { return Store.getVisitStatus(v) !== "Completed"; });
      if (upcomingList.length === 0) {
        upcomingBody.innerHTML = '<div class="empty-state"><strong>No upcoming or ongoing visits</strong>No scheduled departures match the selected filters.</div>';
      } else {
        upcomingBody.innerHTML =
          '<div class="table-box"><table><thead><tr><th>Employee</th><th>Sending Office</th><th>Country</th><th>From - To</th><th>Status</th></tr></thead><tbody>' +
          upcomingList
            .map(function (v) {
              var emp = Store.findEmployeeById(v.employeeId, db);
              var st = Store.getVisitStatus(v);
              var cls = st === "Upcoming" ? "badge-upcoming" : "badge-ongoing";
              return (
                "<tr>" +
                "<td><strong>" + Store.escapeHtml(emp ? emp.employee_id + " — " + emp.full_name : "-") + "</strong></td>" +
                "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
                "<td>" + Store.escapeHtml(v.country) + "</td>" +
                "<td>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
                '<td><span class="badge ' + cls + '">' + st + "</span></td>" +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }

      // Report preview table
      if (filtered.length === 0) {
        reportBody.innerHTML =
          '<tr><td colspan="10"><div class="empty-state"><strong>No records match the report filters</strong>Adjust date range, Directorate, or country filters.</div></td></tr>';
        return;
      }

      reportBody.innerHTML = filtered
        .map(function (v) {
          var emp = Store.findEmployeeById(v.employeeId, db);
          var st = Store.getVisitStatus(v);
          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(emp ? emp.employee_id : "-") + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp ? emp.pan_number : "-") + "</td>" +
            "<td>" + Store.escapeHtml(emp ? emp.full_name : "-") + "</td>" +
            "<td>" + Store.escapeHtml(emp ? emp.designation : "-") + "</td>" +
            "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
            "<td>" + Store.escapeHtml(v.country) + "</td>" +
            "<td>" + (v.ta_provided ? "Yes" : "No") + "</td>" +
            "<td>" + (v.da_provided ? "Yes" : "No") + "</td>" +
            "<td style='white-space:nowrap;'>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
            "<td>" + Store.escapeHtml(st) + "</td>" +
            "</tr>"
          );
        })
        .join("");
    }

    function buildExportData() {
      var headers = [
        "EID",
        "PAN No",
        "Employee Name",
        "Designation",
        "Working Office",
        "Sending Office",
        "Country",
        "TA Provided",
        "DA Provided",
        "Visit From",
        "Visit To",
        "Status",
        "Remarks"
      ];
      var rows = lastFiltered.map(function (v) {
        var emp = Store.findEmployeeById(v.employeeId, lastDb);
        return [
          emp ? emp.employee_id : "",
          emp ? emp.pan_number : "",
          emp ? emp.full_name : "",
          emp ? emp.designation : "",
          emp ? emp.working_office : "",
          v.sending_office,
          v.country,
          v.ta_provided ? "Yes" : "No",
          v.da_provided ? "Yes" : "No",
          v.visit_from,
          v.visit_to,
          Store.getVisitStatus(v),
          v.remarks
        ];
      });
      return { headers: headers, rows: rows };
    }

    var csvBtn = document.getElementById("btnExportCsv");
    var excelBtn = document.getElementById("btnExportExcel");
    var printBtn = document.getElementById("btnPrintReport");
    var clearBtn = document.getElementById("btnClearRepFilters");

    if (csvBtn) {
      csvBtn.addEventListener("click", function () {
        if (lastFiltered.length === 0) {
          window.NEAUI.showToast("No records to export.", "error");
          return;
        }
        var exp = buildExportData();
        Store.exportToCsv("nea-foreign-visits-" + Store.todayIso() + ".csv", exp.headers, exp.rows);
        window.NEAUI.showToast("CSV report downloaded.", "success");
      });
    }

    if (excelBtn) {
      excelBtn.addEventListener("click", function () {
        if (lastFiltered.length === 0) {
          window.NEAUI.showToast("No records to export.", "error");
          return;
        }
        var exp = buildExportData();
        Store.exportToExcel(
          "nea-foreign-visits-" + Store.todayIso() + ".xls",
          "NEA Foreign Visit Report (" + Store.todayIso() + ")",
          exp.headers,
          exp.rows
        );
        window.NEAUI.showToast("Excel report downloaded.", "success");
      });
    }

    if (printBtn) {
      printBtn.addEventListener("click", function () {
        window.print();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (fromInput) fromInput.value = "";
        if (toInput) toInput.value = "";
        if (dirSelect) dirSelect.value = "ALL";
        if (countrySelect) countrySelect.value = "ALL";
        applyFiltersAndRender();
      });
    }

    var initDb = Store.loadData();
    populateFilters(initDb, Store.getScopedVisits(user, initDb));
    [fromInput, toInput, dirSelect, countrySelect].forEach(function (el) {
      if (el) el.addEventListener("change", applyFiltersAndRender);
    });
    applyFiltersAndRender();
  });
})(window);
