// Insights and Reporting module (insights.html).
// Backend-driven filtering across dates, employee, agency, directorate,
// sending/working offices, country, fiscal year, duration conditions and TA/DA
// providers/categories. CSV and Excel exports use the backend export endpoint
// with the same active filters.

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
      var fy = v.fiscal_year || (Store.deriveNepaliFiscalYear ? Store.deriveNepaliFiscalYear(v.visit_from) : "") || "Unknown";
      map[fy] = (map[fy] || 0) + 1;
    });
    return Object.keys(map)
      .sort()
      .map(function (fy) { return { label: fy, value: map[fy] }; });
  }

  function buildFiscalMonthFallback(visits) {
    var NDL = window.NepaliDateLib;
    var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };
    var order = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
    var counts = {};
    (visits || []).forEach(function (v) {
      if (!NDL || !NDL.adToBsInfo || !v.visit_from) return;
      var info = NDL.adToBsInfo(v.visit_from);
      if (info && info.month) counts[info.month] = (counts[info.month] || 0) + 1;
    });
    return order.map(function (m) {
      return { label: bsMonthShort[m], value: counts[m] || 0 };
    });
  }

  function buildDurationBucketsFallback(visits) {
    var defs = [
      { label: "1-7 days", low: 1, high: 7 },
      { label: "8-14 days", low: 8, high: 14 },
      { label: "15-30 days", low: 15, high: 30 },
      { label: "31-60 days", low: 31, high: 60 },
      { label: "61+ days", low: 61, high: null }
    ];
    var durations = (visits || [])
      .filter(function (v) {
        return v.duration_days !== null && v.duration_days !== undefined && v.duration_days !== "";
      })
      .map(function (v) { return Number(v.duration_days); })
      .filter(function (d) { return isFinite(d); });
    return defs.map(function (def) {
      var count = durations.filter(function (d) {
        return def.high === null ? d >= def.low : d >= def.low && d <= def.high;
      }).length;
      return { label: def.label, value: count };
    });
  }

  function formatCurrency(amount, currency) {
    var value = Number(amount);
    if (!isFinite(value)) value = 0;
    var prefix = currency ? currency + " " : "";
    return (
      prefix +
      value.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
      })
    );
  }

  function formatCurrencyShort(amount, currency) {
    var value = Number(amount);
    if (!isFinite(value)) value = 0;
    var abs = Math.abs(value);
    var prefix = currency ? currency + " " : "";
    if (abs >= 1000000) return prefix + (value / 1000000).toFixed(1) + "M";
    if (abs >= 1000) return prefix + (value / 1000).toFixed(1) + "k";
    return prefix + value.toFixed(0);
  }

  function formatAxisMoney(value) {
    var num = Number(value) || 0;
    if (Math.abs(num) >= 1000000) return (num / 1000000).toFixed(1) + "M";
    if (Math.abs(num) >= 1000) {
      var k = num / 1000;
      return (k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)) + "k";
    }
    return String(Math.round(num));
  }

  function emptyChartState(container, title, message) {
    if (!container) return;
    container.innerHTML =
      '<div class="empty-state"><strong>' +
      Store.escapeHtml(title) +
      "</strong>" +
      Store.escapeHtml(message) +
      "</div>";
  }

  function providerLabel(code) {
    if (code === "NEA") return "NEA";
    if (code === "OTHER_AGENCY") return "Agency";
    if (code === "NONE") return "None (Self-sponsored)";
    return "Not specified";
  }

  function formatProviderWithAgency(code, label, visit) {
    if (String(code || "").toUpperCase() === "OTHER_AGENCY" && visit) {
      var agency = String(
        visit.agency_name || visit.sponsor_agency_name || visit.sending_office_or_agency || ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (agency) return agency;
    }
    return label || providerLabel(code);
  }

  function arrangementLabel(code) {
    var key = String(code || "").toUpperCase();
    if (key === "OWN_OFFICE") return "Own Office";
    if (key === "ANOTHER_OFFICE") return "Another Office";
    if (key === "ANOTHER_AGENCY") return "Another Agency";
    return "Not recorded / Legacy";
  }

  function setSelectOptions(selectEl, allLabel, items, preserve) {
    if (!selectEl) return;
    var current = preserve ? selectEl.value : "ALL";
    selectEl.innerHTML = "";
    var allOpt = document.createElement("option");
    allOpt.value = "ALL";
    allOpt.textContent = allLabel;
    selectEl.appendChild(allOpt);
    (items || []).forEach(function (item) {
      var opt = document.createElement("option");
      if (typeof item === "string") {
        opt.value = item;
        opt.textContent = item;
      } else {
        opt.value = String(item.value);
        opt.textContent = item.label;
      }
      selectEl.appendChild(opt);
    });
    for (var i = 0; i < selectEl.options.length; i++) {
      if (selectEl.options[i].value === current) {
        selectEl.value = current;
        return;
      }
    }
    selectEl.value = "ALL";
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("insightsRolePill");

    var fromInput = document.getElementById("repFromDate");
    var toInput = document.getElementById("repToDate");
    var fiscalYearHint = document.getElementById("repFiscalYearHint");
    var NDP = window.NepaliDatePicker;
    var NDL = window.NepaliDateLib;
    var fromPicker = NDP && fromInput ? NDP.attach(fromInput, { mode: "ad", showPreview: true }) : null;
    var toPicker = NDP && toInput ? NDP.attach(toInput, { mode: "ad", showPreview: true }) : null;

    (function initRepCalToggle() {
      var adBtn = document.getElementById("repFilterCalAd");
      var bsBtn = document.getElementById("repFilterCalBs");
      if (!adBtn || !bsBtn || !NDP) return;
      function applyMode(mode) {
        adBtn.classList.toggle("active", mode === "ad");
        bsBtn.classList.toggle("active", mode === "bs");
        NDP.setGroupMode([fromPicker, toPicker], mode);
        updateFilterSummary(lastFiltered.length);
      }
      adBtn.addEventListener("click", function () { applyMode("ad"); });
      bsBtn.addEventListener("click", function () { applyMode("bs"); });
    })();

    function updateFiscalYearHint() {
      if (!fiscalYearHint) return;
      var val = fiscalYearSelect ? fiscalYearSelect.value : "ALL";
      if (!val || val === "ALL" || !NDL || !NDL.getFiscalYearBounds) {
        fiscalYearHint.textContent = "";
        return;
      }
      var bounds = NDL.getFiscalYearBounds(val);
      fiscalYearHint.textContent = bounds
        ? "BS: " + bounds.startBs + " to " + bounds.endBs + " • AD: " + bounds.startAd + " to " + bounds.endAd
        : "";
    }
    var employeeSelect = document.getElementById("repEmployeeFilter");
    var agencySelect = document.getElementById("repAgencyFilter");
    var dirSelect = document.getElementById("repDirectorateFilter");
    var sendingOfficeSelect = document.getElementById("repSendingOfficeFilter");
    var workingOfficeSelect = document.getElementById("repWorkingOfficeFilter");
    var countrySelect = document.getElementById("repCountryFilter");
    var fiscalYearSelect = document.getElementById("repFiscalYearFilter");
    var durationSelect = document.getElementById("repDurationFilter");
    var taDaSelect = document.getElementById("repTaDaFilter");
    var taProviderSelect = document.getElementById("repTaProviderFilter");
    var daProviderSelect = document.getElementById("repDaProviderFilter");
    var dirCompareCard = document.getElementById("repDirCompareCard");
    var countryCard = document.getElementById("repCountryCard");
    var dirField = document.getElementById("repDirectorateField");
    var reportBody = document.getElementById("repTableBody");
    var tableSearchInput = document.getElementById("repTableSearch");
    var tableCountPill = document.getElementById("repTableCountPill");
    var tablePagination = document.getElementById("repTablePagination");
    var activeFilterSummary = document.getElementById("repActiveFilterSummary");
    var activeFilterChips = document.getElementById("repActiveFilterChips");
    var toggleAdvancedBtn = document.getElementById("btnToggleRepFilters");
    var advancedPanel = document.getElementById("repAdvancedFilters");
    var advancedFilterCount = document.getElementById("repAdvancedFilterCount");
    var clearBtn = document.getElementById("btnClearRepFilters");

    var employees = [];
    var directorates = [];
    var options = {};
    var lastFiltered = [];
    var requestSeq = 0;
    var tablePage = 1;
    var TABLE_PAGE_SIZE = 25;

    async function loadReferenceData() {
      var requests = [
        Api.get("/foreign-visits/options/"),
        Api.get("/employees/")
      ];
      if (user.role === "ADMIN") {
        requests.push(Api.get("/dashboard/directorates/"));
      }
      var results = await Promise.all(requests);
      options = results[0] || {};
      employees = (results[1] || []).map(Api.mapEmployee);
      if (user.role === "ADMIN") {
        directorates = (results[2] || []).map(Api.mapDirectorate);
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
      if (pill) {
        var fy = options.current_fiscal_year ? " • FY " + options.current_fiscal_year : "";
        pill.textContent =
          user.role === "ADMIN"
            ? "System-Wide Analytics • Admin" + fy
            : user.directorateName + " Analytics" + fy;
      }
    }

    function populateFilters() {
      setSelectOptions(
        employeeSelect,
        "All Employees",
        employees.map(function (emp) {
          return { value: emp.id, label: emp.employee_id + " — " + emp.full_name };
        }),
        true
      );

      setSelectOptions(
        agencySelect,
        "All Agencies",
        (options.agencies || []).map(function (a) {
          return { value: a.id, label: a.name + (a.country ? " — " + a.country : "") };
        }),
        true
      );

      if (dirSelect) {
        if (user.role !== "ADMIN") {
          dirSelect.hidden = true;
          if (dirField) dirField.style.display = "none";
        } else {
          dirSelect.hidden = false;
          if (dirField) dirField.style.display = "";
          setSelectOptions(
            dirSelect,
            "All Directorates",
            directorates.map(function (d) {
              return { value: d.id, label: d.name };
            }),
            true
          );
        }
      }
      if (dirCompareCard && user.role !== "ADMIN") {
        dirCompareCard.style.display = "none";
        if (countryCard) countryCard.style.gridColumn = "1 / -1";
      } else if (dirCompareCard && countryCard) {
        dirCompareCard.style.display = "";
        countryCard.style.gridColumn = "";
      }

      setSelectOptions(sendingOfficeSelect, "All Sending Offices", options.sending_offices || [], true);
      setSelectOptions(workingOfficeSelect, "All Working Offices", options.working_offices || [], true);

      var visited = (options.visited_countries || []).slice();
      if (visited.length === 0) visited = (options.countries || []).slice();
      var countryItems = visited.map(function (c) { return { value: c, label: c }; });
      if (visited.indexOf("India") === -1) {
        countryItems.unshift({ value: "India", label: "India" });
      }
      countryItems.push({ value: "__OTHER_COUNTRIES__", label: "Other Countries (excluding India)" });
      setSelectOptions(countrySelect, "All Countries", countryItems, true);

      var years = (options.fiscal_years || []).slice();
      if (options.current_fiscal_year && years.indexOf(options.current_fiscal_year) === -1) {
        years.push(options.current_fiscal_year);
      }
      years = years.filter(function (y, idx, arr) {
        return y && arr.indexOf(y) === idx;
      }).sort().reverse();
      setSelectOptions(
        fiscalYearSelect,
        "All Fiscal Years",
        years.map(function (fy) { return { value: fy, label: "FY " + fy }; }),
        true
      );

      setSelectOptions(
        durationSelect,
        "All Durations",
        (options.duration_thresholds || []).map(function (t) {
          return { value: t.key, label: t.label };
        }),
        true
      );
    }

    function buildFilterParams() {
      var params = {};
      if (fromPicker) {
        var fromAd = fromPicker.getAdValue();
        if (fromAd) params.date_from = fromAd;
      } else if (fromInput && fromInput.value) {
        params.date_from = fromInput.value;
      }
      if (toPicker) {
        var toAd = toPicker.getAdValue();
        if (toAd) params.date_to = toAd;
      } else if (toInput && toInput.value) {
        params.date_to = toInput.value;
      }

      if (employeeSelect && employeeSelect.value !== "ALL") params.employee = employeeSelect.value;
      if (agencySelect && agencySelect.value !== "ALL") params.agency = agencySelect.value;
      if (user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL") {
        params.directorate = dirSelect.value;
      }
      if (sendingOfficeSelect && sendingOfficeSelect.value !== "ALL") {
        params.sending_office = sendingOfficeSelect.value;
      }
      if (workingOfficeSelect && workingOfficeSelect.value !== "ALL") {
        params.working_office = workingOfficeSelect.value;
      }
      if (countrySelect) {
        if (countrySelect.value === "__OTHER_COUNTRIES__") {
          params.country_group = "other";
        } else if (countrySelect.value !== "ALL") {
          params.country_exact = countrySelect.value;
        }
      }
      if (fiscalYearSelect && fiscalYearSelect.value !== "ALL") {
        params.fiscal_year = fiscalYearSelect.value;
      }
      if (durationSelect && durationSelect.value !== "ALL") {
        params.duration_threshold = durationSelect.value;
      }
      if (taDaSelect && taDaSelect.value !== "ALL") {
        params.ta_da_category = taDaSelect.value;
      }
      if (taProviderSelect && taProviderSelect.value !== "ALL") {
        params.ta_provider = taProviderSelect.value;
      }
      if (daProviderSelect && daProviderSelect.value !== "ALL") {
        params.da_provider = daProviderSelect.value;
      }
      return params;
    }

    function mapDistribution(rows, labelFn, valueFn) {
      return (rows || []).map(function (row) {
        return { label: labelFn(row), value: Number(valueFn(row) || 0) };
      });
    }

    function statusBadge(st) {
      if (st === "Upcoming") return '<span class="badge badge-upcoming">Upcoming</span>';
      if (st === "Ongoing") return '<span class="badge badge-ongoing">Ongoing</span>';
      return '<span class="badge badge-completed">Completed</span>';
    }

    function selectedReportFilterLabel(selectEl, fallback) {
      if (!selectEl) return fallback || "";
      if (selectEl.selectedIndex >= 0 && selectEl.options[selectEl.selectedIndex]) {
        return String(
          selectEl.options[selectEl.selectedIndex].textContent ||
            selectEl.value ||
            fallback ||
            ""
        ).trim();
      }
      return String(selectEl.value || fallback || "").trim();
    }

    function reportDateFilterAd(picker, input) {
      if (picker) return picker.getAdValue();
      return input ? String(input.value || "").trim() : "";
    }

    function reportDateFilterDisplay(picker, input) {
      if (input && String(input.value || "").trim()) return String(input.value).trim();
      return picker ? picker.getAdValue() : "";
    }

    function getActiveReportFilters() {
      var items = [];
      [
        { key: "fiscal_year", el: fiscalYearSelect, label: "Fiscal Year", advanced: false },
        { key: "employee", el: employeeSelect, label: "Employee", advanced: false },
        { key: "country", el: countrySelect, label: "Destination Country", advanced: false },
        { key: "duration", el: durationSelect, label: "Duration Condition", advanced: true },
        { key: "directorate", el: dirSelect, label: "Directorate", advanced: true },
        { key: "sending_office", el: sendingOfficeSelect, label: "Sending Office", advanced: true },
        { key: "working_office", el: workingOfficeSelect, label: "Working Office", advanced: true },
        { key: "agency", el: agencySelect, label: "Agency / Sponsor", advanced: true },
        { key: "ta_da_category", el: taDaSelect, label: "TA / DA Category", advanced: true },
        { key: "ta_provider", el: taProviderSelect, label: "TA Provider", advanced: true },
        { key: "da_provider", el: daProviderSelect, label: "DA Provider", advanced: true }
      ].forEach(function (spec) {
        if (!spec.el || spec.el.value === "ALL" || spec.el.value === "") return;
        items.push({
          key: spec.key,
          label: spec.label,
          value: selectedReportFilterLabel(spec.el, spec.el.value),
          advanced: spec.advanced
        });
      });

      var fromAd = reportDateFilterAd(fromPicker, fromInput);
      if (fromAd) {
        items.push({
          key: "date_from",
          label: "Departure From",
          value: reportDateFilterDisplay(fromPicker, fromInput) || fromAd,
          advanced: false
        });
      }
      var toAd = reportDateFilterAd(toPicker, toInput);
      if (toAd) {
        items.push({
          key: "date_to",
          label: "Return To",
          value: reportDateFilterDisplay(toPicker, toInput) || toAd,
          advanced: false
        });
      }
      return items;
    }

    function updateFilterSummary(totalCount) {
      var items = getActiveReportFilters();
      var activeAdvanced = 0;
      items.forEach(function (item) {
        if (item.advanced) activeAdvanced++;
      });

      if (advancedFilterCount) {
        advancedFilterCount.textContent = String(activeAdvanced);
        advancedFilterCount.hidden = activeAdvanced === 0;
      }

      if (activeFilterSummary) {
        if (items.length === 0) {
          activeFilterSummary.textContent =
            typeof totalCount === "number"
              ? "No filters applied • Showing all " + totalCount + " visit(s)"
              : "No filters applied";
        } else {
          activeFilterSummary.textContent =
            items.length +
            " active filter" +
            (items.length === 1 ? "" : "s") +
            (typeof totalCount === "number" ? " • " + totalCount + " visit(s) matched" : "");
        }
      }

      if (activeFilterChips) {
        activeFilterChips.hidden = items.length === 0;
        activeFilterChips.innerHTML = items
          .map(function (item) {
            var label = Store.escapeHtml(item.label);
            var value = Store.escapeHtml(item.value);
            return (
              '<button type="button" class="filter-chip" data-remove-report-filter="' +
              Store.escapeHtml(item.key) +
              '" aria-label="Remove filter ' +
              label +
              ": " +
              value +
              '" title="Remove this filter">' +
              '<span class="filter-chip-label">' + label + ":</span>" +
              '<span class="filter-chip-value">' + value + "</span>" +
              '<span class="filter-chip-x" aria-hidden="true">&times;</span>' +
              "</button>"
            );
          })
          .join("");
      }

      if (clearBtn) {
        clearBtn.classList.toggle("is-active", items.length > 0);
      }
    }

    function clearReportFilter(key) {
      if (key === "date_from") {
        if (fromInput) fromInput.value = "";
        if (fromPicker) fromPicker.refreshPreview();
        return;
      }
      if (key === "date_to") {
        if (toInput) toInput.value = "";
        if (toPicker) toPicker.refreshPreview();
        return;
      }
      var selectMap = {
        fiscal_year: fiscalYearSelect,
        employee: employeeSelect,
        country: countrySelect,
        duration: durationSelect,
        directorate: dirSelect,
        sending_office: sendingOfficeSelect,
        working_office: workingOfficeSelect,
        agency: agencySelect,
        ta_da_category: taDaSelect,
        ta_provider: taProviderSelect,
        da_provider: daProviderSelect
      };
      if (selectMap[key]) selectMap[key].value = "ALL";
      if (key === "fiscal_year") updateFiscalYearHint();
    }

    function setAdvancedReportFiltersOpen(open) {
      if (!advancedPanel || !toggleAdvancedBtn) return;
      advancedPanel.hidden = !open;
      toggleAdvancedBtn.setAttribute("aria-expanded", open ? "true" : "false");
      var label = toggleAdvancedBtn.querySelector(".filter-more-label");
      if (label) label.textContent = open ? "Hide Filters" : "More Filters";
    }

    function clearAllReportFilters() {
      if (fromInput) fromInput.value = "";
      if (toInput) toInput.value = "";
      if (fromPicker) fromPicker.refreshPreview();
      if (toPicker) toPicker.refreshPreview();
      if (tableSearchInput) tableSearchInput.value = "";
      [
        employeeSelect,
        agencySelect,
        dirSelect,
        sendingOfficeSelect,
        workingOfficeSelect,
        countrySelect,
        fiscalYearSelect,
        durationSelect,
        taDaSelect,
        taProviderSelect,
        daProviderSelect
      ].forEach(function (sel) {
        if (sel) sel.value = "ALL";
      });
      updateFiscalYearHint();
    }

    function renderVisitLogTable() {
      if (!reportBody) return;
      var q = tableSearchInput ? tableSearchInput.value.trim().toLowerCase() : "";
      var rows = lastFiltered.filter(function (v) {
        if (!q) return true;
        var hay = [
          v.employee_eid,
          v.employee_name,
          v.employee_designation,
          v.employee_pan,
          v.country,
          v.fiscal_year,
          v.sending_office,
          v.working_office,
          v.agency_name,
          v.display_purpose || v.purpose,
          v.visit_from,
          v.visit_to
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.indexOf(q) !== -1;
      });

      if (tableCountPill) {
        tableCountPill.textContent = rows.length + " visit(s)";
      }

      if (rows.length === 0) {
        reportBody.innerHTML =
          '<tr><td colspan="9"><div class="empty-state"><strong>No records match the report filters</strong>Adjust the active filters or click Reset Filters.</div></td></tr>';
        if (tablePagination) {
          tablePagination.hidden = true;
          tablePagination.innerHTML = "";
        }
        return;
      }

      var totalPages = Math.max(1, Math.ceil(rows.length / TABLE_PAGE_SIZE));
      if (tablePage > totalPages) tablePage = totalPages;
      var startIdx = (tablePage - 1) * TABLE_PAGE_SIZE;
      var pageRows = rows.slice(startIdx, startIdx + TABLE_PAGE_SIZE);

      reportBody.innerHTML = pageRows
        .map(function (v, idx) {
          var st = v.status || Store.getVisitStatus(v);
          var durText =
            v.duration_days !== null && v.duration_days !== undefined
              ? v.duration_days + " d"
              : "-";
          var approvedDates = (v.visit_from || "-") + " → " + (v.visit_to || "-");
          var actualDates =
            v.actual_departure_date && v.actual_arrival_date
              ? v.actual_departure_date + " → " + v.actual_arrival_date
              : "";
          var showActual =
            actualDates &&
            (v.actual_departure_date !== v.visit_from || v.actual_arrival_date !== v.visit_to);
          var officeLine = v.sending_office || v.working_office || "-";
          var purposeText = v.display_purpose || v.purpose || "-";
          var taText = formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v);
          var daText = formatProviderWithAgency(v.da_provider, v.da_provider_label, v);

          return (
            "<tr>" +
            "<td>" + (startIdx + idx + 1) + "</td>" +
            "<td><strong>" +
            Store.escapeHtml((v.employee_eid ? v.employee_eid + " — " : "") + (v.employee_name || "-")) +
            "</strong>" +
            '<span class="table-sub">' +
            Store.escapeHtml((v.employee_designation || "-") + " • " + officeLine) +
            "</span></td>" +
            "<td style='white-space:nowrap;'><strong>" + Store.escapeHtml(v.fiscal_year ? "FY " + v.fiscal_year : "-") + "</strong></td>" +
            "<td><strong>" + Store.escapeHtml(v.country || "-") + "</strong></td>" +
            "<td style='white-space:nowrap;'>" +
            Store.escapeHtml(approvedDates) +
            (showActual ? '<span class="table-sub">Actual: ' + Store.escapeHtml(actualDates) + "</span>" : "") +
            "</td>" +
            "<td style='white-space:nowrap;'>" + Store.escapeHtml(durText) + "</td>" +
            "<td>" +
            Store.escapeHtml(purposeText) +
            (v.agency_name ? '<span class="table-sub">Sponsor: ' + Store.escapeHtml(v.agency_name) + "</span>" : "") +
            "</td>" +
            "<td style='white-space:nowrap;'>TA: " + Store.escapeHtml(taText) + '<span class="table-sub">DA: ' + Store.escapeHtml(daText) + "</span></td>" +
            "<td>" + statusBadge(st) + "</td>" +
            "</tr>"
          );
        })
        .join("");

      if (tablePagination) {
        if (totalPages <= 1) {
          tablePagination.hidden = true;
          tablePagination.innerHTML = "";
        } else {
          tablePagination.hidden = false;
          tablePagination.innerHTML =
            "<span>Page " + tablePage + " of " + totalPages + " (" + rows.length + " visit(s))</span>" +
            '<div class="pagination-controls">' +
            '<button type="button" class="btn btn-light btn-sm" id="repPrevPage"' + (tablePage <= 1 ? " disabled" : "") + ">Previous</button>" +
            '<button type="button" class="btn btn-light btn-sm" id="repNextPage"' + (tablePage >= totalPages ? " disabled" : "") + ">Next</button>" +
            "</div>";
          var prevBtn = document.getElementById("repPrevPage");
          var nextBtn = document.getElementById("repNextPage");
          if (prevBtn) {
            prevBtn.addEventListener("click", function () {
              if (tablePage > 1) {
                tablePage--;
                renderVisitLogTable();
              }
            });
          }
          if (nextBtn) {
            nextBtn.addEventListener("click", function () {
              if (tablePage < totalPages) {
                tablePage++;
                renderVisitLogTable();
              }
            });
          }
        }
      }
    }

    function computeFallbackSummary(visits) {
      var durations = [];
      var perEmployee = {};
      var countrySet = {};
      var employeeSet = {};
      var totalDays = 0;
      var statusCounts = { Upcoming: 0, Ongoing: 0, Completed: 0 };
      (visits || []).forEach(function (v) {
        if (v.employeeId != null) {
          employeeSet[v.employeeId] = true;
          perEmployee[v.employeeId] = (perEmployee[v.employeeId] || 0) + 1;
        }
        if (v.country) countrySet[v.country] = true;
        if (v.duration_days !== null && v.duration_days !== undefined && !isNaN(Number(v.duration_days))) {
          var d = Number(v.duration_days);
          durations.push(d);
          totalDays += d;
        }
        var st = v.status || Store.getVisitStatus(v);
        if (statusCounts[st] !== undefined) statusCounts[st]++;
      });
      durations.sort(function (a, b) { return a - b; });
      var avg = 0;
      var median = 0;
      var max = 0;
      if (durations.length) {
        var sum = durations.reduce(function (a, b) { return a + b; }, 0);
        avg = Math.round((sum / durations.length) * 10) / 10;
        var mid = Math.floor(durations.length / 2);
        median = durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
        max = durations[durations.length - 1];
      }
      var repeat = 0;
      var oneTime = 0;
      Object.keys(perEmployee).forEach(function (id) {
        if (perEmployee[id] > 1) repeat++;
        else oneTime++;
      });
      var empCount = Object.keys(employeeSet).length;
      return {
        total_foreign_visits: (visits || []).length,
        total_employees_travelled: empCount,
        unique_countries_visited: Object.keys(countrySet).length,
        total_days_abroad: totalDays,
        upcoming_visits: statusCounts.Upcoming,
        ongoing_visits: statusCounts.Ongoing,
        completed_visits: statusCounts.Completed,
        avg_duration_days: avg,
        median_duration_days: median,
        max_duration_days: max,
        repeat_travellers: repeat,
        one_time_travellers: oneTime,
        repeat_traveller_pct: repeat + oneTime > 0 ? Math.round((repeat / (repeat + oneTime)) * 1000) / 10 : 0,
        avg_visits_per_traveller: empCount ? Math.round(((visits || []).length / empCount) * 10) / 10 : 0,
        avg_days_per_traveller: empCount ? Math.round((totalDays / empCount) * 10) / 10 : 0
      };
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

    function renderExecutiveInsights(visits, analytics, scopeLabel, role) {
      var container = document.getElementById("repInsightList");
      var pill = document.getElementById("repInsightScopePill");
      if (pill) pill.textContent = scopeLabel || "All data";
      if (!container) return;

      var summary = (analytics && analytics.summary) || computeFallbackSummary(visits);
      var total = Number(summary.total_foreign_visits || visits.length || 0);
      if (total === 0) {
        container.innerHTML =
          '<div class="empty-state"><strong>No records match the current filters</strong>Adjust or reset the filters to generate insights.</div>';
        return;
      }

      var items = [];
      function add(icon, title, text) {
        items.push({ icon: icon, title: title, text: text });
      }
      function esc(value) { return Store.escapeHtml(value == null ? "" : String(value)); }

      var countries = (analytics && analytics.country_distribution) || [];
      if (countries.length) {
        var topCountry = countries[0];
        var countryPct =
          topCountry.share_pct !== undefined
            ? topCountry.share_pct
            : Math.round((topCountry.visit_count / total) * 1000) / 10;
        add(
          "🌍",
          "Top destination",
          topCountry.country + " leads with " + topCountry.visit_count + " visit" +
            (topCountry.visit_count === 1 ? "" : "s") + " (" + countryPct + "% share) and " +
            (topCountry.total_days || 0) + " total days."
        );
      }

      if (role === "ADMIN") {
        var dirs = (analytics && analytics.directorate_distribution) || [];
        if (dirs.length) {
          var topDir = dirs[0];
          var dirPct =
            topDir.share_pct !== undefined
              ? topDir.share_pct
              : Math.round((topDir.visit_count / total) * 1000) / 10;
          add(
            "🏢",
            "Top directorate",
            (topDir.directorate__name || "Unknown directorate") + " accounts for " +
              topDir.visit_count + " visits (" + dirPct + "%) by " +
              (topDir.employee_count || 0) + " traveller" +
              (topDir.employee_count === 1 ? "" : "s") + "."
          );
        }
      }

      var comp = analytics && analytics.comparison;
      if (comp && comp.deltas && comp.deltas.total_visits_pct !== null && comp.deltas.total_visits_pct !== undefined) {
        var visitDelta = Number(comp.deltas.total_visits_pct);
        var dirWord = visitDelta > 0 ? "up" : visitDelta < 0 ? "down" : "flat";
        add(
          "📈",
          "Selected FY vs previous",
          "FY " + comp.current_fiscal_year + " has " + total + " visit" +
            (total === 1 ? "" : "s") + ", " + dirWord + " " +
            Math.abs(visitDelta).toFixed(1) + "% versus FY " +
            comp.previous_fiscal_year + " (" + comp.previous.total_visits + ")."
        );
      } else {
        var fyRows = (analytics && analytics.fiscal_year_comparison) || [];
        if (fyRows.length >= 2) {
          var latest = fyRows[fyRows.length - 1];
          var previous = fyRows[fyRows.length - 2];
          if (latest.growth_pct !== null && latest.growth_pct !== undefined) {
            var growth = Number(latest.growth_pct);
            add(
              "📈",
              "Fiscal-year momentum",
              "FY " + latest.fiscal_year + " recorded " + latest.visit_count +
                " visits, " + (growth >= 0 ? "up " : "down ") +
                Math.abs(growth).toFixed(1) + "% from FY " +
                previous.fiscal_year + " (" + previous.visit_count + ")."
            );
          }
        }
      }

      var avgDuration = Number(summary.avg_duration_days || 0);
      if (avgDuration > 0) {
        add(
          "⏱️",
          "Trip duration",
          "Average trip length is " + avgDuration + " days (median " +
            (summary.median_duration_days || 0) + ", longest " +
            (summary.max_duration_days || 0) + ")."
        );
      }

      var repeatCount = Number(summary.repeat_travellers || 0);
      var oneTimeCount = Number(summary.one_time_travellers || 0);
      if (repeatCount + oneTimeCount > 0) {
        add(
          "🔁",
          "Traveller retention",
          repeatCount + " of " + (repeatCount + oneTimeCount) + " travellers (" +
            (summary.repeat_traveller_pct || 0) + "%) have made 2 or more foreign visits."
        );
      }

      var fiscalMonths = (analytics && analytics.fiscal_month_trends) || [];
      if (fiscalMonths.length) {
        var peakMonth = null;
        fiscalMonths.forEach(function (m) {
          if (!peakMonth || m.visit_count > peakMonth.visit_count) peakMonth = m;
        });
        if (peakMonth && peakMonth.visit_count > 0) {
          add(
            "📅",
            "Peak season",
            peakMonth.label + " (" + (peakMonth.label_np || "") + ") is the busiest fiscal month with " +
              peakMonth.visit_count + " visits (" + (peakMonth.share_pct || 0) + "%)."
          );
        }
      }

      var taDa = (analytics && analytics.ta_da_distribution) || [];
      var topTaDa = null;
      taDa.forEach(function (row) {
        if (!topTaDa || Number(row.count) > Number(topTaDa.count)) topTaDa = row;
      });
      if (topTaDa && Number(topTaDa.count) > 0) {
        var taDaPct = Math.round((Number(topTaDa.count) / total) * 1000) / 10;
        add(
          "💼",
          "Dominant TA / DA category",
          topTaDa.label + " covers " + topTaDa.count + " visits (" + taDaPct + "%)."
        );
      }

      var agencies = (analytics && analytics.agency_distribution) || [];
      if (agencies.length) {
        var topAgency = agencies[0];
        add(
          "🤝",
          "Top sponsor agency",
          topAgency.agency_name + " supported " + topAgency.visit_count + " visits (" +
            (topAgency.share_pct !== undefined ? topAgency.share_pct : 0) + "%)" +
            (topAgency.agency_country ? " • " + topAgency.agency_country : "") + "."
        );
      }

      var dq = analytics && analytics.data_quality;
      if (dq && dq.checks && dq.checks.length) {
        var lowest = dq.checks[0];
        dq.checks.forEach(function (check) {
          if (Number(check.completeness_pct) < Number(lowest.completeness_pct)) lowest = check;
        });
        var overall = Number(dq.overall_completeness_pct || 0);
        add(
          overall >= 90 ? "✅" : "⚠️",
          "Data quality",
          "Overall field completeness is " + overall + "%. Lowest coverage: " +
            lowest.label + " (" + lowest.completeness_pct + "%)."
        );
      }

      var expense = analytics && analytics.expense;
      var expenseSummary = expense && expense.summary;
      if (expenseSummary) {
        var primaryCurrency = expenseSummary.primary_currency || "USD";
        var neaSpend = Number(expenseSummary.nea_allowance || 0);
        var totalRecorded = Number(expenseSummary.total_allowance || 0);
        var neaVisits = Number(expenseSummary.nea_visits || 0);
        if (neaSpend > 0) {
          add(
            "💰",
            "NEA allowance spend",
            formatCurrency(neaSpend, primaryCurrency) +
              " (" + Number(expenseSummary.nea_share_pct || 0).toFixed(1) +
              "% of recorded allowance) is NEA-funded across " + neaVisits +
              " NEA-funded visit" + (neaVisits === 1 ? "" : "s") +
              " — avg " +
              formatCurrency(neaVisits ? neaSpend / neaVisits : 0, primaryCurrency) +
              " per NEA-funded visit."
          );
        } else if (totalRecorded > 0) {
          add(
            "💰",
            "No NEA-funded allowance",
            formatCurrency(totalRecorded, primaryCurrency) +
              " of recorded allowance is funded by other agencies or travellers; no NEA-funded DA share is recorded for these visits."
          );
        } else {
          add(
            "💰",
            "Allowance expense not recorded",
            "No per-day allowance amounts are recorded for the filtered visits yet, so NEA expense cannot be calculated."
          );
        }
      }

      container.innerHTML = items
        .slice(0, 10)
        .map(function (item) {
          return (
            '<div class="insight-item">' +
            '<span class="insight-icon">' + item.icon + "</span>" +
            "<div><strong>" + esc(item.title) + "</strong>" + esc(item.text) + "</div>" +
            "</div>"
          );
        })
        .join("");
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
      var container = document.getElementById("repCountryTable");
      var pill = document.getElementById("repCountryTablePill");
      if (!container) return;
      rows = rows || [];
      if (!rows.length) {
        container.innerHTML = '<div class="empty-state"><strong>No destination records</strong>No visits match the current filters.</div>';
        if (pill) pill.textContent = "0 destinations";
        return;
      }
      var top = rows.slice(0, 10);
      if (pill) pill.textContent = "Top " + top.length + " of " + rows.length;
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>#</th><th>Destination</th><th>Visits</th><th>Travellers</th><th>Days</th><th>Avg trip</th>" +
        "</tr></thead><tbody>";
      top.forEach(function (r, idx) {
        var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
        var avg = r.avg_duration_days !== undefined ? r.avg_duration_days : (r.visit_count ? Math.round((Number(r.total_days || 0) / r.visit_count) * 10) / 10 : 0);
        html +=
          "<tr><td>" + (idx + 1) + "</td>" +
          "<td><strong>" + Store.escapeHtml(r.country || "Not specified") + "</strong></td>" +
          renderShareCell(r.visit_count, pct, "#1d4ed8") +
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + avg + " d</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
    }

    function renderFyScorecard(rows, totalVisits) {
      var container = document.getElementById("repFyScorecard");
      var pill = document.getElementById("repFyScorecardPill");
      if (!container) return;
      rows = rows || [];
      if (!rows.length) {
        container.innerHTML = '<div class="empty-state"><strong>No fiscal-year records</strong>No visits match the current filters.</div>';
        if (pill) pill.textContent = "0 years";
        return;
      }
      var ordered = rows.slice().reverse();
      if (pill) pill.textContent = rows.length + " year" + (rows.length === 1 ? "" : "s");
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>Nepali FY</th><th>Visits</th><th>Growth</th><th>Travellers</th><th>Days</th><th>Countries</th><th>Avg trip</th>" +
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
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + (r.unique_countries || 0) + "</td>" +
          "<td>" + (r.avg_duration_days !== undefined ? r.avg_duration_days : 0) + " d</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
    }

    function renderAgencyTable(rows) {
      var container = document.getElementById("repAgencyTable");
      var pill = document.getElementById("repAgencyTablePill");
      if (!container) return;
      rows = rows || [];
      if (!rows.length) {
        container.innerHTML = '<div class="empty-state"><strong>No agency records</strong>No sponsored visits match the current filters.</div>';
        if (pill) pill.textContent = "0 agencies";
        return;
      }
      var top = rows.slice(0, 8);
      if (pill) pill.textContent = "Top " + top.length + " of " + rows.length;
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>Agency / Sponsor</th><th>Visits</th><th>Travellers</th><th>Days</th>" +
        "</tr></thead><tbody>";
      top.forEach(function (r) {
        html +=
          "<tr><td><strong>" + Store.escapeHtml(r.agency_name || "Not specified") + "</strong>" +
          '<span class="table-sub">' + Store.escapeHtml((r.agency_type || "OTHER") + (r.agency_country ? " • " + r.agency_country : "")) + "</span></td>" +
          renderShareCell(r.visit_count, r.share_pct !== undefined ? Number(r.share_pct) : 0, "#d97706") +
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
    }

    function renderDirectorateScorecard(rows) {
      var container = document.getElementById("repDirectorateScorecard");
      var pill = document.getElementById("repDirectorateScorecardPill");
      if (!container) return;
      rows = rows || [];
      if (!rows.length) {
        container.innerHTML = '<div class="empty-state"><strong>No directorate records</strong>No visits match the current filters.</div>';
        if (pill) pill.textContent = "0 directorates";
        return;
      }
      if (pill) pill.textContent = rows.length + " directorate" + (rows.length === 1 ? "" : "s");
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>Directorate</th><th>Visits</th><th>Travellers</th><th>Days</th><th>Avg trip</th><th>Visits / traveller</th>" +
        "</tr></thead><tbody>";
      rows.forEach(function (r) {
        html +=
          "<tr><td><strong>" + Store.escapeHtml(r.directorate__name || "Not specified") + "</strong></td>" +
          renderShareCell(r.visit_count, r.share_pct !== undefined ? Number(r.share_pct) : 0, "#7c3aed") +
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + (r.avg_duration_days !== undefined ? r.avg_duration_days : 0) + " d</td>" +
          "<td>" + (r.visits_per_employee !== undefined ? r.visits_per_employee : 0) + "</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
    }

    function renderDataQuality(dq) {
      var container = document.getElementById("repDataQuality");
      var pill = document.getElementById("repDataQualityPill");
      if (!container) return;
      if (!dq || !dq.checks || !dq.checks.length) {
        container.innerHTML = '<div class="empty-state"><strong>No data quality checks available</strong>Data completeness appears once visits match the current filters.</div>';
        if (pill) pill.textContent = "—";
        return;
      }
      var overall = Number(dq.overall_completeness_pct || 0);
      if (pill) pill.textContent = "Overall " + overall.toFixed(1) + "%";
      var html =
        '<div class="quality-overall">' +
        '<div><span class="field-hint">Overall field completeness</span><strong>' + overall.toFixed(1) + "%</strong></div>" +
        '<span class="pill">' + dq.checks.length + " fields checked</span>" +
        "</div>" +
        '<div class="quality-meter"><span style="width:' + Math.max(0, Math.min(100, overall)) + '%;"></span></div>';
      dq.checks.forEach(function (check) {
        var pct = Number(check.completeness_pct || 0);
        var cls = pct < 50 ? "critical" : pct < 80 ? "warn" : "";
        html +=
          '<div class="quality-check-row ' + cls + '">' +
          '<span class="quality-label">' + Store.escapeHtml(check.label) + "</span>" +
          "<span>" + Store.escapeHtml(String(check.present)) + " ok</span>" +
          '<span class="bi-muted">' + Store.escapeHtml(String(check.missing)) + " missing</span>" +
          '<div class="bi-share-cell"><div class="bi-share-value"><span class="quality-pct">' + pct.toFixed(1) + "%</span></div>" +
          '<div class="share-bar"><span style="width:' + Math.max(0, Math.min(100, pct)) + '%;background:' + (pct < 50 ? "#b91c1c" : pct < 80 ? "#d97706" : "#059669") + ';"></span></div></div>' +
          "</div>";
      });
      container.innerHTML = html;
    }

    function renderExpenseSection(analytics, role) {
      var expense = analytics && analytics.expense;
      var summary = (expense && expense.summary) || null;
      var currencyPill = document.getElementById("repExpenseCurrencyPill");
      var payerPill = document.getElementById("repExpensePayerPill");

      var neaEl = document.getElementById("repNeaExpense");
      var totalEl = document.getElementById("repTotalAllowance");
      var avgEl = document.getElementById("repAvgAllowance");
      var fundedEl = document.getElementById("repFundedVisits");
      var neaSub = document.getElementById("repNeaExpenseSub");
      var totalSub = document.getElementById("repTotalAllowanceSub");
      var avgSub = document.getElementById("repAvgAllowanceSub");
      var fundedSub = document.getElementById("repFundedVisitsSub");

      if (!summary) {
        if (currencyPill) currencyPill.textContent = "—";
        if (payerPill) payerPill.textContent = "—";
        if (neaEl) neaEl.textContent = "—";
        if (totalEl) totalEl.textContent = "—";
        if (avgEl) avgEl.textContent = "—";
        if (fundedEl) fundedEl.textContent = "—";
        if (neaSub) neaSub.textContent = "Allowance analytics unavailable";
        if (totalSub) totalSub.textContent = "Allowance analytics unavailable";
        if (avgSub) avgSub.textContent = "Allowance analytics unavailable";
        if (fundedSub) fundedSub.textContent = "Allowance analytics unavailable";
        [
          "repExpenseMonthlyChart",
          "repExpenseFyChart",
          "repExpenseDirChart",
          "repExpenseCountryChart",
          "repExpensePayerChart",
          "repExpenseTripsTable"
        ].forEach(function (id) {
          emptyChartState(
            document.getElementById(id),
            "Expense analytics unavailable",
            "Allowance metrics could not be loaded for the selected filters."
          );
        });
        return;
      }

      var currency = summary.primary_currency || "USD";
      var totalAllowance = Number(summary.total_allowance || 0);
      var neaAllowance = Number(summary.nea_allowance || 0);
      var fundedVisits = Number(summary.funded_visits || 0);
      var avgVisit = Number(summary.avg_allowance_per_funded_visit || 0);
      var avgDay = Number(summary.avg_allowance_per_day || 0);
      var coverage = Number(summary.allowance_coverage_pct || 0);
      var currencyCount = Number(summary.currency_count || 0);

      if (currencyPill) currencyPill.textContent = currency;
      if (payerPill) payerPill.textContent = currency;
      if (neaEl) neaEl.textContent = formatCurrency(neaAllowance, currency);
      if (totalEl) totalEl.textContent = formatCurrency(totalAllowance, currency);
      if (avgEl) avgEl.textContent = formatCurrency(avgVisit, currency);
      if (fundedEl) fundedEl.textContent = String(fundedVisits);

      if (neaSub) {
        neaSub.textContent = totalAllowance > 0
          ? Number(summary.nea_share_pct || 0).toFixed(1) +
            "% of allowance • " + (summary.nea_visits || 0) + " NEA-funded visit" +
            (summary.nea_visits === 1 ? "" : "s")
          : "Daily allowance funded by NEA";
      }
      if (totalSub) {
        totalSub.textContent = currencyCount > 1
          ? currency + " • " + currencyCount + " currencies recorded"
          : "Recorded allowance in " + currency;
      }
      if (avgSub) {
        avgSub.textContent = avgDay > 0
          ? "Per funded visit • Avg " + formatCurrency(avgDay, currency) + " / day"
          : "Per funded visit";
      }
      if (fundedSub) {
        fundedSub.textContent =
          coverage.toFixed(1) + "% of visits have allowance data";
      }

      var moneyShort = function (value) { return formatCurrencyShort(value, currency); };
      var moneyFull = function (value) { return formatCurrency(value, currency); };

      // Monthly NEA allowance trend (line chart).
      var monthly = expense.monthly_trends || [];
      var monthlyItems = monthly.map(function (row) {
        return { label: row.label || row.month || "", value: Number(row.nea_allowance || 0) };
      });
      var monthlyEl = document.getElementById("repExpenseMonthlyChart");
      if (monthlyItems.length && monthlyItems.some(function (item) { return item.value > 0; })) {
        Charts.renderLineChart(monthlyEl, monthlyItems, {
          color: "#0d9488",
          pointColor: "#0f766e",
          showPointLabels: true,
          formatAxis: formatAxisMoney,
          formatValue: moneyShort
        });
      } else {
        emptyChartState(
          monthlyEl,
          "No NEA-funded allowance trend",
          "Record per-day allowance and travel dates on visits to see NEA spend over time."
        );
      }

      // NEA allowance by Nepali fiscal year (bar chart).
      var fyRows = expense.by_fiscal_year || [];
      var fyItems = fyRows.map(function (row) {
        return { label: row.fiscal_year || "Unknown", value: Number(row.nea_allowance || 0) };
      });
      var fyEl = document.getElementById("repExpenseFyChart");
      if (fyItems.length && fyItems.some(function (item) { return item.value > 0; })) {
        Charts.renderVerticalBarChart(fyEl, fyItems, {
          color: "#1d4ed8",
          padLeft: 46,
          formatAxis: formatAxisMoney,
          formatValue: moneyShort
        });
      } else {
        emptyChartState(
          fyEl,
          "No NEA allowance by fiscal year",
          "Allowance amounts recorded for NEA-funded visits will appear here."
        );
      }

      // NEA allowance by directorate (admin only, horizontal bars).
      var dirCard = document.getElementById("repExpenseDirCard");
      var dirEl = document.getElementById("repExpenseDirChart");
      var expenseCountryCard = document.getElementById("repExpenseCountryCard");
      if (role === "ADMIN") {
        if (dirCard) dirCard.style.display = "";
        if (expenseCountryCard) expenseCountryCard.style.gridColumn = "";
        var dirItems = (expense.by_directorate || [])
          .slice()
          .sort(function (a, b) {
            return Number(b.nea_allowance || 0) - Number(a.nea_allowance || 0);
          })
          .slice(0, 10)
          .map(function (row) {
            return {
              label: row.directorate__name || "Not specified",
              value: Number(row.nea_allowance || 0)
            };
          })
          .filter(function (item) { return item.value > 0; });
        if (dirItems.length) {
          Charts.renderHorizontalBars(dirEl, dirItems, {
            color: "#7c3aed",
            formatValue: moneyFull
          });
        } else {
          emptyChartState(
            dirEl,
            "No NEA allowance by directorate",
            "No NEA-funded allowance is recorded for the selected visits."
          );
        }
      } else if (dirCard) {
        dirCard.style.display = "none";
        if (expenseCountryCard) expenseCountryCard.style.gridColumn = "1 / -1";
      }

      // NEA allowance by destination country (horizontal bars).
      var countryEl = document.getElementById("repExpenseCountryChart");
      var countryItems = (expense.by_country || [])
        .slice()
        .sort(function (a, b) {
          return Number(b.nea_allowance || 0) - Number(a.nea_allowance || 0);
        })
        .slice(0, 10)
        .map(function (row) {
          return {
            label: row.country || "Not specified",
            value: Number(row.nea_allowance || 0)
          };
        })
        .filter(function (item) { return item.value > 0; });
      if (countryItems.length) {
        Charts.renderHorizontalBars(countryEl, countryItems, {
          color: "#059669",
          formatValue: moneyFull
        });
      } else {
        emptyChartState(
          countryEl,
          "No NEA allowance by destination",
          "No NEA-funded allowance is recorded for the selected visits."
        );
      }

      // Funding source breakdown for the primary currency.
      var payerEl = document.getElementById("repExpensePayerChart");
      var payerItems = [
        { label: "NEA", value: Number(summary.nea_allowance || 0) },
        { label: "Agency", value: Number(summary.other_agency_allowance || 0) },
        { label: "Self-sponsored", value: Number(summary.self_allowance || 0) },
        { label: "Unclassified / Legacy", value: Number(summary.unclassified_allowance || 0) }
      ].filter(function (item) { return item.value > 0; });
      if (payerItems.length) {
        Charts.renderHorizontalBars(payerEl, payerItems, {
          color: "#0f3d73",
          formatValue: moneyFull
        });
      } else {
        emptyChartState(
          payerEl,
          "No allowance funding data",
          "Funding source breakdown appears once per-day allowance amounts are recorded."
        );
      }

      var currencyEl = document.getElementById("repExpenseCurrencyList");
      var currencyRows = summary.by_currency || [];
      if (currencyEl) {
        if (!currencyRows.length) {
          currencyEl.innerHTML = "";
        } else {
          var currencyHtml =
            '<div class="expense-currency-block">' +
            '<div class="expense-currency-title">Allowance by Currency</div>' +
            '<div class="table-box"><table class="bi-table"><thead><tr>' +
            "<th>Currency</th><th>Total</th><th>NEA</th><th>Funded Visits</th><th>Avg / Visit</th>" +
            "</tr></thead><tbody>";
          currencyRows.forEach(function (row) {
            var isPrimary = row.currency === currency;
            currencyHtml +=
              "<tr><td><strong>" + Store.escapeHtml(row.currency || "Unknown") + "</strong>" +
              (isPrimary ? ' <span class="pill">Primary</span>' : "") + "</td>" +
              "<td>" + Store.escapeHtml(formatCurrency(row.total_allowance, row.currency)) + "</td>" +
              "<td>" + Store.escapeHtml(formatCurrency(row.nea_allowance, row.currency)) + "</td>" +
              "<td>" + (row.funded_visits || 0) + "</td>" +
              "<td>" + Store.escapeHtml(formatCurrency(row.avg_per_visit, row.currency)) + "</td></tr>";
          });
          currencyHtml += "</tbody></table></div></div>";
          currencyEl.innerHTML = currencyHtml;
        }
      }

      // Top costly trips table.
      var tripsEl = document.getElementById("repExpenseTripsTable");
      var tripsPill = document.getElementById("repExpenseTripsPill");
      var trips = expense.top_visits || [];
      if (!trips.length) {
        emptyChartState(
          tripsEl,
          "No costly trips yet",
          "Record per-day allowance and travel dates to rank trips by allowance."
        );
        if (tripsPill) tripsPill.textContent = "0 trips";
      } else {
        var topTrips = trips.slice(0, 8);
        if (tripsPill) {
          tripsPill.textContent = "Top " + topTrips.length + " of " + trips.length;
        }
        var tripsHtml =
          '<div class="table-box"><table class="bi-table"><thead><tr>' +
          "<th>Employee</th><th>Destination</th><th>FY</th><th>Days</th><th>Allowance</th><th>Payer</th>" +
          "</tr></thead><tbody>";
        topTrips.forEach(function (trip) {
          var payerClass = trip.payer === "nea" ? "bi-positive" : "bi-muted";
          tripsHtml +=
            "<tr><td><strong>" + Store.escapeHtml(trip.full_name || "Unknown") + "</strong>" +
            (trip.employee_id ? '<span class="table-sub">' + Store.escapeHtml(trip.employee_id) + "</span>" : "") +
            "</td>" +
            "<td>" + Store.escapeHtml(trip.country || "Not specified") + "</td>" +
            "<td>" + Store.escapeHtml(trip.fiscal_year ? "FY " + trip.fiscal_year : "-") + "</td>" +
            "<td>" + (trip.duration_days || 0) + " d</td>" +
            "<td><strong>" + Store.escapeHtml(formatCurrency(trip.total_allowance, trip.currency || currency)) + "</strong></td>" +
            '<td><span class="' + payerClass + '">' + Store.escapeHtml(trip.payer_label || "Unknown") + "</span></td></tr>";
        });
        tripsHtml += "</tbody></table></div>";
        tripsEl.innerHTML = tripsHtml;
      }
    }

    function renderReport(visits, analytics) {
      analytics = analytics || {};
      var summary = analytics.summary || computeFallbackSummary(visits);
      var comparison = analytics.comparison || null;
      var scopeLabel = "All data";
      if (fiscalYearSelect && fiscalYearSelect.value !== "ALL") {
        scopeLabel = "FY " + fiscalYearSelect.value;
      } else if (fromInput && fromInput.value && toInput && toInput.value) {
        scopeLabel = fromInput.value + " → " + toInput.value;
      }

      var totalVisits = summary.total_foreign_visits !== undefined ? Number(summary.total_foreign_visits) : visits.length;
      var employeesTravelled = summary.total_employees_travelled !== undefined ? summary.total_employees_travelled : 0;
      var countriesVisited = summary.unique_countries_visited !== undefined ? summary.unique_countries_visited : 0;
      var totalDaysAbroad = summary.total_days_abroad !== undefined ? summary.total_days_abroad : 0;
      var avgDuration = summary.avg_duration_days !== undefined ? summary.avg_duration_days : 0;
      var medianDuration = summary.median_duration_days !== undefined ? summary.median_duration_days : 0;
      var maxDuration = summary.max_duration_days !== undefined ? summary.max_duration_days : 0;
      var repeatPct = summary.repeat_traveller_pct !== undefined ? summary.repeat_traveller_pct : 0;

      document.getElementById("repTotalVisits").textContent = totalVisits;
      document.getElementById("repEmployeesTravelled").textContent = employeesTravelled;
      document.getElementById("repCountriesCount").textContent = countriesVisited;
      document.getElementById("repTotalDays").textContent = totalDaysAbroad;
      document.getElementById("repUpcomingCount").textContent =
        summary.upcoming_visits !== undefined ? summary.upcoming_visits + summary.ongoing_visits : 0;
      document.getElementById("repCompletedCount").textContent =
        summary.completed_visits !== undefined ? summary.completed_visits : 0;

      var avgEl = document.getElementById("repAvgDuration");
      if (avgEl) avgEl.textContent = Number(avgDuration).toFixed(1) + " d";
      var avgSub = document.getElementById("repAvgDurationSub");
      if (avgSub) avgSub.textContent = "Median " + medianDuration + " d • Max " + maxDuration + " d";

      var repeatEl = document.getElementById("repRepeatTravellers");
      if (repeatEl) repeatEl.textContent = Number(repeatPct).toFixed(1) + "%";
      var repeatSub = document.getElementById("repRepeatTravellersSub");
      if (repeatSub) {
        repeatSub.textContent =
          (summary.repeat_travellers || 0) + " of " +
          ((summary.repeat_travellers || 0) + (summary.one_time_travellers || 0)) +
          " travellers have 2+ visits";
      }

      var prevLabel = comparison && comparison.previous_fiscal_year ? "FY " + comparison.previous_fiscal_year : "previous FY";
      var deltas = (comparison && comparison.deltas) || {};
      var previous = (comparison && comparison.previous) || {};
      setKpiDelta("repTotalVisitsDelta", deltas.total_visits_pct, prevLabel, previous.total_visits);
      setKpiDelta("repEmployeesTravelledDelta", deltas.employees_travelled_pct, prevLabel, previous.employees_travelled);
      setKpiDelta("repCountriesCountDelta", deltas.unique_countries_pct, prevLabel, previous.unique_countries);
      setKpiDelta("repTotalDaysDelta", deltas.total_days_pct, prevLabel, previous.total_days);

      renderExecutiveInsights(visits, analytics, scopeLabel, user.role);
      renderExpenseSection(analytics, user.role);

      var monthlyItems = analytics.monthly_trends
        ? mapDistribution(
            analytics.monthly_trends,
            function (r) { return r.label || r.month || "Unknown"; },
            function (r) { return r.visit_count; }
          )
        : buildMonthly(visits);
      Charts.renderLineChart(
        document.getElementById("repMonthlyChart"),
        monthlyItems,
        { color: "#0f3d73", pointColor: "#1d4ed8", showPointLabels: true }
      );

      var fyItems = analytics.fiscal_year_comparison
        ? mapDistribution(
            analytics.fiscal_year_comparison,
            function (r) { return r.fiscal_year || "Unknown"; },
            function (r) { return r.visit_count; }
          )
        : buildAnnual(visits);
      Charts.renderVerticalBarChart(
        document.getElementById("repAnnualChart"),
        fyItems,
        { color: "#1d4ed8" }
      );

      // Nepali fiscal-month seasonality (Shrawan -> Asar).
      var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };
      var fiscalMonthRows = analytics.fiscal_month_trends;
      var fiscalMonthItems = fiscalMonthRows && fiscalMonthRows.length
        ? fiscalMonthRows.map(function (r) {
            return { label: bsMonthShort[r.bs_month] || r.label, value: r.visit_count };
          })
        : buildFiscalMonthFallback(visits);
      Charts.renderLineChart(
        document.getElementById("repFiscalMonthChart"),
        fiscalMonthItems,
        { color: "#0d9488", pointColor: "#0f766e", showPointLabels: true }
      );

      // Duration distribution buckets.
      var durationRows = analytics.duration_buckets;
      var durationItems = durationRows && durationRows.length
        ? durationRows.map(function (r) { return { label: r.label, value: r.count }; })
        : buildDurationBucketsFallback(visits);
      Charts.renderHistogram(
        document.getElementById("repDurationChart"),
        durationItems,
        {
          color: "#d97706",
          padLeft: 36,
          formatValue: function (v) { return String(v); }
        }
      );

      var countryRows = analytics.country_distribution || [];
      var countryItems = countryRows.length
        ? countryRows.slice(0, 10).map(function (r) {
            return { label: r.country || "Not specified", value: r.visit_count };
          })
        : groupCount(visits, function (v) { return v.country; }).slice(0, 10);
      Charts.renderHorizontalBars(
        document.getElementById("repCountryChart"),
        countryItems,
        { color: "#059669" }
      );

      if (user.role === "ADMIN") {
        var dirItems = analytics.directorate_distribution
          ? mapDistribution(
              analytics.directorate_distribution,
              function (r) { return r.directorate__name || "Not specified"; },
              function (r) { return r.visit_count; }
            )
          : groupCount(visits, function (v) { return v.sending_office; });
        Charts.renderHorizontalBars(
          document.getElementById("repDirChart"),
          dirItems
        );
      }

      if (analytics.ta_da_distribution) {
        Charts.renderTaDaCategories(
          document.getElementById("repTaDaChart"),
          analytics.ta_da_distribution
        );
      } else {
        Charts.renderTaDaSummary(document.getElementById("repTaDaChart"), visits);
      }

      var visitTypeItems = (analytics.visit_type_distribution || [])
        .filter(function (r) { return Number(r.count) > 0; })
        .map(function (r) { return { label: r.label || r.visit_type || "Unknown", value: Number(r.count) }; });
      if (!visitTypeItems.length) {
        visitTypeItems = groupCount(visits, function (v) {
          return v.visit_type_label || v.ta_da_category_label || "Unknown";
        });
      }
      Charts.renderHorizontalBars(
        document.getElementById("repVisitTypeChart"),
        visitTypeItems,
        { color: "#0f3d73" }
      );

      var freqItems = analytics.employee_visit_frequency
        ? mapDistribution(
            analytics.employee_visit_frequency.slice(0, 10),
            function (r) {
              return (
                (r.employee_id ? r.employee_id + " — " : "") +
                (r.full_name || "Unknown")
              );
            },
            function (r) { return r.visit_count; }
          )
        : groupCount(visits, function (v) {
            var eid = v.employee_eid || "";
            var name = v.employee_name || "Unknown";
            return (eid ? eid + " — " : "") + name;
          }).slice(0, 10);
      Charts.renderHorizontalBars(
        document.getElementById("repEmployeeFreqChart"),
        freqItems,
        { color: "#2563eb" }
      );

      var taProviderItems = groupCount(visits, function (v) {
        return formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v);
      });
      Charts.renderHorizontalBars(
        document.getElementById("repTaProviderChart"),
        taProviderItems,
        { color: "#0f3d73" }
      );

      var daProviderItems = groupCount(visits, function (v) {
        return formatProviderWithAgency(v.da_provider, v.da_provider_label, v);
      });
      Charts.renderHorizontalBars(
        document.getElementById("repDaProviderChart"),
        daProviderItems,
        { color: "#2563eb" }
      );

      var arrangementItems = analytics.sending_arrangement_distribution
        ? analytics.sending_arrangement_distribution
            .filter(function (r) { return Number(r.visit_count) > 0; })
            .map(function (r) { return { label: r.label || r.arrangement || "Unspecified", value: r.visit_count }; })
        : groupCount(visits, function (v) {
            return v.sending_arrangement_label || arrangementLabel(v.sending_arrangement);
          });
      Charts.renderHorizontalBars(
        document.getElementById("repArrangementChart"),
        arrangementItems,
        { color: "#7c3aed" }
      );

      var workingOfficeItems = analytics.working_office_distribution
        ? mapDistribution(
            analytics.working_office_distribution.slice(0, 10),
            function (r) { return r.working_office || "Not specified"; },
            function (r) { return r.visit_count; }
          )
        : groupCount(visits, function (v) { return v.working_office || "Not specified"; }).slice(0, 10);
      Charts.renderHorizontalBars(
        document.getElementById("repWorkingOfficeChart"),
        workingOfficeItems,
        { color: "#0d9488" }
      );

      var sendingOfficeItems = analytics.sending_office_distribution
        ? mapDistribution(
            analytics.sending_office_distribution.slice(0, 10),
            function (r) { return r.sending_office || "Not specified"; },
            function (r) { return r.visit_count; }
          )
        : groupCount(visits, function (v) { return v.sending_office || "Not specified"; }).slice(0, 10);
      Charts.renderHorizontalBars(
        document.getElementById("repSendingOfficeChart"),
        sendingOfficeItems,
        { color: "#d97706" }
      );

      var completedCount = Number(summary.completed_visits || 0);
      var ongoingCount = Number(summary.ongoing_visits || 0);
      var upcomingCount = Number(summary.upcoming_visits || 0);
      if (!analytics.summary) {
        completedCount = 0; ongoingCount = 0; upcomingCount = 0;
        visits.forEach(function (v) {
          var st = v.status || Store.getVisitStatus(v);
          if (st === "Completed") completedCount++;
          else if (st === "Ongoing") ongoingCount++;
          else if (st === "Upcoming") upcomingCount++;
        });
      }
      var statusItems = [
        { label: "Completed", value: completedCount },
        { label: "Ongoing", value: ongoingCount },
        { label: "Upcoming", value: upcomingCount }
      ].filter(function (item) { return item.value > 0; });
      Charts.renderVerticalBarChart(
        document.getElementById("repStatusChart"),
        statusItems,
        { color: "#475569" }
      );

      // BI scorecards and tables.
      renderCountryTable(analytics.country_distribution || [], totalVisits);
      renderFyScorecard(analytics.fiscal_year_comparison || [], totalVisits);
      renderAgencyTable(analytics.agency_distribution || []);
      renderDataQuality(analytics.data_quality);
      var dirScoreCard = document.getElementById("repDirectorateScorecardCard");
      if (user.role === "ADMIN") {
        if (dirScoreCard) dirScoreCard.style.display = "";
        renderDirectorateScorecard(analytics.directorate_distribution || []);
      } else if (dirScoreCard) {
        dirScoreCard.style.display = "none";
      }

      var upcomingBody = document.getElementById("repUpcomingContainer");
      var upcomingPill = document.getElementById("repUpcomingPill");
      var upcomingList = visits
        .filter(function (v) {
          return (v.status || Store.getVisitStatus(v)) !== "Completed";
        })
        .sort(function (a, b) {
          return String(a.visit_from || "").localeCompare(String(b.visit_from || ""));
        });
      if (upcomingPill) upcomingPill.textContent = upcomingList.length + " visit(s)";
      if (upcomingList.length === 0) {
        upcomingBody.innerHTML =
          '<div class="empty-state"><strong>No upcoming or ongoing visits</strong>No scheduled departures match the selected filters.</div>';
      } else {
        var todayUtc = Date.UTC(
          Number(Store.todayIso().slice(0, 4)),
          Number(Store.todayIso().slice(5, 7)) - 1,
          Number(Store.todayIso().slice(8, 10))
        );
        upcomingBody.innerHTML =
          '<div class="table-box"><table><thead><tr><th>Employee</th><th>Sending Office</th><th>Country</th><th>From - To</th><th>Days to go</th><th>Status</th></tr></thead><tbody>' +
          upcomingList
            .map(function (v) {
              var st = v.status || Store.getVisitStatus(v);
              var cls = st === "Upcoming" ? "badge-upcoming" : "badge-ongoing";
              var daysToGo = "In progress";
              if (v.visit_from) {
                var parts = String(v.visit_from).split("-");
                var fromMs = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                var diff = Math.round((fromMs - todayUtc) / 86400000);
                if (!isNaN(diff)) {
                  daysToGo = st === "Upcoming" ? (diff <= 0 ? "Today" : diff + " day" + (diff === 1 ? "" : "s")) : "In progress";
                }
              }
              return (
                "<tr>" +
                "<td><strong>" +
                Store.escapeHtml((v.employee_eid ? v.employee_eid + " — " : "") + (v.employee_name || "-")) +
                "</strong></td>" +
                "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
                "<td>" + Store.escapeHtml(v.country) + "</td>" +
                "<td>" + Store.escapeHtml((v.visit_from || "") + " to " + (v.visit_to || "")) + "</td>" +
                "<td>" + Store.escapeHtml(daysToGo) + "</td>" +
                '<td><span class="badge ' + cls + '">' + Store.escapeHtml(st) + "</span></td>" +
                "</tr>"
              );
            })
            .join("") +
          "</tbody></table></div>";
      }

      updateFilterSummary(visits.length);
      tablePage = 1;
      renderVisitLogTable();
    }

    async function applyFiltersAndRender() {
      var seq = ++requestSeq;
      updateFilterSummary();
      var query = Api.buildQuery(buildFilterParams());
      try {
        var analyticsPromise = Api.get("/dashboard/analytics/" + query).catch(function (error) {
          console.warn("Unable to load organization analytics breakdown:", error);
          return null;
        });
        var payload = await Api.get("/foreign-visits/" + query);
        var analytics = await analyticsPromise;
        if (seq !== requestSeq) return;
        var visits = Api.extractResults(payload).items.map(Api.mapVisit);
        lastFiltered = visits.slice();
        renderReport(visits, analytics);
      } catch (error) {
        if (seq !== requestSeq) return;
        showLoadError(error);
        if (reportBody) {
          reportBody.innerHTML =
            '<tr><td colspan="9"><div class="empty-state"><strong>Unable to load report data</strong>Please refresh the page or try again.</div></td></tr>';
        }
      }
    }

    async function downloadBackendExport(format) {
      if (lastFiltered.length === 0) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }
      try {
        var params = buildFilterParams();
        params.format = format;
        var response = await fetch(
          Api.baseUrl + "/foreign-visits/export/" + Api.buildQuery(params),
          { credentials: "include" }
        );
        if (!response.ok) {
          var errorText = await response.text();
          throw new Error(errorText || "Unable to export report.");
        }
        var blob = await response.blob();
        var disposition = response.headers.get("Content-Disposition") || "";
        var match = /filename="?([^";]+)"?/i.exec(disposition);
        var filename = match ? match[1] : "nea-foreign-visits." + format;
        var url = URL.createObjectURL(blob);
        var link = document.createElement("a");
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        window.NEAUI.showToast(
          format === "csv" ? "CSV report downloaded." : "Excel report downloaded.",
          "success"
        );
      } catch (error) {
        window.NEAUI.showToast(
          error.message || "Unable to export report.",
          "error"
        );
      }
    }

    var pdfBtn = document.getElementById("btnExportPdf");
    var csvBtn = document.getElementById("btnExportCsv");
    var excelBtn = document.getElementById("btnExportExcel");
    var printBtn = document.getElementById("btnPrintReport");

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
        downloadBackendExport("csv");
      });
    }

    if (excelBtn) {
      excelBtn.addEventListener("click", function () {
        downloadBackendExport("xls");
      });
    }

    if (printBtn) {
      printBtn.addEventListener("click", function () {
        window.print();
      });
    }

    if (tableSearchInput) {
      tableSearchInput.addEventListener("input", function () {
        tablePage = 1;
        renderVisitLogTable();
      });
    }

    if (toggleAdvancedBtn) {
      toggleAdvancedBtn.addEventListener("click", function () {
        setAdvancedReportFiltersOpen(advancedPanel ? advancedPanel.hidden : false);
      });
    }

    if (activeFilterChips) {
      activeFilterChips.addEventListener("click", function (event) {
        var chip = event.target.closest
          ? event.target.closest("[data-remove-report-filter]")
          : null;
        if (!chip) return;
        clearReportFilter(chip.getAttribute("data-remove-report-filter"));
        applyFiltersAndRender();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        clearAllReportFilters();
        setAdvancedReportFiltersOpen(false);
        applyFiltersAndRender();
      });
    }

    if (fiscalYearSelect) {
      fiscalYearSelect.addEventListener("change", updateFiscalYearHint);
    }

    [
      fromInput,
      toInput,
      employeeSelect,
      agencySelect,
      dirSelect,
      sendingOfficeSelect,
      workingOfficeSelect,
      countrySelect,
      fiscalYearSelect,
      durationSelect,
      taDaSelect,
      taProviderSelect,
      daProviderSelect
    ].forEach(function (el) {
      if (!el) return;
      el.addEventListener("change", applyFiltersAndRender);
    });

    try {
      await loadReferenceData();
    } catch (error) {
      showLoadError(error);
      if (reportBody) {
        reportBody.innerHTML =
          '<tr><td colspan="9"><div class="empty-state"><strong>Unable to load report data</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateFilters();
    updateFiscalYearHint();
    await applyFiltersAndRender();
  });
})(window);
