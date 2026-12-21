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
    return '<span class="badge ' + cls + '">' + Store.escapeHtml(label || cat || "Unclassified") + "</span>";
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("empBiRolePill");
    if (pill) {
      pill.textContent =
        user.role === "ADMIN" ? "All Directorates • Admin BI" : user.directorateName + " BI";
    }

    var searchInput = document.getElementById("empBiSearch");
    var fySelect = document.getElementById("empBiFiscalYear");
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
      try {
        var payload = await Api.get(
          "/employees/" +
            Api.buildQuery({
              search: q,
              page: currentPage,
              page_size: pageSize
            })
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
          years = years.filter(function (y, i, a) { return y && a.indexOf(y) === i; }).sort().reverse();
          fySelect.innerHTML = '<option value="ALL">All Nepali Fiscal Years</option>';
          years.forEach(function (fy) {
            var opt = document.createElement("option");
            opt.value = fy;
            opt.textContent = "FY " + fy + (fy === currentFy ? " (Current)" : "");
            fySelect.appendChild(opt);
          });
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
      var summary = data.summary;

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

      document.getElementById("biTotalVisits").textContent = summary.total_visits;
      document.getElementById("biTotalDays").textContent = summary.total_days_abroad;
      document.getElementById("biUniqueCountries").textContent = summary.unique_countries_visited;

      if (summary.most_visited_country) {
        document.getElementById("biTopCountry").textContent = summary.most_visited_country.country;
        document.getElementById("biTopCountrySub").textContent =
          summary.most_visited_country.visit_count + " visit(s) • " + summary.most_visited_country.total_days + " day(s)";
      } else {
        document.getElementById("biTopCountry").textContent = "-";
        document.getElementById("biTopCountrySub").textContent = "No visits recorded";
      }

      // Fiscal-year-wise chart
      var fyItems = (data.fiscal_year_stats || []).map(function (row) {
        return { label: row.fiscal_year || "Unknown", value: row.visit_count };
      });
      Charts.renderVerticalBarChart(document.getElementById("biFiscalYearChart"), fyItems, { color: "#0f3d73" });

      // Country-wise chart
      var countryItems = (data.country_stats || []).map(function (row) {
        return { label: row.country + " (" + row.total_days + " d)", value: row.visit_count };
      });
      Charts.renderHorizontalBars(document.getElementById("biCountryChart"), countryItems, { color: "#059669" });

      // TA/DA distribution
      Charts.renderTaDaCategories(document.getElementById("biTaDaCategoryChart"), data.ta_da_distribution || []);
      Charts.renderHorizontalBars(
        document.getElementById("biTaProviderBreakdown"),
        (data.ta_provider_distribution || []).map(function (r) {
          return { label: r.label, value: r.count };
        }),
        { color: "#0f3d73" }
      );
      Charts.renderHorizontalBars(
        document.getElementById("biDaProviderBreakdown"),
        (data.da_provider_distribution || []).map(function (r) {
          return { label: r.label, value: r.count };
        }),
        { color: "#2563eb" }
      );

      // Previous sending offices
      var sendingBox = document.getElementById("biSendingOfficesContainer");
      var sending = data.sending_offices || [];
      if (sending.length === 0) {
        sendingBox.innerHTML = '<div class="empty-state"><strong>No sending office history</strong>This employee has no foreign visit records yet.</div>';
      } else {
        sendingBox.innerHTML =
          '<div class="table-box"><table><thead><tr><th>Sending Office</th><th>Visits</th><th>Total Days</th></tr></thead><tbody>' +
          sending
            .map(function (row) {
              return (
                "<tr><td><strong>" + Store.escapeHtml(row.sending_office) + "</strong></td>" +
                "<td>" + row.visit_count + "</td>" +
                "<td>" + row.total_days + " d</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }

      // Agency-wise visit history
      var agencyBox = document.getElementById("biAgencyStatsContainer");
      var agencies = data.agency_stats || [];
      if (agencies.length === 0) {
        agencyBox.innerHTML = '<div class="empty-state"><strong>No agency history</strong>No visits recorded for this employee.</div>';
      } else {
        agencyBox.innerHTML =
          '<div class="table-box"><table><thead><tr><th>Agency Name</th><th>Type</th><th>Country</th><th>Visits</th><th>Total Days</th></tr></thead><tbody>' +
          agencies
            .map(function (row) {
              var nameHtml = row.agency_id
                ? '<a href="agencies.html?id=' + row.agency_id + '" style="color:#0f3d73;font-weight:bold;">' + Store.escapeHtml(row.agency_name) + "</a>"
                : Store.escapeHtml(row.agency_name);
              return (
                "<tr><td>" + nameHtml + "</td>" +
                "<td>" + Store.escapeHtml(row.agency_type || "-") + "</td>" +
                "<td>" + Store.escapeHtml(row.agency_country || "-") + "</td>" +
                "<td>" + row.visit_count + "</td>" +
                "<td>" + row.total_days + " d</td></tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }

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
              "<td>" + Store.escapeHtml(v.da_provider_label || "-") + "<br />" + categoryBadge(v.ta_da_category, v.ta_da_category === "CAT_1" ? "Cat 1" : v.ta_da_category === "CAT_2" ? "Cat 2" : v.ta_da_category === "CAT_3" ? "Cat 3" : "Legacy") + "</td>" +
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
      currentPage = 1;
      runSearch();
      if (selectedId) loadEmployeeAnalytics(selectedId);
    });

    if (fySelect) {
      fySelect.addEventListener("change", function () {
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
