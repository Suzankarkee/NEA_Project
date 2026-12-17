// Insights and Reporting module (insights.html) with date/directorate/country filters
// and CSV / Excel / Print-PDF export.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Charts = window.NEACharts;
  var Api = window.NEAApi;

  function showLoadError(error) {
    console.error("Unable to load report data:", error);
    if (window.NEAUI && window.NEAUI.showToast) {
      window.NEAUI.showToast(
        error.message || "Unable to load report data. Please try again.",
        "error"
      );
    }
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

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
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

    var employees = [];
    var foreignVisits = [];
    var directorates = [];

    function currentDb() {
      return {
        employees: employees,
        foreignVisits: foreignVisits,
        directorates: directorates
      };
    }

    async function loadData() {
      var requests = [
        Api.get("/employees/"),
        Api.get("/foreign-visits/")
      ];

      if (user.role === "ADMIN") {
        requests.push(Api.get("/dashboard/directorates/"));
      }

      var results = await Promise.all(requests);
      employees = results[0].map(Api.mapEmployee);
      foreignVisits = results[1].map(Api.mapVisit);

      if (user.role === "ADMIN") {
        directorates = results[2].map(Api.mapDirectorate);
      } else {
        directorates = [
          {
            id: user.directorateId,
            name: user.directorateName,
            code: "",
            isActive: true
          }
        ];
      }
    }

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
      var db = currentDb();
      var scoped = foreignVisits.slice();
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
        .sort(function (a, b) { return String(b.visit_from).localeCompare(String(a.visit_from)); });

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

    var pdfBtn = document.getElementById("btnExportPdf");
    var csvBtn = document.getElementById("btnExportCsv");
    var excelBtn = document.getElementById("btnExportExcel");
    var printBtn = document.getElementById("btnPrintReport");
    var clearBtn = document.getElementById("btnClearRepFilters");

    if (pdfBtn) {
      pdfBtn.addEventListener("click", async function () {
        if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
          window.NEAUI.showToast("PDF libraries failed to load.", "error");
          return;
        }

        var reportContent = document.querySelector(".main .content");
        if (!reportContent) return;

        var originalLabel = pdfBtn.textContent;
        pdfBtn.disabled = true;
        pdfBtn.textContent = "Generating PDF...";

        var heading = document.createElement("div");
        heading.className = "pdf-report-heading";
        heading.innerHTML =
          "<h2>NEA Foreign Visit Report</h2>" +
          "<p>Generated: " + Store.escapeHtml(new Date().toLocaleString()) +
          " &middot; Records: " + lastFiltered.length + "</p>";
        reportContent.insertBefore(heading, reportContent.firstChild);
        document.body.classList.add("pdf-exporting");

        try {
          await new Promise(function (resolve) {
            window.requestAnimationFrame(function () {
              window.requestAnimationFrame(resolve);
            });
          });

          var scale = reportContent.scrollHeight > 5000 ? 1.5 : 2;
          var canvas = await window.html2canvas(reportContent, {
            scale: scale,
            backgroundColor: "#ffffff",
            useCORS: true,
            logging: false,
            windowWidth: document.documentElement.scrollWidth
          });

          var jsPDF = window.jspdf.jsPDF;
          var pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
          var pageWidth = pdf.internal.pageSize.getWidth();
          var pageHeight = pdf.internal.pageSize.getHeight();
          var margin = 8;
          var bottomMargin = 14;
          var usableWidth = pageWidth - margin * 2;
          var usableHeight = pageHeight - margin - bottomMargin;
          var pxPerMm = canvas.width / usableWidth;
          var pageHeightPx = Math.floor(usableHeight * pxPerMm);
          var totalPages = Math.ceil(canvas.height / pageHeightPx);

          for (var page = 0; page < totalPages; page++) {
            if (page > 0) pdf.addPage();
            var sourceY = page * pageHeightPx;
            var sliceHeight = Math.min(pageHeightPx, canvas.height - sourceY);
            var pageCanvas = document.createElement("canvas");
            pageCanvas.width = canvas.width;
            pageCanvas.height = sliceHeight;
            var ctx = pageCanvas.getContext("2d");
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
            ctx.drawImage(
              canvas,
              0, sourceY, canvas.width, sliceHeight,
              0, 0, canvas.width, sliceHeight
            );
            pdf.addImage(
              pageCanvas.toDataURL("image/jpeg", 0.95),
              "JPEG",
              margin,
              margin,
              usableWidth,
              sliceHeight / pxPerMm
            );
            pdf.setFontSize(8);
            pdf.setTextColor(120, 120, 120);
            pdf.text(
              "Page " + (page + 1) + " of " + totalPages,
              pageWidth / 2,
              pageHeight - 6,
              { align: "center" }
            );
          }

          pdf.save("nea-foreign-visit-report-" + Store.todayIso() + ".pdf");
          window.NEAUI.showToast("PDF report downloaded.", "success");
        } catch (error) {
          console.error("Unable to generate PDF:", error);
          window.NEAUI.showToast(
            error.message || "Unable to generate PDF report.",
            "error"
          );
        } finally {
          document.body.classList.remove("pdf-exporting");
          if (heading.parentNode) heading.parentNode.removeChild(heading);
          pdfBtn.disabled = false;
          pdfBtn.textContent = originalLabel;
        }
      });
    }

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

    try {
      await loadData();
    } catch (error) {
      showLoadError(error);
      if (reportBody) {
        reportBody.innerHTML =
          '<tr><td colspan="10"><div class="empty-state"><strong>Unable to load report data</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateFilters(currentDb(), foreignVisits);
    [fromInput, toInput, dirSelect, countrySelect].forEach(function (el) {
      if (el) el.addEventListener("change", applyFiltersAndRender);
    });
    applyFiltersAndRender();
  });
})(window);
