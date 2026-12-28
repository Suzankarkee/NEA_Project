// Employee-wise Business Intelligence module (employee-bi.html).
// Uses backend search, pagination, and real DB aggregation endpoint
// GET /api/employees/<id>/analytics/.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;
  var Charts = window.NEACharts;

  function statusBadge(status) {
    if (status === "Upcoming") return '<span class="badge badge-upcoming">Upcoming</span>';
    if (status === "Ongoing") return '<span class="badge badge-ongoing">Ongoing</span>';
    return '<span class="badge badge-completed">Completed</span>';
  }

  function categoryBadge(cat, label) {
    var cls = "badge-unclassified";
    if (cat === "CAT_1") cls = "badge-cat1";
    else if (cat === "CAT_2") cls = "badge-cat2";
    else if (cat === "CAT_3") cls = "badge-cat3";
    else if (cat === "CAT_4") cls = "badge-cat4";
    else if (cat === "CAT_5") cls = "badge-cat5";
    else if (cat === "CAT_6") cls = "badge-cat6";
    return '<span class="badge ' + cls + '">' + Store.escapeHtml(label || cat || "Unclassified") + "</span>";
  }

  function categoryShortLabel(cat) {
    var num = String(cat || "").toUpperCase().replace(/^CAT_/, "");
    if (["1", "2", "3", "4", "5", "6"].indexOf(num) !== -1) {
      return "Cat " + num;
    }
    return "Legacy";
  }

  function setKpiDelta(elementId, pct, prevLabel, prevValue) {
    var el = document.getElementById(elementId);
    if (!el) return;
    if (pct === null || pct === undefined || isNaN(Number(pct))) {
      el.textContent = "";
      el.className = "kpi-delta";
      el.style.display = "none";
      return;
    }
    el.style.display = "";
    var value = Number(pct);
    var arrow = value > 0 ? "▲" : value < 0 ? "▼" : "■";
    var cls = value > 0 ? "up" : value < 0 ? "down" : "flat";
    el.className = "kpi-delta " + cls;
    el.textContent =
      arrow + " " + Math.abs(value).toFixed(1) + "% vs " + prevLabel +
      (prevValue !== undefined && prevValue !== null ? " (" + prevValue + ")" : "");
  }

  function mapDistribution(rows, labelFn, valueFn) {
    return (rows || []).map(function (row) {
      return { label: labelFn(row), value: Number(valueFn(row) || 0) };
    });
  }

  function renderShareCell(count, pct, color) {
    var safePct = Math.max(0, Math.min(100, Number(pct) || 0));
    return (
      '<td class="bi-share-cell">' +
      '<div class="bi-share-value"><span><strong>' + Store.escapeHtml(String(count)) + "</strong></span><span>" + safePct.toFixed(1) + "%</span></div>" +
      '<div class="share-bar"><span style="width:' + safePct + "%;background:" + (color || "#1d4ed8") + ';"></span></div>' +
      "</td>"
    );
  }

  function renderCountryTable(rows, totalVisits) {
    var container = document.getElementById("biCountryChart");
    if (!container) return;
    rows = rows || [];
    if (!rows.length) {
      container.innerHTML = '<div class="empty-state"><strong>No destination records</strong>No visits match the current filters.</div>';
      return;
    }
    var top = rows.slice(0, 10);
    var html =
      '<div class="table-box"><table class="bi-table"><thead><tr>' +
      "<th>#</th><th>Destination</th><th>Visits</th><th>Days</th><th>Avg trip</th><th>Share</th>" +
      "</tr></thead><tbody>";
    top.forEach(function (r, idx) {
      var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
      var avg = r.avg_duration_days !== undefined ? r.avg_duration_days : (r.visit_count ? Math.round((Number(r.total_days || 0) / r.visit_count) * 10) / 10 : 0);
      html +=
        "<tr><td>" + (idx + 1) + "</td>" +
        "<td><strong>" + Store.escapeHtml(r.country || "Not specified") + "</strong></td>" +
        "<td>" + (r.visit_count || 0) + "</td>" +
        "<td>" + (r.total_days || 0) + " d</td>" +
        "<td>" + avg + " d</td>" +
        renderShareCell(r.visit_count, pct, "#059669") +
        "</tr>";
    });
    html += "</tbody></table></div>";
    container.innerHTML = html;
  }

  function renderAgencyTable(rows) {
    var container = document.getElementById("biAgencyStatsContainer");
    if (!container) return;
    rows = rows || [];
    if (!rows.length) {
      container.innerHTML = '<div class="empty-state"><strong>No agency records</strong>No sponsored visits match the current filters.</div>';
      return;
    }
    var top = rows.slice(0, 8);
    var html =
      '<div class="table-box"><table class="bi-table"><thead><tr>' +
      "<th>Agency / Sponsor</th><th>Visits</th><th>Days</th><th>Avg trip</th><th>Share</th>" +
      "</tr></thead><tbody>";
    top.forEach(function (r, idx) {
      var pct = r.share_pct !== undefined ? Number(r.share_pct) : 0;
      html +=
        "<tr><td><strong>" + Store.escapeHtml(r.agency_name || "Not specified") + "</strong></td>" +
        "<td>" + (r.visit_count || 0) + "</td>" +
        "<td>" + (r.total_days || 0) + " d</td>" +
        "<td>" + (r.avg_duration_days !== undefined ? r.avg_duration_days : 0) + " d</td>" +
        renderShareCell(r.visit_count, pct, "#d97706") +
        "</tr>";
    });
    html += "</tbody></table></div>";
    container.innerHTML = html;
  }

  function renderFyScorecard(rows, totalVisits) {
    var container = document.getElementById("biFiscalYearChart");
    if (!container) return;
    rows = rows || [];
    if (!rows.length) {
      container.innerHTML = '<div class="empty-state"><strong>No fiscal-year records</strong>No visits match the current filters.</div>';
      return;
    }
    var ordered = rows.slice().reverse();
    var html =
      '<div class="table-box"><table class="bi-table"><thead><tr>' +
      "<th>Nepali FY</th><th>Visits</th><th>Growth</th><th>Days</th><th>Countries</th><th>Avg trip</th>" +
      "</tr></thead><tbody>";
    ordered.forEach(function (r) {
      var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
      var growthHtml = '<span class="bi-muted">—</span>';
      if (r.growth_pct !== null && r.growth_pct !== undefined && !isNaN(Number(r.growth_pct))) {
        var g = Number(r.growth_pct);
        var cls = g > 0 ? "bi-positive" : g < 0 ? "bi-negative" : "bi-muted";
        growthHtml = '<span class="' + cls + '">' + (g > 0 ? "+" : "") + g.toFixed(1) + "%</span>";
      }
      html +=
        "<tr><td><strong>FY " + Store.escapeHtml(r.fiscal_year || "Unknown") + "</strong></td>" +
        renderShareCell(r.visit_count, pct, "#059669") +
        "<td>" + growthHtml + "</td>" +
        "<td>" + (r.total_days || 0) + " d</td>" +
        "<td>" + (r.unique_countries || 0) + "</td>" +
        "<td>" + (r.avg_duration_days !== undefined ? r.avg_duration_days : 0) + " d</td></tr>";
    });
    html += "</tbody></table></div>";
    container.innerHTML = html;
  }

  function renderSendingOfficesTable(rows) {
    var container = document.getElementById("biSendingOfficesContainer");
    if (!container) return;
    rows = rows || [];
    if (!rows.length) {
      container.innerHTML = '<div class="empty-state"><strong>No sending office history</strong>This employee has no foreign visit records yet.</div>';
      return;
    }
    var html =
      '<div class="table-box"><table><thead><tr><th>Sending Office</th><th>Visits</th><th>Total Days</th></tr></thead><tbody>' +
      rows
        .map(function (row) {
          return (
            "<tr><td><strong>" + Store.escapeHtml(row.sending_office) + "</strong></td>" +
            "<td>" + row.visit_count + "</td>" +
            "<td>" + row.total_days + " d</td></tr>"
          );
        })
        .join("") +
      "</tbody></table></div>";
    container.innerHTML = html;
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("empBiRolePill");

    var searchInput = document.getElementById("empBiSearch");
    var fySelect = document.getElementById("empBiFiscalYear");
    var countryInput = document.getElementById("empBiCountryFilter");
    var countryHidden = document.getElementById("empBiCountryFilterValue");
    var countryComboEl = document.getElementById("empBiCountryFilterCombo");
    var searchBtn = document.getElementById("btnEmpBiSearch");
    var clearBtn = document.getElementById("btnEmpBiClear");
    var resultsBox = document.getElementById("empBiSearchResults");
    var resultsMeta = document.getElementById("empBiSearchMeta");
    var paginationBox = document.getElementById("empBiSearchPagination");
    var placeholder = document.getElementById("empBiPlaceholder");
    var analyticsSection = document.getElementById("empBiAnalyticsSection");

    var selectedId = null;
    var currentPage = 1;
    var pageSize = 10;
    var debounceTimer = null;

    var countryCombo = window.NEAUI && window.NEAUI.initSearchableFilterCombo
      ? window.NEAUI.initSearchableFilterCombo({
          input: countryInput,
          hidden: countryHidden,
          list: countryComboEl,
          allLabel: "All Countries",
          onChange: function () {
            currentPage = 1;
            runSearch();
            if (selectedId) {
              loadEmployeeAnalytics(selectedId);
            }
          }
        })
      : null;

    function renderPagination(meta) {
      if (!meta || meta.total_pages <= 1) {
        paginationBox.hidden = true;
        paginationBox.innerHTML = "";
        return;
      }
      paginationBox.hidden = false;
      paginationBox.innerHTML =
        "<span>Page " + meta.page + " of " + meta.total_pages + " (" + meta.count + " matching employees)</span>" +
        '<div class="pagination-controls">' +
        '<button type="button" class="btn btn-light btn-sm" id="biPrevPage"' + (meta.page <= 1 ? " disabled" : "") + ">Previous</button>" +
        '<button type="button" class="btn btn-light btn-sm" id="biNextPage"' + (meta.page >= meta.total_pages ? " disabled" : "") + ">Next</button>" +
        "</div>";

      var prev = document.getElementById("biPrevPage");
      var next = document.getElementById("biNextPage");
      if (prev) {
        prev.addEventListener("click", function () {
          if (currentPage > 1) {
            currentPage--;
            runSearch();
          }
        });
      }
      if (next) {
        next.addEventListener("click", function () {
          if (currentPage < meta.total_pages) {
            currentPage++;
            runSearch();
          }
        });
      }
    }

    async function runSearch() {
      var q = searchInput.value.trim();
      var countryVal = countryHidden ? countryHidden.value : "ALL";
      var fyVal = fySelect ? fySelect.value : "ALL";
      try {
        var searchParams = {
          search: q,
          page: currentPage,
          page_size: pageSize
        };
        if (countryVal && countryVal !== "ALL") {
          searchParams.country = countryVal;
        }
        if (fyVal && fyVal !== "ALL") {
          searchParams.fiscal_year = fyVal;
        }
        var payload = await Api.get(
          "/employees/" + Api.buildQuery(searchParams)
        );
        var parsed = Api.extractResults(payload);
        var items = parsed.items;
        var meta = parsed.meta;

        if (resultsMeta) {
          var total = meta ? meta.count : items.length;
          resultsMeta.textContent = q
            ? "Showing " + items.length + " of " + total + " match(es) for \"" + q + "\""
            : "Showing " + items.length + " of " + total + " employee(s). Click any employee to load BI analytics.";
        }

        resultsBox.hidden = false;
        if (items.length === 0) {
          resultsBox.innerHTML =
            '<div class="empty-state" style="padding:18px;"><strong>No matching employees</strong>Try searching with another name or Employee ID.</div>';
          paginationBox.hidden = true;
          return;
        }

        resultsBox.innerHTML = items
          .map(function (emp) {
            var activeCls = Number(emp.id) === Number(selectedId) ? " selected" : "";
            return (
              '<div class="bi-search-item' + activeCls + '" data-select-emp="' + emp.id + '">' +
              "<div>" +
              "<strong>" + Store.escapeHtml(emp.employee_id) + " — " + Store.escapeHtml(emp.full_name) + "</strong>" +
              '<div class="bi-search-meta">' +
              Store.escapeHtml(emp.designation) +
              (emp.department ? " • " + Store.escapeHtml(emp.department) : "") +
              " • " + Store.escapeHtml(emp.working_office) +
              (emp.directorate_name ? " (" + Store.escapeHtml(emp.directorate_name) + ")" : "") +
              "</div></div>" +
              '<span class="pill">' + (emp.visit_count || 0) + " visit(s)</span>" +
              "</div>"
            );
          })
          .join("");

        renderPagination(meta);
      } catch (error) {
        if (window.NEAUI) window.NEAUI.showToast(error.message || "Unable to search employees.", "error");
      }
    }

    async function loadFiscalYearOptions() {
      try {
        var opts = await Api.get("/foreign-visits/options/");
        var currentFy = opts && opts.current_fiscal_year ? opts.current_fiscal_year : "";
        if (pill && currentFy) {
          pill.textContent =
            (user.role === "ADMIN" ? "All Directorates • Admin BI" : user.directorateName + " BI") +
            " • FY " + currentFy;
        }
        if (fySelect) {
          var years = (opts && opts.fiscal_years ? opts.fiscal_years : []).slice();
          if (currentFy && years.indexOf(currentFy) === -1) {
            years.unshift(currentFy);
          }
          years = years.filter(function (y, i, a) { return y && a.indexOf(y) === i; }).sort();
          fySelect.innerHTML = '<option value="ALL">All Nepali Fiscal Years</option>';
          years.forEach(function (fy) {
            var opt = document.createElement("option");
            opt.value = fy;
            opt.textContent = "FY " + fy + (fy === currentFy ? " (Current)" : "");
            fySelect.appendChild(opt);
          });
        }
        if (countryCombo) {
          var visited = (opts && opts.visited_countries ? opts.visited_countries : []).slice();
          var sourceCountries = visited.length > 0 ? visited : (opts && opts.countries ? opts.countries : []).slice();
          var seen = {};
          var countryItems = [];
          sourceCountries.forEach(function (c) {
            var clean = String(c || "").trim();
            if (!clean) return;
            var key = clean.toLowerCase();
            if (seen[key]) return;
            seen[key] = true;
            countryItems.push({ value: clean, label: clean });
          });
          countryItems.sort(function (a, b) {
            return a.label.localeCompare(b.label);
          });
          countryCombo.setItems(countryItems);
        }
      } catch (err) {
        console.warn("Unable to load fiscal year options:", err);
      }
    }

    async function loadEmployeeAnalytics(empId) {
      selectedId = Number(empId);
      resultsBox.querySelectorAll(".bi-search-item").forEach(function (el) {
        el.classList.toggle("selected", Number(el.getAttribute("data-select-emp")) === selectedId);
      });

      try {
        var queryParams = {};
        if (fySelect && fySelect.value && fySelect.value !== "ALL") {
          queryParams.fiscal_year = fySelect.value;
        }
        if (countryHidden && countryHidden.value && countryHidden.value !== "ALL") {
          queryParams.country = countryHidden.value;
        }
        var data = await Api.get("/employees/" + empId + "/analytics/" + Api.buildQuery(queryParams));
        renderAnalytics(data);
        var url = new URL(window.location.href);
        url.searchParams.set("id", String(empId));
        window.history.replaceState({}, "", url.toString());
      } catch (error) {
        if (window.NEAUI) window.NEAUI.showToast(error.message || "Unable to load employee analytics.", "error");
      }
    }

    function renderAnalytics(data) {
      var emp = data.employee;
      var summary = data.summary || {};

      placeholder.hidden = true;
      analyticsSection.hidden = false;

      document.getElementById("empBiProfileBanner").innerHTML =
        "<div>" +
        "<h2>" + Store.escapeHtml(emp.full_name) + "</h2>" +
        '<span class="pill">' + Store.escapeHtml(emp.employee_id) + "</span> " +
        '<span class="badge ' + (emp.is_active === false ? "badge-inactive" : "badge-active") + '">' +
        (emp.is_active === false ? "Inactive" : "Active") +
        "</span>" +
        "</div>" +
        '<div class="profile-meta-grid">' +
        '<div class="profile-meta-item"><span>Designation</span>' + Store.escapeHtml(emp.designation || "-") + "</div>" +
        '<div class="profile-meta-item"><span>Department</span>' + Store.escapeHtml(emp.department || "Not specified") + "</div>" +
        '<div class="profile-meta-item"><span>Working Office</span>' + Store.escapeHtml(emp.working_office || "-") + "</div>" +
        '<div class="profile-meta-item"><span>Directorate</span>' + Store.escapeHtml(emp.directorate_name || "-") + "</div>" +
        '<div class="profile-meta-item"><span>PAN Number</span>' + Store.escapeHtml(emp.pan_number || "-") + "</div>" +
        '<div class="profile-meta-item"><span>Contact</span>' + Store.escapeHtml([emp.email, emp.phone].filter(Boolean).join(" • ") || "-") + "</div>" +
        "</div>";

      var totalVisits = Number(summary.total_visits || 0);
      var totalDays = Number(summary.total_days_abroad || 0);
      var uniqueCountries = Number(summary.unique_countries_visited || 0);
      var avgDuration = Number(summary.avg_duration_days || 0);
      var medianDuration = Number(summary.median_duration_days || 0);
      var maxDuration = Number(summary.max_duration_days || 0);
      var upcomingCount = Number(summary.upcoming_visits || 0);
      var ongoingCount = Number(summary.ongoing_visits || 0);
      var completedCount = Number(summary.completed_visits || 0);

      document.getElementById("biTotalVisits").textContent = totalVisits;
      document.getElementById("biTotalDays").textContent = totalDays;
      document.getElementById("biUniqueCountries").textContent = uniqueCountries;
      document.getElementById("biAvgDuration").textContent = avgDuration.toFixed(1) + " d";
      document.getElementById("biMedianDuration").textContent = medianDuration;
      document.getElementById("biMaxDuration").textContent = maxDuration;
      document.getElementById("biUpcomingCount").textContent = upcomingCount + ongoingCount;
      document.getElementById("biCompletedCount").textContent = completedCount;

      var comp = data.comparison || null;
      var prevLabel = comp && comp.previous_fiscal_year ? "FY " + comp.previous_fiscal_year : "previous FY";
      var deltas = (comp && comp.deltas) || {};
      var previous = (comp && comp.previous) || {};
      setKpiDelta("biTotalVisitsDelta", deltas.total_visits_pct, prevLabel, previous.total_visits);
      setKpiDelta("biTotalDaysDelta", deltas.total_days_pct, prevLabel, previous.total_days);
      setKpiDelta("biUniqueCountriesDelta", deltas.unique_countries_pct, prevLabel, previous.unique_countries);

      if (summary.most_visited_country) {
        document.getElementById("biTopCountry").textContent = summary.most_visited_country.country;
        document.getElementById("biTopCountrySub").textContent =
          summary.most_visited_country.visit_count + " visit(s) • " + summary.most_visited_country.total_days + " day(s)";
      } else {
        document.getElementById("biTopCountry").textContent = "-";
        document.getElementById("biTopCountrySub").textContent = "No visits recorded";
      }

      // Fiscal-year-wise chart (vertical bar)
      var fyItems = mapDistribution(
        data.fiscal_year_stats || [],
        function (r) { return r.fiscal_year || "Unknown"; },
        function (r) { return r.visit_count; }
      );
      Charts.renderVerticalBarChart(
        document.getElementById("biFiscalYearChart"),
        fyItems,
        { color: "#0f3d73" }
      );

      // Fiscal-year scorecard table (reuses same container as chart when empty, else separate)
      // Render fiscal-year scorecard inside the same card area below chart if needed - here we render table separately
      // (kept simple: chart only; table data available in data.fiscal_year_stats)

      // Monthly trends (line chart)
      var monthlyItems = mapDistribution(
        data.monthly_trends || [],
        function (r) { return r.label || r.month || "Unknown"; },
        function (r) { return r.visit_count; }
      );
      Charts.renderLineChart(
        document.getElementById("biMonthlyChart"),
        monthlyItems,
        { color: "#0f3d73", pointColor: "#1d4ed8", showPointLabels: true }
      );

      // Nepali fiscal-month seasonality (line chart)
      var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };
      var fiscalMonthItems = (data.fiscal_month_trends || []).map(function (r) {
        return { label: bsMonthShort[r.bs_month] || r.label, value: r.visit_count };
      });
      Charts.renderLineChart(
        document.getElementById("biFiscalMonthChart"),
        fiscalMonthItems,
        { color: "#0d9488", pointColor: "#0f766e", showPointLabels: true }
      );

      // Duration distribution (histogram)
      var durationItems = (data.duration_buckets || []).map(function (r) {
        return { label: r.label, value: r.count };
      });
      Charts.renderHistogram(
        document.getElementById("biDurationChart"),
        durationItems,
        { color: "#d97706" }
      );

      // Country-wise table
      renderCountryTable(data.country_stats || [], totalVisits);

      // Working office-wise visits (horizontal bars)
      var workingOfficeItems = mapDistribution(
        data.working_office_distribution || [],
        function (r) { return r.working_office || "Not specified"; },
        function (r) { return r.visit_count; }
      );
      Charts.renderHorizontalBars(
        document.getElementById("biWorkingOfficeChart"),
        workingOfficeItems,
        { color: "#0d9488" }
      );

      // TA/DA distribution
      Charts.renderTaDaCategories(
        document.getElementById("biTaDaCategoryChart"),
        data.ta_da_distribution || []
      );

      // TA provider breakdown
      Charts.renderHorizontalBars(
        document.getElementById("biTaProviderBreakdown"),
        (data.ta_provider_distribution || []).map(function (r) {
          return { label: r.label, value: r.count };
        }),
        { color: "#0f3d73" }
      );

      // DA provider breakdown
      Charts.renderHorizontalBars(
        document.getElementById("biDaProviderBreakdown"),
        (data.da_provider_distribution || []).map(function (r) {
          return { label: r.label, value: r.count };
        }),
        { color: "#2563eb" }
      );

      // Previous sending offices table
      renderSendingOfficesTable(data.sending_offices || []);

      // Agency-wise visit history table
      renderAgencyTable(data.agency_stats || []);

      // Visit status breakdown (vertical bar)
      var statusItems = [
        { label: "Completed", value: completedCount },
        { label: "Ongoing", value: ongoingCount },
        { label: "Upcoming", value: upcomingCount }
      ].filter(function (item) { return item.value > 0; });
      Charts.renderVerticalBarChart(
        document.getElementById("biStatusChart"),
        statusItems,
        { color: "#475569" }
      );

      // Complete visit history table
      var history = data.visit_history || [];
      document.getElementById("biHistoryCount").textContent = history.length + " visit(s)";
      var tbody = document.getElementById("biHistoryTableBody");
      if (history.length === 0) {
        tbody.innerHTML =
          '<tr><td colspan="11"><div class="empty-state"><strong>No foreign visits recorded</strong>Visits registered for this employee will appear here automatically.</div></td></tr>';
      } else {
        tbody.innerHTML = history
          .map(function (v) {
            var durText = v.duration_days !== null && v.duration_days !== undefined ? v.duration_days + " d" : "-";
            var fyText = v.fiscal_year || "-";
            return (
              "<tr>" +
              "<td><strong>" + Store.escapeHtml(fyText) + "</strong></td>" +
              "<td>" + Store.escapeHtml(v.country) + "</td>" +
              "<td>" + Store.escapeHtml(v.agency_name || "-") + "</td>" +
              "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
              "<td>" + Store.escapeHtml(v.working_office || "-") + "</td>" +
              "<td style='white-space:nowrap;'>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
              "<td style='white-space:nowrap;'>" + Store.escapeHtml(durText) + "</td>" +
              "<td>" + Store.escapeHtml(v.ta_provider_label || "-") + "</td>" +
              "<td>" + Store.escapeHtml(v.da_provider_label || "-") + "<br />" + categoryBadge(v.ta_da_category, categoryShortLabel(v.ta_da_category)) + "</td>" +
              "<td>" + Store.escapeHtml(v.display_purpose || v.remarks || "-") + "</td>" +
              "<td>" + statusBadge(v.status) + "</td>" +
              "</tr>"
            );
          })
          .join("");
      }
    }

    resultsBox.addEventListener("click", function (e) {
      var item = e.target.closest("[data-select-emp]");
      if (!item) return;
      loadEmployeeAnalytics(item.getAttribute("data-select-emp"));
    });

    searchBtn.addEventListener("click", function () {
      currentPage = 1;
      runSearch();
    });

    clearBtn.addEventListener("click", function () {
      searchInput.value = "";
      if (fySelect) fySelect.value = "ALL";
      if (countryCombo) countryCombo.clear();
      currentPage = 1;
      runSearch();
      if (selectedId) loadEmployeeAnalytics(selectedId);
    });

    if (fySelect) {
      fySelect.addEventListener("change", function () {
        currentPage = 1;
        runSearch();
        if (selectedId) {
          loadEmployeeAnalytics(selectedId);
        }
      });
    }

    searchInput.addEventListener("input", function () {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function () {
        currentPage = 1;
        runSearch();
      }, 250);
    });

    searchInput.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        currentPage = 1;
        runSearch();
      }
    });

    // Initial load: show employee list and open ?id= if linked from Employees page
    await Promise.all([loadFiscalYearOptions(), runSearch()]);
    var params = new URLSearchParams(window.location.search);
    var initialId = params.get("id");
    if (initialId) {
      await loadEmployeeAnalytics(initialId);
    }
  });
})(window);
