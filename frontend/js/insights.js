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
    window.NEAUI.showLoadError("report data", error);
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

  function providerLabel(code) {
    return window.NEAUI.providerLabel(code);
  }

  function formatProviderWithAgency(code, label, visit) {
    return window.NEAUI.formatProviderWithAgency(code, label, visit);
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
    var employeeHidden = document.getElementById("repEmployeeFilterId");
    var employeeComboEl = document.getElementById("repEmployeeFilterCombo");
    var agencySelect = document.getElementById("repAgencyFilter");
    var dirSelect = document.getElementById("repDirectorateFilter");
    var sendingOfficeSelect = document.getElementById("repSendingOfficeFilter");
    var workingOfficeSelect = document.getElementById("repWorkingOfficeFilter");
    var countryInput = document.getElementById("repCountryFilter");
    var countrySelect = document.getElementById("repCountryFilterValue");
    var countryComboEl = document.getElementById("repCountryFilterCombo");
    var countryCombo = window.NEAUI && window.NEAUI.initSearchableFilterCombo
      ? window.NEAUI.initSearchableFilterCombo({
          input: countryInput,
          hidden: countrySelect,
          list: countryComboEl,
          allLabel: "All Countries",
          onChange: function () {
            applyFiltersAndRender();
          }
        })
      : null;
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
    var lastAnalytics = {};
    var requestSeq = 0;
    var tablePage = 1;
    var TABLE_PAGE_SIZE = 25;
    var biTableSort = {
      employee: { key: "visit_count", dir: "desc" },
      country: { key: "visit_count", dir: "desc" },
      fy: { key: "fiscal_year", dir: "desc" },
      directorate: { key: "visit_count", dir: "desc" }
    };

    function formatAvgDays(val) {
      if (val === null || val === undefined || val === "" || isNaN(Number(val))) return "N/A";
      return Number(val).toFixed(1) + " d";
    }

    function resolveSponsorName(v) {
      if (!v) return "";
      var agency = String(v.agency_name || "").trim();
      if (agency) return agency;
      var manual = String(v.sponsor_agency_name || "").trim();
      if (manual) return manual;
      if (String(v.sending_arrangement || "").toUpperCase() === "ANOTHER_AGENCY") {
        var soa = String(v.sending_office_or_agency || "").trim();
        if (soa) return soa;
      }
      return "";
    }

    function resolveDirectorateName(v) {
      if (!v) return "";
      if (v.sending_office && String(v.sending_office).trim()) {
        return String(v.sending_office).trim();
      }
      if (v.directorateId != null) {
        for (var i = 0; i < directorates.length; i++) {
          if (String(directorates[i].id) === String(v.directorateId)) {
            return directorates[i].name || "";
          }
        }
      }
      if (user && user.role !== "ADMIN" && user.directorateName) {
        return String(user.directorateName);
      }
      return "";
    }

    function getCurrentFiscalYear() {
      return String((lastAnalytics && lastAnalytics.current_fiscal_year) || (options && options.current_fiscal_year) || "");
    }

    function sortBiRows(rows, tableKey, getter) {
      var st = biTableSort[tableKey];
      var copy = (rows || []).slice();
      if (!st) return copy;
      var mult = st.dir === "asc" ? 1 : -1;
      copy.sort(function (a, b) {
        var va = getter(a, st.key);
        var vb = getter(b, st.key);
        var aNull = va === null || va === undefined || va === "";
        var bNull = vb === null || vb === undefined || vb === "";
        if (aNull && bNull) return 0;
        if (aNull) return 1;
        if (bNull) return -1;
        if (typeof va === "number" && typeof vb === "number") {
          return (va - vb) * mult;
        }
        return String(va).localeCompare(String(vb)) * mult;
      });
      return copy;
    }

    function biSortTh(tableKey, colKey, label) {
      var st = biTableSort[tableKey] || {};
      var active = st.key === colKey;
      var arrow = active ? (st.dir === "asc" ? "▲" : "▼") : "⇅";
      return (
        '<th><button type="button" class="bi-sort-btn' + (active ? " is-active" : "") +
        '" data-bi-sort-table="' + Store.escapeHtml(tableKey) +
        '" data-bi-sort-key="' + Store.escapeHtml(colKey) + '">' +
        Store.escapeHtml(label) + '<span class="sort-ind">' + arrow + "</span></button></th>"
      );
    }

    function bindBiSortHeaders(container, tableKey, reRenderFn) {
      if (!container) return;
      var btns = container.querySelectorAll("[data-bi-sort-table='" + tableKey + "']");
      for (var i = 0; i < btns.length; i++) {
        btns[i].addEventListener("click", function () {
          var key = this.getAttribute("data-bi-sort-key");
          var st = biTableSort[tableKey];
          if (st.key === key) {
            st.dir = st.dir === "asc" ? "desc" : "asc";
          } else {
            st.key = key;
            st.dir = (key === "country" || key === "full_name" || key === "employee_id" || key === "directorate_name" || key === "most_visited_country") ? "asc" : "desc";
          }
          reRenderFn();
        });
      }
    }

    // --- Typeable Employee filter combo (type EID/name or pick from list) ---
    var reportEmployeeItems = [];
    var reportEmployeeFiltered = [];
    var reportEmployeeActiveIndex = -1;
    var reportEmployeeComboOpen = false;

    function compactEmployeeText(value) {
      return String(value || "")
        .toLowerCase()
        .replace(/[_\-—–]+/g, " ")
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    }

    function employeeItemMatches(item, query) {
      if (!query) return true;
      var q = compactEmployeeText(query);
      return (
        compactEmployeeText(item.label).indexOf(q) !== -1 ||
        compactEmployeeText(item.eid).indexOf(q) !== -1 ||
        compactEmployeeText(item.name).indexOf(q) !== -1
      );
    }

    function renderReportEmployeeCombo() {
      if (!employeeComboEl) return;
      employeeComboEl.innerHTML = "";
      if (!reportEmployeeFiltered.length) {
        reportEmployeeComboOpen = false;
        employeeComboEl.classList.remove("open");
        return;
      }
      var fragment = document.createDocumentFragment();
      reportEmployeeFiltered.forEach(function (item, idx) {
        var div = document.createElement("div");
        div.className = "combo-item" + (idx === reportEmployeeActiveIndex ? " selected" : "");
        div.setAttribute("role", "option");
        div.setAttribute("title", item.label);
        div.textContent = item.label;
        div.addEventListener("mousedown", function (e) {
          e.preventDefault();
          selectReportEmployee(item);
        });
        div.addEventListener("click", function (e) {
          e.preventDefault();
          if (reportEmployeeComboOpen) selectReportEmployee(item);
        });
        fragment.appendChild(div);
      });
      employeeComboEl.appendChild(fragment);
      employeeComboEl.classList.add("open");
      reportEmployeeComboOpen = true;
    }

    function filterReportEmployeeCombo(showAll) {
      var q = employeeSelect ? employeeSelect.value : "";
      var matches = (reportEmployeeItems || []).filter(function (item) {
        return showAll || employeeItemMatches(item, q);
      });
      reportEmployeeFiltered = matches;
      reportEmployeeActiveIndex = -1;
      renderReportEmployeeCombo();
    }

    function openReportEmployeeCombo() {
      if (!employeeSelect || !employeeComboEl) return;
      var q = String(employeeSelect.value || "").trim();
      // If a valid employee is already selected, show all so it can be swapped.
      filterReportEmployeeCombo(!q || (employeeHidden && employeeHidden.value));
    }

    function closeReportEmployeeCombo() {
      if (!employeeComboEl) return;
      employeeComboEl.classList.remove("open");
      reportEmployeeComboOpen = false;
      reportEmployeeActiveIndex = -1;
    }

    function findReportEmployeeItem(text, strict) {
      var q = compactEmployeeText(text);
      if (!q) return null;
      var list = reportEmployeeItems || [];
      var i;
      for (i = 0; i < list.length; i++) {
        if (compactEmployeeText(list[i].eid) === q) return list[i];
      }
      for (i = 0; i < list.length; i++) {
        if (compactEmployeeText(list[i].label) === q || compactEmployeeText(list[i].name) === q) {
          return list[i];
        }
      }
      if (strict) return false;
      var matches = list.filter(function (item) {
        return employeeItemMatches(item, text);
      });
      return matches.length === 1 ? matches[0] : null;
    }

    function selectReportEmployee(item) {
      if (!item) return;
      if (employeeSelect) employeeSelect.value = item.label;
      if (employeeHidden) employeeHidden.value = String(item.value);
      closeReportEmployeeCombo();
      applyFiltersAndRender();
    }

    function clearReportEmployeeFilter() {
      if (employeeSelect) employeeSelect.value = "";
      if (employeeHidden) employeeHidden.value = "";
      closeReportEmployeeCombo();
    }

    function commitReportEmployeeInput() {
      var raw = employeeSelect ? String(employeeSelect.value || "").trim() : "";
      var prev = employeeHidden ? employeeHidden.value : "";
      if (!raw) {
        if (prev) {
          if (employeeHidden) employeeHidden.value = "";
          applyFiltersAndRender();
        }
        closeReportEmployeeCombo();
        return;
      }
      var match = findReportEmployeeItem(raw, false);
      if (match) {
        var val = String(match.value);
        if (employeeSelect) employeeSelect.value = match.label;
        if (employeeHidden) employeeHidden.value = val;
        closeReportEmployeeCombo();
        if (val !== prev) applyFiltersAndRender();
      } else {
        if (employeeSelect) employeeSelect.value = "";
        if (employeeHidden) employeeHidden.value = "";
        closeReportEmployeeCombo();
        if (prev) applyFiltersAndRender();
      }
    }

    function initReportEmployeeCombo() {
      if (!employeeSelect || !employeeComboEl) return;
      employeeSelect.addEventListener("focus", function () {
        openReportEmployeeCombo();
      });
      employeeSelect.addEventListener("input", function () {
        if (employeeHidden) employeeHidden.value = "";
        filterReportEmployeeCombo(false);
      });
      employeeSelect.addEventListener("blur", function () {
        window.setTimeout(function () {
          if (document.activeElement === employeeSelect) return;
          commitReportEmployeeInput();
        }, 160);
      });
      employeeSelect.addEventListener("keydown", function (e) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (!reportEmployeeComboOpen) openReportEmployeeCombo();
          if (!reportEmployeeFiltered.length) return;
          reportEmployeeActiveIndex =
            reportEmployeeActiveIndex < reportEmployeeFiltered.length - 1
              ? reportEmployeeActiveIndex + 1
              : 0;
          renderReportEmployeeCombo();
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          if (!reportEmployeeComboOpen) openReportEmployeeCombo();
          if (!reportEmployeeFiltered.length) return;
          reportEmployeeActiveIndex =
            reportEmployeeActiveIndex > 0
              ? reportEmployeeActiveIndex - 1
              : reportEmployeeFiltered.length - 1;
          renderReportEmployeeCombo();
        } else if (e.key === "Enter") {
          e.preventDefault();
          if (reportEmployeeComboOpen && reportEmployeeActiveIndex >= 0 && reportEmployeeFiltered[reportEmployeeActiveIndex]) {
            selectReportEmployee(reportEmployeeFiltered[reportEmployeeActiveIndex]);
          } else {
            commitReportEmployeeInput();
          }
        } else if (e.key === "Escape") {
          closeReportEmployeeCombo();
        }
      });
      document.addEventListener("mousedown", function (e) {
        if (
          reportEmployeeComboOpen &&
          employeeComboEl &&
          !employeeComboEl.contains(e.target) &&
          e.target !== employeeSelect
        ) {
          closeReportEmployeeCombo();
        }
      });
    }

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
        pill.textContent = "Insights & Reports" + fy;
      }
    }

    function populateFilters() {
      reportEmployeeItems = employees.map(function (emp) {
        return {
          value: String(emp.id),
          label: emp.employee_id + " — " + emp.full_name,
          eid: emp.employee_id,
          name: emp.full_name
        };
      });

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
      var sourceCountries = visited.length > 0 ? visited : (options.countries || []).slice();
      var seenCountries = {};
      var countryItems = [];
      sourceCountries.forEach(function (c) {
        var clean = String(c || "").trim();
        if (!clean) return;
        var key = clean.toLowerCase();
        if (seenCountries[key]) return;
        seenCountries[key] = true;
        countryItems.push({ value: clean, label: clean });
      });
      countryItems.sort(function (a, b) {
        return a.label.localeCompare(b.label);
      });
      if (countryCombo) {
        countryCombo.setItems(countryItems);
      }

      var years = (options.fiscal_years || []).slice();
      if (options.current_fiscal_year && years.indexOf(options.current_fiscal_year) === -1) {
        years.push(options.current_fiscal_year);
      }
      years = years.filter(function (y, idx, arr) {
        return y && arr.indexOf(y) === idx;
      }).sort();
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

      if (employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL") {
        params.employee = employeeHidden.value;
      }
      if (agencySelect && agencySelect.value !== "ALL") params.agency = agencySelect.value;
      if (user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL") {
        params.directorate = dirSelect.value;
      }
      var repDeptId = document.getElementById("repDeptId");
      var repBranchId = document.getElementById("repBranchId");
      var repSubBranchId = document.getElementById("repSubBranchId");
      if (repDeptId && repDeptId.value) params.assigned_department = repDeptId.value;
      if (repBranchId && repBranchId.value) params.assigned_branch = repBranchId.value;
      if (repSubBranchId && repSubBranchId.value) params.assigned_sub_branch = repSubBranchId.value;
      if (sendingOfficeSelect && sendingOfficeSelect.value !== "ALL") {
        params.sending_office = sendingOfficeSelect.value;
      }
      if (workingOfficeSelect && workingOfficeSelect.value !== "ALL") {
        params.working_office = workingOfficeSelect.value;
      }
      if (countrySelect && countrySelect.value !== "ALL") {
        params.country_exact = countrySelect.value;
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
      if (key === "employee") {
        clearReportEmployeeFilter();
        return;
      }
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
      if (key === "country") {
        if (countryCombo) countryCombo.clear();
        else if (countrySelect) countrySelect.value = "ALL";
        return;
      }
      var selectMap = {
        fiscal_year: fiscalYearSelect,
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
      clearReportEmployeeFilter();
      if (countryCombo) countryCombo.clear();
      [
        agencySelect,
        dirSelect,
        sendingOfficeSelect,
        workingOfficeSelect,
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
          var sponsorText = resolveSponsorName(v) || (String(v.sending_arrangement || "").toUpperCase() === "OWN_OFFICE" ? ("NEA – " + officeLine) : "");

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
            (sponsorText ? '<span class="table-sub">Sponsor: ' + Store.escapeHtml(sponsorText) + "</span>" : "") +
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

      var employeesTravelled = Number(summary.total_employees_travelled || 0);
      var isSingleEmployee = employeesTravelled <= 1 || Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
      var isSmallData = total < 5 || employeesTravelled <= 1;
      var currentFy = (analytics && analytics.current_fiscal_year) || (options && options.current_fiscal_year) || "";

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
            ? Number(topCountry.share_pct)
            : Math.round((topCountry.visit_count / total) * 1000) / 10;
        add(
          "🌍",
          "Most visited destination",
          (topCountry.country || "N/A") + " leads with " + topCountry.visit_count + " visit" +
            (topCountry.visit_count === 1 ? "" : "s") +
            (countries.length > 1 ? " (" + countryPct.toFixed(1) + "% share)" : "") +
            " and " + (topCountry.total_days || 0) + " total day" + (topCountry.total_days === 1 ? "" : "s") + "."
        );
      }

      if (role === "ADMIN" && !isSingleEmployee) {
        var dirs = (analytics && analytics.directorate_distribution) || [];
        if (dirs.length >= 2) {
          var topDir = dirs[0];
          var dirPct =
            topDir.share_pct !== undefined
              ? Number(topDir.share_pct)
              : Math.round((topDir.visit_count / total) * 1000) / 10;
          add(
            "🏢",
            "Directorate with highest visits",
            (topDir.directorate__name || "N/A") + " accounts for " +
              topDir.visit_count + " visits (" + dirPct.toFixed(1) + "%) across " +
              (topDir.employee_count || 0) + " traveller" +
              (topDir.employee_count === 1 ? "" : "s") + "."
          );
        }
      }

      var comp = analytics && analytics.comparison;
      if (comp && comp.deltas && comp.deltas.total_visits_pct !== null && comp.deltas.total_visits_pct !== undefined && !isSingleEmployee) {
        var visitDelta = Number(comp.deltas.total_visits_pct);
        var dirWord = visitDelta > 0 ? "up" : visitDelta < 0 ? "down" : "flat";
        var partialNote = (comp.is_current_partial || comp.is_previous_partial) ? " (note: includes partial fiscal year)" : "";
        add(
          "📈",
          "Fiscal-year comparison",
          "FY " + comp.current_fiscal_year + (comp.is_current_partial ? " (partial)" : "") +
            " has " + total + " visit" + (total === 1 ? "" : "s") + ", " + dirWord + " " +
            Math.abs(visitDelta).toFixed(1) + "% versus FY " +
            comp.previous_fiscal_year + (comp.is_previous_partial ? " (partial)" : "") +
            " (" + comp.previous.total_visits + ")" + partialNote + "."
        );
      } else if (!isSingleEmployee) {
        var fyRows = (analytics && analytics.fiscal_year_comparison) || [];
        if (fyRows.length >= 2) {
          var latest = fyRows[fyRows.length - 1];
          var previous = fyRows[fyRows.length - 2];
          if (latest.growth_pct !== null && latest.growth_pct !== undefined) {
            var growth = Number(latest.growth_pct);
            var latestPartial = latest.is_partial || (currentFy && latest.fiscal_year && latest.fiscal_year !== "N/A" && latest.fiscal_year >= currentFy);
            add(
              "📈",
              "Fiscal-year comparison",
              "FY " + latest.fiscal_year + (latestPartial ? " (partial)" : "") +
                " recorded " + latest.visit_count + " visits, " +
                (growth >= 0 ? "up " : "down ") + Math.abs(growth).toFixed(1) + "% vs FY " +
                previous.fiscal_year + " (" + previous.visit_count + ")" +
                (latestPartial ? " — ongoing year is incomplete." : ".")
            );
          }
        }
      }

      var avgDuration = summary.avg_duration_days;
      if (avgDuration !== null && avgDuration !== undefined && Number(avgDuration) > 0) {
        add(
          "⏱️",
          "Average visit duration",
          "Average trip length is " + Number(avgDuration).toFixed(1) + " days (median " +
            (summary.median_duration_days || 0) + ", longest " +
            (summary.max_duration_days || 0) + ")."
        );
      }

      if (!isSingleEmployee) {
        var empFreq = (analytics && analytics.employee_visit_frequency) || [];
        if (empFreq.length && Number(empFreq[0].visit_count || 0) >= 2) {
          var topTrav = empFreq[0];
          add(
            "👤",
            "Most frequent traveller",
            (topTrav.employee_id ? topTrav.employee_id + " — " : "") +
              (topTrav.full_name || "N/A") + " made " + topTrav.visit_count +
              " visits (" + (topTrav.total_days || 0) + " total days across " +
              (topTrav.unique_countries || 0) + " countr" +
              (topTrav.unique_countries === 1 ? "y" : "ies") + ")."
          );
        }
        var repeatCount = Number(summary.repeat_travellers || 0);
        var oneTimeCount = Number(summary.one_time_travellers || 0);
        if (repeatCount + oneTimeCount >= 2) {
          add(
            "🔁",
            "Repeat travellers",
            repeatCount + " of " + (repeatCount + oneTimeCount) + " travellers (" +
              Number(summary.repeat_traveller_pct || 0).toFixed(1) + "%) made 2 or more foreign visits."
          );
        }
      }

      if (total >= 3) {
        var fiscalMonths = (analytics && analytics.fiscal_month_trends) || [];
        if (fiscalMonths.length) {
          var peakMonth = null;
          fiscalMonths.forEach(function (m) {
            if (!peakMonth || m.visit_count > peakMonth.visit_count) peakMonth = m;
          });
          if (peakMonth && peakMonth.visit_count > 0) {
            add(
              "📅",
              "Busiest fiscal month",
              peakMonth.label + (peakMonth.label_np ? " (" + peakMonth.label_np + ")" : "") +
                " recorded " + peakMonth.visit_count + " visits (" +
                Number(peakMonth.share_pct || 0).toFixed(1) + "% of selection)."
            );
          }
        }
      }

      var upcomingCount = Number(summary.upcoming_visits || 0);
      var ongoingCount = Number(summary.ongoing_visits || 0);
      if (upcomingCount + ongoingCount > 0) {
        add(
          "🛫",
          "Upcoming & ongoing visits",
          upcomingCount + " upcoming scheduled departure" + (upcomingCount === 1 ? "" : "s") +
            " and " + ongoingCount + " currently ongoing visit" + (ongoingCount === 1 ? "" : "s") + "."
        );
      }

      var taDa = (analytics && analytics.ta_da_distribution) || [];
      var topTaDa = null;
      taDa.forEach(function (row) {
        if (!topTaDa || Number(row.count) > Number(topTaDa.count)) topTaDa = row;
      });
      if (topTaDa && Number(topTaDa.count) > 0 && total >= 3) {
        var taDaPct = Math.round((Number(topTaDa.count) / total) * 1000) / 10;
        add(
          "💼",
          "Dominant TA / DA category",
          topTaDa.label + " covers " + topTaDa.count + " visits (" + taDaPct.toFixed(1) + "%)."
        );
      }

      var agencies = ((analytics && analytics.agency_distribution) || []).filter(function (a) {
        return a.agency_name && a.agency_name !== "Not specified";
      });
      if (agencies.length && total >= 3) {
        var topAgency = agencies[0];
        add(
          "🤝",
          "Top sponsor agency",
          topAgency.agency_name + " supported " + topAgency.visit_count + " visits (" +
            Number(topAgency.share_pct || 0).toFixed(1) + "%)" +
            (topAgency.agency_country ? " • " + topAgency.agency_country : "") + "."
        );
      }

      // Keep factual insights visible for a small selection, but do not add a
      // distracting warning card. Trend-only insights are already gated above.
      var warningHtml = "";

      container.innerHTML =
        warningHtml +
        items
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

    function countryVisitorsFallback(country) {
      var map = {};
      (lastFiltered || []).forEach(function (v) {
        if (String(v.country || "") !== String(country || "")) return;
        var key = v.employeeId != null ? String(v.employeeId) : (v.employee_eid || v.employee_name || "");
        if (!key) return;
        if (!map[key]) {
          map[key] = {
            id: v.employeeId,
            employee_id: v.employee_eid || "",
            full_name: v.employee_name || "Unknown",
            visit_count: 0
          };
        }
        map[key].visit_count++;
      });
      return Object.keys(map).map(function (k) { return map[k]; });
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
      var sorted = sortBiRows(rows, "country", function (r, key) {
        if (key === "country") return r.country || "";
        if (key === "visit_count") return Number(r.visit_count || 0);
        if (key === "employee_count") return Number(r.employee_count || 0);
        if (key === "total_days") return Number(r.total_days || 0);
        if (key === "avg_duration_days") {
          return r.avg_duration_days === null || r.avg_duration_days === undefined ? null : Number(r.avg_duration_days);
        }
        return "";
      });
      var top = sorted.slice(0, 10);
      if (pill) pill.textContent = "Top " + top.length + " of " + rows.length;
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>#</th>" +
        biSortTh("country", "country", "Country") +
        "<th>Who Visited</th>" +
        biSortTh("country", "visit_count", "Visits") +
        biSortTh("country", "employee_count", "Employees") +
        biSortTh("country", "total_days", "Total Days") +
        biSortTh("country", "avg_duration_days", "Avg Trip") +
        "</tr></thead><tbody>";
      top.forEach(function (r, idx) {
        var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
        var avgStr = formatAvgDays(r.avg_duration_days);
        var visitors = (r.employees && r.employees.length) ? r.employees : countryVisitorsFallback(r.country);
        var visitorHtml = "N/A";
        if (visitors.length) {
          var allLabels = visitors.map(function (e) {
            return (e.employee_id ? e.employee_id + " — " : "") + (e.full_name || "N/A");
          });
          var shown = allLabels.slice(0, 6);
          var extra = allLabels.length - shown.length;
          visitorHtml =
            '<div class="traveller-list" title="' + Store.escapeHtml(allLabels.join(", ")) + '">' +
            shown.map(function (label) {
              return '<span class="traveller-chip">' + Store.escapeHtml(label) + "</span>";
            }).join("") +
            (extra > 0 ? '<span class="traveller-chip traveller-chip-more">+' + extra + " more</span>" : "") +
            "</div>";
        }
        html +=
          "<tr><td>" + (idx + 1) + "</td>" +
          "<td><strong>" + Store.escapeHtml(r.country || "N/A") + "</strong></td>" +
          "<td>" + visitorHtml + "</td>" +
          renderShareCell(r.visit_count, pct, "#1d4ed8") +
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + avgStr + "</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
      bindBiSortHeaders(container, "country", function () {
        renderCountryTable(rows, totalVisits);
      });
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
      var currentFy = getCurrentFiscalYear();
      var ordered = sortBiRows(rows, "fy", function (r, key) {
        if (key === "fiscal_year") return r.fiscal_year || "";
        if (key === "visit_count") return Number(r.visit_count || 0);
        if (key === "growth_pct") return r.growth_pct === null || r.growth_pct === undefined ? null : Number(r.growth_pct);
        if (key === "employee_count") return Number(r.employee_count || 0);
        if (key === "total_days") return Number(r.total_days || 0);
        if (key === "unique_countries") return Number(r.unique_countries || 0);
        return "";
      });
      if (pill) pill.textContent = rows.length + " year" + (rows.length === 1 ? "" : "s");
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        biSortTh("fy", "fiscal_year", "Fiscal Year") +
        biSortTh("fy", "visit_count", "Total Visits") +
        biSortTh("fy", "growth_pct", "Growth") +
        biSortTh("fy", "employee_count", "Employees") +
        biSortTh("fy", "total_days", "Total Days") +
        biSortTh("fy", "unique_countries", "Countries") +
        "<th>Avg Trip</th>" +
        "</tr></thead><tbody>";
      ordered.forEach(function (r) {
        var isPartial = Boolean(r.is_partial || (currentFy && r.fiscal_year && r.fiscal_year !== "N/A" && r.fiscal_year >= currentFy));
        var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
        var growthHtml = '<span class="bi-muted">—</span>';
        if (r.growth_pct !== null && r.growth_pct !== undefined && !isNaN(Number(r.growth_pct))) {
          var g = Number(r.growth_pct);
          var cls = g > 0 ? "bi-positive" : g < 0 ? "bi-negative" : "bi-muted";
          var titleNote = isPartial || r.prev_is_partial ? ' title="Compares partial (in-progress) fiscal year"' : "";
          growthHtml = '<span class="' + cls + '"' + titleNote + '>' + (g > 0 ? "+" : "") + g.toFixed(1) + "%" + (isPartial ? "*" : "") + "</span>";
        }
        html +=
          "<tr><td><strong>FY " + Store.escapeHtml(r.fiscal_year || "N/A") + "</strong>" +
          (isPartial ? '<span class="badge-partial-fy">Partial</span>' : "") + "</td>" +
          renderShareCell(r.visit_count, pct, "#059669") +
          "<td>" + growthHtml + "</td>" +
          "<td>" + (r.employee_count || 0) + "</td>" +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + (r.unique_countries || 0) + "</td>" +
          "<td>" + formatAvgDays(r.avg_duration_days) + "</td></tr>";
      });
      html += "</tbody></table></div>";
      if (rows.some(function (r) { return r.is_partial || (currentFy && r.fiscal_year && r.fiscal_year !== "N/A" && r.fiscal_year >= currentFy); })) {
        html += '<div class="field-hint" style="margin-top:6px;">* Partial indicates the current in-progress Nepali fiscal year; YoY growth may change as more visits occur.</div>';
      }
      container.innerHTML = html;
      bindBiSortHeaders(container, "fy", function () {
        renderFyScorecard(rows, totalVisits);
      });
    }

    function buildEmployeeSummaryFallback(visits) {
      var map = {};
      var total = (visits || []).length;
      (visits || []).forEach(function (v) {
        var key = v.employeeId != null ? String(v.employeeId) : (v.employee_eid || v.employee_name || "unknown");
        if (!map[key]) {
          map[key] = {
            id: v.employeeId,
            employee_id: v.employee_eid || "",
            full_name: v.employee_name || "N/A",
            designation: v.employee_designation || "",
            directorate_name: resolveDirectorateName(v),
            visit_count: 0,
            total_days: 0,
            recorded_duration_count: 0,
            countries: {}
          };
        }
        var e = map[key];
        e.visit_count += 1;
        if (v.duration_days !== null && v.duration_days !== undefined && v.duration_days !== "" && !isNaN(Number(v.duration_days))) {
          e.total_days += Number(v.duration_days);
          e.recorded_duration_count += 1;
        }
        if (v.country) e.countries[v.country] = (e.countries[v.country] || 0) + 1;
      });
      return Object.keys(map).map(function (k) {
        var e = map[k];
        var cList = Object.keys(e.countries).sort();
        return {
          id: e.id,
          employee_id: e.employee_id,
          full_name: e.full_name,
          designation: e.designation,
          directorate_name: e.directorate_name,
          visit_count: e.visit_count,
          total_days: e.total_days,
          recorded_duration_count: e.recorded_duration_count,
          unique_countries: cList.length,
          countries_visited: cList,
          share_pct: total ? Math.round((e.visit_count / total) * 1000) / 10 : 0,
          avg_duration_days: e.recorded_duration_count ? Math.round((e.total_days / e.recorded_duration_count) * 10) / 10 : null
        };
      });
    }

    function renderEmployeeSummaryTable(rows, totalVisits) {
      var container = document.getElementById("repEmployeeSummaryTable");
      var pill = document.getElementById("repEmployeeSummaryPill");
      if (!container) return;
      rows = rows || [];
      if (!rows.length) {
        container.innerHTML = '<div class="empty-state"><strong>No employee records</strong>No visits match the current filters.</div>';
        if (pill) pill.textContent = "0 employee(s)";
        return;
      }
      var sorted = sortBiRows(rows, "employee", function (r, key) {
        if (key === "full_name") return r.full_name || "";
        if (key === "employee_id") return r.employee_id || "";
        if (key === "directorate_name") return r.directorate_name || "";
        if (key === "visit_count") return Number(r.visit_count || 0);
        if (key === "unique_countries") return Number(r.unique_countries || 0);
        if (key === "total_days") return Number(r.total_days || 0);
        return "";
      });
      if (pill) pill.textContent = rows.length + " employee" + (rows.length === 1 ? "" : "s");
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        "<th>#</th>" +
        biSortTh("employee", "full_name", "Employee Name") +
        biSortTh("employee", "employee_id", "Employee ID") +
        biSortTh("employee", "directorate_name", "Directorate") +
        biSortTh("employee", "visit_count", "Total Visits") +
        biSortTh("employee", "unique_countries", "Countries Visited") +
        biSortTh("employee", "total_days", "Total Days Abroad") +
        "<th>Avg Trip</th>" +
        "</tr></thead><tbody>";
      sorted.forEach(function (r, idx) {
        var pct = r.share_pct !== undefined ? Number(r.share_pct) : (totalVisits ? (r.visit_count / totalVisits) * 100 : 0);
        var cList = Array.isArray(r.countries_visited) && r.countries_visited.length
          ? r.countries_visited.join(", ")
          : "N/A";
        html +=
          "<tr><td>" + (idx + 1) + "</td>" +
          "<td><strong>" + Store.escapeHtml(r.full_name || "N/A") + "</strong>" +
          (r.designation ? '<span class="table-sub">' + Store.escapeHtml(r.designation) + "</span>" : "") + "</td>" +
          "<td>" + Store.escapeHtml(r.employee_id || "N/A") + "</td>" +
          "<td>" + Store.escapeHtml(r.directorate_name || "N/A") + "</td>" +
          renderShareCell(r.visit_count, pct, "#2563eb") +
          "<td>" + Store.escapeHtml(cList) + "</td>" +
          "<td>" + (r.total_days || 0) + " d</td>" +
          "<td>" + formatAvgDays(r.avg_duration_days) + "</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
      bindBiSortHeaders(container, "employee", function () {
        renderEmployeeSummaryTable(rows, totalVisits);
      });
    }

    function renderAgencyTable(rows) {
      var container = document.getElementById("repAgencyTable");
      var pill = document.getElementById("repAgencyTablePill");
      if (!container) return;
      rows = (rows || []).filter(function (r) {
        return r.agency_name && r.agency_name !== "Not specified";
      });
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
          "<tr><td><strong>" + Store.escapeHtml(r.agency_name || "N/A") + "</strong>" +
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
      var sorted = sortBiRows(rows, "directorate", function (r, key) {
        if (key === "directorate_name") return r.directorate__name || "";
        if (key === "employee_count") return Number(r.employee_count || 0);
        if (key === "visit_count") return Number(r.visit_count || 0);
        if (key === "total_days") return Number(r.total_days || 0);
        if (key === "avg_duration_days") {
          return r.avg_duration_days === null || r.avg_duration_days === undefined ? null : Number(r.avg_duration_days);
        }
        if (key === "visits_per_employee") return Number(r.visits_per_employee || 0);
        if (key === "most_visited_country") return r.most_visited_country || "";
        return "";
      });
      if (pill) pill.textContent = rows.length + " directorate" + (rows.length === 1 ? "" : "s");
      var html =
        '<div class="table-box"><table class="bi-table"><thead><tr>' +
        biSortTh("directorate", "directorate_name", "Directorate") +
        biSortTh("directorate", "employee_count", "Employees Travelled") +
        biSortTh("directorate", "visit_count", "Total Visits") +
        biSortTh("directorate", "total_days", "Total Days") +
        biSortTh("directorate", "avg_duration_days", "Avg Trip") +
        biSortTh("directorate", "visits_per_employee", "Visits / Traveller") +
        biSortTh("directorate", "most_visited_country", "Most Visited Country") +
        "</tr></thead><tbody>";
      sorted.forEach(function (r) {
        html +=
          "<tr><td><strong>" + Store.escapeHtml(r.directorate__name || "N/A") + "</strong></td>" +
          "<td>" + (r.employee_count || 0) + "</td>" +
          renderShareCell(r.visit_count, r.share_pct !== undefined ? Number(r.share_pct) : 0, "#7c3aed") +
          "<td>" + (r.total_days || 0) + "</td>" +
          "<td>" + formatAvgDays(r.avg_duration_days) + "</td>" +
          "<td>" + (r.visits_per_employee !== undefined ? r.visits_per_employee : 0) + "</td>" +
          "<td>" + Store.escapeHtml(r.most_visited_country || "N/A") + "</td></tr>";
      });
      html += "</tbody></table></div>";
      container.innerHTML = html;
      bindBiSortHeaders(container, "directorate", function () {
        renderDirectorateScorecard(rows);
      });
    }

    function renderReport(visits, analytics) {
      analytics = analytics || {};
      var summary = analytics.summary || computeFallbackSummary(visits);
      var comparison = analytics.comparison || null;
      var activeFiltersForScope = getActiveReportFilters();
      var scopeLabel = activeFiltersForScope.length
        ? activeFiltersForScope.map(function (f) { return f.label + ": " + f.value; }).join(" • ")
        : (user.role === "ADMIN" ? "All organization data" : (user.directorateName || "Directorate data"));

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

      var isSingleEmployeeSelected = Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
      if (dirCompareCard) {
        dirCompareCard.style.display = user.role === "ADMIN" && !isSingleEmployeeSelected ? "" : "none";
      }
      if (user.role === "ADMIN" && !isSingleEmployeeSelected) {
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

      var departmentItems = analytics.department_distribution && analytics.department_distribution.length
        ? mapDistribution(
            analytics.department_distribution.slice(0, 10),
            function (r) { return r.name || "Unassigned / Legacy"; },
            function (r) { return r.visit_count; }
          )
        : groupCount(visits, function (v) {
            return v.assigned_department_name || "Unassigned / Legacy";
          }).slice(0, 10);
      Charts.renderHorizontalBars(
        document.getElementById("repDepartmentChart"),
        departmentItems,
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
      renderEmployeeSummaryTable(
        analytics.employee_summary && analytics.employee_summary.length
          ? analytics.employee_summary
          : buildEmployeeSummaryFallback(visits),
        totalVisits
      );
      var dirScoreCard = document.getElementById("repDirectorateScorecardCard");
      if (user.role === "ADMIN" && !isSingleEmployeeSelected) {
        if (dirScoreCard) dirScoreCard.style.display = "";
        renderDirectorateScorecard(analytics.directorate_distribution || []);
      } else if (dirScoreCard) {
        dirScoreCard.style.display = "none";
      }

      var deptBreakdownBody = document.getElementById("repDeptBreakdownBody");
      if (deptBreakdownBody) {
        var deptRows = (analytics && analytics.department_distribution) || [];
        deptBreakdownBody.innerHTML = deptRows.length
          ? deptRows.slice(0, 15).map(function (r) {
              return "<tr><td><strong>" + Store.escapeHtml(r.name) + "</strong></td><td>" + r.visit_count + "</td><td>" + r.employee_count + "</td><td>" + r.total_days + "</td></tr>";
            }).join("")
          : "<tr><td colspan='4'>No department data for current filters.</td></tr>";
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
        lastAnalytics = analytics || {};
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
        await window.NEAUI.downloadBlobResponse(
          "/foreign-visits/export/" + Api.buildQuery(params),
          "nea-foreign-visits." + format
        );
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

    var insightsPdfLoadPromise = null;
    function ensureInsightsPdfLoaded() {
      if (window.NEAInsightsPdf && typeof window.NEAInsightsPdf.generate === "function") {
        return Promise.resolve();
      }
      if (insightsPdfLoadPromise) return insightsPdfLoadPromise;
      insightsPdfLoadPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "js/insights-pdf.js?v=2";
        script.onload = function () {
          if (window.NEAInsightsPdf && typeof window.NEAInsightsPdf.generate === "function") {
            resolve();
          } else {
            reject(new Error("PDF generator module failed to initialize."));
          }
        };
        script.onerror = function () {
          reject(new Error("Failed to load PDF generator module."));
        };
        document.head.appendChild(script);
      });
      return insightsPdfLoadPromise;
    }

    async function generateStructuredPdfReport() {
      try {
        await ensureInsightsPdfLoaded();
        await window.NEAInsightsPdf.generate({
          Store: Store,
          lastFiltered: lastFiltered,
          lastAnalytics: lastAnalytics,
          user: user,
          pdfBtn: pdfBtn,
          employeeHidden: employeeHidden,
          dirSelect: dirSelect,
          fiscalYearSelect: fiscalYearSelect,
          getCurrentFiscalYear: getCurrentFiscalYear,
          getActiveReportFilters: getActiveReportFilters,
          buildMonthly: buildMonthly,
          buildAnnual: buildAnnual,
          buildFiscalMonthFallback: buildFiscalMonthFallback,
          buildDurationBucketsFallback: buildDurationBucketsFallback,
          formatProviderWithAgency: formatProviderWithAgency,
          providerLabel: providerLabel,
          arrangementLabel: arrangementLabel,
          resolveDirectorateName: resolveDirectorateName,
          resolveSponsorName: resolveSponsorName
        });
      } catch (error) {
        console.error("Unable to generate PDF:", error);
        window.NEAUI.showToast(error.message || "Unable to generate PDF report.", "error");
      }
    }

    if (pdfBtn) {
      pdfBtn.addEventListener("click", generateStructuredPdfReport);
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
      tableSearchInput.addEventListener("input", window.NEAUI.debounce(function () {
        tablePage = 1;
        renderVisitLogTable();
      }, 180));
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

    // 3-Menu View Switcher (Executive Insights / Tabular Data / Graph)
    var insightsTabNav = document.getElementById("insightsTabNav");
    var insightsTabBtns = insightsTabNav
      ? insightsTabNav.querySelectorAll("[data-insights-tab]")
      : [];
    var insightsTabPanels = document.querySelectorAll("[data-insights-panel]");

    function setInsightsTab(tabKey) {
      var target = tabKey || "executive";
      for (var i = 0; i < insightsTabBtns.length; i++) {
        var btn = insightsTabBtns[i];
        var isMatch = btn.getAttribute("data-insights-tab") === target;
        btn.classList.toggle("active", isMatch);
        btn.setAttribute("aria-selected", isMatch ? "true" : "false");
      }
      for (var j = 0; j < insightsTabPanels.length; j++) {
        var panel = insightsTabPanels[j];
        var panelMatch = panel.getAttribute("data-insights-panel") === target;
        panel.classList.toggle("active", panelMatch);
      }
      try {
        window.sessionStorage.setItem("nea_insights_tab", target);
      } catch (e) {
        // Ignore storage errors
      }
    }

    if (insightsTabNav) {
      insightsTabNav.addEventListener("click", function (event) {
        var btn = event.target.closest
          ? event.target.closest("[data-insights-tab]")
          : null;
        if (!btn) return;
        setInsightsTab(btn.getAttribute("data-insights-tab"));
      });
      try {
        var savedTab = window.sessionStorage.getItem("nea_insights_tab");
        if (savedTab === "executive" || savedTab === "tabular" || savedTab === "graph") {
          setInsightsTab(savedTab);
        }
      } catch (e) {
        // Ignore storage errors
      }
    }

    initReportEmployeeCombo();
    [
      fromInput,
      toInput,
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

    if (window.NEAOrgCombo && document.getElementById("repDeptInput")) {
      try {
        var orgDepts = await Api.get("/employees/org/departments/?active_only=1");
        var orgBranches = await Api.get("/employees/org/branches/?active_only=1");
        var orgSubs = await Api.get("/employees/org/sub-branches/?active_only=1");
        var repSubCombo = window.NEAOrgCombo.attachCombo({
          inputId: "repSubBranchInput", hiddenId: "repSubBranchId", listId: "repSubBranchList",
          allLabel: "All Sub Branches",
          onChange: applyFiltersAndRender
        });
        var repBrCombo = window.NEAOrgCombo.attachCombo({
          inputId: "repBranchInput", hiddenId: "repBranchId", listId: "repBranchList",
          allLabel: "All Branches",
          onChange: function (brId) {
            repSubCombo.setValue("", "");
            repSubCombo.setItems(brId ? orgSubs.filter(function (s) { return String(s.branch) === String(brId); }) : orgSubs);
            applyFiltersAndRender();
          }
        });
        var repDeptCombo = window.NEAOrgCombo.attachCombo({
          inputId: "repDeptInput", hiddenId: "repDeptId", listId: "repDeptList",
          allLabel: "All Departments",
          onChange: function (deptId) {
            repBrCombo.setValue("", ""); repSubCombo.setValue("", "");
            repBrCombo.setItems(deptId ? orgBranches.filter(function (b) { return String(b.department) === String(deptId); }) : orgBranches);
            repSubCombo.setItems(orgSubs);
            applyFiltersAndRender();
          }
        });
        function syncRepOrgByDir() {
          var dId = user.role === "ADMIN" ? (dirSelect && dirSelect.value !== "ALL" ? dirSelect.value : "") : String(user.directorateId || "");
          repDeptCombo.setItems(dId ? orgDepts.filter(function (d) { return String(d.directorate) === String(dId); }) : orgDepts);
          repBrCombo.setItems(dId ? orgBranches.filter(function (b) { return String(b.directorate) === String(dId); }) : orgBranches);
          repSubCombo.setItems(dId ? orgSubs.filter(function (s) { return String(s.directorate) === String(dId); }) : orgSubs);
        }
        syncRepOrgByDir();
        if (dirSelect) dirSelect.addEventListener("change", function () {
          repDeptCombo.setValue("", ""); repBrCombo.setValue("", ""); repSubCombo.setValue("", "");
          syncRepOrgByDir();
        });
      } catch (e) {
        console.warn("Unable to load org hierarchy filters for insights:", e);
      }
    }

    await applyFiltersAndRender();

    /* ============================================================
       Scroll: close open combos only (lightweight, passive)
       ============================================================ */
    (function () {
      function closeCombos() {
        document.querySelectorAll(".combo-list.open").forEach(function (el) {
          el.classList.remove("open");
        });
      }

      if (window.addEventListener) {
        window.addEventListener("scroll", closeCombos, { passive: true });
      }
    })();
  });
})(window);
