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

    // =========================================================================
    // Executive PDF Report Generator (A4 Landscape, html2canvas + jsPDF)
    // Order: Header & KPIs -> Tabular Data (Visit Log, Employee Summaries,
    // Scorecards) -> Executive Insights -> Visualization Charts (new page).
    // Uses discrete page packing so rows and chart cards never get sliced.
    // =========================================================================
    function pdfEsc(value) {
      return Store.escapeHtml(value == null ? "" : String(value));
    }

    function pdfNiceTicks(maxVal, targetSteps) {
      var steps = targetSteps || 4;
      var safeMax = Math.max(1, Math.ceil(Number(maxVal) || 0));
      var step;
      if (safeMax <= steps) {
        step = 1;
        steps = safeMax;
      } else {
        step = Math.ceil(safeMax / steps);
        safeMax = step * steps;
      }
      var ticks = [];
      for (var i = 0; i <= steps; i++) ticks.push(i * step);
      return { max: safeMax, ticks: ticks };
    }

    function pdfLoadEmblemDataUrl() {
      return new Promise(function (resolve) {
        var settled = false;
        var timer = window.setTimeout(function () {
          if (!settled) {
            settled = true;
            resolve("");
          }
        }, 1500);
        var img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          try {
            var size = 128;
            var c = document.createElement("canvas");
            c.width = size;
            c.height = size;
            var ctx = c.getContext("2d");
            var ratio = Math.min(size / img.naturalWidth, size / img.naturalHeight);
            var dw = img.naturalWidth * ratio;
            var dh = img.naturalHeight * ratio;
            ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
            resolve(c.toDataURL("image/png"));
          } catch (e) {
            resolve("");
          }
        };
        img.onerror = function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve("");
        };
        img.src = "assets/nea-emblem.png";
      });
    }

    function pdfBuildVerticalBarSvg(items, options) {
      if (!items || !items.length) {
        return '<div style="padding:28px 8px;text-align:center;color:#64748b;font-size:10.5px;">No data available for this chart.</div>';
      }
      var opts = options || {};
      var color = opts.color || "#0f3d73";
      var isHist = !!opts.histogram;
      var w = 520;
      var h = 200;
      var labelCount = items.length;
      var maxLabelLen = 0;
      items.forEach(function (it) {
        var len = String(it.label || "").length;
        if (len > maxLabelLen) maxLabelLen = len;
      });
      var rotateLabels = labelCount > 8 || maxLabelLen > 8;
      var padL = 36;
      var padR = 14;
      var padT = 22;
      var padB = rotateLabels ? 50 : 32;
      var plotW = w - padL - padR;
      var plotH = h - padT - padB;

      var rawMax = 0;
      items.forEach(function (it) {
        var v = Number(it.value || 0);
        if (v > rawMax) rawMax = v;
      });
      var tickInfo = pdfNiceTicks(rawMax, 4);
      var maxVal = tickInfo.max;
      var step = plotW / Math.max(1, labelCount);
      var barW = isHist
        ? Math.max(10, Math.min(64, step - 4))
        : Math.max(12, Math.min(44, step * 0.6));

      var s = [];
      s.push(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
        '" viewBox="0 0 ' + w + " " + h +
        '" style="display:block;width:' + w + "px;height:" + h + 'px;max-width:100%;margin:0 auto;font-family:Helvetica,Arial,sans-serif;">'
      );

      // Grid lines & Y-axis ticks
      tickInfo.ticks.forEach(function (tickVal) {
        var gy = padT + plotH - (plotH * tickVal) / maxVal;
        s.push(
          '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) +
          '" y2="' + gy.toFixed(1) + '" stroke="' + (tickVal === 0 ? "#cbd5e1" : "#e2e8f0") +
          '" stroke-width="1" />'
        );
        s.push(
          '<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) +
          '" text-anchor="end" font-size="9.5" fill="#64748b">' + pdfEsc(tickVal) + "</text>"
        );
      });

      // Bars & labels
      var skipStep = labelCount > 14 ? Math.ceil(labelCount / 12) : 1;
      items.forEach(function (it, idx) {
        var val = Number(it.value || 0);
        var bh = val > 0 ? Math.max(2, (val / maxVal) * plotH) : 0;
        var bx = padL + idx * step + (step - barW) / 2;
        var by = padT + plotH - bh;
        var cx = bx + barW / 2;
        if (bh > 0) {
          s.push(
            '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) +
            '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) +
            '" rx="' + (isHist ? "2" : "4") + '" fill="' + color + '" />'
          );
        }
        s.push(
          '<text x="' + cx.toFixed(1) + '" y="' + (by - 5).toFixed(1) +
          '" text-anchor="middle" font-size="9.5" font-weight="bold" fill="#0f3d73">' +
          pdfEsc(val) + "</text>"
        );
        if (idx % skipStep === 0 || idx === labelCount - 1) {
          var lbl = String(it.label || "");
          if (lbl.length > 12) lbl = lbl.slice(0, 11) + "…";
          if (rotateLabels) {
            s.push(
              '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 10) +
              '" text-anchor="end" font-size="9" fill="#475569" transform="rotate(-32 ' +
              cx.toFixed(1) + " " + (padT + plotH + 10) + ')">' + pdfEsc(lbl) + "</text>"
            );
          } else {
            s.push(
              '<text x="' + cx.toFixed(1) + '" y="' + (padT + plotH + 15) +
              '" text-anchor="middle" font-size="9.5" fill="#475569">' + pdfEsc(lbl) + "</text>"
            );
          }
        }
      });

      s.push("</svg>");
      return s.join("");
    }

    function pdfBuildLineSvg(items, options) {
      if (!items || !items.length) {
        return '<div style="padding:28px 8px;text-align:center;color:#64748b;font-size:10.5px;">No trend data available for this chart.</div>';
      }
      var opts = options || {};
      var color = opts.color || "#0f3d73";
      var pointColor = opts.pointColor || color;
      var w = 520;
      var h = 200;
      var n = items.length;
      var maxLabelLen = 0;
      items.forEach(function (it) {
        var len = String(it.label || "").length;
        if (len > maxLabelLen) maxLabelLen = len;
      });
      var rotateLabels = n > 10 || maxLabelLen > 8;
      var padL = 36;
      var padR = 20;
      var padT = 22;
      var padB = rotateLabels ? 48 : 32;
      var plotW = w - padL - padR;
      var plotH = h - padT - padB;

      var rawMax = 0;
      items.forEach(function (it) {
        var v = Number(it.value || 0);
        if (v > rawMax) rawMax = v;
      });
      var tickInfo = pdfNiceTicks(rawMax, 4);
      var maxVal = tickInfo.max;
      var stepX = n > 1 ? plotW / (n - 1) : 0;

      var s = [];
      s.push(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
        '" viewBox="0 0 ' + w + " " + h +
        '" style="display:block;width:' + w + "px;height:" + h + 'px;max-width:100%;margin:0 auto;font-family:Helvetica,Arial,sans-serif;">'
      );

      // Grid lines & Y-axis ticks
      tickInfo.ticks.forEach(function (tickVal) {
        var gy = padT + plotH - (plotH * tickVal) / maxVal;
        s.push(
          '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) +
          '" y2="' + gy.toFixed(1) + '" stroke="' + (tickVal === 0 ? "#cbd5e1" : "#e2e8f0") +
          '" stroke-width="1" />'
        );
        s.push(
          '<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) +
          '" text-anchor="end" font-size="9.5" fill="#64748b">' + pdfEsc(tickVal) + "</text>"
        );
      });

      // Coordinates (single point centered)
      var pts = items.map(function (it, i) {
        var x = n === 1 ? padL + plotW / 2 : padL + i * stepX;
        var v = Number(it.value || 0);
        var y = padT + plotH - (v / maxVal) * plotH;
        return { x: x, y: y, value: v, label: String(it.label || "") };
      });

      // Subtle shaded area under line
      if (pts.length > 1) {
        var baseY = padT + plotH;
        var areaPts =
          pts[0].x.toFixed(1) + "," + baseY.toFixed(1) + " " +
          pts.map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ") + " " +
          pts[pts.length - 1].x.toFixed(1) + "," + baseY.toFixed(1);
        s.push('<polygon points="' + areaPts + '" fill="' + color + '" fill-opacity="0.10" />');
        s.push(
          '<polyline points="' +
          pts.map(function (p) { return p.x.toFixed(1) + "," + p.y.toFixed(1); }).join(" ") +
          '" fill="none" stroke="' + color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />'
        );
      }

      var skipLbl = n > 14 ? Math.ceil(n / 10) : 1;
      var skipVal = n > 16 ? Math.ceil(n / 10) : 1;
      pts.forEach(function (p, i) {
        s.push(
          '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) +
          '" r="3.6" fill="' + pointColor + '" stroke="#ffffff" stroke-width="1.5" />'
        );
        if (i % skipVal === 0 || i === n - 1 || p.value === rawMax) {
          s.push(
            '<text x="' + p.x.toFixed(1) + '" y="' + (p.y - 7).toFixed(1) +
            '" text-anchor="middle" font-size="9" font-weight="bold" fill="#0f3d73">' +
            pdfEsc(p.value) + "</text>"
          );
        }
        if (i % skipLbl === 0 || i === n - 1) {
          var lbl = p.label.length > 10 ? p.label.slice(0, 9) + "…" : p.label;
          if (rotateLabels) {
            s.push(
              '<text x="' + p.x.toFixed(1) + '" y="' + (padT + plotH + 10) +
              '" text-anchor="end" font-size="8.8" fill="#475569" transform="rotate(-32 ' +
              p.x.toFixed(1) + " " + (padT + plotH + 10) + ')">' + pdfEsc(lbl) + "</text>"
            );
          } else {
            s.push(
              '<text x="' + p.x.toFixed(1) + '" y="' + (padT + plotH + 15) +
              '" text-anchor="middle" font-size="9" fill="#475569">' + pdfEsc(lbl) + "</text>"
            );
          }
        }
      });

      s.push("</svg>");
      return s.join("");
    }

    function pdfBuildHorizontalBarsHtml(items, options) {
      var opts = options || {};
      var color = opts.color || "#0f3d73";
      var totalForShare = Number(opts.total || 0);
      if (!items || !items.length) {
        return '<div style="padding:18px 8px;text-align:center;color:#64748b;font-size:11px;">No data available for this breakdown.</div>';
      }
      var maxVal = 1;
      items.forEach(function (it) {
        var v = Number(it.value || 0);
        if (v > maxVal) maxVal = v;
      });
      return items
        .map(function (it, idx) {
          var val = Number(it.value || 0);
          var widthPct = val > 0 ? Math.max(3, Math.round((val / maxVal) * 100)) : 0;
          var shareText =
            totalForShare > 0
              ? val + " (" + ((val / totalForShare) * 100).toFixed(1) + "%)"
              : String(val);
          var mb = idx === items.length - 1 ? "0" : "7px";
          return (
            '<div style="margin-bottom:' + mb + ';">' +
            '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:3px;font-size:10px;line-height:1.25;">' +
            '<span style="color:#1e293b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:78%;">' + pdfEsc(it.label) + "</span>" +
            '<strong style="color:#0f3d73;white-space:nowrap;font-size:10px;">' + pdfEsc(shareText) + "</strong>" +
            "</div>" +
            '<div style="height:8px;background:#eef2f7;border-radius:999px;overflow:hidden;">' +
            '<div style="height:8px;width:' + widthPct + "%;background:" + color + ';border-radius:999px;"></div>' +
            "</div>" +
            "</div>"
          );
        })
        .join("");
    }

    function pdfBuildTaDaHtml(distribution) {
      var colors = {
        CAT_1: "#0f3d73",
        CAT_2: "#2563eb",
        CAT_3: "#059669",
        CAT_4: "#d97706",
        CAT_5: "#7c3aed",
        CAT_6: "#0d9488",
        UNCLASSIFIED: "#94a3b8"
      };
      var total = 0;
      (distribution || []).forEach(function (d) { total += Number(d.count || 0); });
      if (!total) {
        return '<div style="padding:18px 8px;text-align:center;color:#64748b;font-size:11px;">No TA/DA category records in the current selection.</div>';
      }
      var barParts = distribution
        .filter(function (d) { return Number(d.count || 0) > 0; })
        .map(function (d) {
          var pct = ((Number(d.count) / total) * 100).toFixed(2);
          return '<div style="width:' + pct + "%;background:" + (colors[d.category] || "#64748b") + ';height:16px;"></div>';
        })
        .join("");
      var legend = distribution
        .map(function (d, idx) {
          var cnt = Number(d.count || 0);
          var pct = ((cnt / total) * 100).toFixed(1);
          var col = colors[d.category] || "#64748b";
          var mb = idx === distribution.length - 1 ? "0" : "5px";
          return (
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:10px;line-height:1.3;margin-bottom:' + mb + ';">' +
            '<span style="color:#1e293b;display:flex;align-items:center;gap:6px;">' +
            '<span style="display:inline-block;width:9px;height:9px;border-radius:2px;background:' + col + ';flex:0 0 auto;"></span>' +
            pdfEsc(d.label) +
            "</span>" +
            '<strong style="color:#0f3d73;white-space:nowrap;">' + cnt + " (" + pct + "%)</strong>" +
            "</div>"
          );
        })
        .join("");
      return (
        '<div style="display:flex;overflow:hidden;border-radius:6px;background:#eef2f7;margin-bottom:11px;">' +
        barParts +
        "</div>" +
        legend
      );
    }

    function pdfBuildTaDaFallback(visits) {
      var counts = {
        CAT_1: 0, CAT_2: 0, CAT_3: 0, CAT_4: 0, CAT_5: 0, CAT_6: 0, UNCLASSIFIED: 0
      };
      (visits || []).forEach(function (v) {
        var cat = v.ta_da_category;
        if (!cat || cat === "UNCLASSIFIED") {
          if (v.ta_provider === "NEA" && v.da_provider === "NEA") cat = "CAT_1";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "NEA") cat = "CAT_2";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "OTHER_AGENCY") cat = "CAT_3";
          else if (v.ta_provider === "NONE" && v.da_provider === "NEA") cat = "CAT_4";
          else if (v.ta_provider === "NEA" && v.da_provider === "NONE") cat = "CAT_5";
          else if (v.ta_provider === "NONE" && v.da_provider === "NONE") cat = "CAT_6";
          else cat = "UNCLASSIFIED";
        }
        counts[cat] = (counts[cat] || 0) + 1;
      });
      return [
        { category: "CAT_1", label: "Category 1 (TA: NEA, DA: NEA)", count: counts.CAT_1 },
        { category: "CAT_2", label: "Category 2 (TA: Agency, DA: NEA)", count: counts.CAT_2 },
        { category: "CAT_3", label: "Category 3 (TA: Agency, DA: Agency)", count: counts.CAT_3 },
        { category: "CAT_4", label: "Category 4 (TA: Self, DA: NEA)", count: counts.CAT_4 },
        { category: "CAT_5", label: "Category 5 (TA: NEA, DA: Self)", count: counts.CAT_5 },
        { category: "CAT_6", label: "Category 6 (TA: Self, DA: Self)", count: counts.CAT_6 },
        { category: "UNCLASSIFIED", label: "Unclassified / Legacy", count: counts.UNCLASSIFIED }
      ];
    }

    function pdfFormatDays(val) {
      if (val === null || val === undefined || val === "" || isNaN(Number(val))) return "N/A";
      return Number(val) + " d";
    }

    function pdfFormatAvgDays(val) {
      if (val === null || val === undefined || val === "" || isNaN(Number(val))) return "N/A";
      return Number(val).toFixed(1) + " d";
    }

    function pdfSafeText(val) {
      var s = val === null || val === undefined ? "" : String(val).trim();
      return s ? s : "N/A";
    }

    function pdfSanitizeFilenamePart(val) {
      return String(val || "report")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "report";
    }

    function pdfComputeDataset(visits, currentFy) {
      var totalVisits = visits.length;
      var durations = [];
      var totalDays = 0;
      var completedCnt = 0;
      var ongoingCnt = 0;
      var upcomingCnt = 0;
      var empMap = {};
      var countryMap = {};
      var fyMap = {};
      var dirMap = {};
      var taDaMap = {};
      var taProvMap = {};
      var daProvMap = {};
      var visitTypeMap = {};
      var agencyMap = {};
      var monthlyMap = {};
      var bsMonthCounts = {};
      var NDL = window.NepaliDateLib;
      var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };

      visits.forEach(function (v) {
        var hasDur = v.duration_days !== null && v.duration_days !== undefined && v.duration_days !== "" && !isNaN(Number(v.duration_days));
        var dur = hasDur ? Number(v.duration_days) : null;
        if (hasDur) {
          durations.push(dur);
          totalDays += dur;
        }

        var st = v.status || Store.getVisitStatus(v);
        if (st === "Completed") completedCnt += 1;
        else if (st === "Ongoing") ongoingCnt += 1;
        else if (st === "Upcoming") upcomingCnt += 1;

        var empKey = v.employeeId != null ? String(v.employeeId) : (v.employee_eid || v.employee_name || "unknown");
        var dirName = resolveDirectorateName(v);
        if (!empMap[empKey]) {
          empMap[empKey] = {
            key: empKey,
            eid: String(v.employee_eid || "").trim(),
            name: String(v.employee_name || "").trim(),
            designation: String(v.employee_designation || "").trim(),
            directorate: dirName,
            office: String(v.working_office || "").trim(),
            totalVisits: 0,
            totalDays: 0,
            recordedDurCount: 0,
            countries: {},
            countryDays: {}
          };
        }
        var emp = empMap[empKey];
        if (!emp.directorate && dirName) emp.directorate = dirName;
        if (!emp.designation && v.employee_designation) emp.designation = String(v.employee_designation).trim();
        emp.totalVisits += 1;
        if (hasDur) {
          emp.totalDays += dur;
          emp.recordedDurCount += 1;
        }

        var country = String(v.country || "").trim();
        if (country) {
          emp.countries[country] = (emp.countries[country] || 0) + 1;
          emp.countryDays[country] = (emp.countryDays[country] || 0) + (hasDur ? dur : 0);

          if (!countryMap[country]) {
            countryMap[country] = {
              country: country,
              visit_count: 0,
              total_days: 0,
              recordedDurCount: 0,
              empSet: {}
            };
          }
          countryMap[country].visit_count += 1;
          if (hasDur) {
            countryMap[country].total_days += dur;
            countryMap[country].recordedDurCount += 1;
          }
          countryMap[country].empSet[empKey] = true;
        }

        var fy = String(v.fiscal_year || "").trim();
        var fyKey = fy || "N/A";
        if (!fyMap[fyKey]) {
          fyMap[fyKey] = {
            fiscal_year: fyKey,
            visit_count: 0,
            total_days: 0,
            recordedDurCount: 0,
            empSet: {},
            countrySet: {},
            is_partial: Boolean(currentFy && fy && fy >= currentFy)
          };
        }
        fyMap[fyKey].visit_count += 1;
        if (hasDur) {
          fyMap[fyKey].total_days += dur;
          fyMap[fyKey].recordedDurCount += 1;
        }
        fyMap[fyKey].empSet[empKey] = true;
        if (country) fyMap[fyKey].countrySet[country] = true;

        var dKey = dirName || "N/A";
        if (!dirMap[dKey]) {
          dirMap[dKey] = {
            directorate: dKey,
            visit_count: 0,
            total_days: 0,
            recordedDurCount: 0,
            empSet: {},
            countryCounts: {}
          };
        }
        dirMap[dKey].visit_count += 1;
        if (hasDur) {
          dirMap[dKey].total_days += dur;
          dirMap[dKey].recordedDurCount += 1;
        }
        dirMap[dKey].empSet[empKey] = true;
        if (country) dirMap[dKey].countryCounts[country] = (dirMap[dKey].countryCounts[country] || 0) + 1;

        var taCat = v.ta_da_category || "UNCLASSIFIED";
        if (taCat === "UNCLASSIFIED") {
          if (v.ta_provider === "NEA" && v.da_provider === "NEA") taCat = "CAT_1";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "NEA") taCat = "CAT_2";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "OTHER_AGENCY") taCat = "CAT_3";
          else if (v.ta_provider === "NONE" && v.da_provider === "NEA") taCat = "CAT_4";
          else if (v.ta_provider === "NEA" && v.da_provider === "NONE") taCat = "CAT_5";
          else if (v.ta_provider === "NONE" && v.da_provider === "NONE") taCat = "CAT_6";
        }
        taDaMap[taCat] = (taDaMap[taCat] || 0) + 1;

        var taLbl = formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v);
        if (taLbl && taLbl !== "Not specified") taProvMap[taLbl] = (taProvMap[taLbl] || 0) + 1;
        var daLbl = formatProviderWithAgency(v.da_provider, v.da_provider_label, v);
        if (daLbl && daLbl !== "Not specified") daProvMap[daLbl] = (daProvMap[daLbl] || 0) + 1;

        var vtLbl = String(v.visit_type_label || "").trim();
        if (vtLbl && vtLbl !== "Unclassified / Legacy") {
          visitTypeMap[vtLbl] = (visitTypeMap[vtLbl] || 0) + 1;
        }

        var sponsor = resolveSponsorName(v);
        if (sponsor) {
          agencyMap[sponsor] = (agencyMap[sponsor] || 0) + 1;
        }

        var ym = String(v.visit_from || "").slice(0, 7);
        if (ym.length === 7) monthlyMap[ym] = (monthlyMap[ym] || 0) + 1;

        if (NDL && NDL.adToBsInfo && v.visit_from) {
          var info = NDL.adToBsInfo(v.visit_from);
          if (info && info.month) bsMonthCounts[info.month] = (bsMonthCounts[info.month] || 0) + 1;
        }
      });

      durations.sort(function (a, b) { return a - b; });
      var avgDuration = durations.length ? Math.round((totalDays / durations.length) * 10) / 10 : null;
      var medianDuration = null;
      if (durations.length) {
        var mid = Math.floor(durations.length / 2);
        medianDuration = durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
      }
      var maxDuration = durations.length ? durations[durations.length - 1] : null;

      var empList = Object.keys(empMap).map(function (k) {
        var e = empMap[k];
        var cNames = Object.keys(e.countries).sort();
        var topC = null;
        var topCount = 0;
        var ties = [];
        cNames.forEach(function (c) {
          if (e.countries[c] > topCount) {
            topCount = e.countries[c];
            ties = [c];
          } else if (e.countries[c] === topCount) {
            ties.push(c);
          }
        });
        if (ties.length === 1) topC = ties[0] + " (" + topCount + ")";
        else if (ties.length > 1) topC = ties.slice(0, 3).join(", ") + " (" + topCount + " each)";
        return {
          key: e.key,
          eid: e.eid,
          name: e.name,
          designation: e.designation,
          directorate: e.directorate,
          office: e.office,
          totalVisits: e.totalVisits,
          totalDays: e.totalDays,
          recordedDurCount: e.recordedDurCount,
          avgDuration: e.recordedDurCount ? Math.round((e.totalDays / e.recordedDurCount) * 10) / 10 : null,
          countriesVisited: cNames,
          countryCount: cNames.length,
          countryMap: e.countries,
          countryDays: e.countryDays,
          mostVisitedCountry: topC,
          sharePct: totalVisits ? (e.totalVisits / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.totalVisits - a.totalVisits || b.totalDays - a.totalDays || a.name.localeCompare(b.name);
      });

      var repeatCount = empList.filter(function (e) { return e.totalVisits > 1; }).length;
      var repeatPct = empList.length ? (repeatCount / empList.length) * 100 : 0;

      var countryList = Object.keys(countryMap).map(function (k) {
        var c = countryMap[k];
        return {
          country: c.country,
          visit_count: c.visit_count,
          employee_count: Object.keys(c.empSet).length,
          total_days: c.total_days,
          recordedDurCount: c.recordedDurCount,
          avg_duration_days: c.recordedDurCount ? Math.round((c.total_days / c.recordedDurCount) * 10) / 10 : null,
          share_pct: totalVisits ? (c.visit_count / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.visit_count - a.visit_count || b.total_days - a.total_days || a.country.localeCompare(b.country);
      });

      var fyAsc = Object.keys(fyMap).filter(function (k) { return k !== "N/A"; }).sort();
      if (fyMap["N/A"]) fyAsc.push("N/A");
      var prevFyVisits = null;
      var prevFyPartial = false;
      var fyListAsc = fyAsc.map(function (k) {
        var f = fyMap[k];
        var growth = prevFyVisits ? ((f.visit_count - prevFyVisits) / prevFyVisits) * 100 : null;
        var out = {
          fiscal_year: f.fiscal_year,
          visit_count: f.visit_count,
          employee_count: Object.keys(f.empSet).length,
          unique_countries: Object.keys(f.countrySet).length,
          total_days: f.total_days,
          recordedDurCount: f.recordedDurCount,
          avg_duration_days: f.recordedDurCount ? Math.round((f.total_days / f.recordedDurCount) * 10) / 10 : null,
          share_pct: totalVisits ? (f.visit_count / totalVisits) * 100 : 0,
          growth_pct: growth,
          is_partial: f.is_partial,
          prev_is_partial: prevFyPartial
        };
        if (k !== "N/A") {
          prevFyVisits = f.visit_count;
          prevFyPartial = f.is_partial;
        }
        return out;
      });

      var dirList = Object.keys(dirMap).map(function (k) {
        var d = dirMap[k];
        var empCount = Object.keys(d.empSet).length;
        var topC = "N/A";
        var topCnt = 0;
        Object.keys(d.countryCounts).sort().forEach(function (c) {
          if (d.countryCounts[c] > topCnt) {
            topCnt = d.countryCounts[c];
            topC = c;
          }
        });
        return {
          directorate: d.directorate,
          visit_count: d.visit_count,
          employee_count: empCount,
          total_days: d.total_days,
          recordedDurCount: d.recordedDurCount,
          avg_duration_days: d.recordedDurCount ? Math.round((d.total_days / d.recordedDurCount) * 10) / 10 : null,
          visits_per_employee: empCount ? Math.round((d.visit_count / empCount) * 10) / 10 : 0,
          most_visited_country: topC,
          share_pct: totalVisits ? (d.visit_count / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.visit_count - a.visit_count || b.total_days - a.total_days || a.directorate.localeCompare(b.directorate);
      });

      var taDaLabels = {
        CAT_1: "Category 1 (TA: NEA, DA: NEA)",
        CAT_2: "Category 2 (TA: Agency, DA: NEA)",
        CAT_3: "Category 3 (TA: Agency, DA: Agency)",
        CAT_4: "Category 4 (TA: Self, DA: NEA)",
        CAT_5: "Category 5 (TA: NEA, DA: Self)",
        CAT_6: "Category 6 (TA: Self, DA: Self)",
        UNCLASSIFIED: "Unclassified / Legacy"
      };
      var taDaDist = ["CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6", "UNCLASSIFIED"]
        .filter(function (k) { return (taDaMap[k] || 0) > 0; })
        .map(function (k) {
          return {
            category: k,
            label: taDaLabels[k],
            count: taDaMap[k],
            share_pct: totalVisits ? (taDaMap[k] / totalVisits) * 100 : 0
          };
        });

      function mapToSortedItems(obj, limit) {
        var arr = Object.keys(obj).map(function (k) {
          return { label: k, value: obj[k] };
        }).sort(function (a, b) { return b.value - a.value || a.label.localeCompare(b.label); });
        return limit ? arr.slice(0, limit) : arr;
      }

      var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      var monthlyItems = Object.keys(monthlyMap).sort().map(function (ym) {
        var p = ym.split("-");
        return { label: (monthNames[parseInt(p[1], 10) - 1] || p[1]) + " '" + p[0].slice(2), value: monthlyMap[ym] };
      });

      var fyOrder = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
      var fiscalMonthItems = fyOrder.map(function (m) {
        return { label: bsMonthShort[m], value: bsMonthCounts[m] || 0 };
      });

      var durBuckets = [
        { label: "1-7 days", low: 1, high: 7 },
        { label: "8-14 days", low: 8, high: 14 },
        { label: "15-30 days", low: 15, high: 30 },
        { label: "31-60 days", low: 31, high: 60 },
        { label: "61+ days", low: 61, high: null }
      ].map(function (def) {
        var cnt = durations.filter(function (d) {
          return def.high === null ? d >= def.low : d >= def.low && d <= def.high;
        }).length;
        return { label: def.label, value: cnt };
      });

      return {
        totalVisits: totalVisits,
        recordedDurCount: durations.length,
        totalDays: totalDays,
        avgDuration: avgDuration,
        medianDuration: medianDuration,
        maxDuration: maxDuration,
        completedCnt: completedCnt,
        ongoingCnt: ongoingCnt,
        upcomingCnt: upcomingCnt,
        repeatCount: repeatCount,
        repeatPct: repeatPct,
        employees: empList,
        countries: countryList,
        fiscalYearsAsc: fyListAsc,
        fiscalYearsDesc: fyListAsc.slice().reverse(),
        directorates: dirList,
        taDaDist: taDaDist,
        taProviders: mapToSortedItems(taProvMap, 8),
        daProviders: mapToSortedItems(daProvMap, 8),
        visitTypes: mapToSortedItems(visitTypeMap, 8),
        agencies: mapToSortedItems(agencyMap, 8),
        monthlyItems: monthlyItems,
        fiscalMonthItems: fiscalMonthItems,
        durationBuckets: durBuckets,
        hasPartialFy: fyListAsc.some(function (f) { return f.is_partial; })
      };
    }

    function pdfBuildInsightItems(ds, scope) {
      var out = [];
      function add(tag, color, title, text) {
        out.push({ tag: tag, color: color, title: title, text: text });
      }
      if (!ds.totalVisits) return out;

      if (ds.countries.length) {
        var topC = ds.countries[0];
        add(
          "DEST",
          "#059669",
          "Most Visited Destination",
          topC.country + " leads with " + topC.visit_count + " visit" + (topC.visit_count === 1 ? "" : "s") +
            (ds.countries.length > 1 ? " (" + topC.share_pct.toFixed(1) + "% share)" : "") +
            " and " + topC.total_days + " recorded day" + (topC.total_days === 1 ? "" : "s") + "."
        );
      }

      if (scope === "ADMIN" && ds.directorates.length >= 2) {
        var topD = ds.directorates[0];
        add(
          "DIR",
          "#7c3aed",
          "Highest-Volume Directorate",
          topD.directorate + " accounts for " + topD.visit_count + " visits (" +
            topD.share_pct.toFixed(1) + "%) across " + topD.employee_count + " traveller" +
            (topD.employee_count === 1 ? "" : "s") + "."
        );
      }

      if (ds.fiscalYearsAsc.length >= 2 && ds.employees.length >= 2) {
        var validFys = ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; });
        if (validFys.length >= 2) {
          var latest = validFys[validFys.length - 1];
          var prev = validFys[validFys.length - 2];
          if (latest.growth_pct !== null) {
            add(
              "FY",
              "#1d4ed8",
              "Fiscal-Year Comparison",
              "FY " + latest.fiscal_year + (latest.is_partial ? " (partial)" : "") +
                " has " + latest.visit_count + " visits, " +
                (latest.growth_pct >= 0 ? "up " : "down ") + Math.abs(latest.growth_pct).toFixed(1) +
                "% vs FY " + prev.fiscal_year + " (" + prev.visit_count + ")" +
                (latest.is_partial ? " — ongoing year is incomplete." : ".")
            );
          }
        }
      }

      if (ds.avgDuration !== null) {
        add(
          "DAYS",
          "#d97706",
          "Trip Duration Profile",
          "Average trip length is " + ds.avgDuration.toFixed(1) + " days (median " +
            (ds.medianDuration !== null ? ds.medianDuration + " d" : "N/A") +
            ", longest " + (ds.maxDuration !== null ? ds.maxDuration + " d" : "N/A") + ")."
        );
      }

      if (ds.employees.length >= 2) {
        var topEmp = ds.employees[0];
        if (topEmp.totalVisits >= 2) {
          add(
            "STAFF",
            "#0f3d73",
            "Most Frequent Traveller",
            (topEmp.eid ? topEmp.eid + " — " : "") + (topEmp.name || "N/A") +
              " made " + topEmp.totalVisits + " visits across " + topEmp.countryCount +
              " countr" + (topEmp.countryCount === 1 ? "y" : "ies") + "."
          );
        }
      }

      if (ds.upcomingCnt + ds.ongoingCnt > 0) {
        add(
          "UPCM",
          "#0d9488",
          "Upcoming & Ongoing Visits",
          ds.upcomingCnt + " upcoming and " + ds.ongoingCnt + " ongoing visit" +
            (ds.upcomingCnt + ds.ongoingCnt === 1 ? "" : "s") + " in the selected scope."
        );
      }

      if (ds.totalVisits >= 3) {
        var peakM = null;
        ds.fiscalMonthItems.forEach(function (m) {
          if (!peakM || m.value > peakM.value) peakM = m;
        });
        if (peakM && peakM.value > 0) {
          add(
            "PEAK",
            "#0d9488",
            "Busiest Fiscal Month",
            peakM.label + " recorded " + peakM.value + " visits (" +
              ((peakM.value / ds.totalVisits) * 100).toFixed(1) + "%)."
          );
        }
      }

      if (ds.agencies.length && ds.totalVisits >= 3) {
        var topAg = ds.agencies[0];
        add(
          "SPON",
          "#b45309",
          "Top Sponsor Agency",
          topAg.label + " supported " + topAg.value + " visits (" +
            ((topAg.value / ds.totalVisits) * 100).toFixed(1) + "%)."
        );
      }

      return out.slice(0, 8);
    }

    function pdfMakeSectionHeading(title, subtitle) {
      var div = document.createElement("div");
      div.style.cssText =
        "margin:0 0 7px 0;padding-bottom:4px;border-bottom:2px solid #0f3d73;display:flex;justify-content:space-between;align-items:baseline;gap:12px;";
      div.innerHTML =
        '<div style="font-size:12.5px;font-weight:bold;color:#0f3d73;letter-spacing:0.2px;">' + pdfEsc(title) + "</div>" +
        (subtitle
          ? '<div style="font-size:9px;color:#64748b;white-space:nowrap;">' + pdfEsc(subtitle) + "</div>"
          : "");
      return div;
    }

    function pdfMakeSubHeading(title, subtitle) {
      var div = document.createElement("div");
      div.style.cssText =
        "margin:0 0 5px 0;padding-bottom:3px;border-bottom:1.5px solid #cbd5e1;display:flex;justify-content:space-between;align-items:baseline;gap:10px;";
      div.innerHTML =
        '<div style="font-size:11px;font-weight:bold;color:#0f3d73;">' + pdfEsc(title) + "</div>" +
        (subtitle
          ? '<div style="font-size:8.6px;color:#64748b;white-space:nowrap;">' + pdfEsc(subtitle) + "</div>"
          : "");
      return div;
    }

    function pdfStatusBadgeHtml(status) {
      var bg = "#ecfdf5", fg = "#047857", bd = "#a7f3d0";
      if (status === "Upcoming") { bg = "#eff6ff"; fg = "#1d4ed8"; bd = "#bfdbfe"; }
      else if (status === "Ongoing") { bg = "#fef3c7"; fg = "#b45309"; bd = "#fde68a"; }
      return (
        '<span style="display:inline-block;padding:2px 6px;border-radius:999px;font-size:8px;font-weight:bold;background:' +
        bg + ";color:" + fg + ";border:1px solid " + bd + ';white-space:nowrap;">' +
        pdfEsc(status || "N/A") +
        "</span>"
      );
    }

    function pdfMakeChartCard(title, subtitle, bodyHtml) {
      var card = document.createElement("div");
      card.style.cssText =
        "background:#ffffff;border:1px solid #cbd5e1;border-radius:8px;padding:9px 11px;box-sizing:border-box;display:flex;flex-direction:column;";
      card.innerHTML =
        '<div style="margin-bottom:6px;padding-bottom:4px;border-bottom:1px solid #e2e8f0;">' +
        '<div style="font-size:11px;font-weight:bold;color:#0f3d73;margin:0 0 1px 0;">' + pdfEsc(title) + "</div>" +
        '<div style="font-size:8.5px;color:#64748b;margin:0;">' + pdfEsc(subtitle) + "</div>" +
        "</div>" +
        '<div style="flex:1;">' + bodyHtml + "</div>";
      return card;
    }

    function pdfMakeStyledTable(colDefs, headerHtml) {
      var table = document.createElement("table");
      table.style.cssText =
        "width:100%;border-collapse:collapse;table-layout:fixed;font-size:8.9px;line-height:1.3;color:#1e293b;";
      var colgroup = "<colgroup>" +
        colDefs.map(function (w) { return '<col style="width:' + w + ';" />'; }).join("") +
        "</colgroup>";
      table.innerHTML = colgroup + "<thead>" + headerHtml + "</thead><tbody></tbody>";
      return table;
    }

    function pdfTh(label, align) {
      return (
        '<th style="background:#0f3d73;color:#ffffff;font-weight:bold;font-size:8.4px;text-align:' +
        (align || "left") +
        ';padding:5px 6px;border:1px solid #0b2d55;word-wrap:break-word;">' +
        pdfEsc(label) +
        "</th>"
      );
    }

    function pdfTd(innerHtml, extraStyle) {
      return (
        '<td style="padding:4.5px 6px;border:1px solid #d5e0ed;vertical-align:top;word-wrap:break-word;overflow-wrap:anywhere;' +
        (extraStyle || "") +
        '">' +
        innerHtml +
        "</td>"
      );
    }

    function pdfMakeKpiStrip(kpiCards) {
      var strip = document.createElement("div");
      strip.style.cssText = "display:flex;gap:8px;width:100%;";
      strip.innerHTML = kpiCards
        .map(function (k) {
          return (
            '<div style="flex:1;min-width:0;background:#f8fbff;border:1px solid #cbd9ec;border-top:3px solid ' +
            k.accent +
            ';border-radius:6px;padding:7px 9px;">' +
            '<div style="font-size:7.9px;font-weight:bold;color:#64748b;text-transform:uppercase;letter-spacing:0.35px;margin-bottom:2px;">' + pdfEsc(k.label) + "</div>" +
            '<div style="font-size:15px;font-weight:bold;color:#0f172a;line-height:1.15;">' + pdfEsc(k.value) + "</div>" +
            (k.sub
              ? '<div style="font-size:8.1px;color:#64748b;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + pdfEsc(k.sub) + "</div>"
              : "") +
            "</div>"
          );
        })
        .join("");
      return strip;
    }

    function pdfMakeNotice(text) {
      var div = document.createElement("div");
      div.style.cssText =
        "background:#fffbeb;border:1px solid #fde68a;border-left:3.5px solid #d97706;border-radius:6px;padding:7px 10px;font-size:9px;color:#92400e;font-weight:600;";
      div.textContent = text;
      return div;
    }

    function pdfBuildCountryTableEl(countries, title, subtitle) {
      var wrap = document.createElement("div");
      wrap.style.cssText = "flex:1;min-width:0;";
      wrap.appendChild(pdfMakeSubHeading(title, subtitle));
      var table = pdfMakeStyledTable(
        ["7%", "33%", "13%", "14%", "16%", "17%"],
        "<tr>" + pdfTh("#", "center") + pdfTh("Country") + pdfTh("Visits", "center") +
          pdfTh("Share", "center") + pdfTh("Staff", "center") + pdfTh("Days", "center") + "</tr>"
      );
      table.querySelector("tbody").innerHTML = countries.slice(0, 12).map(function (r, idx) {
        return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
          pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
          pdfTd("<strong>" + pdfEsc(r.country) + "</strong>") +
          pdfTd(String(r.visit_count), "text-align:center;font-weight:bold;") +
          pdfTd(r.share_pct.toFixed(1) + "%", "text-align:center;color:#475569;") +
          pdfTd(String(r.employee_count), "text-align:center;") +
          pdfTd(r.recordedDurCount ? r.total_days + " d" : "N/A", "text-align:center;") +
          "</tr>";
      }).join("");
      wrap.appendChild(table);
      return wrap;
    }

    function pdfBuildFyTableEl(fyListDesc, title, subtitle) {
      var wrap = document.createElement("div");
      wrap.style.cssText = "flex:1;min-width:0;";
      wrap.appendChild(pdfMakeSubHeading(title, subtitle));
      var table = pdfMakeStyledTable(
        ["26%", "12%", "12%", "14%", "12%", "12%", "12%"],
        "<tr>" + pdfTh("Fiscal Year") + pdfTh("Visits", "center") + pdfTh("Share", "center") +
          pdfTh("YoY", "center") + pdfTh("Staff", "center") + pdfTh("Days", "center") + pdfTh("Dest.", "center") + "</tr>"
      );
      table.querySelector("tbody").innerHTML = fyListDesc.slice(0, 10).map(function (r, idx) {
        var yoy = '<span style="color:#94a3b8;">—</span>';
        if (r.growth_pct !== null && !isNaN(Number(r.growth_pct))) {
          var g = Number(r.growth_pct);
          var gCol = g > 0 ? "#047857" : g < 0 ? "#b91c1c" : "#64748b";
          yoy = '<span style="font-weight:bold;color:' + gCol + ';">' + (g > 0 ? "+" : "") + g.toFixed(1) + "%" + (r.is_partial ? "*" : "") + "</span>";
        }
        var fyLabel = r.fiscal_year === "N/A" ? "N/A" : "FY " + r.fiscal_year;
        var partialTag = r.is_partial
          ? ' <span style="font-size:7px;font-weight:bold;color:#b45309;background:#fef3c7;border:1px solid #fde68a;border-radius:999px;padding:1px 4px;">Partial</span>'
          : "";
        return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
          pdfTd("<strong>" + pdfEsc(fyLabel) + "</strong>" + partialTag) +
          pdfTd(String(r.visit_count), "text-align:center;font-weight:bold;") +
          pdfTd(r.share_pct.toFixed(1) + "%", "text-align:center;color:#475569;") +
          pdfTd(yoy, "text-align:center;") +
          pdfTd(String(r.employee_count), "text-align:center;") +
          pdfTd(r.recordedDurCount ? r.total_days + " d" : "N/A", "text-align:center;") +
          pdfTd(String(r.unique_countries), "text-align:center;") +
          "</tr>";
      }).join("");
      wrap.appendChild(table);
      if (fyListDesc.some(function (f) { return f.is_partial; })) {
        var note = document.createElement("div");
        note.style.cssText = "font-size:7.6px;color:#64748b;margin-top:3px;";
        note.textContent = "* Partial indicates the current in-progress Nepali fiscal year.";
        wrap.appendChild(note);
      }
      return wrap;
    }

    // PDF-only structured report. It deliberately reads the already-rendered dashboard
    // insights so exported analysis remains identical to the current filtered view.
    // Retained only as a historical implementation reference.  The active export
    // below is drawn directly with jsPDF; it does not rasterise the dashboard.
    async function generateLegacyStructuredPdfReport() {
      if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
        window.NEAUI.showToast("PDF libraries failed to load.", "error");
        return;
      }
      var visits = lastFiltered.slice();
      if (!visits.length) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }
      var originalLabel = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = "Generating PDF...";
      var host = document.createElement("div");
      var PAGE_W = 1120;
      var MAX_PAGE_H = 700;
      host.style.cssText = "position:fixed;left:-14000px;top:0;width:" + PAGE_W + "px;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#0f172a;pointer-events:none;z-index:-1;";
      document.body.appendChild(host);

      function createPage() {
        var el = document.createElement("div");
        el.style.cssText = "box-sizing:border-box;width:" + PAGE_W + "px;padding:18px 20px;background:#fff;overflow:hidden;";
        host.appendChild(el);
        return el;
      }
      function makeTable(columns, header, rows) {
        var table = pdfMakeStyledTable(columns, header);
        table.querySelector("tbody").innerHTML = rows.join("");
        return table;
      }
      function addBlock(block, gap, forcePage) {
        var wrap = document.createElement("div");
        wrap.style.marginBottom = (gap || 0) + "px";
        wrap.appendChild(block);
        var active = pages[pages.length - 1];
        if (forcePage && active.childNodes.length) {
          active = createPage();
          pages.push(active);
        }
        active.appendChild(wrap);
        if (active.offsetHeight > MAX_PAGE_H && active.childNodes.length > 1 && pages.length < 3) {
          active.removeChild(wrap);
          active = createPage();
          pages.push(active);
          active.appendChild(wrap);
        }
      }
      function dashboardInsights() {
        var list = document.querySelectorAll("#repInsightList .insight-item");
        var result = [];
        Array.prototype.forEach.call(list, function (item) {
          var titleEl = item.querySelector("strong");
          var contentEl = item.querySelector(".insight-item > div");
          var title = titleEl ? titleEl.textContent.trim() : "Insight";
          var text = contentEl ? contentEl.textContent.trim() : item.textContent.trim();
          if (title && text.indexOf(title) === 0) text = text.slice(title.length).trim();
          if (text) result.push({ title: title, text: text });
        });
        return result.slice(0, 6);
      }

      try {
        var ds = pdfComputeDataset(visits, getCurrentFiscalYear());
        var hasEmployeeFilter = Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
        var hasDirectorateFilter = Boolean(user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL");
        var reportScope = hasEmployeeFilter || (user.role === "ADMIN" && ds.employees.length === 1 && !hasDirectorateFilter)
          ? "EMPLOYEE"
          : (user.role !== "ADMIN" || hasDirectorateFilter || ds.directorates.length === 1 ? "DIRECTORATE" : "ADMIN");
        var activeFilters = getActiveReportFilters();
        var scopeText = activeFilters.length
          ? activeFilters.map(function (f) { return f.label + ": " + f.value; }).join("  •  ")
          : (user.role === "ADMIN" ? "All organization records" : (user.directorateName || "Directorate records"));
        var generated = new Date().toLocaleString();
        var emblem = await pdfLoadEmblemDataUrl();
        var pages = [createPage()];

        var header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;gap:13px;padding:10px 14px;background:linear-gradient(90deg,#0f3d73,#1d4f8d);color:#fff;border-radius:8px;";
        header.innerHTML =
          (emblem ? '<img src="' + emblem + '" alt="NEA" style="width:46px;height:46px;object-fit:contain;background:#fff;border-radius:50%;padding:2px;" />' : "") +
          '<div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:bold">Nepal Electricity Authority</div><div style="font-size:12px;color:#dbeafe;font-weight:bold;margin-top:2px">Foreign Visit Insights Report</div><div style="font-size:8.5px;color:#e2e8f0;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>Reporting period / filters:</b> ' + pdfEsc(scopeText) + '</div></div>' +
          '<div style="text-align:right;font-size:8.5px;line-height:1.45;color:#dbeafe"><b style="font-size:10px;color:#fff">' + (reportScope === "EMPLOYEE" ? "Individual Employee" : reportScope === "DIRECTORATE" ? "Directorate" : "Organization-wide") + '</b><br>Generated: ' + pdfEsc(generated) + '</div>';
        addBlock(header, 10, false);

        // Section 2: compact summary tables always precede the analysis.
        var summary = document.createElement("div");
        summary.appendChild(pdfMakeSectionHeading("1. Summary tables", "Selected reporting scope"));
        var summaryGrid = document.createElement("div");
        summaryGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";
        var primaryRows = [];
        if (reportScope === "EMPLOYEE" && ds.employees[0]) {
          var emp = ds.employees[0];
          primaryRows = [
            ["Employee", pdfSafeText(emp.name)], ["Employee ID", pdfSafeText(emp.eid)],
            ["Designation", pdfSafeText(emp.designation)], ["Directorate", pdfSafeText(emp.directorate)],
            ["Foreign visits", String(emp.totalVisits)], ["Countries visited", String(emp.countryCount)],
            ["Travel days", emp.recordedDurCount ? emp.totalDays + " d" : "Not recorded"], ["Most visited country", pdfSafeText(emp.mostVisitedCountry)]
          ];
        } else if (reportScope === "DIRECTORATE") {
          var dirName = (ds.directorates[0] && ds.directorates[0].directorate) || user.directorateName || "Selected directorate";
          primaryRows = [["Directorate", dirName], ["Foreign visits", String(ds.totalVisits)], ["Employees travelled", String(ds.employees.length)], ["Countries visited", String(ds.countries.length)], ["Travel days", ds.recordedDurCount ? ds.totalDays + " d" : "Not recorded"], ["Average trip", pdfFormatAvgDays(ds.avgDuration)]];
        } else {
          primaryRows = [["Foreign visits", String(ds.totalVisits)], ["Employees travelled", String(ds.employees.length)], ["Directorates involved", String(ds.directorates.length)], ["Countries visited", String(ds.countries.length)], ["Travel days", ds.recordedDurCount ? ds.totalDays + " d" : "Not recorded"], ["Average trip", pdfFormatAvgDays(ds.avgDuration)]];
        }
        function pairRows(rows) { return rows.map(function (r, i) { return "<tr style=\"" + (i % 2 ? "background:#f8fafc;" : "") + "\">" + pdfTd("<strong>" + pdfEsc(r[0]) + "</strong>") + pdfTd(pdfEsc(r[1])) + "</tr>"; }); }
        var primaryBlock = document.createElement("div");
        primaryBlock.appendChild(pdfMakeSubHeading(reportScope === "EMPLOYEE" ? "Employee profile and travel summary" : "Travel summary", "Current filtered records"));
        primaryBlock.appendChild(makeTable(["48%", "52%"], "<tr>" + pdfTh("Measure") + pdfTh("Value") + "</tr>", pairRows(primaryRows)));
        var statusRows = [["Completed", ds.completedCnt], ["Ongoing", ds.ongoingCnt], ["Upcoming", ds.upcomingCnt]].filter(function (r) { return r[1] > 0; });
        var statusBlock = document.createElement("div");
        statusBlock.appendChild(pdfMakeSubHeading("Visit status distribution", "Counts, not trend percentages"));
        statusBlock.appendChild(makeTable(["68%", "32%"], "<tr>" + pdfTh("Status") + pdfTh("Visits", "center") + "</tr>", statusRows.length ? statusRows.map(function (r, i) { return "<tr style=\"" + (i % 2 ? "background:#f8fafc;" : "") + "\">" + pdfTd(pdfStatusBadgeHtml(r[0])) + pdfTd("<strong>" + r[1] + "</strong>", "text-align:center") + "</tr>"; }) : ["<tr>" + pdfTd("No status data") + pdfTd("—", "text-align:center") + "</tr>"]));
        summaryGrid.appendChild(primaryBlock); summaryGrid.appendChild(statusBlock); summary.appendChild(summaryGrid);
        // Fiscal-year comparison is organization/directorate level only; an
        // individual report stays focused on that employee's visit record.
        if (reportScope !== "EMPLOYEE" && ds.fiscalYearsDesc.length) {
          var fyBlock = document.createElement("div"); fyBlock.style.marginTop = "9px";
          fyBlock.appendChild(pdfMakeSubHeading("Fiscal-year comparison", ds.fiscalYearsDesc.length > 1 ? "Visit counts by Nepali fiscal year" : "Only one fiscal year is available"));
          fyBlock.appendChild(makeTable(["30%", "18%", "18%", "18%", "16%"], "<tr>" + pdfTh("Fiscal year") + pdfTh("Visits", "center") + pdfTh("Employees", "center") + pdfTh("Countries", "center") + pdfTh("Days", "center") + "</tr>", ds.fiscalYearsDesc.slice(0, 4).map(function (f, i) { return "<tr style=\"" + (i % 2 ? "background:#f8fafc;" : "") + "\">" + pdfTd(pdfEsc(f.fiscal_year === "N/A" ? "N/A" : "FY " + f.fiscal_year)) + pdfTd(String(f.visit_count), "text-align:center") + pdfTd(String(f.employee_count), "text-align:center") + pdfTd(String(f.unique_countries), "text-align:center") + pdfTd(f.recordedDurCount ? f.total_days + " d" : "N/A", "text-align:center") + "</tr>"; })));
          summary.appendChild(fyBlock);
        }
        addBlock(summary, 10, false);

        // Section 3: these are the same filtered insights shown on the dashboard.
        var insightItems = dashboardInsights();
        var analysis = document.createElement("div");
        analysis.appendChild(pdfMakeSectionHeading("2. Insights and analysis", "Dashboard insights for the selected scope"));
        if (insightItems.length) {
          var list = document.createElement("div"); list.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:7px;";
          list.innerHTML = insightItems.map(function (it) { return '<div style="border:1px solid #d5e2f2;border-left:3px solid #0f3d73;border-radius:5px;padding:6px 8px;font-size:8.7px;line-height:1.32;color:#334155"><b style="display:block;color:#0f3d73;font-size:9.2px">' + pdfEsc(it.title) + "</b>" + pdfEsc(it.text) + "</div>"; }).join("");
          analysis.appendChild(list);
        } else {
          analysis.appendChild(pdfMakeNotice("Insufficient data for dashboard insights in the current filtered selection."));
        }
        // Only add charts when there is enough variation to support a decision.
        // They use the same filtered dataset as the dashboard and never fabricate a trend.
        var chartCards = [];
        if (ds.totalVisits >= 3) {
          if (reportScope === "ADMIN" && ds.directorates.length >= 2) {
            chartCards.push(pdfMakeChartCard("Directorate-wise visit distribution", "Visits by owning directorate", pdfBuildHorizontalBarsHtml(ds.directorates.slice(0, 6).map(function (d) { return { label: d.directorate, value: d.visit_count }; }), { color: "#7c3aed", total: ds.totalVisits })));
          }
          if (ds.countries.length >= 1) {
            chartCards.push(pdfMakeChartCard("Most visited destinations", "Foreign visits by country", pdfBuildHorizontalBarsHtml(ds.countries.slice(0, 6).map(function (c) { return { label: c.country, value: c.visit_count }; }), { color: "#059669", total: ds.totalVisits })));
          }
          if (chartCards.length < 2 && ds.employees.length >= 2) {
            chartCards.push(pdfMakeChartCard("Most frequent travellers", "Employees ranked by visit count", pdfBuildHorizontalBarsHtml(ds.employees.slice(0, 6).map(function (e) { return { label: (e.eid ? e.eid + " — " : "") + pdfSafeText(e.name), value: e.totalVisits }; }), { color: "#2563eb", total: ds.totalVisits })));
          }
          if (reportScope !== "EMPLOYEE" && chartCards.length < 2 && ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; }).length >= 2) {
            chartCards.push(pdfMakeChartCard("Fiscal-year visit trend", "Visits by Nepali fiscal year", pdfBuildHorizontalBarsHtml(ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; }).slice(-6).map(function (f) { return { label: "FY " + f.fiscal_year, value: f.visit_count }; }), { color: "#0f3d73", total: ds.totalVisits })));
          }
        }
        if (chartCards.length) {
          var chartSection = document.createElement("div");
          chartSection.style.marginTop = "9px";
          chartSection.appendChild(pdfMakeSubHeading("Decision charts", "Only charts with sufficient data variation are shown"));
          var chartGrid = document.createElement("div");
          chartGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:9px;";
          chartCards.slice(0, 2).forEach(function (card) { card.style.minHeight = "138px"; chartGrid.appendChild(card); });
          chartSection.appendChild(chartGrid);
          analysis.appendChild(chartSection);
        }
        var detail = document.createElement("div");
        if (reportScope === "EMPLOYEE") {
          detail.appendChild(pdfMakeSectionHeading("Employee visit history", "Up to 10 records for the selected employee"));
          detail.appendChild(makeTable(["4%", "12%", "16%", "8%", "20%", "14%", "18%", "8%"], "<tr>" + pdfTh("#", "center") + pdfTh("Destination") + pdfTh("Travel dates") + pdfTh("Days", "center") + pdfTh("Purpose") + pdfTh("TA / DA") + pdfTh("Sponsor / sending arrangement") + pdfTh("Status", "center") + "</tr>", visits.slice().sort(function (a, b) { return String(b.visit_from || "").localeCompare(String(a.visit_from || "")); }).slice(0, 10).map(function (v, i) {
            var taDa = v.ta_da_category_label || v.ta_da_category || "Not recorded";
            var sponsor = resolveSponsorName(v) || "Not recorded";
            var arrangement = v.sending_arrangement_label || arrangementLabel(v.sending_arrangement);
            return "<tr>" + pdfTd(String(i + 1), "text-align:center") + pdfTd("<strong>" + pdfEsc(pdfSafeText(v.country)) + "</strong>") + pdfTd(pdfEsc((v.visit_from || "N/A") + " → " + (v.visit_to || "N/A"))) + pdfTd(pdfEsc(pdfFormatDays(v.duration_days)), "text-align:center") + pdfTd(pdfEsc(pdfSafeText(v.display_purpose || v.purpose))) + pdfTd(pdfEsc(taDa)) + pdfTd(pdfEsc(sponsor) + '<div style="font-size:7.1px;color:#64748b;margin-top:1px">' + pdfEsc(arrangement) + "</div>") + pdfTd(pdfStatusBadgeHtml(v.status || Store.getVisitStatus(v)), "text-align:center") + "</tr>";
          })));
        } else if (reportScope === "DIRECTORATE") {
          detail.appendChild(pdfMakeSectionHeading("Employee-wise foreign visits", "Top employees in this directorate"));
          detail.appendChild(makeTable(["6%", "28%", "35%", "12%", "19%"], "<tr>" + pdfTh("#", "center") + pdfTh("Employee") + pdfTh("Countries visited") + pdfTh("Visits", "center") + pdfTh("Travel days", "center") + "</tr>", ds.employees.slice(0, 10).map(function (e, i) { return "<tr>" + pdfTd(String(i + 1), "text-align:center") + pdfTd("<strong>" + pdfEsc(pdfSafeText(e.name)) + "</strong>" + (e.eid ? '<div style="font-size:7.4px;color:#64748b">' + pdfEsc(e.eid) + "</div>" : "")) + pdfTd(pdfEsc(e.countriesVisited.join(", ") || "N/A")) + pdfTd(String(e.totalVisits), "text-align:center") + pdfTd(e.recordedDurCount ? e.totalDays + " d" : "N/A", "text-align:center") + "</tr>"; })));
        } else {
          detail.appendChild(pdfMakeSectionHeading("Organization comparison", "Directorates and most active travellers"));
          var comparison = document.createElement("div"); comparison.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:10px;";
          var dirs = document.createElement("div"); dirs.appendChild(pdfMakeSubHeading("Directorate-wise visits", "Top directorates")); dirs.appendChild(makeTable(["49%", "17%", "17%", "17%"], "<tr>" + pdfTh("Directorate") + pdfTh("Visits", "center") + pdfTh("Staff", "center") + pdfTh("Days", "center") + "</tr>", ds.directorates.slice(0, 8).map(function (d) { return "<tr>" + pdfTd(pdfEsc(d.directorate)) + pdfTd(String(d.visit_count), "text-align:center") + pdfTd(String(d.employee_count), "text-align:center") + pdfTd(d.recordedDurCount ? d.total_days + " d" : "N/A", "text-align:center") + "</tr>"; })));
          var staff = document.createElement("div"); staff.appendChild(pdfMakeSubHeading("Most frequent travellers", "Top employees")); staff.appendChild(makeTable(["58%", "21%", "21%"], "<tr>" + pdfTh("Employee") + pdfTh("Visits", "center") + pdfTh("Countries", "center") + "</tr>", ds.employees.slice(0, 8).map(function (e) { return "<tr>" + pdfTd(pdfEsc((e.eid ? e.eid + " — " : "") + pdfSafeText(e.name))) + pdfTd(String(e.totalVisits), "text-align:center") + pdfTd(String(e.countryCount), "text-align:center") + "</tr>"; })));
          comparison.appendChild(dirs); comparison.appendChild(staff); detail.appendChild(comparison);
        }
        addBlock(detail, 10, false);
        addBlock(analysis, 0, false);

        await new Promise(function (resolve) { window.requestAnimationFrame(function () { window.requestAnimationFrame(resolve); }); });
        var pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        for (var p = 0; p < pages.length; p++) {
          if (p) pdf.addPage();
          var el = pages[p]; var canvas = await window.html2canvas(el, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, width: PAGE_W, height: el.offsetHeight, windowWidth: PAGE_W, windowHeight: el.offsetHeight });
          var ratio = Math.min(277 / canvas.width, 184 / canvas.height); var w = canvas.width * ratio; var h = canvas.height * ratio;
          pdf.addImage(canvas.toDataURL("image/png"), "PNG", (297 - w) / 2, 12, w, h, undefined, "FAST");
          pdf.setDrawColor(226, 232, 240); pdf.line(10, 201, 287, 201); pdf.setFontSize(7.5); pdf.setTextColor(100, 116, 139);
          pdf.text("Generated: " + generated, 10, 205); pdf.text("Page " + (p + 1) + " of " + pages.length, 287, 205, { align: "right" });
        }
        pdf.save("nea-foreign-visit-insights-" + Store.todayIso() + ".pdf");
        window.NEAUI.showToast("Insights PDF downloaded (" + pages.length + " page" + (pages.length === 1 ? "" : "s") + ").", "success");
      } catch (error) {
        console.error("Unable to generate PDF:", error); window.NEAUI.showToast(error.message || "Unable to generate PDF report.", "error");
      } finally {
        if (host.parentNode) host.parentNode.removeChild(host);
        pdfBtn.disabled = false; pdfBtn.textContent = originalLabel;
      }
    }

    // Native, data-driven audit & insights report. Tables and charts are drawn as
    // crisp PDF vectors from the filtered visit records & dashboard analytics.
    async function generateStructuredPdfReport() {
      if (!window.jspdf || !window.jspdf.jsPDF) {
        window.NEAUI.showToast("PDF library failed to load.", "error");
        return;
      }
      var visits = lastFiltered.slice().sort(function (a, b) {
        return String(a.visit_from || "").localeCompare(String(b.visit_from || ""));
      });
      if (!visits.length) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }
      var originalLabel = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = "Generating PDF...";
      try {
        var doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        var W = 297, H = 210, M = 8, CONTENT_W = W - M * 2, TOP_CONT = 14, BOTTOM_LIMIT = H - 12;
        var y = 8;
        var generated = new Date().toLocaleString();
        var currentFy = getCurrentFiscalYear();
        var ds = pdfComputeDataset(visits, currentFy);
        var analytics = lastAnalytics || {};

        var hasEmployee = Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
        var hasDir = Boolean(user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL");
        var scope = hasEmployee || (ds.employees.length === 1 && !hasDir)
          ? "EMPLOYEE"
          : (user.role !== "ADMIN" || hasDir || ds.directorates.length === 1 ? "DIRECTORATE" : "ADMIN");

        var scopeLabel = scope === "EMPLOYEE"
          ? "Individual Employee"
          : (scope === "DIRECTORATE" ? "Directorate" : "Organization-Wide (Admin)");
        var selectedFy = fiscalYearSelect && fiscalYearSelect.value !== "ALL"
          ? "FY " + fiscalYearSelect.value
          : "All Fiscal Years";
        var filters = getActiveReportFilters();
        var filterText = filters.length
          ? filters.map(function (f) { return f.label + ": " + f.value; }).join("  |  ")
          : (user.role === "ADMIN" ? "All organization records" : (user.directorateName || "Directorate records"));
        var useBsDates = Boolean(document.getElementById("repFilterCalBs") && document.getElementById("repFilterCalBs").classList.contains("active"));
        var emblem = await pdfLoadEmblemDataUrl();

        // NEA Brand Palette
        var NAVY = [15, 61, 115];
        var BLUE = [29, 78, 216];
        var TEAL = [13, 148, 136];
        var EMERALD = [5, 150, 105];
        var AMBER = [217, 119, 6];
        var PURPLE = [124, 58, 237];
        var PALE = [238, 244, 252];
        var BORDER = [213, 224, 237];
        var SLATE = [51, 65, 85];
        var MUTED = [100, 116, 139];
        var DARK = [15, 23, 42];

        function safeVal(v) {
          if (v === null || v === undefined) return "Not Recorded";
          var s = String(v).trim();
          return s ? s : "Not Recorded";
        }

        function drawText(value, x, top, maxW, size, style, color, align) {
          doc.setFont("helvetica", style || "normal");
          doc.setFontSize(size || 7);
          doc.setTextColor.apply(doc, color || SLATE);
          var txt = safeVal(value);
          var lines = doc.splitTextToSize(txt, Math.max(4, maxW));
          doc.text(lines, x, top, align ? { align: align } : undefined);
          return lines.length * (size || 7) * 0.41;
        }

        function newPage() {
          doc.addPage();
          y = TOP_CONT;
        }

        function ensure(height) {
          if (y + height > BOTTOM_LIMIT) {
            newPage();
            return true;
          }
          return false;
        }

        function drawSectionHeading(title, note) {
          ensure(10);
          doc.setFillColor.apply(doc, PALE);
          doc.roundedRect(M, y, CONTENT_W, 7, 1, 1, "F");
          doc.setFillColor.apply(doc, NAVY);
          doc.rect(M, y, 1.8, 7, "F");
          drawText(title, M + 3.5, y + 4.8, 165, 9, "bold", NAVY);
          if (note) {
            drawText(note, W - M - 2, y + 4.7, 108, 6.3, "normal", MUTED, "right");
          }
          y += 9;
        }

        function drawSubHeading(title, note, x, width, top) {
          var tx = x !== undefined ? x : M;
          var tw = width !== undefined ? width : CONTENT_W;
          var ty = top !== undefined ? top : y;
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.35);
          doc.line(tx, ty + 5, tx + tw, ty + 5);
          drawText(title, tx, ty + 3.6, tw * 0.65, 7.6, "bold", NAVY);
          if (note) {
            drawText(note, tx + tw, ty + 3.6, tw * 0.35, 6, "normal", MUTED, "right");
          }
          if (top === undefined) y += 6.5;
          return ty + 6.5;
        }

        function drawTable(headers, rows, widths, opts) {
          var o = opts || {};
          var fs = o.fontSize || 5.6;
          var lineH = fs * 0.42 + 0.65;
          var startX = o.x !== undefined ? o.x : M;
          var totalW = widths.reduce(function (acc, w) { return acc + w; }, 0);
          var startY = o.y !== undefined ? o.y : y;
          var aligns = o.aligns || [];

          function drawHeader(hy) {
            doc.setFillColor.apply(doc, NAVY);
            doc.rect(startX, hy, totalW, 6.2, "F");
            var cx = startX;
            headers.forEach(function (h, i) {
              var al = aligns[i] || "left";
              var tx = al === "center" ? cx + widths[i] / 2 : (al === "right" ? cx + widths[i] - 1.2 : cx + 1.2);
              drawText(h, tx, hy + 4.1, widths[i] - 2.4, fs, "bold", [255, 255, 255], al === "left" ? undefined : al);
              cx += widths[i];
            });
            return hy + 6.2;
          }

          if (o.y === undefined && startY + 12 > BOTTOM_LIMIT) {
            newPage();
            startY = y;
          }
          startY = drawHeader(startY);

          rows.forEach(function (row, rowIdx) {
            var cells = row.map(function (cell, i) {
              var txt = cell === null || cell === undefined || cell === "" ? "Not Recorded" : String(cell);
              return doc.splitTextToSize(txt, Math.max(3, widths[i] - 2.2));
            });
            var maxLines = Math.max.apply(null, cells.map(function (l) { return Math.max(1, l.length); }));
            var rh = maxLines * lineH + 1.8;
            if (o.y === undefined && startY + rh > BOTTOM_LIMIT) {
              newPage();
              startY = y;
              if (o.repeatTitle) {
                startY = drawSubHeading(o.repeatTitle + " (continued)", o.repeatNote || "", startX, totalW, startY);
              }
              startY = drawHeader(startY);
            }
            if (rowIdx % 2 === 1) {
              doc.setFillColor(248, 250, 252);
              doc.rect(startX, startY, totalW, rh, "F");
            }
            var cx = startX;
            cells.forEach(function (lines, i) {
              var al = aligns[i] || "left";
              var tx = al === "center" ? cx + widths[i] / 2 : (al === "right" ? cx + widths[i] - 1.2 : cx + 1.2);
              doc.setFont("helvetica", o.boldCols && o.boldCols[i] ? "bold" : "normal");
              doc.setFontSize(fs);
              doc.setTextColor.apply(doc, SLATE);
              doc.text(lines, tx, startY + lineH + 0.2, al === "left" ? undefined : { align: al });
              doc.setDrawColor.apply(doc, BORDER);
              doc.setLineWidth(0.18);
              doc.line(cx, startY, cx, startY + rh);
              cx += widths[i];
            });
            doc.line(startX + totalW, startY, startX + totalW, startY + rh);
            doc.line(startX, startY + rh, startX + totalW, startY + rh);
            startY += rh;
          });

          if (o.y === undefined) {
            y = startY + (o.gapAfter !== undefined ? o.gapAfter : 3.5);
          }
          return startY;
        }

        // Accurate TA/DA formatter: separates TA & DA, never invents monetary amounts,
        // never labels categories as proof of payment.
        function formatTaDaArrangement(v, key) {
          var code = String(v[key + "_provider"] || "").toUpperCase();
          var boolVal = v[key + "_provided"];
          var agency = String(v.agency_name || v.sponsor_agency_name || "").trim();
          var catSuffix = "";
          if (key === "ta" && v.ta_da_category && v.ta_da_category !== "UNCLASSIFIED") {
            catSuffix = "\n(" + String(v.ta_da_category).replace("CAT_", "Cat. ") + ")";
          }
          if (code === "NEA") return "Provided (NEA)" + catSuffix;
          if (code === "OTHER_AGENCY") {
            return (agency ? "Provided (" + agency + ")" : "Provided (Another Agency)") + catSuffix;
          }
          if (code === "NONE") return "Not Provided (Self)" + catSuffix;
          if (boolVal === true) return "Provided (Legacy)" + catSuffix;
          if (boolVal === false) return "Not Provided (Legacy)" + catSuffix;
          return "Not Recorded";
        }

        // Business Rule: Own Office -> derive Directorate/Department from employee relationship.
        function formatSendingArrangement(v) {
          var arr = String(v.sending_arrangement || "").toUpperCase();
          var dirName = resolveDirectorateName(v) || v.employee_department || v.working_office || "";
          if (arr === "OWN_OFFICE") {
            return "Own Office" + (dirName ? "\n(NEA – " + dirName + ")" : "");
          }
          if (arr === "ANOTHER_OFFICE") {
            return "Another Office" + (v.sending_office_or_agency ? "\n(" + v.sending_office_or_agency + ")" : "");
          }
          if (arr === "ANOTHER_AGENCY") {
            return "Another Agency" + (v.sending_office_or_agency ? "\n(" + v.sending_office_or_agency + ")" : "");
          }
          return v.sending_office_or_agency ? String(v.sending_office_or_agency) : "Not Recorded";
        }

        // Business Rule: Own Office -> "NEA – <Directorate>"; Another Agency -> actual recorded agency;
        // never guess sponsor from unrelated fields.
        function formatSponsorAgency(v) {
          var explicit = String(v.agency_name || v.sponsor_agency_name || "").trim();
          if (explicit) return explicit;
          if (String(v.sending_arrangement || "").toUpperCase() === "OWN_OFFICE") {
            var dirName = resolveDirectorateName(v) || v.employee_department || "";
            return dirName ? "NEA – " + dirName : "NEA – Own Office";
          }
          return "Not Recorded";
        }

        function formatVisitDate(v, which) {
          var approved = which === "from"
            ? (useBsDates ? (v.visit_from_bs || v.visit_from) : v.visit_from)
            : (useBsDates ? (v.visit_to_bs || v.visit_to) : v.visit_to);
          var actual = which === "from"
            ? (useBsDates ? (v.actual_departure_date_bs || v.actual_departure_date) : v.actual_departure_date)
            : (useBsDates ? (v.actual_arrival_date_bs || v.actual_arrival_date) : v.actual_arrival_date);
          var base = safeVal(approved);
          if (actual) {
            return base + "\nActual: " + actual;
          }
          return base;
        }

        // Vector Chart Renderers (matching Dashboard chart types)
        function drawChartFrame(title, subtitle, x, top, w, h) {
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.3);
          doc.roundedRect(x, top, w, h, 1.5, 1.5, "FD");
          drawText(title, x + 3, top + 4.5, w - 6, 7.2, "bold", NAVY);
          if (subtitle) {
            drawText(subtitle, x + 3, top + 8.2, w - 6, 5.4, "normal", MUTED);
          }
          doc.setDrawColor(226, 232, 240);
          doc.line(x + 2.5, top + 9.8, x + w - 2.5, top + 9.8);
          return { cx: x + 3, cy: top + 11.5, cw: w - 6, ch: h - 13.5 };
        }

        function drawHorizontalBarChart(title, subtitle, items, x, top, w, h, color) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).filter(function (d) { return Number(d.value || 0) > 0; }).slice(0, 6);
          if (!list.length) {
            drawText("No data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var maxVal = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var totalVal = list.reduce(function (acc, d) { return acc + Number(d.value || 0); }, 0);
          var rowH = Math.min(6.4, box.ch / Math.max(1, list.length));
          var labelW = box.cw * 0.36;
          var valW = 14;
          var barMaxW = box.cw - labelW - valW - 2;
          list.forEach(function (d, idx) {
            var ry = box.cy + idx * rowH;
            var lbl = String(d.label || "N/A");
            if (lbl.length > 26) lbl = lbl.slice(0, 24) + "...";
            drawText(lbl, box.cx, ry + 3.2, labelW - 1.5, 5.4, "normal", SLATE);
            doc.setFillColor(238, 242, 247);
            doc.roundedRect(box.cx + labelW, ry + 0.7, barMaxW, 3.1, 0.8, 0.8, "F");
            var fillW = Math.max(1.5, (Number(d.value || 0) / maxVal) * barMaxW);
            doc.setFillColor.apply(doc, color);
            doc.roundedRect(box.cx + labelW, ry + 0.7, fillW, 3.1, 0.8, 0.8, "F");
            var pct = totalVal > 0 ? Math.round((Number(d.value || 0) / totalVal) * 100) : 0;
            drawText(d.value + " (" + pct + "%)", box.cx + box.cw, ry + 3.2, valW, 5.2, "bold", NAVY, "right");
          });
        }

        function drawVerticalBarChart(title, subtitle, items, x, top, w, h, color, isHistogram) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(0, 10);
          if (!list.length || !list.some(function (d) { return Number(d.value || 0) > 0; })) {
            drawText("No data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 8, padB = 7.5, padT = 3.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var step = plotW / list.length;
          var barW = isHistogram ? Math.max(3, step - 0.8) : Math.min(11, Math.max(3.5, step * 0.56));
          list.forEach(function (d, idx) {
            var val = Number(d.value || 0);
            var bh = val > 0 ? Math.max(0.8, (val / maxVal) * plotH) : 0;
            var bx = plotX + idx * step + (step - barW) / 2;
            var by = plotY + plotH - bh;
            if (bh > 0) {
              doc.setFillColor.apply(doc, color);
              doc.rect(bx, by, barW, bh, "F");
            }
            if (val > 0) {
              drawText(String(val), bx + barW / 2, by - 1, step, 5, "bold", NAVY, "center");
            }
            var lbl = String(d.label || "");
            if (lbl.length > 9) lbl = lbl.slice(0, 8) + "..";
            drawText(lbl, bx + barW / 2, plotY + plotH + 4.2, step + 2, 4.9, "normal", SLATE, "center");
          });
        }

        function drawLineChart(title, subtitle, items, x, top, w, h, color) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(-12);
          if (!list.length || !list.some(function (d) { return Number(d.value || 0) > 0; })) {
            drawText("No trend data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 8, padR = 3, padB = 7.5, padT = 3.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - padR, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var n = list.length;
          var stepX = n > 1 ? plotW / (n - 1) : 0;
          var pts = list.map(function (d, i) {
            var px = n === 1 ? plotX + plotW / 2 : plotX + i * stepX;
            var val = Number(d.value || 0);
            var py = plotY + plotH - (val / maxVal) * plotH;
            return { x: px, y: py, val: val, label: String(d.label || "") };
          });

          if (pts.length > 1) {
            doc.setDrawColor.apply(doc, color);
            doc.setLineWidth(0.65);
            for (var i = 0; i < pts.length - 1; i++) {
              doc.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
            }
          }

          var lblStep = n > 9 ? Math.ceil(n / 7) : 1;
          pts.forEach(function (p, idx) {
            doc.setFillColor.apply(doc, color);
            doc.circle(p.x, p.y, 0.9, "F");
            if (p.val > 0 && (idx % lblStep === 0 || idx === n - 1 || p.val === rawMax)) {
              drawText(String(p.val), p.x, p.y - 1.5, 10, 4.9, "bold", NAVY, "center");
            }
            if (idx % lblStep === 0 || idx === n - 1) {
              var lbl = p.label.length > 7 ? p.label.slice(0, 6) : p.label;
              drawText(lbl, p.x, plotY + plotH + 4.2, 14, 4.8, "normal", SLATE, "center");
            }
          });
        }

        function drawStackedTaDaChart(title, subtitle, dist, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (dist || []).filter(function (d) { return Number(d.count || 0) > 0; });
          var total = list.reduce(function (acc, d) { return acc + Number(d.count || 0); }, 0);
          if (!total) {
            drawText("No TA/DA category records in selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var palette = {
            CAT_1: NAVY, CAT_2: BLUE, CAT_3: EMERALD,
            CAT_4: AMBER, CAT_5: PURPLE, CAT_6: TEAL, UNCLASSIFIED: [148, 163, 184]
          };
          var bx = box.cx;
          var barY = box.cy + 1.5;
          list.forEach(function (d) {
            var segW = (Number(d.count) / total) * box.cw;
            doc.setFillColor.apply(doc, palette[d.category] || MUTED);
            doc.rect(bx, barY, segW, 4.2, "F");
            bx += segW;
          });
          var ly = barY + 8.2;
          var rowStep = Math.min(5.2, (box.ch - 9) / Math.max(1, list.length));
          list.slice(0, 6).forEach(function (d, idx) {
            var iy = ly + idx * rowStep;
            doc.setFillColor.apply(doc, palette[d.category] || MUTED);
            doc.rect(box.cx, iy - 2.1, 2.3, 2.3, "F");
            var pct = ((Number(d.count) / total) * 100).toFixed(1);
            drawText(d.label, box.cx + 3.6, iy, box.cw - 24, 5.2, "normal", SLATE);
            drawText(d.count + " (" + pct + "%)", box.cx + box.cw, iy, 20, 5.2, "bold", NAVY, "right");
          });
        }

        function drawDoughnutChart(title, subtitle, items, x, top, w, h, palette) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).filter(function (d) { return Number(d.value || 0) > 0; });
          var total = list.reduce(function (acc, d) { return acc + Number(d.value || 0); }, 0);
          if (!total) {
            drawText("Insufficient data for this chart.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var colors = palette || [NAVY, EMERALD, AMBER, BLUE, PURPLE, TEAL, MUTED];
          var outerR = Math.min(box.ch * 0.44, box.cw * 0.22, 15.5);
          var innerR = outerR * 0.54;
          var cx = box.cx + outerR + 2;
          var cy = box.cy + box.ch * 0.5;
          var startAngle = -Math.PI / 2;

          list.forEach(function (d, idx) {
            var sliceAngle = (Number(d.value) / total) * Math.PI * 2;
            var col = colors[idx % colors.length];
            doc.setFillColor.apply(doc, col);
            var steps = Math.max(4, Math.ceil((sliceAngle / (Math.PI * 2)) * 48));
            var stepAngle = sliceAngle / steps;
            for (var s = 0; s < steps; s++) {
              var a1 = startAngle + s * stepAngle;
              var a2 = startAngle + (s + 1) * stepAngle;
              doc.triangle(
                cx, cy,
                cx + Math.cos(a1) * outerR, cy + Math.sin(a1) * outerR,
                cx + Math.cos(a2) * outerR, cy + Math.sin(a2) * outerR,
                "F"
              );
            }
            startAngle += sliceAngle;
          });

          doc.setFillColor(255, 255, 255);
          doc.circle(cx, cy, innerR, "F");
          drawText(String(total), cx, cy + 1.4, innerR * 1.8, 7.5, "bold", NAVY, "center");

          var legX = cx + outerR + 5;
          var legW = box.cx + box.cw - legX;
          var rowStep = Math.min(5.6, (box.ch - 2) / Math.max(1, list.length));
          var legY = box.cy + Math.max(2, (box.ch - list.length * rowStep) / 2) + 2;
          list.slice(0, 6).forEach(function (d, idx) {
            var iy = legY + idx * rowStep;
            var col = colors[idx % colors.length];
            doc.setFillColor.apply(doc, col);
            doc.rect(legX, iy - 2.1, 2.3, 2.3, "F");
            var lbl = String(d.label || "N/A");
            if (lbl.length > 22) lbl = lbl.slice(0, 20) + "..";
            var valStr = total >= 3
              ? d.value + " (" + ((Number(d.value) / total) * 100).toFixed(0) + "%)"
              : String(d.value);
            drawText(lbl, legX + 3.4, iy, legW - 17, 5.1, "normal", SLATE);
            drawText(valStr, box.cx + box.cw, iy, 16, 5.1, "bold", NAVY, "right");
          });
        }

        function drawGroupedBarChart(title, subtitle, categories, seriesA, seriesB, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var hasData = (seriesA.values || []).some(function (v) { return v > 0; }) ||
                        (seriesB.values || []).some(function (v) { return v > 0; });
          if (!categories.length || !hasData) {
            drawText("Insufficient data for this chart.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          doc.setFillColor.apply(doc, seriesA.color);
          doc.rect(box.cx + box.cw - 28, box.cy - 0.3, 2.4, 2.4, "F");
          drawText(seriesA.label, box.cx + box.cw - 24.5, box.cy + 1.8, 10, 5, "bold", SLATE);
          doc.setFillColor.apply(doc, seriesB.color);
          doc.rect(box.cx + box.cw - 13, box.cy - 0.3, 2.4, 2.4, "F");
          drawText(seriesB.label, box.cx + box.cw - 9.5, box.cy + 1.8, 10, 5, "bold", SLATE);

          var padL = 8, padT = 5.5, padB = 7.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, (seriesA.values || []).concat(seriesB.values || []).concat([1]));
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var groupW = plotW / categories.length;
          var barW = Math.min(7.5, Math.max(2.5, groupW * 0.32));
          categories.forEach(function (cat, idx) {
            var gx = plotX + idx * groupW + groupW / 2;
            var va = Number((seriesA.values || [])[idx] || 0);
            var vb = Number((seriesB.values || [])[idx] || 0);
            var ha = va > 0 ? Math.max(0.8, (va / maxVal) * plotH) : 0;
            var hb = vb > 0 ? Math.max(0.8, (vb / maxVal) * plotH) : 0;
            if (ha > 0) {
              doc.setFillColor.apply(doc, seriesA.color);
              doc.rect(gx - barW - 0.5, plotY + plotH - ha, barW, ha, "F");
              drawText(String(va), gx - barW / 2 - 0.5, plotY + plotH - ha - 1, barW + 2, 4.8, "bold", NAVY, "center");
            }
            if (hb > 0) {
              doc.setFillColor.apply(doc, seriesB.color);
              doc.rect(gx + 0.5, plotY + plotH - hb, barW, hb, "F");
              drawText(String(vb), gx + barW / 2 + 0.5, plotY + plotH - hb - 1, barW + 2, 4.8, "bold", EMERALD, "center");
            }
            drawText(cat, gx, plotY + plotH + 4.2, groupW, 4.9, "normal", SLATE, "center");
          });
        }

        function drawTripDurationChart(title, subtitle, items, avgVal, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(0, 12);
          if (!list.length) {
            drawText("No recorded trip durations available.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 9, padT = 4, padB = 7.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); }).concat([1]));
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(tv + "d", plotX - 1.5, gy + 1.2, padL - 2, 4.9, "normal", MUTED, "right");
          });

          var step = plotW / list.length;
          var barW = Math.min(10, Math.max(3, step * 0.56));
          list.forEach(function (d, idx) {
            var val = Number(d.value || 0);
            var bh = val > 0 ? Math.max(0.8, (val / maxVal) * plotH) : 0;
            var bx = plotX + idx * step + (step - barW) / 2;
            var by = plotY + plotH - bh;
            if (bh > 0) {
              doc.setFillColor.apply(doc, d.isLongest ? AMBER : TEAL);
              doc.rect(bx, by, barW, bh, "F");
              drawText(val + "d", bx + barW / 2, by - 1, step, 4.8, "bold", NAVY, "center");
            }
            var lbl = String(d.label || "");
            if (lbl.length > 8) lbl = lbl.slice(0, 7);
            drawText(lbl, bx + barW / 2, plotY + plotH + 4.2, step + 2, 4.7, "normal", SLATE, "center");
          });

          if (avgVal !== null && avgVal > 0 && avgVal <= maxVal) {
            var ay = plotY + plotH - (avgVal / maxVal) * plotH;
            doc.setDrawColor.apply(doc, NAVY);
            doc.setLineWidth(0.35);
            for (var dx = plotX; dx < plotX + plotW; dx += 3) {
              doc.line(dx, ay, Math.min(dx + 1.6, plotX + plotW), ay);
            }
          }
        }

        // =====================================================================
        // PAGE 1: OFFICIAL NEA HEADER, REPORT INFO, KPI CARDS & VISIT RECORDS
        // =====================================================================
        if (typeof doc.setProperties === "function") {
          doc.setProperties({
            title: "NEA Foreign Visit Audit & Insights Report",
            subject: "Foreign Visit Audit & Insights (" + scopeLabel + ")",
            author: "Nepal Electricity Authority",
            creator: "NEA Foreign Visit Management System"
          });
        }

        doc.setFillColor.apply(doc, NAVY);
        doc.rect(0, 0, W, 27, "F");
        doc.setFillColor(217, 119, 6);
        doc.rect(0, 27, W, 0.9, "F");

        if (emblem) {
          doc.setFillColor(255, 255, 255);
          doc.circle(M + 9.5, 13.5, 9.5, "F");
          doc.addImage(emblem, "PNG", M + 1.2, 5.2, 16.6, 16.6);
        }
        var titleX = emblem ? M + 22 : M;
        drawText("NEPAL ELECTRICITY AUTHORITY", titleX, 10.5, 155, 13, "bold", [255, 255, 255]);
        drawText("Foreign Visit Audit & Insights Report", titleX, 17, 155, 9.2, "bold", [219, 234, 254]);
        drawText("Official Administrative & Audit Record", titleX, 22.2, 155, 6.5, "normal", [191, 219, 254]);

        drawText("Scope: " + scopeLabel, W - M, 9.5, 86, 7.2, "bold", [255, 255, 255], "right");
        drawText("Fiscal Year: " + selectedFy, W - M, 14.5, 86, 6.4, "normal", [219, 234, 254], "right");
        drawText("Generated: " + generated, W - M, 19.2, 86, 6.1, "normal", [219, 234, 254], "right");
        drawText("Authorized Records: " + visits.length, W - M, 23.8, 86, 6.4, "bold", [255, 255, 255], "right");

        y = 30.2;
        var contextParts = ["Report Scope: " + scopeLabel];
        if (scope === "EMPLOYEE" && ds.employees[0]) {
          contextParts.push("Employee: " + safeVal(ds.employees[0].name) + " (" + safeVal(ds.employees[0].eid) + ")");
          contextParts.push("Directorate: " + safeVal(ds.employees[0].directorate));
        } else if (scope === "DIRECTORATE") {
          var dirMetaName = (ds.directorates[0] && ds.directorates[0].directorate) || user.directorateName || "Not Recorded";
          contextParts.push("Directorate: " + dirMetaName);
        }
        contextParts.push("Fiscal Year: " + selectedFy);
        contextParts.push("Calendar: " + (useBsDates ? "BS (Nepali)" : "AD (Gregorian)"));
        contextParts.push("Filters: " + filterText);

        doc.setFillColor(248, 250, 252);
        doc.setDrawColor.apply(doc, BORDER);
        var filterLines = doc.splitTextToSize(contextParts.join("   |   "), CONTENT_W - 6);
        var filterBoxH = Math.max(6.5, filterLines.length * 3.1 + 2.8);
        doc.roundedRect(M, y, CONTENT_W, filterBoxH, 1, 1, "FD");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.1);
        doc.setTextColor.apply(doc, SLATE);
        doc.text(filterLines, M + 3, y + 4.0);
        y += filterBoxH + 2.8;

        // Executive Summary KPI Cards (4 compact cards)
        var kpiItems = [
          {
            label: "Total Foreign Visits",
            value: String(ds.totalVisits),
            sub: scope === "EMPLOYEE" ? (ds.completedCnt + " completed") : (ds.employees.length + " employee(s) travelled"),
            accent: NAVY
          },
          {
            label: "Total Foreign Visit Days",
            value: ds.recordedDurCount ? ds.totalDays + " d" : "Not Recorded",
            sub: "Avg: " + pdfFormatAvgDays(ds.avgDuration) + (ds.maxDuration !== null ? " | Max: " + ds.maxDuration + " d" : ""),
            accent: TEAL
          },
          {
            label: "Unique Destination Countries",
            value: String(ds.countries.length),
            sub: ds.countries[0] ? "Top: " + ds.countries[0].country + " (" + ds.countries[0].visit_count + ")" : "No destinations",
            accent: EMERALD
          },
          {
            label: "Upcoming Visits",
            value: String(ds.upcomingCnt),
            sub: ds.ongoingCnt + " ongoing | " + ds.completedCnt + " completed",
            accent: AMBER
          }
        ];
        var kpiGap = 4;
        var kpiW = (CONTENT_W - kpiGap * 3) / 4;
        var kpiH = 14.5;
        kpiItems.forEach(function (k, idx) {
          var kx = M + idx * (kpiW + kpiGap);
          doc.setFillColor(248, 251, 255);
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.25);
          doc.roundedRect(kx, y, kpiW, kpiH, 1.2, 1.2, "FD");
          doc.setFillColor.apply(doc, k.accent);
          doc.rect(kx, y, kpiW, 1.1, "F");
          drawText(k.label.toUpperCase(), kx + 2.5, y + 4.0, kpiW - 5, 5.1, "bold", MUTED);
          drawText(k.value, kx + 2.5, y + 9.2, kpiW - 5, 9.8, "bold", DARK);
          drawText(k.sub, kx + 2.5, y + 12.8, kpiW - 5, 5.1, "normal", SLATE);
        });
        y += kpiH + 3.2;

        // Section 1: Complete Foreign Visit Records (First Priority)
        drawSectionHeading(
          "1. Complete Foreign Visit Records",
          visits.length + " authorized record" + (visits.length === 1 ? "" : "s") + " • Chronological order"
        );
        var auditHeaders = [
          "S.N.", "Employee", "Employee ID", "Directorate", "Destination",
          "Departure", "Return", "Duration", "Purpose",
          "TA Arrangement", "DA Arrangement", "Sending Arrangement", "Sponsor/Agency", "Status"
        ];
        var auditWidths = [7, 26, 14, 22, 16, 18, 18, 11, 34, 24, 24, 28, 24, 15];
        var auditAligns = ["center", "left", "center", "left", "left", "center", "center", "center", "left", "left", "left", "left", "left", "center"];
        var auditRows = visits.map(function (v, idx) {
          var empName = safeVal(v.employee_name);
          var desig = String(v.employee_designation || "").trim();
          var empCell = desig ? empName + "\n(" + desig + ")" : empName;
          return [
            idx + 1,
            empCell,
            safeVal(v.employee_eid),
            safeVal(resolveDirectorateName(v)),
            safeVal(v.country),
            formatVisitDate(v, "from"),
            formatVisitDate(v, "to"),
            pdfFormatDays(v.duration_days),
            safeVal(v.display_purpose || v.purpose),
            formatTaDaArrangement(v, "ta"),
            formatTaDaArrangement(v, "da"),
            formatSendingArrangement(v),
            formatSponsorAgency(v),
            safeVal(v.status || Store.getVisitStatus(v))
          ];
        });
        drawTable(auditHeaders, auditRows, auditWidths, {
          fontSize: 5.3,
          aligns: auditAligns,
          repeatTitle: "1. Complete Foreign Visit Records",
          repeatNote: "All matching authorized records",
          gapAfter: 2
        });
        drawText(
          "Note: TA/DA arrangements reflect recorded categories/providers only, not payment confirmation or monetary expenditure.",
          M, y + 1.5, CONTENT_W, 5.5, "italic", MUTED
        );
        y += 4;

        // =====================================================================
        // SECTION 2: EXECUTIVE INSIGHTS (flow naturally)
        // =====================================================================
        if (y > BOTTOM_LIMIT - 35) {
          newPage();
        } else {
          y += 2;
        }
        var sendingCounts = visits.reduce(function (acc, v) {
          var k = formatSendingArrangement(v).replace(/\n/g, " ");
          acc[k] = (acc[k] || 0) + 1;
          return acc;
        }, {});

        drawSectionHeading(
          "2. Executive Insights",
          "Reused from Insights Dashboard • Scoped to " + scopeLabel
        );
        var domInsightNodes = document.querySelectorAll("#repInsightList .insight-item");
        var insightPairs = Array.prototype.map.call(domInsightNodes, function (node) {
          var strongEl = node.querySelector("strong");
          var title = strongEl ? strongEl.textContent.trim() : "Insight";
          var divEl = node.querySelector("div");
          var fullText = divEl ? divEl.textContent.replace(/\s+/g, " ").trim() : node.textContent.replace(/\s+/g, " ").trim();
          var body = title && fullText.indexOf(title) === 0 ? fullText.slice(title.length).trim() : fullText;
          return { title: title, text: body };
        }).filter(function (it) { return it.text; });

        if (!insightPairs.length) {
          insightPairs = pdfBuildInsightItems(ds, scope).map(function (it) {
            return { title: it.title, text: it.text };
          });
        }
        if (scope === "EMPLOYEE") {
          insightPairs = insightPairs.filter(function (it) {
            return !/Directorate with highest|Most frequent traveller|Repeat travellers|Fiscal-year comparison/i.test(it.title + " " + it.text);
          });
        } else if (scope === "DIRECTORATE") {
          insightPairs = insightPairs.filter(function (it) {
            return !/Directorate with highest/i.test(it.title + " " + it.text);
          });
        }

        if (insightPairs.length) {
          var cardW = (CONTENT_W - 6) / 2;
          for (var ii = 0; ii < insightPairs.length; ii += 2) {
            var pair = [insightPairs[ii], insightPairs[ii + 1]];
            var metrics = pair.map(function (item) {
              if (!item) return { h: 0 };
              var tLines = doc.splitTextToSize(item.title, cardW - 8);
              var bLines = doc.splitTextToSize(item.text, cardW - 8);
              var tH = tLines.length * 3.0;
              var bH = bLines.length * 2.65;
              return { tLines: tLines, bLines: bLines, tH: tH, h: Math.max(13, 3.6 + tH + 1.2 + bH + 2.2) };
            });
            var rowCardH = Math.max(metrics[0].h, metrics[1].h);
            ensure(rowCardH + 2.5);
            pair.forEach(function (item, ci) {
              if (!item) return;
              var m = metrics[ci];
              var cx = M + ci * (cardW + 6);
              doc.setFillColor(248, 251, 255);
              doc.setDrawColor.apply(doc, BORDER);
              doc.setLineWidth(0.25);
              doc.roundedRect(cx, y, cardW, rowCardH, 1, 1, "FD");
              doc.setFillColor.apply(doc, NAVY);
              doc.rect(cx, y, 1.4, rowCardH, "F");
              doc.setFont("helvetica", "bold");
              doc.setFontSize(6.6);
              doc.setTextColor.apply(doc, NAVY);
              doc.text(m.tLines, cx + 3.5, y + 4.3);
              doc.setFont("helvetica", "normal");
              doc.setFontSize(5.9);
              doc.setTextColor.apply(doc, SLATE);
              doc.text(m.bLines, cx + 3.5, y + 4.3 + m.tH + 1.1);
            });
            y += rowCardH + 2.5;
          }
        } else {
          drawText("Insufficient data to generate reliable executive insights for the current filtered selection.", M, y + 3, CONTENT_W, 6.5, "italic", MUTED);
          y += 8;
        }

        // =====================================================================
        // SECTION 3: DASHBOARD GRAPHS & VISUAL ANALYSIS (insights.html charts only)
        // =====================================================================
        if (y > BOTTOM_LIMIT - 55) {
          newPage();
        } else {
          y += 2;
        }
        drawSectionHeading(
          "3. Dashboard Graphs & Visual Analysis",
          "Reused from Insights Dashboard charts • Reflects active filters"
        );

        var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };
        var countryChartItems = (analytics.country_distribution && analytics.country_distribution.length)
          ? analytics.country_distribution.slice(0, 10).map(function (r) { return { label: r.country || "Not Recorded", value: r.visit_count }; })
          : ds.countries.map(function (c) { return { label: c.country, value: c.visit_count }; });
        var dirChartItems = (analytics.directorate_distribution && analytics.directorate_distribution.length)
          ? analytics.directorate_distribution.map(function (r) { return { label: r.directorate__name || "Not Recorded", value: r.visit_count }; })
          : ds.directorates.map(function (d) { return { label: d.directorate, value: d.visit_count }; });
        var fyChartItems = (analytics.fiscal_year_comparison && analytics.fiscal_year_comparison.length)
          ? analytics.fiscal_year_comparison.map(function (r) { return { label: "FY " + (r.fiscal_year || "N/A"), value: r.visit_count }; })
          : ds.fiscalYearsAsc.map(function (f) { return { label: "FY " + f.fiscal_year + (f.is_partial ? "*" : ""), value: f.visit_count }; });
        var fiscalMonthChartItems = (analytics.fiscal_month_trends && analytics.fiscal_month_trends.length)
          ? analytics.fiscal_month_trends.map(function (r) { return { label: bsMonthShort[r.bs_month] || r.label, value: r.visit_count }; })
          : ds.fiscalMonthItems;
        var monthlyChartItems = (analytics.monthly_trends && analytics.monthly_trends.length)
          ? analytics.monthly_trends.map(function (r) { return { label: r.label || r.month || "", value: r.visit_count }; })
          : ds.monthlyItems;
        var durationChartItems = (analytics.duration_buckets && analytics.duration_buckets.length)
          ? analytics.duration_buckets.map(function (r) { return { label: r.label, value: r.count }; })
          : ds.durationBuckets;
        var taDaChartItems = (analytics.ta_da_distribution && analytics.ta_da_distribution.length)
          ? analytics.ta_da_distribution
          : ds.taDaDist;
        var statusChartItems = [
          { label: "Completed", value: ds.completedCnt },
          { label: "Ongoing", value: ds.ongoingCnt },
          { label: "Upcoming", value: ds.upcomingCnt }
        ].filter(function (s) { return s.value > 0; });
        var empFreqChartItems = (analytics.employee_visit_frequency && analytics.employee_visit_frequency.length)
          ? analytics.employee_visit_frequency.slice(0, 8).map(function (r) { return { label: (r.employee_id ? r.employee_id + " – " : "") + (r.full_name || "N/A"), value: r.visit_count }; })
          : ds.employees.slice(0, 8).map(function (e) { return { label: (e.eid ? e.eid + " – " : "") + e.name, value: e.totalVisits }; });
        var sendingArrItems = (analytics.sending_arrangement_distribution && analytics.sending_arrangement_distribution.length)
          ? analytics.sending_arrangement_distribution.filter(function (r) { return Number(r.visit_count) > 0; }).map(function (r) { return { label: r.label || r.arrangement, value: r.visit_count }; })
          : Object.keys(sendingCounts).map(function (k) { return { label: k, value: sendingCounts[k] }; }).sort(function (a, b) { return b.value - a.value; });

        var charts = [
          {
            type: "hbar", title: "Country-wise Analysis", subtitle: "Top destinations by visit volume",
            items: countryChartItems, color: EMERALD, visible: countryChartItems.length > 0
          },
          {
            type: "hbar", title: "Directorate-wise Comparison", subtitle: "Visits by owning directorate",
            items: dirChartItems, color: PURPLE, visible: scope === "ADMIN" && dirChartItems.length >= 2
          },
          {
            type: "vbar", title: "Fiscal-Year Visit Comparison", subtitle: "Visits per Nepali fiscal year",
            items: fyChartItems, color: NAVY, visible: fyChartItems.length > 0
          },
          {
            type: "line", title: "Nepali Fiscal-Month Seasonality", subtitle: "Shrawan -> Asar fiscal order",
            items: fiscalMonthChartItems, color: TEAL, visible: fiscalMonthChartItems.some(function (d) { return Number(d.value || 0) > 0; })
          },
          {
            type: "line", title: "Monthly Visit Trends", subtitle: "Gregorian departure month trend",
            items: monthlyChartItems, color: NAVY, visible: monthlyChartItems.length >= 2
          },
          {
            type: "hist", title: "Duration Distribution", subtitle: "Trip-length buckets (recorded days)",
            items: durationChartItems, color: AMBER, visible: durationChartItems.some(function (d) { return Number(d.value || 0) > 0; })
          },
          {
            type: "tada", title: "TA / DA Category Distribution", subtitle: "Recorded TA/DA provider categories",
            items: taDaChartItems, visible: taDaChartItems.some(function (d) { return Number(d.count || 0) > 0; })
          },
          {
            type: "vbar", title: "Visit Status Breakdown", subtitle: "Completed, ongoing, and upcoming",
            items: statusChartItems, color: SLATE, visible: statusChartItems.length > 0
          },
          {
            type: "hbar", title: "Sending Arrangement Breakdown", subtitle: "Own Office vs Another Office / Agency",
            items: sendingArrItems, color: PURPLE, visible: sendingArrItems.length > 0
          },
          {
            type: "hbar", title: "Employee Visit Frequency", subtitle: "Travellers ranked by visit count",
            items: empFreqChartItems, color: BLUE, visible: scope !== "EMPLOYEE" && empFreqChartItems.length >= 2
          }
        ].filter(function (c) { return c.visible; });

        if (!charts.length) {
          drawText("Insufficient data to generate visual charts for the current filtered selection.", M, y + 4, CONTENT_W, 6.5, "italic", MUTED);
          y += 10;
        }

        var chartCols = charts.length > 6 ? 3 : 2;
        var chartGap = chartCols === 3 ? 4 : 6;
        var chartW = (CONTENT_W - chartGap * (chartCols - 1)) / chartCols;
        var chartH = charts.length <= 4 ? 50 : (charts.length <= 6 ? 45 : (charts.length <= 9 ? 43 : 38));
        charts.forEach(function (c, idx) {
          var col = idx % chartCols;
          if (col === 0) {
            ensure(chartH + 3);
          }
          var cx = M + col * (chartW + chartGap);
          if (c.type === "hbar") drawHorizontalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color);
          else if (c.type === "vbar") drawVerticalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color, false);
          else if (c.type === "hist") drawVerticalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color, true);
          else if (c.type === "line") drawLineChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color);
          else if (c.type === "tada") drawStackedTaDaChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH);
          if (col === chartCols - 1 || idx === charts.length - 1) {
            y += chartH + 3;
          }
        });

        var totalPages = doc.getNumberOfPages();
        if (totalPages > 3) {
          ensure(7);
          drawText(
            "Page limit notice: Report expanded to " + totalPages + " pages to preserve all " + visits.length + " complete foreign visit records legibly without shrinking text.",
            M, y + 2, CONTENT_W, 5.8, "italic", AMBER
          );
        }

        // Consistent Running Header (Pages 2+) & Footer (All Pages)
        for (var p = 1; p <= totalPages; p++) {
          doc.setPage(p);
          if (p > 1) {
            drawText("Nepal Electricity Authority — Foreign Visit Audit & Insights Report", M, 7.5, 175, 7.5, "bold", NAVY);
            drawText(scopeLabel + "  |  " + selectedFy, W - M, 7.5, 95, 6.5, "normal", MUTED, "right");
            doc.setDrawColor.apply(doc, BORDER);
            doc.setLineWidth(0.25);
            doc.line(M, 9.8, W - M, 9.8);
          }
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.25);
          doc.line(M, H - 9.5, W - M, H - 9.5);
          drawText("NEPAL ELECTRICITY AUTHORITY | Foreign Visit Audit & Insights Report", M, H - 5.2, 125, 5.6, "bold", NAVY);
          drawText("Generated: " + generated + "  |  Scope: " + scopeLabel, W / 2 + 12, H - 5.2, 105, 5.6, "normal", MUTED, "center");
          drawText("Page " + p + " of " + totalPages, W - M, H - 5.2, 35, 5.8, "bold", NAVY, "right");
        }

        var fnamePrefix = scope === "EMPLOYEE" && ds.employees[0]
          ? "nea-employee-audit-" + pdfSanitizeFilenamePart(ds.employees[0].eid || ds.employees[0].name)
          : (scope === "DIRECTORATE" ? "nea-directorate-audit" : "nea-org-audit");
        doc.save(fnamePrefix + "-" + Store.todayIso() + ".pdf");
        window.NEAUI.showToast(
          "Audit & Insights PDF downloaded (" + totalPages + " page" + (totalPages === 1 ? "" : "s") +
          (totalPages > 3 ? "; expanded to preserve all complete records" : "") + ").",
          "success"
        );
      } catch (error) {
        console.error("Unable to generate PDF:", error);
        window.NEAUI.showToast(error.message || "Unable to generate PDF report.", "error");
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.textContent = originalLabel;
      }
    }

    // Fixed-length executive brief.  The previous report attempted to include every
    // scorecard and appendix, which made exports unpredictable and could skip charts
    // for small selections.  This brief always has two landscape A4 pages.
    async function generateCompactPdfReport() {
      return generateStructuredPdfReport();
      /* Previous compact generator retained below for compatibility reference. */
      if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
        window.NEAUI.showToast("PDF libraries failed to load.", "error");
        return;
      }
      var visits = lastFiltered.slice();
      if (!visits.length) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }

      var originalLabel = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = "Generating PDF...";
      var host = document.createElement("div");
      var PAGE_W = 1120;
      host.style.cssText = "position:fixed;left:-14000px;top:0;width:" + PAGE_W + "px;background:#fff;font-family:Helvetica,Arial,sans-serif;color:#0f172a;pointer-events:none;z-index:-1;";
      document.body.appendChild(host);

      function page() {
        var el = document.createElement("div");
        el.style.cssText = "box-sizing:border-box;width:" + PAGE_W + "px;min-height:700px;padding:18px 20px;background:#fff;overflow:hidden;";
        host.appendChild(el);
        return el;
      }
      function reportTable(columns, header, rows) {
        var table = pdfMakeStyledTable(columns, header);
        table.querySelector("tbody").innerHTML = rows.join("");
        return table;
      }
      function compactChart(title, subtitle, chartHtml) {
        var card = pdfMakeChartCard(title, subtitle, chartHtml);
        card.style.minHeight = "174px";
        return card;
      }

      try {
        var ds = pdfComputeDataset(visits, getCurrentFiscalYear());
        var activeFilters = getActiveReportFilters();
        var scopeText = activeFilters.length
          ? activeFilters.map(function (f) { return f.label + ": " + f.value; }).join("  •  ")
          : (user.role === "ADMIN" ? "All organization records" : (user.directorateName || "Directorate records"));
        var now = new Date();
        var generated = now.toLocaleDateString() + " " + now.toLocaleTimeString();
        var emblem = await pdfLoadEmblemDataUrl();
        var title = "Foreign Visit Executive Brief";
        var p1 = page();
        var p2 = page();

        p1.innerHTML =
          '<div style="display:flex;align-items:center;gap:13px;padding:10px 14px;background:linear-gradient(90deg,#0f3d73,#1d4f8d);color:#fff;border-radius:8px;">' +
          (emblem ? '<img src="' + emblem + '" style="width:46px;height:46px;object-fit:contain;background:#fff;border-radius:50%;padding:2px;" />' : "") +
          '<div style="flex:1"><div style="font-size:17px;font-weight:bold">Nepal Electricity Authority</div><div style="font-size:12px;color:#dbeafe;font-weight:bold;margin-top:2px">' + title + '</div><div style="font-size:8.5px;color:#e2e8f0;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>Scope:</b> ' + pdfEsc(scopeText) + '</div></div>' +
          '<div style="text-align:right;font-size:9px;line-height:1.45;color:#dbeafe"><b style="font-size:15px;color:#fff">' + ds.totalVisits + '</b><br>visit records<br>Generated: ' + pdfEsc(generated) + '</div></div>';
        p1.appendChild(pdfMakeKpiStrip([
          { label: "Foreign visits", value: String(ds.totalVisits), sub: "Current selection", accent: "#0f3d73" },
          { label: "Travellers", value: String(ds.employees.length), sub: "Distinct employees", accent: "#2563eb" },
          { label: "Destinations", value: String(ds.countries.length), sub: "Countries visited", accent: "#059669" },
          { label: "Days abroad", value: ds.recordedDurCount ? ds.totalDays + " d" : "N/A", sub: "Recorded durations", accent: "#0d9488" },
          { label: "Average trip", value: pdfFormatAvgDays(ds.avgDuration), sub: "Median " + pdfFormatDays(ds.medianDuration), accent: "#d97706" }
        ]));
        p1.lastChild.style.marginTop = "10px";

        var insights = pdfBuildInsightItems(ds, user.role === "ADMIN" ? "ADMIN" : "DIRECTORATE").slice(0, 4);
        var insightWrap = document.createElement("div");
        insightWrap.style.cssText = "margin-top:10px;";
        insightWrap.appendChild(pdfMakeSectionHeading("Executive highlights", "Key findings from the selected records"));
        var insightGrid = document.createElement("div");
        insightGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:7px;";
        insightGrid.innerHTML = (insights.length ? insights : [{ tag: "INFO", color: "#0f3d73", title: "Selection summary", text: "The selected records are ready for review." }]).map(function (it) {
          return '<div style="border:1px solid #d5e2f2;border-left:3px solid ' + it.color + ';border-radius:5px;padding:6px 8px;font-size:8.7px;line-height:1.3;color:#334155"><b style="display:block;color:#0f3d73;font-size:9.2px">' + pdfEsc(it.title) + '</b>' + pdfEsc(it.text) + '</div>';
        }).join("");
        insightWrap.appendChild(insightGrid);
        p1.appendChild(insightWrap);

        var chartHeading = pdfMakeSectionHeading("Travel patterns", "Charts are included for every selection, including small datasets");
        chartHeading.style.marginTop = "10px";
        p1.appendChild(chartHeading);
        var chartGrid = document.createElement("div");
        chartGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:9px;";
        chartGrid.appendChild(compactChart("Where employees travelled", "Destinations ranked by visit count", pdfBuildHorizontalBarsHtml(ds.countries.slice(0, 5).map(function (x) { return { label: x.country, value: x.visit_count }; }), { color: "#059669", total: ds.totalVisits })));
        chartGrid.appendChild(compactChart("Who travelled most often", "Employees ranked by number of visits", pdfBuildHorizontalBarsHtml(ds.employees.slice(0, 5).map(function (x) { return { label: (x.eid ? x.eid + " — " : "") + pdfSafeText(x.name), value: x.totalVisits }; }), { color: "#2563eb", total: ds.totalVisits })));
        chartGrid.appendChild(compactChart("Trip length", "Recorded trip-duration distribution", pdfBuildHorizontalBarsHtml(ds.durationBuckets.filter(function (x) { return x.value > 0; }), { color: "#d97706", total: ds.recordedDurCount })));
        chartGrid.appendChild(compactChart("Visits by fiscal year", "Nepali fiscal-year comparison", pdfBuildHorizontalBarsHtml(ds.fiscalYearsDesc.slice(0, 5).map(function (x) { return { label: x.fiscal_year === "N/A" ? "N/A" : "FY " + x.fiscal_year, value: x.visit_count }; }), { color: "#0f3d73", total: ds.totalVisits })));
        p1.appendChild(chartGrid);

        p2.appendChild(pdfMakeSectionHeading("Traveller and destination summary", "Who travelled, where they went, and how often"));
        var travellerRows = ds.employees.slice(0, 6).map(function (e, i) {
          return "<tr>" +
            pdfTd(String(i + 1), "text-align:center;color:#64748b") +
            pdfTd("<strong>" + pdfEsc(pdfSafeText(e.name)) + "</strong>" + (e.eid ? '<div style="font-size:7.5px;color:#64748b">' + pdfEsc(e.eid) + "</div>" : "")) +
            pdfTd(pdfEsc(e.countriesVisited.join(", ") || "N/A")) +
            pdfTd("<strong>" + e.totalVisits + "</strong>", "text-align:center") +
            pdfTd(e.recordedDurCount ? e.totalDays + " d" : "N/A", "text-align:center") +
            pdfTd(pdfEsc(pdfFormatAvgDays(e.avgDuration)), "text-align:center") + "</tr>";
        });
        var destinationRows = ds.countries.slice(0, 6).map(function (c, i) {
          return "<tr>" +
            pdfTd(String(i + 1), "text-align:center;color:#64748b") +
            pdfTd("<strong>" + pdfEsc(c.country) + "</strong>") +
            pdfTd("<strong>" + c.visit_count + "</strong>", "text-align:center") +
            pdfTd(String(c.employee_count), "text-align:center") +
            pdfTd(c.recordedDurCount ? c.total_days + " d" : "N/A", "text-align:center") +
            pdfTd(pdfEsc(pdfFormatAvgDays(c.avg_duration_days)), "text-align:center") + "</tr>";
        });
        var summaryGrid = document.createElement("div");
        summaryGrid.style.cssText = "display:grid;grid-template-columns:1.35fr 1fr;gap:10px;align-items:start;";
        var travellerBlock = document.createElement("div");
        travellerBlock.appendChild(pdfMakeSubHeading("Traveller frequency", "Top " + Math.min(6, ds.employees.length) + " employees by visit count"));
        travellerBlock.appendChild(reportTable(["5%", "23%", "39%", "11%", "11%", "11%"], "<tr>" + pdfTh("#", "center") + pdfTh("Employee") + pdfTh("Countries visited") + pdfTh("Visits", "center") + pdfTh("Days", "center") + pdfTh("Avg", "center") + "</tr>", travellerRows));
        var destinationBlock = document.createElement("div");
        destinationBlock.appendChild(pdfMakeSubHeading("Destination frequency", "Top " + Math.min(6, ds.countries.length) + " countries by visit count"));
        destinationBlock.appendChild(reportTable(["7%", "35%", "14%", "16%", "14%", "14%"], "<tr>" + pdfTh("#", "center") + pdfTh("Country") + pdfTh("Visits", "center") + pdfTh("Staff", "center") + pdfTh("Days", "center") + pdfTh("Avg", "center") + "</tr>", destinationRows));
        summaryGrid.appendChild(travellerBlock);
        summaryGrid.appendChild(destinationBlock);
        p2.appendChild(summaryGrid);

        var logHeading = pdfMakeSectionHeading("Supporting visit records", "Five latest records — full filtered data remains available in CSV / Excel export");
        logHeading.style.marginTop = "12px";
        p2.appendChild(logHeading);
        var logRows = visits.slice().sort(function (a, b) { return String(b.visit_from || "").localeCompare(String(a.visit_from || "")); }).slice(0, 5).map(function (v, i) {
          return "<tr>" +
            pdfTd(String(i + 1), "text-align:center;color:#64748b") +
            pdfTd("<strong>" + pdfEsc(pdfSafeText(v.employee_name)) + "</strong>" + (v.employee_eid ? '<div style="font-size:7.5px;color:#64748b">' + pdfEsc(v.employee_eid) + "</div>" : "")) +
            pdfTd("<strong>" + pdfEsc(pdfSafeText(v.country)) + "</strong>") +
            pdfTd(pdfEsc((v.visit_from || "N/A") + " → " + (v.visit_to || "N/A"))) +
            pdfTd(pdfEsc(pdfFormatDays(v.duration_days)), "text-align:center") +
            pdfTd(pdfEsc(pdfSafeText(v.display_purpose || v.purpose)) + (resolveSponsorName(v) ? '<div style="font-size:7.2px;color:#64748b;margin-top:1px">Sponsor: ' + pdfEsc(resolveSponsorName(v)) + "</div>" : "")) +
            pdfTd(pdfStatusBadgeHtml(v.status || Store.getVisitStatus(v)), "text-align:center;vertical-align:middle") + "</tr>";
        });
        p2.appendChild(reportTable(["4%", "19%", "14%", "19%", "8%", "27%", "9%"], "<tr>" + pdfTh("#", "center") + pdfTh("Employee") + pdfTh("Destination") + pdfTh("Travel dates") + pdfTh("Days", "center") + pdfTh("Purpose & sponsor") + pdfTh("Status", "center") + "</tr>", logRows));

        await new Promise(function (resolve) { window.requestAnimationFrame(function () { window.requestAnimationFrame(resolve); }); });
        var pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        for (var i = 0; i < 2; i++) {
          // Add page 2 only after page 1 has been rendered. Adding pages up front
          // makes jsPDF select the last page and leaves the first one blank.
          if (i > 0) pdf.addPage();
          var el = i === 0 ? p1 : p2;
          var canvas = await window.html2canvas(el, { scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false, width: PAGE_W, height: el.offsetHeight, windowWidth: PAGE_W, windowHeight: el.offsetHeight });
          var maxW = 277, maxH = 184, ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
          var drawW = canvas.width * ratio, drawH = canvas.height * ratio;
          pdf.addImage(canvas.toDataURL("image/png"), "PNG", (297 - drawW) / 2, 12, drawW, drawH, undefined, "FAST");
          pdf.setDrawColor(226, 232, 240); pdf.line(10, 201, 287, 201);
          pdf.setFontSize(7.5); pdf.setTextColor(100, 116, 139);
          pdf.text("Generated: " + generated, 10, 205);
          pdf.text("Page " + (i + 1) + " of 2", 287, 205, { align: "right" });
        }
        pdf.save("nea-foreign-visit-executive-brief-" + Store.todayIso() + ".pdf");
        window.NEAUI.showToast("Two-page executive PDF downloaded.", "success");
      } catch (error) {
        console.error("Unable to generate PDF:", error);
        window.NEAUI.showToast(error.message || "Unable to generate PDF report.", "error");
      } finally {
        if (host.parentNode) host.parentNode.removeChild(host);
        pdfBtn.disabled = false;
        pdfBtn.textContent = originalLabel;
      }
    }

    async function generatePdfReport() {
      return generateCompactPdfReport();
      /* Legacy detailed generator retained below for reference. */
      if (!window.html2canvas || !window.jspdf || !window.jspdf.jsPDF) {
        window.NEAUI.showToast("PDF libraries failed to load.", "error");
        return;
      }

      var visits = lastFiltered.slice();
      if (visits.length === 0) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }

      var originalLabel = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = "Generating PDF...";

      // A4 Landscape geometry (297mm x 210mm)
      var PAGE_MM_W = 297;
      var PAGE_MM_H = 210;
      var MARGIN_X = 10;
      var FIRST_TOP_MM = 9;
      var CONT_TOP_MM = 14;
      var BOTTOM_MM = 12;
      var USABLE_MM_W = PAGE_MM_W - MARGIN_X * 2;
      var CONTENT_PX_W = 1120;
      var PX_PER_MM = CONTENT_PX_W / USABLE_MM_W;
      var FIRST_MAX_PX_H = Math.floor((PAGE_MM_H - FIRST_TOP_MM - BOTTOM_MM) * PX_PER_MM);
      var CONT_MAX_PX_H = Math.floor((PAGE_MM_H - CONT_TOP_MM - BOTTOM_MM) * PX_PER_MM);

      var host = document.createElement("div");
      host.style.cssText =
        "position:fixed;left:-14000px;top:0;width:" + CONTENT_PX_W +
        "px;background:#ffffff;font-family:Helvetica,Arial,sans-serif;color:#0f172a;box-sizing:border-box;pointer-events:none;z-index:-1;";
      document.body.appendChild(host);

      var pages = [];
      var currentPage = null;

      function createPage(isFirst) {
        var pageEl = document.createElement("div");
        pageEl.style.cssText =
          "width:" + CONTENT_PX_W + "px;background:#ffffff;box-sizing:border-box;font-family:Helvetica,Arial,sans-serif;color:#0f172a;overflow:hidden;";
        host.appendChild(pageEl);
        currentPage = { el: pageEl, isFirst: isFirst, maxH: isFirst ? FIRST_MAX_PX_H : CONT_MAX_PX_H };
        pages.push(currentPage);
        return currentPage;
      }

      function appendBlock(el, gapBottomPx, forceNewPage) {
        var wrapper = document.createElement("div");
        wrapper.style.cssText = "box-sizing:border-box;margin-bottom:" + (gapBottomPx || 0) + "px;";
        wrapper.appendChild(el);

        if (forceNewPage && currentPage.el.childNodes.length > 0) {
          createPage(false);
        }

        currentPage.el.appendChild(wrapper);
        if (currentPage.el.offsetHeight > currentPage.maxH && currentPage.el.childNodes.length > 1) {
          currentPage.el.removeChild(wrapper);
          createPage(false);
          currentPage.el.appendChild(wrapper);
        }
      }

      function appendPaginatedTable(headingEl, colDefs, headerHtml, rowElements, options) {
        var opts = options || {};
        var gapAfter = opts.gapAfter !== undefined ? opts.gapAfter : 12;
        if (!rowElements.length) return;

        var tableWrap = null;
        var table = null;
        var tbody = null;

        function startTableChunk(isContinuation) {
          tableWrap = document.createElement("div");
          tableWrap.style.cssText = "box-sizing:border-box;margin-bottom:0;";
          if (!isContinuation && headingEl) {
            tableWrap.appendChild(headingEl);
          } else if (isContinuation && opts.continuedTitle) {
            tableWrap.appendChild(
              pdfMakeSubHeading(opts.continuedTitle + " (continued)", opts.continuedSubtitle || "")
            );
          }
          table = pdfMakeStyledTable(colDefs, headerHtml);
          tbody = table.querySelector("tbody");
          tableWrap.appendChild(table);
          currentPage.el.appendChild(tableWrap);
        }

        if (opts.forceNewPage && currentPage.el.childNodes.length > 0) {
          createPage(false);
        }

        startTableChunk(false);
        tbody.appendChild(rowElements[0]);
        if (currentPage.el.offsetHeight > currentPage.maxH && currentPage.el.childNodes.length > 1) {
          currentPage.el.removeChild(tableWrap);
          createPage(false);
          startTableChunk(false);
          tbody.appendChild(rowElements[0]);
        }

        for (var i = 1; i < rowElements.length; i++) {
          var row = rowElements[i];
          tbody.appendChild(row);
          if (currentPage.el.offsetHeight > currentPage.maxH && tbody.childNodes.length > 1) {
            tbody.removeChild(row);
            createPage(false);
            startTableChunk(true);
            tbody.appendChild(row);
          }
        }

        if (gapAfter > 0 && tableWrap) {
          tableWrap.style.marginBottom = gapAfter + "px";
        }
      }

      try {
        var now = new Date();
        var genStr = now.toLocaleDateString() + " " + now.toLocaleTimeString();
        var currentFy = getCurrentFiscalYear();
        var ds = pdfComputeDataset(visits, currentFy);

        var hasEmployeeFilter = Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
        var hasDirectorateFilter = Boolean(user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL");

        // Determine report scope cleanly from role + filters + dataset shape
        var reportScope = "ADMIN";
        if (hasEmployeeFilter || (user.role === "ADMIN" && ds.employees.length === 1 && !hasDirectorateFilter)) {
          reportScope = "EMPLOYEE";
        } else if (user.role !== "ADMIN" || hasDirectorateFilter || ds.directorates.length === 1) {
          reportScope = "DIRECTORATE";
        }

        var activeFilters = getActiveReportFilters();
        var scopeText = activeFilters.length
          ? activeFilters.map(function (f) { return f.label + ": " + f.value; }).join("  •  ")
          : (user.role === "ADMIN" ? "All organization records" : (user.directorateName || "Directorate records"));

        var emblemDataUrl = await pdfLoadEmblemDataUrl();

        var reportTitle = "Organization-Wide Foreign Visit Report";
        var reportRoleLabel = "Admin Portal Report";
        var footerLabel = "Organization-Wide Report";
        var filename = "nea-foreign-visit-report-" + Store.todayIso() + ".pdf";

        if (reportScope === "EMPLOYEE") {
          var soleEmp = ds.employees[0];
          reportTitle = "Individual Employee Foreign Visit Report";
          reportRoleLabel = "Employee Travel Summary";
          footerLabel = "Individual Employee Report";
          filename = "nea-employee-visit-" + pdfSanitizeFilenamePart(soleEmp.eid || soleEmp.name) + "-" + Store.todayIso() + ".pdf";
        } else if (reportScope === "DIRECTORATE") {
          var dirTitleName = user.role !== "ADMIN"
            ? (user.directorateName || ds.directorates[0].directorate)
            : (hasDirectorateFilter ? selectedReportFilterLabel(dirSelect, ds.directorates[0].directorate) : ds.directorates[0].directorate);
          reportTitle = "Directorate Foreign Visit Report";
          reportRoleLabel = dirTitleName || "Directorate Report";
          footerLabel = "Directorate Report";
          filename = "nea-directorate-visit-" + pdfSanitizeFilenamePart(dirTitleName) + "-" + Store.todayIso() + ".pdf";
        }

        createPage(true);

        // ---------- HEADER BANNER (shared NEA branding) ----------
        var headerBlock = document.createElement("div");
        headerBlock.style.cssText =
          "display:flex;align-items:center;gap:14px;padding:11px 16px;background:linear-gradient(90deg,#0f3d73 0%,#174f8f 100%);color:#ffffff;border-radius:8px;";
        headerBlock.innerHTML =
          (emblemDataUrl
            ? '<div style="width:48px;height:48px;border-radius:50%;background:#ffffff;padding:3px;flex:0 0 auto;display:flex;align-items:center;justify-content:center;">' +
              '<img src="' + emblemDataUrl + '" alt="NEA" style="width:42px;height:42px;object-fit:contain;display:block;" />' +
              "</div>"
            : "") +
          '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:17px;font-weight:bold;letter-spacing:0.2px;margin:0 0 2px 0;">Nepal Electricity Authority</div>' +
          '<div style="font-size:11.5px;color:#dbeafe;font-weight:600;margin:0 0 3px 0;">' + pdfEsc(reportTitle) + "</div>" +
          '<div style="font-size:9px;color:#e2e8f0;line-height:1.3;"><strong>Scope:</strong> ' + pdfEsc(scopeText) + "</div>" +
          "</div>" +
          '<div style="text-align:right;flex:0 0 auto;font-size:9px;color:#dbeafe;line-height:1.45;">' +
          '<div style="font-size:10.5px;font-weight:bold;color:#ffffff;">' + ds.totalVisits + " Visit Record" + (ds.totalVisits === 1 ? "" : "s") + "</div>" +
          "<div>Generated: " + pdfEsc(genStr) + "</div>" +
          "<div>" + pdfEsc(reportRoleLabel) + "</div>" +
          "</div>";
        appendBlock(headerBlock, 10, false);

        // =====================================================================
        // SCOPE 1: INDIVIDUAL EMPLOYEE REPORT (Compact 1-2 pages, NO org bloat)
        // =====================================================================
        if (reportScope === "EMPLOYEE") {
          var emp = ds.employees[0];
          var empSummaryCard = document.createElement("div");
          empSummaryCard.style.cssText =
            "background:#f8fbff;border:1px solid #cbd9ec;border-left:4px solid #0f3d73;border-radius:7px;padding:10px 14px;";
          empSummaryCard.innerHTML =
            '<div style="display:grid;grid-template-columns:1fr 1.6fr 1.2fr 1.4fr;gap:10px;padding-bottom:9px;border-bottom:1px solid #dbe6f4;">' +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Employee ID</div><div style="font-size:12px;font-weight:bold;color:#0f3d73;margin-top:2px;">' + pdfEsc(pdfSafeText(emp.eid)) + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Employee Name</div><div style="font-size:12px;font-weight:bold;color:#0f172a;margin-top:2px;">' + pdfEsc(pdfSafeText(emp.name)) + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Designation</div><div style="font-size:11px;font-weight:600;color:#1e293b;margin-top:2px;">' + pdfEsc(pdfSafeText(emp.designation)) + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Directorate</div><div style="font-size:11px;font-weight:600;color:#1e293b;margin-top:2px;">' + pdfEsc(pdfSafeText(emp.directorate)) + "</div></div>" +
            "</div>" +
            '<div style="display:grid;grid-template-columns:repeat(5,1fr);gap:10px;padding-top:9px;">' +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Total Foreign Visits</div><div style="font-size:14.5px;font-weight:bold;color:#0f3d73;margin-top:1px;">' + emp.totalVisits + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Countries Visited</div><div style="font-size:14.5px;font-weight:bold;color:#059669;margin-top:1px;">' + emp.countryCount + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Total Days Abroad</div><div style="font-size:14.5px;font-weight:bold;color:#0d9488;margin-top:1px;">' + pdfEsc(emp.recordedDurCount ? emp.totalDays + " d" : "N/A") + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Avg Trip Duration</div><div style="font-size:14.5px;font-weight:bold;color:#d97706;margin-top:1px;">' + pdfEsc(pdfFormatAvgDays(emp.avgDuration)) + "</div></div>" +
            '<div><div style="font-size:7.8px;color:#64748b;text-transform:uppercase;font-weight:bold;">Most Visited Country</div><div style="font-size:11px;font-weight:bold;color:#1e293b;margin-top:3px;">' + pdfEsc(pdfSafeText(emp.mostVisitedCountry)) + "</div></div>" +
            "</div>";
          appendBlock(empSummaryCard, 12, false);

          // Compact side-by-side Country-wise & Fiscal-Year Summaries
          if (ds.countries.length || ds.fiscalYearsDesc.length) {
            var empSummariesRow = document.createElement("div");
            empSummariesRow.style.cssText = "display:flex;gap:14px;align-items:flex-start;";

            if (ds.countries.length) {
              var ecWrap = document.createElement("div");
              ecWrap.style.cssText = "flex:1;min-width:0;";
              ecWrap.appendChild(pdfMakeSubHeading("Country-wise Summary", ds.countries.length + " destination" + (ds.countries.length === 1 ? "" : "s")));
              var ecTable = pdfMakeStyledTable(
                ["54%", "23%", "23%"],
                "<tr>" + pdfTh("Country") + pdfTh("Visits", "center") + pdfTh("Total Days Abroad", "center") + "</tr>"
              );
              ecTable.querySelector("tbody").innerHTML = ds.countries.map(function (c, idx) {
                return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
                  pdfTd("<strong>" + pdfEsc(c.country) + "</strong>") +
                  pdfTd(String(c.visit_count), "text-align:center;font-weight:bold;") +
                  pdfTd(c.recordedDurCount ? c.total_days + " d" : "N/A", "text-align:center;") +
                  "</tr>";
              }).join("");
              ecWrap.appendChild(ecTable);
              empSummariesRow.appendChild(ecWrap);
            }

            if (ds.fiscalYearsDesc.length) {
              var efWrap = document.createElement("div");
              efWrap.style.cssText = "flex:1;min-width:0;";
              efWrap.appendChild(pdfMakeSubHeading("Fiscal-Year Summary", ds.fiscalYearsDesc.length + " fiscal year" + (ds.fiscalYearsDesc.length === 1 ? "" : "s")));
              var efTable = pdfMakeStyledTable(
                ["38%", "19%", "21%", "22%"],
                "<tr>" + pdfTh("Fiscal Year") + pdfTh("Visits", "center") + pdfTh("Countries", "center") + pdfTh("Total Days", "center") + "</tr>"
              );
              efTable.querySelector("tbody").innerHTML = ds.fiscalYearsDesc.map(function (f, idx) {
                var fyLbl = f.fiscal_year === "N/A" ? "N/A" : "FY " + f.fiscal_year;
                var pTag = f.is_partial
                  ? ' <span style="font-size:7px;font-weight:bold;color:#b45309;background:#fef3c7;border:1px solid #fde68a;border-radius:999px;padding:1px 4px;">Partial</span>'
                  : "";
                return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
                  pdfTd("<strong>" + pdfEsc(fyLbl) + "</strong>" + pTag) +
                  pdfTd(String(f.visit_count), "text-align:center;font-weight:bold;") +
                  pdfTd(String(f.unique_countries), "text-align:center;") +
                  pdfTd(f.recordedDurCount ? f.total_days + " d" : "N/A", "text-align:center;") +
                  "</tr>";
              }).join("");
              efWrap.appendChild(efTable);
              if (ds.hasPartialFy) {
                var empFyNote = document.createElement("div");
                empFyNote.style.cssText = "font-size:7.6px;color:#64748b;margin-top:3px;";
                empFyNote.textContent = "Partial indicates the current in-progress Nepali fiscal year.";
                efWrap.appendChild(empFyNote);
              }
              empSummariesRow.appendChild(efWrap);
            }

            appendBlock(empSummariesRow, 12, false);
          }

          // Visit History Table (focused, zero repeated employee column!)
          var empHistoryRows = visits.map(function (v, idx) {
            var st = v.status || Store.getVisitStatus(v);
            var approvedDates = (v.visit_from || "N/A") + " → " + (v.visit_to || "N/A");
            var actualDates =
              v.actual_departure_date && v.actual_arrival_date &&
              (v.actual_departure_date !== v.visit_from || v.actual_arrival_date !== v.visit_to)
                ? v.actual_departure_date + " → " + v.actual_arrival_date
                : "";
            var sponsor = resolveSponsorName(v) || "N/A";
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd("<strong>" + pdfEsc(v.fiscal_year ? "FY " + v.fiscal_year : "N/A") + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd("<strong>" + pdfEsc(pdfSafeText(v.country)) + "</strong>") +
              pdfTd(
                '<div style="white-space:nowrap;">' + pdfEsc(approvedDates) + "</div>" +
                (actualDates ? '<div style="font-size:7.6px;color:#64748b;margin-top:1px;">Actual: ' + pdfEsc(actualDates) + "</div>" : "")
              ) +
              pdfTd("<strong>" + pdfEsc(pdfFormatDays(v.duration_days)) + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd(pdfEsc(pdfSafeText(v.display_purpose || v.purpose))) +
              pdfTd(pdfEsc(sponsor)) +
              pdfTd(pdfStatusBadgeHtml(st), "text-align:center;vertical-align:middle;");
            return tr;
          });

          appendPaginatedTable(
            pdfMakeSectionHeading("Foreign Visit History", visits.length + " record" + (visits.length === 1 ? "" : "s")),
            ["4%", "10%", "13%", "17%", "7%", "25%", "15%", "9%"],
            "<tr>" +
              pdfTh("#", "center") +
              pdfTh("Fiscal Year", "center") +
              pdfTh("Destination") +
              pdfTh("Travel Dates") +
              pdfTh("Duration", "center") +
              pdfTh("Purpose") +
              pdfTh("Sponsor") +
              pdfTh("Visit Status", "center") +
              "</tr>",
            empHistoryRows,
            {
              continuedTitle: "Foreign Visit History",
              continuedSubtitle: pdfSafeText(emp.eid) + " — " + pdfSafeText(emp.name),
              gapAfter: 6
            }
          );

          // Employee visit charts: where they went, how many times, and trends
          if (ds.totalVisits >= 2) {
            var empChartCards = [];
            if (ds.countries.length >= 1) {
              empChartCards.push(
                pdfMakeChartCard(
                  "Country-wise Visits",
                  "Destinations visited and visit count",
                  pdfBuildHorizontalBarsHtml(
                    ds.countries.slice(0, 10).map(function (c) { return { label: c.country, value: c.visit_count }; }),
                    { color: "#059669", total: ds.totalVisits }
                  )
                )
              );
            }
            var empValidFy = ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; });
            if (empValidFy.length >= 2) {
              empChartCards.push(
                pdfMakeChartCard(
                  "Fiscal-Year Visit Comparison",
                  "Visits per Nepali fiscal year (* partial)",
                  pdfBuildVerticalBarSvg(
                    empValidFy.map(function (f) { return { label: "FY " + f.fiscal_year + (f.is_partial ? "*" : ""), value: f.visit_count }; }),
                    { color: "#1d4ed8" }
                  )
                )
              );
            }
            var empStatusItems = [
              { label: "Completed", value: ds.completedCnt },
              { label: "Ongoing", value: ds.ongoingCnt },
              { label: "Upcoming", value: ds.upcomingCnt }
            ].filter(function (x) { return x.value > 0; });
            if (empStatusItems.length >= 2) {
              empChartCards.push(
                pdfMakeChartCard(
                  "Visit Status Breakdown",
                  "Completed, ongoing, and upcoming visits",
                  pdfBuildVerticalBarSvg(empStatusItems, { color: "#475569" })
                )
              );
            }
            if (ds.recordedDurCount >= 3 && ds.durationBuckets.filter(function (b) { return b.value > 0; }).length >= 2) {
              empChartCards.push(
                pdfMakeChartCard(
                  "Duration Distribution",
                  "Trip-length histogram (recorded days)",
                  pdfBuildVerticalBarSvg(ds.durationBuckets, { color: "#d97706", histogram: true })
                )
              );
            }
            if (empChartCards.length) {
              var empChartHeading = pdfMakeSectionHeading("Employee Visit Charts", empChartCards.length + " chart" + (empChartCards.length === 1 ? "" : "s") + " for " + pdfSafeText(emp.eid || emp.name));
              for (var eci = 0; eci < empChartCards.length; eci += 2) {
                var epairRow = document.createElement("div");
                epairRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:12px;width:100%;align-items:stretch;";
                epairRow.appendChild(empChartCards[eci]);
                epairRow.appendChild(empChartCards[eci + 1] || document.createElement("div"));
                if (eci === 0) {
                  var efcBlock = document.createElement("div");
                  efcBlock.appendChild(empChartHeading);
                  efcBlock.appendChild(epairRow);
                  appendBlock(efcBlock, 11, true);
                } else {
                  appendBlock(epairRow, 11, false);
                }
              }
            }
          }
        }

        // =====================================================================
        // SCOPE 2: DIRECTORATE REPORT (Scoped strictly to selected directorate)
        // =====================================================================
        else if (reportScope === "DIRECTORATE") {
          var dirDisplayName = user.role !== "ADMIN"
            ? (user.directorateName || ds.directorates[0].directorate)
            : (hasDirectorateFilter ? selectedReportFilterLabel(dirSelect, ds.directorates[0].directorate) : ds.directorates[0].directorate);

          appendBlock(
            pdfMakeKpiStrip([
              { label: "Directorate", value: dirDisplayName.length > 26 ? dirDisplayName.slice(0, 24) + "…" : dirDisplayName, sub: "Scoped report", accent: "#0f3d73" },
              { label: "Employees Travelled", value: String(ds.employees.length), sub: ds.employees.length ? (ds.totalVisits / ds.employees.length).toFixed(1) + " visits / staff" : "N/A", accent: "#1d4ed8" },
              { label: "Total Foreign Visits", value: String(ds.totalVisits), sub: "Completed " + ds.completedCnt + " • Upcoming " + ds.upcomingCnt, accent: "#7c3aed" },
              { label: "Countries Visited", value: String(ds.countries.length), sub: ds.countries.length ? "Top: " + ds.countries[0].country : "N/A", accent: "#059669" },
              { label: "Total Travel Days", value: ds.recordedDurCount ? ds.totalDays + " d" : "N/A", sub: "Avg trip: " + pdfFormatAvgDays(ds.avgDuration), accent: "#0d9488" }
            ]),
            11,
            false
          );

          // 1. Employee-wise visit summary
          var dirEmpRows = ds.employees.map(function (e, idx) {
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd('<strong style="color:#0f3d73;">' + pdfEsc(pdfSafeText(e.name)) + "</strong>") +
              pdfTd(pdfEsc(pdfSafeText(e.eid)), "text-align:center;white-space:nowrap;") +
              pdfTd(pdfEsc(pdfSafeText(e.designation)), "color:#475569;") +
              pdfTd(pdfEsc(e.countriesVisited.length ? e.countriesVisited.join(", ") : "N/A")) +
              pdfTd("<strong>" + e.totalVisits + "</strong>", "text-align:center;") +
              pdfTd(e.recordedDurCount ? e.totalDays + " d" : "N/A", "text-align:center;") +
              pdfTd(pdfFormatAvgDays(e.avgDuration), "text-align:center;");
            return tr;
          });
          appendPaginatedTable(
            pdfMakeSectionHeading(
              "1. Employee-wise Visit Summary",
              ds.employees.length + " employee" + (ds.employees.length === 1 ? "" : "s") + " travelled"
            ),
            ["4%", "20%", "10%", "16%", "26%", "8%", "8%", "8%"],
            "<tr>" + pdfTh("#", "center") + pdfTh("Employee Name") + pdfTh("EID", "center") +
              pdfTh("Designation") + pdfTh("Countries Visited") + pdfTh("Visits", "center") +
              pdfTh("Total Days", "center") + pdfTh("Avg Trip", "center") + "</tr>",
            dirEmpRows,
            { continuedTitle: "1. Employee-wise Visit Summary", gapAfter: 12 }
          );

          // 2. Country-wise breakdown & 3. Fiscal-year comparison
          if (ds.countries.length || ds.fiscalYearsDesc.length) {
            var dirScoreRow = document.createElement("div");
            dirScoreRow.style.cssText = "display:flex;gap:14px;align-items:flex-start;";
            if (ds.countries.length) {
              dirScoreRow.appendChild(pdfBuildCountryTableEl(ds.countries, "2. Country-wise Breakdown", ds.countries.length + " destination" + (ds.countries.length === 1 ? "" : "s")));
            }
            if (ds.fiscalYearsDesc.length) {
              dirScoreRow.appendChild(pdfBuildFyTableEl(ds.fiscalYearsDesc, "3. Fiscal-Year Comparison", ds.fiscalYearsDesc.length + " year" + (ds.fiscalYearsDesc.length === 1 ? "" : "s")));
            }
            appendBlock(dirScoreRow, 12, false);
          }

          // Data-aware charts only when dataset is sufficiently rich
          if (ds.totalVisits >= 6) {
            var dirChartCards = [];
            if (ds.countries.length >= 2) {
              dirChartCards.push(
                pdfMakeChartCard(
                  "Country-wise Visits",
                  "Destinations visited within this directorate",
                  pdfBuildHorizontalBarsHtml(
                    ds.countries.slice(0, 10).map(function (c) { return { label: c.country, value: c.visit_count }; }),
                    { color: "#059669", total: ds.totalVisits }
                  )
                )
              );
            }
            if (ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; }).length >= 2) {
              dirChartCards.push(
                pdfMakeChartCard(
                  "Fiscal-Year Comparison",
                  "Foreign visits by Nepali fiscal year",
                  pdfBuildVerticalBarSvg(
                    ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; }).map(function (f) {
                      return { label: "FY " + f.fiscal_year + (f.is_partial ? "*" : ""), value: f.visit_count };
                    }),
                    { color: "#1d4ed8" }
                  )
                )
              );
            }
            var dirStatusItems = [
              { label: "Completed", value: ds.completedCnt },
              { label: "Ongoing", value: ds.ongoingCnt },
              { label: "Upcoming", value: ds.upcomingCnt }
            ].filter(function (x) { return x.value > 0; });
            if (dirStatusItems.length >= 2) {
              dirChartCards.push(
                pdfMakeChartCard(
                  "Visit Status Breakdown",
                  "Completed, ongoing, and upcoming visits",
                  pdfBuildVerticalBarSvg(dirStatusItems, { color: "#475569" })
                )
              );
            }
            if (ds.taDaDist.length >= 2) {
              dirChartCards.push(
                pdfMakeChartCard(
                  "TA / DA Category Distribution",
                  "Share by recorded funding category",
                  pdfBuildTaDaHtml(ds.taDaDist)
                )
              );
            }
            if (dirChartCards.length) {
              for (var dci = 0; dci < dirChartCards.length; dci += 2) {
                var dPair = document.createElement("div");
                dPair.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:12px;width:100%;align-items:stretch;";
                dPair.appendChild(dirChartCards[dci]);
                dPair.appendChild(dirChartCards[dci + 1] || document.createElement("div"));
                if (dci === 0) {
                  var dWrap = document.createElement("div");
                  dWrap.appendChild(pdfMakeSectionHeading("Visual Summary", dirChartCards.length + " chart" + (dirChartCards.length === 1 ? "" : "s")));
                  dWrap.appendChild(dPair);
                  appendBlock(dWrap, 12, false);
                } else {
                  appendBlock(dPair, 12, false);
                }
              }
            }
          } else {
            appendBlock(
              pdfMakeNotice("Limited data available (" + ds.totalVisits + " visit records). Visualization charts omitted to avoid misleading trends."),
              11,
              false
            );
          }

          // 4. Compact Visit History Log
          var dirLogRows = visits.map(function (v, idx) {
            var st = v.status || Store.getVisitStatus(v);
            var empLabel = (v.employee_eid ? v.employee_eid + " — " : "") + pdfSafeText(v.employee_name);
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd('<strong style="color:#0f3d73;">' + pdfEsc(empLabel) + "</strong>") +
              pdfTd("<strong>" + pdfEsc(v.fiscal_year ? "FY " + v.fiscal_year : "N/A") + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd("<strong>" + pdfEsc(pdfSafeText(v.country)) + "</strong>") +
              pdfTd('<div style="white-space:nowrap;">' + pdfEsc((v.visit_from || "N/A") + " → " + (v.visit_to || "N/A")) + "</div>") +
              pdfTd("<strong>" + pdfEsc(pdfFormatDays(v.duration_days)) + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd(
                "<div>" + pdfEsc(pdfSafeText(v.display_purpose || v.purpose)) + "</div>" +
                (resolveSponsorName(v) ? '<div style="font-size:7.6px;color:#475569;margin-top:1px;"><strong>Sponsor:</strong> ' + pdfEsc(resolveSponsorName(v)) + "</div>" : "")
              ) +
              pdfTd(pdfStatusBadgeHtml(st), "text-align:center;vertical-align:middle;");
            return tr;
          });
          appendPaginatedTable(
            pdfMakeSectionHeading("4. Directorate Visit Log", visits.length + " record" + (visits.length === 1 ? "" : "s")),
            ["4%", "21%", "8%", "11%", "15%", "6%", "27%", "8%"],
            "<tr>" + pdfTh("#", "center") + pdfTh("Employee") + pdfTh("FY", "center") +
              pdfTh("Destination") + pdfTh("Travel Dates") + pdfTh("Days", "center") +
              pdfTh("Purpose & Sponsor") + pdfTh("Status", "center") + "</tr>",
            dirLogRows,
            { continuedTitle: "4. Directorate Visit Log", gapAfter: 8 }
          );
        }

        // =====================================================================
        // SCOPE 3: ORGANIZATION-WIDE ADMIN REPORT (Analytical, non-duplicative)
        // =====================================================================
        else {
          appendBlock(
            pdfMakeKpiStrip([
              { label: "Total Visits", value: String(ds.totalVisits), sub: ds.repeatPct.toFixed(1) + "% repeat travellers", accent: "#0f3d73" },
              { label: "Employees Travelled", value: String(ds.employees.length), sub: ds.employees.length ? (ds.totalVisits / ds.employees.length).toFixed(1) + " visits / traveller" : "N/A", accent: "#1d4ed8" },
              { label: "Directorates", value: String(ds.directorates.length), sub: "With travelled staff", accent: "#7c3aed" },
              { label: "Countries Visited", value: String(ds.countries.length), sub: ds.countries.length ? "Top: " + ds.countries[0].country : "N/A", accent: "#059669" },
              { label: "Total Days Abroad", value: ds.recordedDurCount ? ds.totalDays + " d" : "N/A", sub: "Avg trip: " + pdfFormatAvgDays(ds.avgDuration), accent: "#0d9488" },
              { label: "Completed Visits", value: String(ds.completedCnt), sub: "Upcoming " + ds.upcomingCnt + " • Ongoing " + ds.ongoingCnt, accent: "#475569" }
            ]),
            11,
            false
          );

          // 1. Directorate-wise Comparison (with most visited country!)
          var adminDirRows = ds.directorates.map(function (r, idx) {
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd('<strong style="color:#0f3d73;">' + pdfEsc(r.directorate) + "</strong>") +
              pdfTd("<strong>" + r.employee_count + "</strong>", "text-align:center;") +
              pdfTd("<strong>" + r.visit_count + "</strong>", "text-align:center;") +
              pdfTd(r.share_pct.toFixed(1) + "%", "text-align:center;color:#475569;") +
              pdfTd(r.recordedDurCount ? r.total_days + " d" : "N/A", "text-align:center;") +
              pdfTd(pdfFormatAvgDays(r.avg_duration_days), "text-align:center;") +
              pdfTd(String(r.visits_per_employee), "text-align:center;") +
              pdfTd(pdfEsc(r.most_visited_country));
            return tr;
          });
          appendPaginatedTable(
            pdfMakeSectionHeading("1. Directorate-wise Comparison", ds.directorates.length + " directorates with foreign visits"),
            ["4%", "26%", "10%", "8%", "8%", "10%", "9%", "9%", "16%"],
            "<tr>" + pdfTh("#", "center") + pdfTh("Directorate") + pdfTh("Employees", "center") +
              pdfTh("Visits", "center") + pdfTh("Share", "center") + pdfTh("Total Days", "center") +
              pdfTh("Avg Trip", "center") + pdfTh("Visits/Staff", "center") + pdfTh("Most Visited Country") + "</tr>",
            adminDirRows,
            { continuedTitle: "1. Directorate-wise Comparison", gapAfter: 12 }
          );

          // 2. Country-wise Visit Analysis & 3. Fiscal-Year Performance
          if (ds.countries.length || ds.fiscalYearsDesc.length) {
            var adminScoreRow = document.createElement("div");
            adminScoreRow.style.cssText = "display:flex;gap:14px;align-items:flex-start;";
            if (ds.countries.length) {
              adminScoreRow.appendChild(pdfBuildCountryTableEl(ds.countries, "2. Country-wise Visit Analysis", "Top " + Math.min(12, ds.countries.length) + " of " + ds.countries.length));
            }
            if (ds.fiscalYearsDesc.length) {
              adminScoreRow.appendChild(pdfBuildFyTableEl(ds.fiscalYearsDesc, "3. Fiscal-Year Performance", ds.fiscalYearsDesc.length + " year" + (ds.fiscalYearsDesc.length === 1 ? "" : "s")));
            }
            appendBlock(adminScoreRow, 12, false);
          }

          // 4. Employee-wise Visit Statistics (NO duplicate Employee-Country matrix!)
          var adminEmpRows = ds.employees.map(function (e, idx) {
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd('<strong style="color:#0f3d73;">' + pdfEsc(pdfSafeText(e.name)) + "</strong>" +
                (e.designation ? '<div style="font-size:7.6px;color:#64748b;">' + pdfEsc(e.designation) + "</div>" : "")) +
              pdfTd(pdfEsc(pdfSafeText(e.eid)), "text-align:center;white-space:nowrap;") +
              pdfTd(pdfEsc(pdfSafeText(e.directorate))) +
              pdfTd(pdfEsc(e.countriesVisited.length ? e.countriesVisited.join(", ") : "N/A")) +
              pdfTd("<strong>" + e.totalVisits + "</strong>", "text-align:center;") +
              pdfTd(e.recordedDurCount ? e.totalDays + " d" : "N/A", "text-align:center;") +
              pdfTd(pdfFormatAvgDays(e.avgDuration), "text-align:center;");
            return tr;
          });
          appendPaginatedTable(
            pdfMakeSectionHeading("4. Employee-wise Visit Statistics", ds.employees.length + " employee" + (ds.employees.length === 1 ? "" : "s") + " • Ranked by visit count"),
            ["4%", "18%", "9%", "19%", "26%", "8%", "8%", "8%"],
            "<tr>" + pdfTh("#", "center") + pdfTh("Employee Name") + pdfTh("EID", "center") +
              pdfTh("Directorate") + pdfTh("Countries Visited") + pdfTh("Visits", "center") +
              pdfTh("Total Days", "center") + pdfTh("Avg Trip", "center") + "</tr>",
            adminEmpRows,
            { continuedTitle: "4. Employee-wise Visit Statistics", gapAfter: 12 }
          );

          // 5. Visit Status & TA/DA Statistics (compact side-by-side)
          var statusRowsData = [
            { label: "Completed", count: ds.completedCnt },
            { label: "Ongoing", count: ds.ongoingCnt },
            { label: "Upcoming", count: ds.upcomingCnt }
          ].filter(function (s) { return s.count > 0; });

          if (statusRowsData.length || ds.taDaDist.length) {
            var statRow = document.createElement("div");
            statRow.style.cssText = "display:flex;gap:14px;align-items:flex-start;";

            if (statusRowsData.length) {
              var stWrap = document.createElement("div");
              stWrap.style.cssText = "flex:1;min-width:0;";
              stWrap.appendChild(pdfMakeSubHeading("5a. Visit Status Breakdown", ds.totalVisits + " total visits"));
              var stTable = pdfMakeStyledTable(["50%", "25%", "25%"], "<tr>" + pdfTh("Status") + pdfTh("Visits", "center") + pdfTh("Share", "center") + "</tr>");
              stTable.querySelector("tbody").innerHTML = statusRowsData.map(function (s, idx) {
                return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
                  pdfTd(pdfStatusBadgeHtml(s.label)) +
                  pdfTd("<strong>" + s.count + "</strong>", "text-align:center;") +
                  pdfTd(((s.count / ds.totalVisits) * 100).toFixed(1) + "%", "text-align:center;color:#475569;") +
                  "</tr>";
              }).join("");
              stWrap.appendChild(stTable);
              statRow.appendChild(stWrap);
            }

            if (ds.taDaDist.length) {
              var tdWrap = document.createElement("div");
              tdWrap.style.cssText = "flex:1.4;min-width:0;";
              tdWrap.appendChild(pdfMakeSubHeading("5b. TA / DA Category Statistics", ds.taDaDist.length + " active categor" + (ds.taDaDist.length === 1 ? "y" : "ies")));
              var tdTable = pdfMakeStyledTable(["64%", "18%", "18%"], "<tr>" + pdfTh("Category") + pdfTh("Visits", "center") + pdfTh("Share", "center") + "</tr>");
              tdTable.querySelector("tbody").innerHTML = ds.taDaDist.map(function (r, idx) {
                return '<tr style="' + (idx % 2 === 1 ? "background:#f8fafc;" : "") + '">' +
                  pdfTd(pdfEsc(r.label)) +
                  pdfTd("<strong>" + r.count + "</strong>", "text-align:center;") +
                  pdfTd(r.share_pct.toFixed(1) + "%", "text-align:center;color:#475569;") +
                  "</tr>";
              }).join("");
              tdWrap.appendChild(tdTable);
              statRow.appendChild(tdWrap);
            }

            appendBlock(statRow, 12, false);
          }

          // 6. Executive Insights
          var insights = pdfBuildInsightItems(ds, "ADMIN");
          if (insights.length) {
            var insightBlock = document.createElement("div");
            insightBlock.appendChild(pdfMakeSectionHeading("6. Executive Insights", "Derived strictly from current database records"));
            if (ds.totalVisits < 5) {
              var warnEl = pdfMakeNotice("Limited data available. Insights may not represent broader organizational trends.");
              warnEl.style.marginBottom = "8px";
              insightBlock.appendChild(warnEl);
            }
            var insightGrid = document.createElement("div");
            insightGrid.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%;";
            insightGrid.innerHTML = insights.map(function (it) {
              return (
                '<div style="display:flex;gap:8px;align-items:flex-start;background:#f8fbff;border:1px solid #d5e2f2;border-left:3.5px solid ' +
                it.color + ';border-radius:6px;padding:7px 9px;">' +
                '<span style="flex:0 0 auto;display:inline-block;padding:2.5px 5px;border-radius:4px;font-size:7.2px;font-weight:bold;letter-spacing:0.35px;color:#ffffff;background:' +
                it.color + ';margin-top:1px;">' + pdfEsc(it.tag) + "</span>" +
                '<div style="min-width:0;font-size:9px;line-height:1.35;color:#334155;">' +
                '<strong style="display:block;color:#0f3d73;font-size:9.3px;margin-bottom:1px;">' + pdfEsc(it.title) + "</strong>" +
                pdfEsc(it.text) + "</div></div>"
              );
            }).join("");
            insightBlock.appendChild(insightGrid);
            appendBlock(insightBlock, 12, false);
          }

          // 7. Relevant Charts & Visualizations (skip empty/trivial charts)
          if (ds.totalVisits >= 5) {
            var chartCards = [];
            if (ds.directorates.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Directorate-wise Comparison",
                "Foreign visits by directorate",
                pdfBuildHorizontalBarsHtml(
                  ds.directorates.slice(0, 10).map(function (r) { return { label: r.directorate, value: r.visit_count }; }),
                  { color: "#7c3aed", total: ds.totalVisits }
                )
              ));
            }
            if (ds.countries.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Country-wise Analysis (Top 10)",
                "Leading destinations by visit count",
                pdfBuildHorizontalBarsHtml(
                  ds.countries.slice(0, 10).map(function (r) { return { label: r.country, value: r.visit_count }; }),
                  { color: "#059669", total: ds.totalVisits }
                )
              ));
            }
            var validFyChart = ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; });
            if (validFyChart.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Fiscal-Year Visit Comparison",
                "Visits per Nepali fiscal year (* partial)",
                pdfBuildVerticalBarSvg(
                  validFyChart.map(function (f) { return { label: "FY " + f.fiscal_year + (f.is_partial ? "*" : ""), value: f.visit_count }; }),
                  { color: "#1d4ed8" }
                )
              ));
            }
            if (ds.fiscalMonthItems.some(function (m) { return m.value > 0; })) {
              chartCards.push(pdfMakeChartCard(
                "Nepali Fiscal-Month Seasonality",
                "Shrawan → Asar fiscal order",
                pdfBuildLineSvg(ds.fiscalMonthItems, { color: "#0d9488", pointColor: "#0f766e" })
              ));
            }
            if (ds.monthlyItems.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Monthly Visit Trends",
                "Gregorian departure month trend",
                pdfBuildLineSvg(ds.monthlyItems, { color: "#0f3d73", pointColor: "#1d4ed8" })
              ));
            }
            if (ds.recordedDurCount >= 3 && ds.durationBuckets.filter(function (b) { return b.value > 0; }).length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Duration Distribution",
                "Trip-length histogram (recorded days)",
                pdfBuildVerticalBarSvg(ds.durationBuckets, { color: "#d97706", histogram: true })
              ));
            }
            if (ds.employees.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "Top Frequent Travellers",
                "Employees ranked by visit count",
                pdfBuildHorizontalBarsHtml(
                  ds.employees.slice(0, 10).map(function (e) {
                    return { label: (e.eid ? e.eid + " — " : "") + (e.name || "N/A"), value: e.totalVisits };
                  }),
                  { color: "#2563eb", total: ds.totalVisits }
                )
              ));
            }
            if (ds.taDaDist.length >= 2) {
              chartCards.push(pdfMakeChartCard(
                "TA / DA Category Distribution",
                "Active funding categories",
                pdfBuildTaDaHtml(ds.taDaDist)
              ));
            }

            if (chartCards.length) {
              var chartHeading = pdfMakeSectionHeading("7. Analytical Charts & Visualizations", chartCards.length + " charts based on filtered dataset");
              for (var ci = 0; ci < chartCards.length; ci += 2) {
                var pairRow = document.createElement("div");
                pairRow.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:12px;width:100%;align-items:stretch;";
                pairRow.appendChild(chartCards[ci]);
                pairRow.appendChild(chartCards[ci + 1] || document.createElement("div"));
                if (ci === 0) {
                  var fcBlock = document.createElement("div");
                  fcBlock.appendChild(chartHeading);
                  fcBlock.appendChild(pairRow);
                  appendBlock(fcBlock, 11, true);
                } else {
                  appendBlock(pairRow, 11, false);
                }
              }
            }
          } else {
            appendBlock(
              pdfMakeNotice("Limited data available (" + ds.totalVisits + " visit records). Visualization charts omitted to avoid misleading trends."),
              11,
              false
            );
          }

          // Appendix: Full Foreign Visit Log
          var adminLogRows = visits.map(function (v, idx) {
            var st = v.status || Store.getVisitStatus(v);
            var empTitle = (v.employee_eid ? v.employee_eid + " — " : "") + pdfSafeText(v.employee_name);
            var empSub = resolveDirectorateName(v);
            var tr = document.createElement("tr");
            tr.style.cssText = idx % 2 === 1 ? "background:#f8fafc;" : "background:#ffffff;";
            tr.innerHTML =
              pdfTd(String(idx + 1), "text-align:center;color:#64748b;") +
              pdfTd(
                '<strong style="color:#0f3d73;">' + pdfEsc(empTitle) + "</strong>" +
                (empSub ? '<div style="font-size:7.6px;color:#64748b;margin-top:1px;">' + pdfEsc(empSub) + "</div>" : "")
              ) +
              pdfTd("<strong>" + pdfEsc(v.fiscal_year ? "FY " + v.fiscal_year : "N/A") + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd("<strong>" + pdfEsc(pdfSafeText(v.country)) + "</strong>") +
              pdfTd('<div style="white-space:nowrap;">' + pdfEsc((v.visit_from || "N/A") + " → " + (v.visit_to || "N/A")) + "</div>") +
              pdfTd("<strong>" + pdfEsc(pdfFormatDays(v.duration_days)) + "</strong>", "text-align:center;white-space:nowrap;") +
              pdfTd(
                "<div>" + pdfEsc(pdfSafeText(v.display_purpose || v.purpose)) + "</div>" +
                (resolveSponsorName(v) ? '<div style="font-size:7.6px;color:#475569;margin-top:1px;"><strong>Sponsor:</strong> ' + pdfEsc(resolveSponsorName(v)) + "</div>" : "")
              ) +
              pdfTd(pdfStatusBadgeHtml(st), "text-align:center;vertical-align:middle;");
            return tr;
          });
          appendPaginatedTable(
            pdfMakeSectionHeading("Appendix: Foreign Visit Log", visits.length + " record" + (visits.length === 1 ? "" : "s")),
            ["4%", "23%", "8%", "11%", "14%", "6%", "26%", "8%"],
            "<tr>" + pdfTh("#", "center") + pdfTh("Employee & Directorate") + pdfTh("FY", "center") +
              pdfTh("Destination") + pdfTh("Travel Dates") + pdfTh("Days", "center") +
              pdfTh("Purpose & Sponsor") + pdfTh("Status", "center") + "</tr>",
            adminLogRows,
            { continuedTitle: "Appendix: Foreign Visit Log", gapAfter: 8, forceNewPage: visits.length > 10 }
          );
        }

        // Wait two frames for layout & SVG painting
        await new Promise(function (resolve) {
          window.requestAnimationFrame(function () {
            window.requestAnimationFrame(resolve);
          });
        });

        // ---------- Render each packed page cleanly to jsPDF ----------
        var jsPDF = window.jspdf.jsPDF;
        var pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        var totalPages = pages.length;

        for (var p = 0; p < totalPages; p++) {
          if (p > 0) pdf.addPage();
          var pageObj = pages[p];
          var contentH = Math.max(10, pageObj.el.offsetHeight);
          var canvas = await window.html2canvas(pageObj.el, {
            scale: 2,
            backgroundColor: "#ffffff",
            useCORS: true,
            logging: false,
            scrollX: 0,
            scrollY: 0,
            width: CONTENT_PX_W,
            height: contentH,
            windowWidth: CONTENT_PX_W,
            windowHeight: contentH
          });

          var topMm = pageObj.isFirst ? FIRST_TOP_MM : CONT_TOP_MM;
          var imgHeightMm = (canvas.height / canvas.width) * USABLE_MM_W;
          var maxAllowedMm = PAGE_MM_H - topMm - BOTTOM_MM;
          if (imgHeightMm > maxAllowedMm) {
            var scaleFit = maxAllowedMm / imgHeightMm;
            var fitW = USABLE_MM_W * scaleFit;
            pdf.addImage(
              canvas.toDataURL("image/png"),
              "PNG",
              MARGIN_X + (USABLE_MM_W - fitW) / 2,
              topMm,
              fitW,
              maxAllowedMm,
              undefined,
              "FAST"
            );
          } else {
            pdf.addImage(
              canvas.toDataURL("image/png"),
              "PNG",
              MARGIN_X,
              topMm,
              USABLE_MM_W,
              imgHeightMm,
              undefined,
              "FAST"
            );
          }

          if (!pageObj.isFirst) {
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(8.5);
            pdf.setTextColor(15, 61, 115);
            pdf.text("Nepal Electricity Authority  —  " + reportTitle, MARGIN_X, 8);
            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(7.5);
            pdf.setTextColor(100, 116, 139);
            var shortScope = scopeText.length > 85 ? scopeText.slice(0, 82) + "..." : scopeText;
            pdf.text(shortScope, PAGE_MM_W - MARGIN_X, 8, { align: "right" });
            pdf.setDrawColor(203, 213, 225);
            pdf.setLineWidth(0.25);
            pdf.line(MARGIN_X, 10.2, PAGE_MM_W - MARGIN_X, 10.2);
          }

          pdf.setDrawColor(226, 232, 240);
          pdf.setLineWidth(0.25);
          pdf.line(MARGIN_X, PAGE_MM_H - 9, PAGE_MM_W - MARGIN_X, PAGE_MM_H - 9);
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(7.5);
          pdf.setTextColor(100, 116, 139);
          pdf.text("Generated: " + genStr, MARGIN_X, PAGE_MM_H - 5);
          pdf.text(
            "Total Records: " + ds.totalVisits + "  |  " + footerLabel,
            PAGE_MM_W / 2,
            PAGE_MM_H - 5,
            { align: "center" }
          );
          pdf.setFont("helvetica", "bold");
          pdf.text(
            "Page " + (p + 1) + " of " + totalPages,
            PAGE_MM_W - MARGIN_X,
            PAGE_MM_H - 5,
            { align: "right" }
          );
        }

        pdf.save(filename);
        window.NEAUI.showToast(
          footerLabel + " downloaded (" + totalPages + " page" + (totalPages === 1 ? "" : "s") + ").",
          "success"
        );
      } catch (error) {
        console.error("Unable to generate PDF:", error);
        window.NEAUI.showToast(
          error.message || "Unable to generate PDF report.",
          "error"
        );
      } finally {
        if (host.parentNode) host.parentNode.removeChild(host);
        pdfBtn.disabled = false;
        pdfBtn.textContent = originalLabel;
      }
    }

    if (pdfBtn) {
      pdfBtn.addEventListener("click", generatePdfReport);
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
    await applyFiltersAndRender();
  });
})(window);
