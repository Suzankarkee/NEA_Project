// Foreign Visit Management module (foreign-visits.html).
// Backend-driven search/filter/sort/pagination with confirmed TA/DA provider
// categories, manual country typing, typeable employee (EID — Name) and TA/DA
// combos, separate tabs (Add Record / Records / BI), and BI charts.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;

  var PLACEHOLDER_COUNTRIES = {
    other: true,
    others: true,
    "other country": true,
    "other countries": true
  };

  var TA_DA_CATEGORY_LABELS = {
    CAT_1: "Category 1 (TA: NEA, DA: NEA)",
    CAT_2: "Category 2 (TA: Agency, DA: NEA)",
    CAT_3: "Category 3 (TA: Agency, DA: Agency)",
    CAT_4: "Category 4 (TA: Self, DA: NEA)",
    CAT_5: "Category 5 (TA: NEA, DA: Self)",
    CAT_6: "Category 6 (TA: Self, DA: Self)",
    UNCLASSIFIED: "Unclassified / Legacy"
  };

  var PROVIDER_LABELS = {
    NEA: "NEA",
    OTHER_AGENCY: "Agency",
    NONE: "None (Self-sponsored)",
    "": "Not specified"
  };

  var VALID_PROVIDER_PAIRS = {
    "NEA|NEA": "CAT_1",
    "OTHER_AGENCY|NEA": "CAT_2",
    "OTHER_AGENCY|OTHER_AGENCY": "CAT_3",
    "NONE|NEA": "CAT_4",
    "NEA|NONE": "CAT_5",
    "NONE|NONE": "CAT_6"
  };

  var SENDING_ARRANGEMENT_LABELS = {
    OWN_OFFICE: "Own Office",
    ANOTHER_OFFICE: "Another Office",
    ANOTHER_AGENCY: "Agency",
    "": "Not recorded / Legacy"
  };

  var VISIT_TYPE_LABELS = {
    TYPE_1: "Type 1 (TA: NEA / DA: NEA)",
    TYPE_2: "Type 2 (TA: Agency / DA: NEA)",
    TYPE_3: "Type 3 (TA: Agency / DA: Agency)",
    TYPE_4: "Type 4 (TA: Self / DA: NEA)",
    TYPE_5: "Type 5 (TA: NEA / DA: Self)",
    TYPE_6: "Type 6 (TA: Self / DA: Self)",
    UNCLASSIFIED: "Unclassified / Legacy"
  };

  var VISIT_TYPE_BY_CATEGORY = {
    CAT_1: "TYPE_1",
    CAT_2: "TYPE_2",
    CAT_3: "TYPE_3",
    CAT_4: "TYPE_4",
    CAT_5: "TYPE_5",
    CAT_6: "TYPE_6",
    UNCLASSIFIED: "UNCLASSIFIED"
  };

  function showMsg(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
  }

  function showLoadError(error) {
    console.error("Unable to load foreign visit data:", error);
    if (window.NEAUI && window.NEAUI.showToast) {
      window.NEAUI.showToast(
        error.message || "Unable to load foreign visit data. Please try again.",
        "error"
      );
    }
  }

  function statusBadge(status) {
    if (status === "Upcoming") return '<span class="badge badge-upcoming">Upcoming</span>';
    if (status === "Ongoing") return '<span class="badge badge-ongoing">Ongoing</span>';
    return '<span class="badge badge-completed">Completed</span>';
  }

  function providerLabel(code) {
    return PROVIDER_LABELS[code || ""] || "Not specified";
  }

  function formatProviderWithAgency(code, label, visit) {
    if (String(code || "").toUpperCase() === "OTHER_AGENCY" && visit) {
      var agency = normalizeText(
        visit.agency_name || visit.sponsor_agency_name || visit.sending_office_or_agency || ""
      );
      if (agency) return agency;
    }
    return label || providerLabel(code);
  }

  function categoryKeyFor(ta, da) {
    return VALID_PROVIDER_PAIRS[(ta || "") + "|" + (da || "")] || null;
  }

  function categoryLabel(key) {
    return TA_DA_CATEGORY_LABELS[key] || TA_DA_CATEGORY_LABELS.UNCLASSIFIED;
  }

  function arrangementLabel(key) {
    return SENDING_ARRANGEMENT_LABELS[(key || "").toUpperCase()] || SENDING_ARRANGEMENT_LABELS[""];
  }

  function visitTypeLabel(value) {
    var key = typeof value === "string" ? value.toUpperCase() : "";
    if (VISIT_TYPE_LABELS[key]) return VISIT_TYPE_LABELS[key];
    return VISIT_TYPE_LABELS[VISIT_TYPE_BY_CATEGORY[key] || "UNCLASSIFIED"];
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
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

  function fileLinkHtml(url, hrefUrl) {
    if (!url && !hrefUrl) return "Not uploaded";
    var href = resolveMediaUrl(hrefUrl || url);
    var rawName = String(url || hrefUrl).split("?")[0].split("/").pop() || "Uploaded file";
    try {
      rawName = decodeURIComponent(rawName);
    } catch (e) {
      // Keep the undecoded filename when it is not valid percent-encoding.
    }
    return (
      '<a href="' +
      Store.escapeHtml(href) +
      '" target="_blank" rel="noopener" style="color:#0f3d73;font-weight:bold;">' +
      Store.escapeHtml(rawName) +
      "</a>"
    );
  }

  function documentLinksHtml(visit) {
    var links = [];
    var nominationUrl = documentUrl(visit, "nomination_letter");
    if (nominationUrl) {
      links.push(
        '<a class="doc-link" href="' +
          Store.escapeHtml(resolveMediaUrl(nominationUrl)) +
          '" target="_blank" rel="noopener" title="' +
          Store.escapeHtml(decodeFilename(nominationUrl)) +
          '">Nomination Letter</a>'
      );
    }
    var departureUrl = documentUrl(visit, "departure_approval_letter");
    if (departureUrl) {
      links.push(
        '<a class="doc-link" href="' +
          Store.escapeHtml(resolveMediaUrl(departureUrl)) +
          '" target="_blank" rel="noopener" title="' +
          Store.escapeHtml(decodeFilename(departureUrl)) +
          '">Departure Approval Letter</a>'
      );
    }
    if (!links.length) return "-";
    return '<div class="doc-links">' + links.join("") + "</div>";
  }

  function decodeFilename(url) {
    var rawName = String(url || "").split("?")[0].split("/").pop() || "Uploaded file";
    try {
      return decodeURIComponent(rawName);
    } catch (e) {
      return rawName;
    }
  }

  function setCurrentFileHint(hintId, url, hrefUrl) {
    var hint = document.getElementById(hintId);
    if (!hint) return;
    if (!url && !hrefUrl) {
      hint.hidden = true;
      hint.innerHTML = "";
      return;
    }
    hint.hidden = false;
    hint.innerHTML = "Current file: " + fileLinkHtml(url, hrefUrl);
  }

  function setSelectValueOrAddOption(selectEl, value) {
    if (!selectEl) return;
    var target = value === null || value === undefined ? "" : String(value);
    var exists = false;
    for (var i = 0; i < selectEl.options.length; i++) {
      if (selectEl.options[i].value === target) {
        exists = true;
        break;
      }
    }
    if (target && !exists) {
      var opt = document.createElement("option");
      opt.value = target;
      opt.textContent = target;
      selectEl.appendChild(opt);
    }
    selectEl.value = target;
  }

  function isPlaceholderCountry(value) {
    var cleaned = normalizeText(value).toLowerCase();
    return !!PLACEHOLDER_COUNTRIES[cleaned];
  }

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  // ---------- Typeable combo widget ----------
  function Combo(inputEl, comboEl, hiddenEl, items, getLabel, getValue, onSelect) {
    this.input = inputEl;
    this.combo = comboEl;
    this.hidden = hiddenEl;
    this.items = items || [];
    this.getLabel = getLabel || function (it) { return String(it); };
    this.getValue = getValue || function (it) { return it; };
    this.onSelect = onSelect;
    this.activeIndex = -1;
    this.selectedValue = null;
    this.filteredItems = [];
    this.isOpen = false;
    var self = this;

    function compact(value) {
      return normalizeText(value)
        .toLowerCase()
        .replace(/[_\-]+/g, " ")
        .replace(/\s+/g, " ");
    }

    function itemLabel(item) {
      return String(self.getLabel(item) === null || self.getLabel(item) === undefined ? "" : self.getLabel(item));
    }

    function itemValue(item) {
      var val = self.getValue(item);
      return val === null || val === undefined ? "" : String(val);
    }

    function syncHidden(value) {
      if (!self.hidden) return;
      self.hidden.value = value === null || value === undefined ? "" : String(value);
    }

    this.close = function () {
      self.combo.classList.remove("open");
      self.isOpen = false;
      self.activeIndex = -1;
    };

    this.findItem = function (text, strict) {
      var q = compact(text);
      if (!q) return null;
      var list = self.items || [];
      var i;
      // Prefer exact code/value match (e.g. typed OTHER_AGENCY or employee ID).
      for (i = 0; i < list.length; i++) {
        if (compact(itemValue(list[i])) === q) return list[i];
      }
      // Then exact extra code (e.g. employee EID) match.
      for (i = 0; i < list.length; i++) {
        if (list[i] && list[i].eid && compact(list[i].eid) === q) return list[i];
      }
      // Then exact display-label match (case/whitespace/punctuation tolerant).
      for (i = 0; i < list.length; i++) {
        if (compact(itemLabel(list[i])) === q) return list[i];
      }
      if (strict) return null;
      // Allow unique prefix/substring typed matches (e.g. EID or unique name).
      var matches = list.filter(function (item) {
        var label = compact(itemLabel(item));
        var val = compact(itemValue(item));
        var eid = item && item.eid ? compact(item.eid) : "";
        return label.indexOf(q) !== -1 || val.indexOf(q) !== -1 || eid.indexOf(q) !== -1;
      });
      return matches.length === 1 ? matches[0] : null;
    };

    function updateActiveOption() {
      var nodes = self.combo.querySelectorAll(".combo-item");
      for (var n = 0; n < nodes.length; n++) {
        var isActive = n === self.activeIndex;
        nodes[n].classList.toggle("selected", isActive);
        if (isActive && nodes[n].scrollIntoView) {
          nodes[n].scrollIntoView({ block: "nearest" });
        }
      }
    }

    function render(filtered) {
      self.filteredItems = filtered || [];
      self.combo.innerHTML = "";
      if (!self.filteredItems.length) {
        self.close();
        return;
      }
      var fragment = document.createDocumentFragment();
      self.filteredItems.forEach(function (item, idx) {
        var label = itemLabel(item);
        var div = document.createElement("div");
        div.className = "combo-item" + (idx === self.activeIndex ? " selected" : "");
        div.setAttribute("role", "option");
        div.setAttribute("title", label);
        div.textContent = label;
        div.addEventListener("mousedown", function (e) {
          // Keep focus on the input so blur does not race the selection.
          e.preventDefault();
          self.select(item);
        });
        div.addEventListener("click", function (e) {
          e.preventDefault();
          if (self.isOpen) self.select(item);
        });
        fragment.appendChild(div);
      });
      self.combo.appendChild(fragment);
      self.combo.classList.add("open");
      self.isOpen = true;
    }

    this.filter = function (showAll) {
      var q = compact(self.input.value);
      var filtered = !showAll && q
        ? self.items.filter(function (item) {
            return (
              compact(itemLabel(item)).indexOf(q) !== -1 ||
              compact(itemValue(item)).indexOf(q) !== -1 ||
              (item && item.eid ? compact(item.eid).indexOf(q) !== -1 : false)
            );
          })
        : self.items.slice();
      self.activeIndex = -1;
      render(filtered);
    };

    this.open = function () {
      var matched = self.findItem(self.input.value, true);
      self.filter(Boolean(matched));
    };

    this.select = function (item) {
      if (!item && item !== 0) return;
      self.input.value = itemLabel(item);
      self.selectedValue = itemValue(item);
      syncHidden(self.selectedValue);
      self.close();
      if (typeof self.onSelect === "function") self.onSelect(item);
    };

    this.getSelectedValue = function () {
      return self.selectedValue !== null ? self.selectedValue : "";
    };

    // Resolve typed text to a canonical item value without forcing a selection.
    this.resolveInput = function (allowCustom) {
      var raw = normalizeText(self.input.value);
      if (!raw) return "";
      var match = self.findItem(raw, false);
      if (match) return itemValue(match);
      return allowCustom ? raw : "";
    };

    // Commit the currently typed text. Exact/unique matches update the input
    // label and hidden value; unmatched text clears the selected value.
    this.commit = function () {
      var raw = normalizeText(self.input.value);
      if (!raw) {
        self.selectedValue = null;
        syncHidden("");
        return "";
      }
      var match = self.findItem(raw, false);
      if (match) {
        var nextValue = itemValue(match);
        var changed = self.selectedValue !== nextValue;
        self.input.value = itemLabel(match);
        self.selectedValue = nextValue;
        syncHidden(nextValue);
        if (changed && typeof self.onSelect === "function") self.onSelect(match);
        return nextValue;
      }
      self.selectedValue = null;
      syncHidden("");
      return "";
    };

    this.setItems = function (newItems) {
      self.items = newItems || [];
      if (self.isOpen) self.open();
    };

    this.setValue = function (label, value) {
      self.input.value = label || "";
      self.selectedValue = value !== undefined && value !== null ? String(value) : "";
      syncHidden(self.selectedValue);
      self.close();
    };

    this.input.addEventListener("input", function () {
      self.selectedValue = null;
      syncHidden("");
      self.filter(false);
    });
    this.input.addEventListener("focus", function () {
      self.open();
    });
    this.input.addEventListener("blur", function () {
      setTimeout(function () {
        if (document.activeElement === self.input) return;
        self.commit();
        self.close();
      }, 160);
    });
    this.input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!self.isOpen) self.open();
        if (!self.filteredItems.length) return;
        self.activeIndex =
          self.activeIndex < self.filteredItems.length - 1 ? self.activeIndex + 1 : 0;
        updateActiveOption();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!self.isOpen) self.open();
        if (!self.filteredItems.length) return;
        self.activeIndex =
          self.activeIndex > 0 ? self.activeIndex - 1 : self.filteredItems.length - 1;
        updateActiveOption();
      } else if (e.key === "Enter") {
        if (self.isOpen) {
          if (self.activeIndex >= 0 && self.filteredItems[self.activeIndex]) {
            e.preventDefault();
            self.select(self.filteredItems[self.activeIndex]);
          } else {
            var exact = self.findItem(self.input.value, true);
            if (exact) {
              e.preventDefault();
              self.select(exact);
            } else if (self.filteredItems.length === 1) {
              e.preventDefault();
              self.select(self.filteredItems[0]);
            }
          }
        }
      } else if (e.key === "Escape") {
        self.close();
      } else if (e.key === "Tab") {
        self.commit();
        self.close();
      }
    });
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("visitRolePill");

    // Tab navigation
    var tabNav = document.querySelector(".tab-nav");
    var tabBtns = tabNav ? tabNav.querySelectorAll(".tab-btn") : [];
    var tabPanels = {};
    var TAB_PANEL_IDS = {
      add: "tabAdd",
      records: "tabRecords"
    };
    document.querySelectorAll(".tab-panel").forEach(function (p) {
      tabPanels[p.id] = p;
    });

    function showTab(tabId) {
      var targetPanelId = TAB_PANEL_IDS[tabId] || tabId;
      for (var i = 0; i < tabBtns.length; i++) {
        tabBtns[i].classList.toggle("active", tabBtns[i].getAttribute("data-tab") === tabId);
      }
      for (var key in tabPanels) {
        if (tabPanels.hasOwnProperty(key)) {
          tabPanels[key].classList.toggle("active", key === targetPanelId);
        }
      }
    }

    for (var i = 0; i < tabBtns.length; i++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          showTab(btn.getAttribute("data-tab"));
        });
      })(tabBtns[i]);
    }

    var initialTab = new URLSearchParams(window.location.search).get("tab");
    if (initialTab && TAB_PANEL_IDS[initialTab]) {
      showTab(initialTab);
    }

    var addEmpSelect = document.getElementById("visitEmployee");
    var addEmpHidden = document.getElementById("visitEmployeeId");
    var addEmpEidInput = document.getElementById("visitEmployeeEid");
    var addSendingSelect = document.getElementById("visitSendingOffice");
    var addCountryInput = document.getElementById("visitCountry");
    var addAgencySelect = document.getElementById("visitAgency");
    var addArrangementSelect = document.getElementById("visitSendingArrangement");
    var addSenderInput = document.getElementById("visitSendingOfficeOrAgency");
    var addCategoryInput = document.getElementById("visitCategory");
    var addPolicyInput = document.getElementById("visitPolicyReference");
    var addApprovingInput = document.getElementById("visitApprovingAuthority");
    var addApprovalRefInput = document.getElementById("visitApprovalReference");

    var editEmpSelect = document.getElementById("editVisitEmployee");
    var editEmpHidden = document.getElementById("editVisitEmployeeId");
    var editEmpEidInput = document.getElementById("editVisitEmployeeEid");
    var editSendingSelect = document.getElementById("editVisitSendingOffice");
    var editCountryInput = document.getElementById("editVisitCountry");
    var editAgencySelect = document.getElementById("editVisitAgency");
    var editArrangementSelect = document.getElementById("editVisitSendingArrangement");
    var editSenderInput = document.getElementById("editVisitSendingOfficeOrAgency");
    var editCategoryInput = document.getElementById("editVisitCategory");
    var editPolicyInput = document.getElementById("editVisitPolicyReference");
    var editApprovingInput = document.getElementById("editVisitApprovingAuthority");
    var editApprovalRefInput = document.getElementById("editVisitApprovalReference");

    var searchEl = document.getElementById("visitSearch");
    var employeeFilter = document.getElementById("visitEmployeeFilter");
    var agencyFilter = document.getElementById("visitAgencyFilter");
    var countryInput = document.getElementById("visitCountryFilter");
    var countryFilter = document.getElementById("visitCountryFilterValue");
    var countryComboEl = document.getElementById("visitCountryFilterCombo");
    var visitCountryCombo = window.NEAUI && window.NEAUI.initSearchableFilterCombo
      ? window.NEAUI.initSearchableFilterCombo({
          input: countryInput,
          hidden: countryFilter,
          list: countryComboEl,
          allLabel: "All Countries",
          onChange: function () {
            tablePage = 1;
            renderVisits();
          }
        })
      : null;
    var officeFilter = document.getElementById("visitOfficeFilter");
    var workingOfficeFilter = document.getElementById("visitWorkingOfficeFilter");
    var directorateFilter = document.getElementById("visitDirectorateFilter");
    var directorateField = document.getElementById("visitDirectorateField");
    var fiscalYearFilter = document.getElementById("visitFiscalYearFilter");
    var statusFilter = document.getElementById("visitStatusFilter");
    var tadaFilter = document.getElementById("visitTaDaFilter");
    var taProviderFilter = document.getElementById("visitTaProviderFilter");
    var daProviderFilter = document.getElementById("visitDaProviderFilter");
    var arrangementFilter = document.getElementById("visitArrangementFilter");
    var senderFilter = document.getElementById("visitSenderFilter");
    var visitTypeFilter = document.getElementById("visitTypeFilter");
    var categoryFilter = document.getElementById("visitCategoryFilter");
    var policyFilter = document.getElementById("visitPolicyFilter");
    var approvingAuthorityFilter = document.getElementById("visitApprovingAuthorityFilter");
    var durationThresholdFilter = document.getElementById("visitDurationThresholdFilter");
    var dateFromFilter = document.getElementById("visitDateFromFilter");
    var dateToFilter = document.getElementById("visitDateToFilter");
    var sortSelect = document.getElementById("visitSort");
    var resetFiltersBtn = document.getElementById("btnResetVisitFilters");
    var toggleAdvancedBtn = document.getElementById("btnToggleVisitFilters");
    var advancedPanel = document.getElementById("visitAdvancedFilters");
    var advancedFilterCount = document.getElementById("visitAdvancedFilterCount");
    var activeFilterSummary = document.getElementById("visitActiveFilterSummary");
    var activeFilterChips = document.getElementById("visitActiveFilterChips");
    var exportCsvBtn = document.getElementById("btnExportVisitsCsv");
    var exportExcelBtn = document.getElementById("btnExportVisitsExcel");
    var tableBody = document.getElementById("visitsTableBody");
    var paginationBox = document.getElementById("visitsPagination");
    var countBadge = document.getElementById("visitCountBadge");
    var countryList = document.getElementById("visitCountryList");
    var sendingAgencyList = document.getElementById("visitSendingOfficeAgencyList");
    var categoryList = document.getElementById("visitCategoryList");
    var policyList = document.getElementById("visitPolicyList");
    var approvingAuthorityList = document.getElementById("visitApprovingAuthorityList");
    var approvalReferenceList = document.getElementById("visitApprovalReferenceList");

    var employees = [];
    var directorates = [];
    var visits = [];
    var options = {};
    var meta = null;
    var currentPage = 1;
    var pageSize = 15;
    var requestSeq = 0;
    var debounceTimer = null;

    function currentDb() {
      return {
        employees: employees,
        foreignVisits: visits,
        directorates: directorates
      };
    }

    function findVisit(id) {
      var numericId = Number(id);
      for (var i = 0; i < visits.length; i++) {
        if (visits[i].id === numericId) return visits[i];
      }
      return null;
    }

    function setPillText() {
      if (!pill) return;
      var fy = options.current_fiscal_year || "";
      var scope = "Foreign Visits";
      pill.textContent = scope + (fy ? " • FY " + fy : "");
    }

    function fillSelect(selectEl, placeholderLabel, items, preserve) {
      if (!selectEl) return;
      var current = preserve ? selectEl.value : "";
      selectEl.innerHTML = "";
      if (placeholderLabel !== null && placeholderLabel !== undefined) {
        var placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = placeholderLabel;
        selectEl.appendChild(placeholder);
      }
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
      if (preserve && current) {
        var exists = false;
        for (var i = 0; i < selectEl.options.length; i++) {
          if (selectEl.options[i].value === current) {
            exists = true;
            break;
          }
        }
        if (exists) selectEl.value = current;
      }
    }

    function populateCountryCombos() {
      var countries = (options.countries || []).slice();
      var addComboEl = document.getElementById("visitCountryCombo");
      var editComboEl = document.getElementById("editVisitCountryCombo");
      if (addCountryInput && addComboEl) {
        if (window.addCountryCombo) {
          window.addCountryCombo.setItems(countries);
        } else {
          window.addCountryCombo = new Combo(addCountryInput, addComboEl, null, countries);
        }
      }
      if (editCountryInput && editComboEl) {
        if (window.editCountryCombo) {
          window.editCountryCombo.setItems(countries);
        } else {
          window.editCountryCombo = new Combo(editCountryInput, editComboEl, null, countries);
        }
      }
    }

    function populateDatalist(el, values) {
      if (!el) return;
      el.innerHTML = "";
      (values || []).forEach(function (value) {
        if (!value) return;
        var opt = document.createElement("option");
        opt.value = value;
        el.appendChild(opt);
      });
    }

    function policyOptionValues(key, fallbackKey) {
      var fromPolicy =
        options.policy_options && options.policy_options[key]
          ? options.policy_options[key]
          : null;
      return fromPolicy || options[fallbackKey || key] || [];
    }

    function populatePolicyDatalists() {
      var senderValues = (
        options.sending_office_or_agency_options ||
        options.sending_office_or_agency ||
        []
      ).slice();
      (options.sending_offices || []).forEach(function (name) {
        if (name) senderValues.push(name);
      });
      (options.working_offices || []).forEach(function (name) {
        if (name) senderValues.push(name);
      });
      directorates.forEach(function (d) {
        if (d && d.name) senderValues.push(d.name);
      });
      var uniqueSenderValues = [];
      senderValues.forEach(function (name) {
        var clean = normalizeText(name);
        if (clean && uniqueSenderValues.indexOf(clean) === -1) {
          uniqueSenderValues.push(clean);
        }
      });
      populateDatalist(sendingAgencyList, uniqueSenderValues);
      populateDatalist(categoryList, policyOptionValues("visit_categories"));
      populateDatalist(policyList, policyOptionValues("policy_references"));
      populateDatalist(
        approvingAuthorityList,
        policyOptionValues("approving_authorities")
      );
      populateDatalist(
        approvalReferenceList,
        policyOptionValues("approval_references")
      );
    }

    function populateSendingArrangementSelects() {
      var items = (options.sending_arrangements || []).length
        ? options.sending_arrangements
        : [
            { value: "OWN_OFFICE", label: "Own Office" },
            { value: "ANOTHER_OFFICE", label: "Another Office" },
            { value: "ANOTHER_AGENCY", label: "Agency" }
          ];
      fillSelect(
        addArrangementSelect,
        "-- Select Sending Arrangement --",
        items,
        true
      );
      fillSelect(
        editArrangementSelect,
        "-- Select Sending Arrangement --",
        items,
        true
      );
    }

    function populateAgencySelects() {
      var datalist = document.getElementById("visitAgencyList");
      if (!datalist) return;
      datalist.innerHTML = "";
      (options.sponsor_agency_names || []).forEach(function (name) {
        var opt = document.createElement("option");
        opt.value = name;
        datalist.appendChild(opt);
      });
    }

    function buildEmployeeItems() {
      return employees.map(function (emp) {
        return {
          label: emp.full_name + (emp.designation ? " (" + emp.designation + ")" : ""),
          value: emp.id,
          eid: emp.employee_id,
          emp: emp
        };
      });
    }

    function populateEmployeeSelects() {
      var items = buildEmployeeItems();
      var datalist = document.getElementById("visitEmployeeList");
      if (datalist) {
        datalist.innerHTML = "";
        items.forEach(function (item) {
          var opt = document.createElement("option");
          opt.value = item.label;
          datalist.appendChild(opt);
        });
      }
      // Add form employee combo (reuse the existing widget so listeners and
      // selection state are not duplicated when dropdowns are repopulated).
      var addEmpComboEl = document.getElementById("visitEmployeeCombo");
      if (addEmpSelect && addEmpComboEl) {
        if (!window.addEmpCombo) {
          window.addEmpCombo = new Combo(
            addEmpSelect,
            addEmpComboEl,
            addEmpHidden,
            items,
            function (it) { return it.label; },
            function (it) { return it.value; },
            function (item) {
              if (addEmpEidInput) {
                addEmpEidInput.value = (item.emp && item.emp.employee_id) || item.eid || "";
              }
              syncAdminDirectorate(ADD_FORM_IDS);
              syncSenderField(ADD_FORM_IDS, { employeeChanged: true });
            }
          );
        } else {
          window.addEmpCombo.setItems(items);
        }
      }
      // Edit form employee combo
      var editEmpComboEl = document.getElementById("editVisitEmployeeCombo");
      if (editEmpSelect && editEmpComboEl) {
        if (!window.editEmpCombo) {
          window.editEmpCombo = new Combo(
            editEmpSelect,
            editEmpComboEl,
            editEmpHidden,
            items,
            function (it) { return it.label; },
            function (it) { return it.value; },
            function (item) {
              if (editEmpEidInput) {
                editEmpEidInput.value = (item.emp && item.emp.employee_id) || item.eid || "";
              }
              syncAdminDirectorate(EDIT_FORM_IDS);
              syncSenderField(EDIT_FORM_IDS, { employeeChanged: true });
            }
          );
        } else {
          window.editEmpCombo.setItems(items);
        }
      }
    }

    function populateSendingOfficeSelects() {
      [addSendingSelect, editSendingSelect].forEach(function (sel) {
        if (!sel) return;
        var previous = sel.value;
        sel.innerHTML = "";
        if (user.role === "DIRECTORATE") {
          var ownOption = document.createElement("option");
          ownOption.value = String(user.directorateId);
          ownOption.textContent = user.directorateName;
          sel.appendChild(ownOption);
          sel.value = String(user.directorateId);
          sel.disabled = true;
        } else if (directorates.length === 0) {
          var emptyOption = document.createElement("option");
          emptyOption.value = "";
          emptyOption.textContent = "No directorates available";
          sel.appendChild(emptyOption);
          sel.disabled = true;
        } else {
          directorates.forEach(function (d) {
            var opt = document.createElement("option");
            opt.value = String(d.id);
            opt.textContent = d.name;
            sel.appendChild(opt);
          });
          sel.disabled = false;
          if (previous) sel.value = previous;
        }
      });
    }

    function populateFormDropdowns() {
      populateEmployeeSelects();
      populateSendingOfficeSelects();
      populateAgencySelects();
      populateSendingArrangementSelects();
    }

    function populateFilterOptions() {
      // Country filter: every country is selectable; visited countries appear first.
      var visited = (options.visited_countries || []).slice();
      var sourceCountries = visited.length > 0 ? visited : (options.countries || []).slice();
      var seenCountries = {};
      var countryItems = [];
      function addCountryItem(name) {
        var clean = normalizeText(name);
        if (!clean) return;
        var key = clean.toLowerCase();
        if (seenCountries[key]) return;
        seenCountries[key] = true;
        countryItems.push({ value: clean, label: clean });
      }
      sourceCountries.forEach(addCountryItem);
      countryItems.sort(function (a, b) {
        return a.label.localeCompare(b.label);
      });
      if (visitCountryCombo) {
        visitCountryCombo.setItems(countryItems);
      }

      // Sending office filter (hidden for directorate users; backend also scopes).
      if (officeFilter) {
        var officeField = officeFilter.closest
          ? officeFilter.closest(".slicer-field")
          : null;
        if (user.role === "DIRECTORATE") {
          officeFilter.hidden = true;
          if (officeField) officeField.hidden = true;
        } else {
          officeFilter.hidden = false;
          if (officeField) officeField.hidden = false;
          var offices = options.sending_offices || [];
          var curOffice = officeFilter.value;
          officeFilter.innerHTML = '<option value="ALL">All Sending Offices</option>';
          offices.forEach(function (o) {
            var opt = document.createElement("option");
            opt.value = o;
            opt.textContent = o;
            officeFilter.appendChild(opt);
          });
          var officeFound = false;
          for (var oi = 0; oi < officeFilter.options.length; oi++) {
            if (officeFilter.options[oi].value === curOffice) {
              officeFound = true;
              break;
            }
          }
          officeFilter.value = officeFound ? curOffice : "ALL";
        }
      }

      // Directorate filter (admin only).
      if (directorateFilter) {
        if (user.role !== "ADMIN") {
          directorateFilter.hidden = true;
          if (directorateField) directorateField.hidden = true;
        } else {
          directorateFilter.hidden = false;
          if (directorateField) directorateField.hidden = false;
          var curDir = directorateFilter.value;
          directorateFilter.innerHTML = '<option value="ALL">All Directorates</option>';
          directorates.forEach(function (d) {
            var opt = document.createElement("option");
            opt.value = String(d.id);
            opt.textContent = d.name;
            directorateFilter.appendChild(opt);
          });
          var dirFound = false;
          for (var di = 0; di < directorateFilter.options.length; di++) {
            if (directorateFilter.options[di].value === curDir) {
              dirFound = true;
              break;
            }
          }
          directorateFilter.value = dirFound ? curDir : "ALL";
        }
      }

      // Employee filter.
      if (employeeFilter) {
        var curEmployee = employeeFilter.value;
        employeeFilter.innerHTML = '<option value="ALL">All Employees</option>';
        employees.forEach(function (emp) {
          var opt = document.createElement("option");
          opt.value = String(emp.id);
          opt.textContent = emp.employee_id + " — " + emp.full_name;
          employeeFilter.appendChild(opt);
        });
        employeeFilter.value = "ALL";
        for (var ei = 0; ei < employeeFilter.options.length; ei++) {
          if (employeeFilter.options[ei].value === curEmployee) {
            employeeFilter.value = curEmployee;
            break;
          }
        }
      }

      // Agency filter.
      if (agencyFilter) {
        var curAgency = agencyFilter.value;
        agencyFilter.innerHTML = '<option value="ALL">All Agencies</option>';
        (options.sponsor_agency_names || []).forEach(function (name) {
          var opt = document.createElement("option");
          opt.value = name;
          opt.textContent = name;
          agencyFilter.appendChild(opt);
        });
        for (var ai = 0; ai < agencyFilter.options.length; ai++) {
          if (agencyFilter.options[ai].value === curAgency) {
            agencyFilter.value = curAgency;
            break;
          }
        }
      }

      // Working office filter.
      if (workingOfficeFilter) {
        var curWorking = workingOfficeFilter.value;
        workingOfficeFilter.innerHTML = '<option value="ALL">All Working Offices</option>';
        (options.working_offices || []).forEach(function (o) {
          var opt = document.createElement("option");
          opt.value = o;
          opt.textContent = o;
          workingOfficeFilter.appendChild(opt);
        });
        for (var wi = 0; wi < workingOfficeFilter.options.length; wi++) {
          if (workingOfficeFilter.options[wi].value === curWorking) {
            workingOfficeFilter.value = curWorking;
            break;
          }
        }
      }

      // Fiscal year filter.
      if (fiscalYearFilter) {
        var years = (options.fiscal_years || []).slice();
        if (options.current_fiscal_year && years.indexOf(options.current_fiscal_year) === -1) {
          years.unshift(options.current_fiscal_year);
        }
        years = years.filter(function (y, idx, arr) {
          return y && arr.indexOf(y) === idx;
        }).sort();
        var curFy = fiscalYearFilter.value;
        fiscalYearFilter.innerHTML = '<option value="ALL">All Fiscal Years</option>';
        years.forEach(function (fy) {
          var opt = document.createElement("option");
          opt.value = fy;
          opt.textContent = "FY " + fy;
          fiscalYearFilter.appendChild(opt);
        });
        var fyFound = false;
        for (var fi = 0; fi < fiscalYearFilter.options.length; fi++) {
          if (fiscalYearFilter.options[fi].value === curFy) {
            fyFound = true;
            break;
          }
        }
        fiscalYearFilter.value = fyFound ? curFy : "ALL";
      }

      // Sending office filter from backend options.
      if (senderFilter) {
        var curSender = senderFilter.value;
        var senderOptions =
          options.sending_office_or_agency_options ||
          options.sending_office_or_agency ||
          [];
        senderFilter.innerHTML =
          '<option value="ALL">All Sending Offices</option>';
        senderOptions.forEach(function (name) {
          var opt = document.createElement("option");
          opt.value = name;
          opt.textContent = name;
          senderFilter.appendChild(opt);
        });
        var senderFound = false;
        for (var si = 0; si < senderFilter.options.length; si++) {
          if (senderFilter.options[si].value === curSender) {
            senderFound = true;
            break;
          }
        }
        senderFilter.value = senderFound ? curSender : "ALL";
      }

      function rebuildTextFilter(selectEl, allLabel, items) {
        if (!selectEl) return;
        var current = selectEl.value;
        selectEl.innerHTML = "";
        var allOpt = document.createElement("option");
        allOpt.value = "ALL";
        allOpt.textContent = allLabel;
        selectEl.appendChild(allOpt);
        (items || []).forEach(function (item) {
          var opt = document.createElement("option");
          opt.value = item;
          opt.textContent = item;
          selectEl.appendChild(opt);
        });
        var found = false;
        for (var i = 0; i < selectEl.options.length; i++) {
          if (selectEl.options[i].value === current) {
            found = true;
            break;
          }
        }
        selectEl.value = found ? current : "ALL";
      }

      rebuildTextFilter(
        categoryFilter,
        "All Visit Categories",
        policyOptionValues("visit_categories")
      );
      rebuildTextFilter(
        policyFilter,
        "All Policy / Regulation References",
        policyOptionValues("policy_references")
      );
      rebuildTextFilter(
        approvingAuthorityFilter,
        "All Approving Authorities",
        policyOptionValues("approving_authorities")
      );

      // Duration threshold conditions from backend metadata.
      if (durationThresholdFilter) {
        var curThreshold = durationThresholdFilter.value;
        durationThresholdFilter.innerHTML = '<option value="ALL">All Durations</option>';
        (options.duration_thresholds || []).forEach(function (t) {
          var opt = document.createElement("option");
          opt.value = t.key;
          opt.textContent = t.label;
          durationThresholdFilter.appendChild(opt);
        });
        var tFound = false;
        for (var ti = 0; ti < durationThresholdFilter.options.length; ti++) {
          if (durationThresholdFilter.options[ti].value === curThreshold) {
            tFound = true;
            break;
          }
        }
        durationThresholdFilter.value = tFound ? curThreshold : "ALL";
      }
    }

    function populateAllOptions() {
      setPillText();
      populateCountryCombos();
      populatePolicyDatalists();
      populateFormDropdowns();
      populateFilterOptions();
      populateTaDaCombos();
      updateTaDaHint(ADD_FORM_IDS);
      updateTaDaHint(EDIT_FORM_IDS);
    }

    function populateTaDaCombos() {
      var providerItems = (options.providers || []).length
        ? (options.providers || []).map(function (p) {
            return { value: p.value, label: p.label };
          })
        : [
            { value: "NEA", label: "NEA" },
            { value: "OTHER_AGENCY", label: "Agency" },
            { value: "NONE", label: "None (Self-sponsored)" }
          ];
      // Ensure "None" is always available even if backend omits it.
      var hasNone = providerItems.some(function (p) { return p.value === "NONE"; });
      if (!hasNone) {
        providerItems.push({ value: "NONE", label: "None (Self-sponsored)" });
      }

      function makeCombo(existing, inputId, comboId, hintIds) {
        var inputEl = document.getElementById(inputId);
        var comboEl = document.getElementById(comboId);
        if (!inputEl || !comboEl) return existing || null;
        if (existing) {
          existing.setItems(providerItems);
          return existing;
        }
        return new Combo(
          inputEl,
          comboEl,
          null,
          providerItems,
          function (it) { return it.label; },
          function (it) { return it.value; },
          function () {
            if (hintIds) updateTaDaHint(hintIds);
          }
        );
      }

      window.addTaCombo = makeCombo(window.addTaCombo, "visitTa", "visitTaCombo", ADD_FORM_IDS);
      window.addDaCombo = makeCombo(window.addDaCombo, "visitDa", "visitDaCombo", ADD_FORM_IDS);
      window.editTaCombo = makeCombo(window.editTaCombo, "editVisitTa", "editVisitTaCombo", EDIT_FORM_IDS);
      window.editDaCombo = makeCombo(window.editDaCombo, "editVisitDa", "editVisitDaCombo", EDIT_FORM_IDS);
    }

    async function loadInitialData() {
      var requests = [
        Api.get("/employees/"),
        Api.get("/foreign-visits/options/")
      ];
      if (user.role === "ADMIN") {
        requests.push(Api.get("/dashboard/directorates/"));
      }
      var results = await Promise.all(requests);
      employees = (results[0] || []).map(Api.mapEmployee);
      options = results[1] || {};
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
    }

    async function refreshOptionsOnly() {
      try {
        options = (await Api.get("/foreign-visits/options/")) || {};
        populateCountryCombos();
        populatePolicyDatalists();
        populateFilterOptions();
        populateAgencySelects();
      } catch (error) {
        console.warn("Unable to refresh foreign visit options:", error);
      }
    }

    function buildVisitQuery() {
      var params = {
        page: currentPage,
        page_size: pageSize,
        paginate: 1
      };

      var search = searchEl ? searchEl.value.trim() : "";
      if (search) params.search = search;

      if (employeeFilter && employeeFilter.value !== "ALL") {
        params.employee = employeeFilter.value;
      }
      if (agencyFilter && agencyFilter.value !== "ALL") {
        params.agency = agencyFilter.value;
      }
      if (workingOfficeFilter && workingOfficeFilter.value !== "ALL") {
        params.working_office = workingOfficeFilter.value;
      }

      var countryVal = countryFilter ? countryFilter.value : "ALL";
      if (countryVal && countryVal !== "ALL") {
        params.country_exact = countryVal;
      }

      if (user.role !== "DIRECTORATE" && officeFilter && officeFilter.value !== "ALL") {
        params.sending_office = officeFilter.value;
      }
      if (user.role === "ADMIN" && directorateFilter && directorateFilter.value !== "ALL") {
        params.directorate = directorateFilter.value;
      }
      if (fiscalYearFilter && fiscalYearFilter.value !== "ALL") {
        params.fiscal_year = fiscalYearFilter.value;
      }
      if (statusFilter && statusFilter.value !== "ALL") {
        params.status = statusFilter.value;
      }
      if (tadaFilter && tadaFilter.value !== "ALL") {
        params.ta_da_category = tadaFilter.value;
      }
      if (taProviderFilter && taProviderFilter.value !== "ALL") {
        params.ta_provider = taProviderFilter.value;
      }
      if (daProviderFilter && daProviderFilter.value !== "ALL") {
        params.da_provider = daProviderFilter.value;
      }
      if (arrangementFilter && arrangementFilter.value !== "ALL") {
        params.sending_arrangement = arrangementFilter.value;
      }
      if (senderFilter && senderFilter.value !== "ALL") {
        params.sending_office_or_agency = senderFilter.value;
      }
      if (visitTypeFilter && visitTypeFilter.value !== "ALL") {
        params.visit_type = visitTypeFilter.value;
      }
      if (categoryFilter && categoryFilter.value !== "ALL") {
        params.visit_category = categoryFilter.value;
      }
      if (policyFilter && policyFilter.value !== "ALL") {
        params.policy_reference = policyFilter.value;
      }
      if (approvingAuthorityFilter && approvingAuthorityFilter.value !== "ALL") {
        params.approving_authority = approvingAuthorityFilter.value;
      }
      if (durationThresholdFilter && durationThresholdFilter.value !== "ALL") {
        params.duration_threshold = durationThresholdFilter.value;
      }
      if (filterFromPicker) {
        var filterFromAd = filterFromPicker.getAdValue();
        if (filterFromAd) params.date_from = filterFromAd;
      } else if (dateFromFilter && dateFromFilter.value) {
        params.date_from = dateFromFilter.value;
      }
      if (filterToPicker) {
        var filterToAd = filterToPicker.getAdValue();
        if (filterToAd) params.date_to = filterToAd;
      } else if (dateToFilter && dateToFilter.value) {
        params.date_to = dateToFilter.value;
      }
      if (sortSelect && sortSelect.value) {
        params.ordering = sortSelect.value;
      }
      return params;
    }

    function renderPagination() {
      if (!paginationBox) return;
      if (!meta || meta.total_pages <= 1) {
        paginationBox.hidden = true;
        paginationBox.innerHTML = "";
        return;
      }
      var start = (meta.page - 1) * meta.page_size + 1;
      var end = Math.min(meta.page * meta.page_size, meta.count);
      paginationBox.hidden = false;
      paginationBox.innerHTML =
        "<span>Showing " + start + "–" + end + " of " + meta.count + " visit(s)</span>" +
        '<div class="pagination-controls">' +
        '<button type="button" class="btn btn-light btn-sm" id="visitsPrevPage"' +
        (meta.page <= 1 ? " disabled" : "") +
        ">Previous</button>" +
        '<span>Page ' + meta.page + " of " + meta.total_pages + "</span>" +
        '<button type="button" class="btn btn-light btn-sm" id="visitsNextPage"' +
        (meta.page >= meta.total_pages ? " disabled" : "") +
        ">Next</button>" +
        "</div>";

      var prevBtn = document.getElementById("visitsPrevPage");
      var nextBtn = document.getElementById("visitsNextPage");
      if (prevBtn) {
        prevBtn.addEventListener("click", function () {
          if (currentPage > 1) {
            currentPage--;
            loadVisits();
          }
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener("click", function () {
          if (meta && currentPage < meta.total_pages) {
            currentPage++;
            loadVisits();
          }
        });
      }
    }

    function renderVisits() {
      if (!tableBody) return;
      var total = meta ? meta.count : visits.length;
      renderVisitFilterUI(total);
      if (countBadge) countBadge.textContent = total + " record(s)";

      if (visits.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="12"><div class="empty-state"><strong>No foreign visit records found</strong>Try clearing filters or record a new foreign visit above.</div></td></tr>';
        renderPagination();
        return;
      }

      tableBody.innerHTML = visits
        .map(function (v) {
          var status = v.status || Store.getVisitStatus(v);
          var durationText =
            v.duration_days !== null && v.duration_days !== undefined
              ? v.duration_days + " d"
              : "-";
          var taLabel = formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v);
          var daLabel = formatProviderWithAgency(v.da_provider, v.da_provider_label, v);
          var empName = v.employee_name || "Unknown";
          var designation = v.employee_designation ? " (" + v.employee_designation + ")" : "";
          var purpose = v.display_purpose || v.purpose || v.remarks || "-";
          var arrangementText =
            v.sending_arrangement_label || arrangementLabel(v.sending_arrangement);
          var senderText = v.sending_office_or_agency || "-";
          var visitTypeText =
            v.visit_type_label || visitTypeLabel(v.visit_type || v.ta_da_category);
          var policyBits = [];
          if (v.visit_category) policyBits.push("Category: " + v.visit_category);
          if (v.policy_reference) policyBits.push("Policy: " + v.policy_reference);
          if (v.approving_authority) {
            policyBits.push("Approving: " + v.approving_authority);
          }
          if (v.approval_reference) {
            policyBits.push("Approval Ref: " + v.approval_reference);
          }
          var policyText = policyBits.length ? policyBits.join(" • ") : "-";
          var empSub = [v.employee_designation, v.working_office].filter(Boolean).join(" • ");
          var sendingSub = [arrangementText, senderText !== "-" ? senderText : ""].filter(Boolean).join(" • ");
          var agencyName =
            v.agency_name ||
            v.sponsor_agency_name ||
            (v.sending_arrangement === "ANOTHER_AGENCY" ? v.sending_office_or_agency : "") ||
            "";
          var agencyCell = agencyName
            ? "<strong>" + Store.escapeHtml(agencyName) + "</strong>"
            : "-";
          var purposeSubParts = [];
          if (policyText !== "-") purposeSubParts.push(policyText);
          var purposeSub = purposeSubParts.join(" • ");
          var datesRange = (v.visit_from || "-") + " → " + (v.visit_to || "-");

          return (
            "<tr>" +
            "<td style='white-space:nowrap;'><strong>" + Store.escapeHtml(v.employee_eid || "-") + "</strong></td>" +
            "<td><strong>" + Store.escapeHtml(empName) + "</strong>" +
            (empSub ? '<span class="table-sub">' + Store.escapeHtml(empSub) + "</span>" : "") +
            "</td>" +
            "<td>" + Store.escapeHtml(v.sending_office || "-") +
            (sendingSub ? '<span class="table-sub">' + Store.escapeHtml(sendingSub) + "</span>" : "") +
            "</td>" +
            "<td>" + agencyCell + "</td>" +
            "<td><strong>" + Store.escapeHtml(v.country || "-") + "</strong></td>" +
            "<td style='white-space:nowrap;'><strong>" + Store.escapeHtml(v.fiscal_year ? "FY " + v.fiscal_year : "-") + "</strong></td>" +
            "<td>" + Store.escapeHtml(purpose) +
            (purposeSub ? '<span class="table-sub">' + Store.escapeHtml(purposeSub) + "</span>" : "") +
            "</td>" +
            "<td style='white-space:nowrap;'>TA: " + Store.escapeHtml(taLabel) + " / DA: " + Store.escapeHtml(daLabel) +
            '<span class="table-sub">' + Store.escapeHtml(visitTypeText) + "</span>" +
            "</td>" +
            "<td style='white-space:nowrap;'>" + Store.escapeHtml(datesRange) +
            ((v.visit_from_bs && v.visit_to_bs)
              ? '<span class="table-sub">BS: ' + Store.escapeHtml(v.visit_from_bs + " → " + v.visit_to_bs) + "</span>"
              : "") +
            '<span class="table-sub">Duration: ' + Store.escapeHtml(durationText) + "</span>" +
            "</td>" +
            "<td>" + documentLinksHtml(v) + "</td>" +
            "<td>" + statusBadge(status) + "</td>" +
            '<td><div class="actions-cell">' +
            '<button type="button" class="btn btn-light btn-sm" data-view-visit="' + v.id + '">View</button>' +
            '<button type="button" class="btn btn-light btn-sm" data-edit-visit="' + v.id + '">Edit</button>' +
            '<button type="button" class="btn btn-danger btn-sm" data-del-visit="' + v.id + '">Delete</button>' +
            "</div></td>" +
            "</tr>"
          );
        })
        .join("");

      renderPagination();
    }

    async function loadVisits() {
      var seq = ++requestSeq;
      renderVisitFilterUI();
      try {
        var payload = await Api.get(
          "/foreign-visits/" + Api.buildQuery(buildVisitQuery())
        );
        if (seq !== requestSeq) return;
        var parsed = Api.extractResults(payload);
        visits = parsed.items.map(Api.mapVisit);
        meta = parsed.meta;
        if (meta && meta.page) currentPage = meta.page;
        renderVisits();
      } catch (error) {
        if (seq !== requestSeq) return;
        showLoadError(error);
        if (tableBody) {
          tableBody.innerHTML =
            '<tr><td colspan="12"><div class="empty-state"><strong>Unable to load foreign visits</strong>Please refresh the page or try again.</div></td></tr>';
        }
        if (countBadge) countBadge.textContent = "0 record(s)";
        if (paginationBox) {
          paginationBox.hidden = true;
          paginationBox.innerHTML = "";
        }
      }
    }

    function reloadFromFirstPage() {
      currentPage = 1;
      loadVisits();
    }

    function selectedFilterLabel(selectEl, fallback) {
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

    function dateFilterAd(picker, input) {
      if (picker) return picker.getAdValue();
      return input ? String(input.value || "").trim() : "";
    }

    function dateFilterDisplay(picker, input) {
      if (input && String(input.value || "").trim()) return String(input.value).trim();
      return picker ? picker.getAdValue() : "";
    }

    function getActiveVisitFilters() {
      var items = [];
      if (searchEl && searchEl.value.trim()) {
        items.push({
          key: "search",
          label: "Search",
          value: searchEl.value.trim(),
          advanced: false
        });
      }

      [
        { key: "fiscal_year", el: fiscalYearFilter, label: "Fiscal Year", advanced: false },
        { key: "status", el: statusFilter, label: "Status", advanced: false },
        { key: "employee", el: employeeFilter, label: "Employee", advanced: false },
        { key: "country", el: countryFilter, label: "Destination Country", advanced: false },
        { key: "sending_office_directorate", el: officeFilter, label: "Assigned Directorate", advanced: true },
        { key: "directorate", el: directorateFilter, label: "Directorate", advanced: true },
        { key: "working_office", el: workingOfficeFilter, label: "Working Office", advanced: true },
        { key: "sending_arrangement", el: arrangementFilter, label: "Sending Arrangement", advanced: true },
        { key: "sender", el: senderFilter, label: "Sending Office", advanced: true },
        { key: "agency", el: agencyFilter, label: "Agency / Sponsor", advanced: true },
        { key: "visit_type", el: visitTypeFilter, label: "Visit Type", advanced: true },
        { key: "ta_da_category", el: tadaFilter, label: "TA / DA Category", advanced: true },
        { key: "ta_provider", el: taProviderFilter, label: "TA Provider", advanced: true },
        { key: "da_provider", el: daProviderFilter, label: "DA Provider", advanced: true },
        { key: "duration", el: durationThresholdFilter, label: "Duration", advanced: true }
      ].forEach(function (spec) {
        if (!spec.el || spec.el.value === "ALL" || spec.el.value === "") return;
        items.push({
          key: spec.key,
          label: spec.label,
          value: selectedFilterLabel(spec.el, spec.el.value),
          advanced: spec.advanced
        });
      });

      var fromAd = dateFilterAd(filterFromPicker, dateFromFilter);
      if (fromAd) {
        items.push({
          key: "date_from",
          label: "Departure From",
          value: dateFilterDisplay(filterFromPicker, dateFromFilter) || fromAd,
          advanced: false
        });
      }
      var toAd = dateFilterAd(filterToPicker, dateToFilter);
      if (toAd) {
        items.push({
          key: "date_to",
          label: "Return To",
          value: dateFilterDisplay(filterToPicker, dateToFilter) || toAd,
          advanced: false
        });
      }
      return items;
    }

    function renderVisitFilterUI(totalCount) {
      var items = getActiveVisitFilters();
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
              ? "No filters applied • " + totalCount + " record(s)"
              : "No filters applied";
        } else {
          activeFilterSummary.textContent =
            items.length +
            " active filter" +
            (items.length === 1 ? "" : "s") +
            (typeof totalCount === "number" ? " • " + totalCount + " record(s)" : "");
        }
      }

      if (activeFilterChips) {
        activeFilterChips.hidden = items.length === 0;
        activeFilterChips.innerHTML = items
          .map(function (item) {
            var label = Store.escapeHtml(item.label);
            var value = Store.escapeHtml(item.value);
            return (
              '<button type="button" class="filter-chip" data-remove-visit-filter="' +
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

      if (resetFiltersBtn) {
        resetFiltersBtn.classList.toggle("is-active", items.length > 0);
      }
    }

    function clearVisitFilter(key) {
      if (key === "search") {
        if (searchEl) searchEl.value = "";
        return;
      }
      if (key === "date_from") {
        if (dateFromFilter) dateFromFilter.value = "";
        if (filterFromPicker) filterFromPicker.refreshPreview();
        return;
      }
      if (key === "date_to") {
        if (dateToFilter) dateToFilter.value = "";
        if (filterToPicker) filterToPicker.refreshPreview();
        return;
      }
      if (key === "country") {
        if (visitCountryCombo) visitCountryCombo.clear();
        else if (countryFilter) countryFilter.value = "ALL";
        return;
      }
      var selectMap = {
        fiscal_year: fiscalYearFilter,
        status: statusFilter,
        employee: employeeFilter,
        sending_office_directorate: officeFilter,
        directorate: directorateFilter,
        working_office: workingOfficeFilter,
        sending_arrangement: arrangementFilter,
        sender: senderFilter,
        agency: agencyFilter,
        visit_type: visitTypeFilter,
        ta_da_category: tadaFilter,
        ta_provider: taProviderFilter,
        da_provider: daProviderFilter,
        duration: durationThresholdFilter
      };
      if (selectMap[key]) selectMap[key].value = "ALL";
    }

    function setAdvancedVisitFiltersOpen(open) {
      if (!advancedPanel || !toggleAdvancedBtn) return;
      advancedPanel.hidden = !open;
      toggleAdvancedBtn.setAttribute("aria-expanded", open ? "true" : "false");
      var label = toggleAdvancedBtn.querySelector(".filter-more-label");
      if (label) label.textContent = open ? "Hide Filters" : "More Filters";
    }

    function clearAllVisitFilters() {
      if (searchEl) searchEl.value = "";
      if (visitCountryCombo) visitCountryCombo.clear();
      [
        employeeFilter,
        agencyFilter,
        workingOfficeFilter,
        officeFilter,
        directorateFilter,
        fiscalYearFilter,
        statusFilter,
        tadaFilter,
        taProviderFilter,
        daProviderFilter,
        arrangementFilter,
        senderFilter,
        visitTypeFilter,
        categoryFilter,
        policyFilter,
        approvingAuthorityFilter,
        durationThresholdFilter
      ].forEach(function (sel) {
        if (sel) sel.value = "ALL";
      });
      if (dateFromFilter) dateFromFilter.value = "";
      if (dateToFilter) dateToFilter.value = "";
      if (filterFromPicker) filterFromPicker.refreshPreview();
      if (filterToPicker) filterToPicker.refreshPreview();
      if (sortSelect) sortSelect.value = "-visit_from";
    }

    // --- Form helpers -----------------------------------------------------

    function formatDays(val, emptyLabel) {
      if (val === null || val === undefined) return emptyLabel || "-";
      return val + (val === 1 ? " day" : " days");
    }

    function formatDurationDiff(diff) {
      if (diff === null || diff === undefined) return "-";
      if (diff === 0) return "0 days (On schedule)";
      var abs = Math.abs(diff);
      var unit = abs === 1 ? "day" : "days";
      return (diff > 0 ? "+" + diff : String(diff)) + " " + unit;
    }

    function formatMoney(amount, currency) {
      if (amount === null || amount === undefined || isNaN(amount)) return "-";
      return (currency || "USD") + " " + Number(amount).toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }

    var ADD_FORM_IDS = {
      emp: "visitEmployee",
      empEid: "visitEmployeeEid",
      empHidden: "visitEmployeeId",
      sending: "visitSendingOffice",
      sendingArrangement: "visitSendingArrangement",
      senderGroup: "visitSenderGroup",
      senderHint: "visitSenderHint",
      sender: "visitSendingOfficeOrAgency",
      agencyGroup: "visitAgencyGroup",
      country: "visitCountry",
      agency: "visitAgency",
      duration: "visitDuration",
      fiscalYear: "visitFiscalYear",
      purpose: "visitPurpose",
      remarks: "visitRemarks",
      visitCategory: "visitCategory",
      policyReference: "visitPolicyReference",
      approvingAuthority: "visitApprovingAuthority",
      approvalReference: "visitApprovalReference",
      nominationLetter: "visitNominationLetter",
      departureApprovalLetter: "visitDepartureApprovalLetter",
      approvedFrom: "visitFrom",
      approvedTo: "visitTo",
      actualFrom: "visitActualFrom",
      actualTo: "visitActualTo",
      ta: "visitTa",
      da: "visitDa",
      taDaHint: "visitTaDaCategoryHint",
      dp: "visitDp",
      perDay: "visitPerDayAllowance",
      currency: "visitCurrency",
      sumApproved: "sumApprovedDuration",
      sumActual: "sumActualDuration",
      sumDiff: "sumDurationDiff",
      sumDp: "sumDpRate",
      sumPerDay: "sumPerDayAllowance",
      sumTotal: "sumTotalAllowance",
      sumNote: "sumEligibleDaysNote"
    };

    var EDIT_FORM_IDS = {
      emp: "editVisitEmployee",
      empEid: "editVisitEmployeeEid",
      empHidden: "editVisitEmployeeId",
      sending: "editVisitSendingOffice",
      sendingArrangement: "editVisitSendingArrangement",
      senderGroup: "editVisitSenderGroup",
      senderHint: "editVisitSenderHint",
      sender: "editVisitSendingOfficeOrAgency",
      agencyGroup: "editVisitAgencyGroup",
      country: "editVisitCountry",
      agency: "editVisitAgency",
      duration: "editVisitDuration",
      fiscalYear: "editVisitFiscalYear",
      purpose: "editVisitPurpose",
      remarks: "editVisitRemarks",
      visitCategory: "editVisitCategory",
      policyReference: "editVisitPolicyReference",
      approvingAuthority: "editVisitApprovingAuthority",
      approvalReference: "editVisitApprovalReference",
      nominationLetter: "editVisitNominationLetter",
      departureApprovalLetter: "editVisitDepartureApprovalLetter",
      approvedFrom: "editVisitFrom",
      approvedTo: "editVisitTo",
      actualFrom: "editVisitActualFrom",
      actualTo: "editVisitActualTo",
      ta: "editVisitTa",
      da: "editVisitDa",
      taDaHint: "editVisitTaDaCategoryHint",
      dp: "editVisitDp",
      perDay: "editVisitPerDayAllowance",
      currency: "editVisitCurrency",
      sumApproved: "editSumApprovedDuration",
      sumActual: "editSumActualDuration",
      sumDiff: "editSumDurationDiff",
      sumDp: "editSumDpRate",
      sumPerDay: "editSumPerDayAllowance",
      sumTotal: "editSumTotalAllowance",
      sumNote: "editSumEligibleDaysNote"
    };

    // Calendar input mode per form: "ad" (Gregorian/English) or "bs" (Bikram Sambat/Nepali).
    // Backend always stores AD dates; BS input uses the interactive NepaliDatePicker and
    // converts accurately to AD before saving.
    var NDP = window.NepaliDatePicker;
    var NDL = window.NepaliDateLib;
    var addCalMode = "ad";
    var editCalMode = "ad";
    var addDatePickers = {};
    var editDatePickers = {};
    var filterFromPicker = null;
    var filterToPicker = null;

    function pickersForIds(ids) {
      return ids.fiscalYear === "editVisitFiscalYear" ? editDatePickers : addDatePickers;
    }
    function calModeForIds(ids) {
      return ids.fiscalYear === "editVisitFiscalYear" ? editCalMode : addCalMode;
    }
    function setCalModeForIds(ids, mode) {
      if (ids.fiscalYear === "editVisitFiscalYear") editCalMode = mode;
      else addCalMode = mode;
    }
    function attachFormDatePickers(ids, mode) {
      if (!NDP) return {};
      var map = {};
      [ids.approvedFrom, ids.approvedTo, ids.actualFrom, ids.actualTo].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
          map[id] = NDP.attach(el, { mode: mode, showPreview: true });
        }
      });
      return map;
    }
    addDatePickers = attachFormDatePickers(ADD_FORM_IDS, addCalMode);
    editDatePickers = attachFormDatePickers(EDIT_FORM_IDS, editCalMode);
    if (NDP && dateFromFilter) {
      filterFromPicker = NDP.attach(dateFromFilter, { mode: "ad", showPreview: true });
    }
    if (NDP && dateToFilter) {
      filterToPicker = NDP.attach(dateToFilter, { mode: "ad", showPreview: true });
    }

    // Return validated AD ISO string for a form date field (or "" if empty/invalid).
    function readDateFieldAsAd(ids, fieldId) {
      var ctrl = pickersForIds(ids)[fieldId];
      if (ctrl) return ctrl.getAdValue();
      var raw = valueOf(fieldId);
      if (!raw) return "";
      if (calModeForIds(ids) === "bs") {
        return window.NEAStore && window.NEAStore.bsToAd ? window.NEAStore.bsToAd(raw) || "" : "";
      }
      return raw;
    }
    function isDateFieldValidOrEmpty(ids, fieldId) {
      var ctrl = pickersForIds(ids)[fieldId];
      if (ctrl) return ctrl.isValidOrEmpty();
      var raw = valueOf(fieldId);
      if (!raw) return true;
      return Boolean(readDateFieldAsAd(ids, fieldId));
    }
    // Display an AD date in the active picker mode (updating BS/AD preview too).
    function setDateFieldFromAd(ids, fieldId, adIso) {
      var ctrl = pickersForIds(ids)[fieldId];
      if (ctrl) {
        ctrl.setAdValue(adIso || "");
        return;
      }
      var el = document.getElementById(fieldId);
      if (!el) return;
      if (!adIso) { el.value = ""; return; }
      if (calModeForIds(ids) === "bs") {
        var bs = window.NEAStore ? window.NEAStore.adToBs(adIso) : null;
        el.value = bs ? bs.formatted : adIso;
      } else {
        el.value = adIso;
      }
    }
    function refreshPickerPreviews(ids) {
      var map = pickersForIds(ids);
      Object.keys(map).forEach(function (k) {
        if (map[k] && map[k].refreshPreview) map[k].refreshPreview();
      });
    }

    function valueOf(id) {
      var el = document.getElementById(id);
      return el ? String(el.value || "").trim() : "";
    }

    function readSelectedFile(id) {
      var el = id ? document.getElementById(id) : null;
      if (!el || !el.files || !el.files.length) return null;
      return el.files[0] || null;
    }

    function resolveCountry(ids) {
      var raw = valueOf(ids.country);
      if (!raw) return "";
      var combo =
        ids.country === "editVisitCountry"
          ? window.editCountryCombo
          : window.addCountryCombo;
      if (combo && combo.resolveInput) {
        // Resolve exact/unique matches from the complete country list so
        // casing and accents are canonical; custom entries remain untouched.
        var resolved = combo.resolveInput(false);
        if (resolved) return resolved;
      }
      return raw;
    }

    function normalizeProviderInput(value) {
      var cleaned = normalizeText(value);
      if (!cleaned) return "";
      var upper = cleaned.toUpperCase();
      if (upper === "NEA" || upper === "OTHER_AGENCY" || upper === "NONE") {
        return upper;
      }
      var token = cleaned.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (token === "agency" || token === "other agency" || token === "otheragency") {
        return "OTHER_AGENCY";
      }
      if (
        token === "none" ||
        token === "self" ||
        token === "self sponsored" ||
        token === "selfsponsored" ||
        token === "none self sponsored" ||
        token === "none selfsponsored"
      ) {
        return "NONE";
      }
      return "";
    }

    function readTaDaProvider(ids, which) {
      var combo =
        which === "ta"
          ? (ids.ta === "visitTa" ? window.addTaCombo : window.editTaCombo)
          : (ids.da === "visitDa" ? window.addDaCombo : window.editDaCombo);
      var raw = valueOf(ids[which]);
      if (combo && combo.getSelectedValue) {
        var selected = String(combo.getSelectedValue() || "").toUpperCase();
        if (selected) return selected;
        // A value typed/pasted without clicking (or before blur) should still
        // resolve to the canonical provider code.
        if (raw && combo.commit) {
          var committed = String(combo.commit() || "").toUpperCase();
          if (committed) return committed;
        }
        if (raw && combo.resolveInput) {
          var resolved = String(combo.resolveInput(false) || "").toUpperCase();
          if (resolved) return resolved;
        }
      }
      return normalizeProviderInput(raw);
    }

    function getFormEmployee(empId) {
      for (var i = 0; i < employees.length; i++) {
        if (Number(employees[i].id) === Number(empId)) return employees[i];
      }
      return null;
    }

    function getFormDirectorate(dirId) {
      for (var j = 0; j < directorates.length; j++) {
        if (Number(directorates[j].id) === Number(dirId)) return directorates[j];
      }
      return null;
    }

    function resolveOwnOfficeSender(ids) {
      var emp = getFormEmployee(Number(valueOf(ids.empHidden) || 0));
      if (emp) {
        var workingOffice = normalizeText(emp.working_office || "");
        if (workingOffice) return workingOffice;
        var empDirName = normalizeText(emp.directorate_name || "");
        if (empDirName) return empDirName;
      }
      if (user.role === "DIRECTORATE") {
        return normalizeText(user.directorateName || "");
      }
      var selectedDir = getFormDirectorate(Number(valueOf(ids.sending) || 0));
      return selectedDir ? normalizeText(selectedDir.name || "") : "";
    }

    // Keep the Assigned Directorate select matched to the selected employee's
    // directorate whenever the employee is chosen.
    function syncAdminDirectorate(ids) {
      if (user.role !== "ADMIN") return;
      var sendingSelect = document.getElementById(ids.sending);
      if (!sendingSelect) return;
      var emp = getFormEmployee(Number(valueOf(ids.empHidden) || 0));
      if (!emp || emp.directorateId === null || emp.directorateId === undefined) return;
      var dirValue = String(emp.directorateId);
      for (var i = 0; i < sendingSelect.options.length; i++) {
        if (sendingSelect.options[i].value === dirValue) {
          sendingSelect.value = dirValue;
          return;
        }
      }
      // If the directorate list does not yet include the employee's
      // directorate, add it so the value is still assigned correctly.
      var fallback = document.createElement("option");
      fallback.value = dirValue;
      fallback.textContent = emp.directorate_name || "Assigned Directorate " + dirValue;
      sendingSelect.appendChild(fallback);
      sendingSelect.value = dirValue;
    }

    function syncSenderField(ids, options) {
      var opts = options || {};
      var arrangement = valueOf(ids.sendingArrangement).toUpperCase();
      var showSender = arrangement === "OWN_OFFICE" || arrangement === "ANOTHER_OFFICE";
      var senderGroup = document.getElementById(ids.senderGroup);
      var senderInput = document.getElementById(ids.sender);
      var senderHint = document.getElementById(ids.senderHint);

      if (senderGroup) senderGroup.hidden = !showSender;
      if (senderInput) {
        senderInput.required = showSender;
        // Own Office is derived directly from the employee's registered
        // working office, so keep it read-only for that arrangement.
        senderInput.readOnly = arrangement === "OWN_OFFICE";
      }
      if (senderHint) {
        if (arrangement === "OWN_OFFICE") {
          senderHint.textContent =
            "Auto-filled from the employee's registered working office.";
        } else if (arrangement === "ANOTHER_OFFICE") {
          senderHint.textContent =
            "Enter the NEA office that sent or arranged this visit.";
        } else {
          senderHint.textContent = "Name of the office that sent the employee.";
        }
      }

      if (!senderInput) return;

      if (arrangement === "OWN_OFFICE") {
        // Own Office always displays the employee's registered working office
        // (falling back to their assigned directorate when no working office exists).
        var autoValue = resolveOwnOfficeSender(ids);
        senderInput.value = autoValue || "";
        senderInput.dataset.autofilled = autoValue ? "1" : "";
      } else if (opts.arrangementChanged) {
        // Switching away from Own Office clears any previous sender so the
        // user can enter the actual sender for the new arrangement.
        senderInput.value = "";
        senderInput.dataset.autofilled = "";
      }
    }

    function syncAgencyFields(ids, options) {
      var opts = options || {};
      var taProvider = readTaDaProvider(ids, "ta");
      var daProvider = readTaDaProvider(ids, "da");

      // Optional Agency Name field shows when TA or DA is provided by an agency.
      var showAgency =
        taProvider === "OTHER_AGENCY" ||
        daProvider === "OTHER_AGENCY";

      var agencyGroup = document.getElementById(ids.agencyGroup);
      var agencyInput = document.getElementById(ids.agency);

      if (agencyGroup) agencyGroup.hidden = !showAgency;
      if (agencyInput) agencyInput.required = false;

      syncSenderField(ids, opts);
    }

    function readVisitFormValues(ids) {
      var perDayRaw = valueOf(ids.perDay);
      var empId = 0;
      var empCombo =
        ids.empHidden === "editVisitEmployeeId"
          ? window.editEmpCombo
          : window.addEmpCombo;
      // Resolve a typed employee label/EID synchronously so clicking Save
      // immediately after typing does not race the delayed blur commit.
      if (empCombo && empCombo.commit) empCombo.commit();
      var hiddenEl = document.getElementById(ids.empHidden);
      if (hiddenEl) {
        empId = Number(hiddenEl.value || 0);
      } else {
        empId = Number(valueOf(ids.emp) || 0);
      }
      var dirId =
        user.role === "DIRECTORATE"
          ? Number(user.directorateId)
          : Number(valueOf(ids.sending) || 0);
      var empRecord = getFormEmployee(empId);
      var empEidInput = ids.empEid ? document.getElementById(ids.empEid) : null;
      if (empEidInput) {
        empEidInput.value = empRecord ? empRecord.employee_id || "" : "";
      }
      var dirRecord = getFormDirectorate(dirId);
      var arrangement = valueOf(ids.sendingArrangement).toUpperCase();
      var taProvider = readTaDaProvider(ids, "ta");
      var daProvider = readTaDaProvider(ids, "da");
      var showAgency =
        taProvider === "OTHER_AGENCY" ||
        daProvider === "OTHER_AGENCY";

      var agencyText = showAgency ? normalizeText(valueOf(ids.agency)) : "";
      var sendingOfficeOrAgencyValue = "";
      if (arrangement === "ANOTHER_AGENCY") {
        sendingOfficeOrAgencyValue = agencyText;
      } else if (
        arrangement === "OWN_OFFICE" ||
        arrangement === "ANOTHER_OFFICE"
      ) {
        sendingOfficeOrAgencyValue = normalizeText(valueOf(ids.sender));
        if (
          !sendingOfficeOrAgencyValue &&
          arrangement === "OWN_OFFICE" &&
          empRecord
        ) {
          sendingOfficeOrAgencyValue = normalizeText(
            empRecord.working_office || ""
          );
        }
      }
      var approvedDeparture = readDateFieldAsAd(ids, ids.approvedFrom);
      var approvedArrival = readDateFieldAsAd(ids, ids.approvedTo);
      var actualDeparture = readDateFieldAsAd(ids, ids.actualFrom);
      var actualArrival = readDateFieldAsAd(ids, ids.actualTo);
      var derivedDuration = Store.diffDays(actualDeparture, actualArrival);
      if (derivedDuration === null || derivedDuration < 0) {
        derivedDuration = Store.diffDays(approvedDeparture, approvedArrival);
      }
      if (derivedDuration !== null && derivedDuration < 0) derivedDuration = null;

      return {
        empId: empId,
        dirId: dirId,
        sponsor_agency_name: agencyText,
        sending_arrangement: arrangement,
        sending_office_or_agency: sendingOfficeOrAgencyValue,
        fiscal_year: valueOf(ids.fiscalYear),
        visit_category: normalizeText(valueOf(ids.visitCategory)),
        policy_reference: normalizeText(valueOf(ids.policyReference)),
        approving_authority: normalizeText(valueOf(ids.approvingAuthority)),
        approval_reference: normalizeText(valueOf(ids.approvalReference)),
        country: resolveCountry(ids),
        purpose: valueOf(ids.purpose),
        remarks: valueOf(ids.remarks),
        // Duration is derived from the date pickers (actual pair first, then approved).
        duration_days: derivedDuration,
        // Backend stores AD (Gregorian) dates. Pickers convert BS -> AD cleanly.
        approved_departure_date: approvedDeparture,
        approved_arrival_date: approvedArrival,
        actual_departure_date: actualDeparture,
        actual_arrival_date: actualArrival,
        dates_valid: {
          approvedFrom: isDateFieldValidOrEmpty(ids, ids.approvedFrom),
          approvedTo: isDateFieldValidOrEmpty(ids, ids.approvedTo),
          actualFrom: isDateFieldValidOrEmpty(ids, ids.actualFrom),
          actualTo: isDateFieldValidOrEmpty(ids, ids.actualTo)
        },
        ta_provider: taProvider,
        da_provider: daProvider,
        dp_rate: valueOf(ids.dp),
        perDayRaw: perDayRaw,
        per_day_allowance: perDayRaw === "" ? null : Number(perDayRaw),
        allowance_currency: valueOf(ids.currency) || "USD",
        nomination_letter: readSelectedFile(ids.nominationLetter),
        departure_approval_letter: readSelectedFile(ids.departureApprovalLetter)
      };
    }

    function updateTaDaHint(ids) {
      var hintEl = document.getElementById(ids.taDaHint);
      var ta = readTaDaProvider(ids, "ta");
      var da = readTaDaProvider(ids, "da");
      if (hintEl) {
        var key = categoryKeyFor(ta, da);
        if (key) {
          hintEl.textContent = "Confirmed " + categoryLabel(key);
          hintEl.style.color = "#0f3d73";
        } else if (!ta && !da) {
          hintEl.textContent = "Select both TA and DA providers to identify the confirmed category.";
          hintEl.style.color = "";
        } else {
          hintEl.textContent =
            "Invalid TA/DA provider combination. Allowed: (NEA, NEA), (Agency, NEA), (Agency, Agency), (None, NEA), (NEA, None), (None, None).";
          hintEl.style.color = "#b91c1c";
        }
      }
      syncAgencyFields(ids);
    }

    function syncDurationAndSummary(ids, autoFillDuration) {
      var vals = readVisitFormValues(ids);
      var metrics = Store.calculateVisitMetrics(vals);

      if (autoFillDuration) {
        var fyInput = document.getElementById(ids.fiscalYear);
        // vals.actual_departure_date / approved_departure_date are already normalized to AD.
        var refDate = vals.actual_departure_date || vals.approved_departure_date;
        var bsInfo = refDate && Store.adToBs ? Store.adToBs(refDate) : null;
        var derivedFy = refDate && Store.deriveNepaliFiscalYear ? Store.deriveNepaliFiscalYear(refDate) : "";
        if (fyInput && fyInput.dataset.manualFy !== "1" && derivedFy) {
          fyInput.value = derivedFy;
        }
        var fyHintId = ids.fiscalYear === "editVisitFiscalYear" ? "editVisitFiscalYearHint" : "visitFiscalYearHint";
        var fyHint = document.getElementById(fyHintId);
        if (fyHint) {
          if (bsInfo && derivedFy) {
            var qNum = NDL ? NDL.getFiscalQuarterFromBsMonth(bsInfo.month) : 0;
            fyHint.textContent =
              "BS: " + bsInfo.day + " " + bsInfo.monthName + " " + bsInfo.year +
              " (" + bsInfo.formatted + ") • FY " + derivedFy + (qNum ? " Q" + qNum : "");
          } else {
            fyHint.textContent = "Auto-derived from Nepali BS date (1 Shrawan – Asar end).";
          }
        }
        vals = readVisitFormValues(ids);
        metrics = Store.calculateVisitMetrics(vals);
      }

      var durInput = document.getElementById(ids.duration);
      if (durInput) {
        durInput.value =
          metrics.durationDays !== null && metrics.durationDays >= 0
            ? metrics.durationDays
            : "";
      }

      var sumApproved = document.getElementById(ids.sumApproved);
      if (sumApproved) {
        sumApproved.textContent =
          metrics.approvedDuration !== null && metrics.approvedDuration >= 0
            ? formatDays(metrics.approvedDuration)
            : "-";
      }
      var sumActual = document.getElementById(ids.sumActual);
      if (sumActual) {
        sumActual.textContent =
          metrics.actualDuration !== null && metrics.actualDuration >= 0
            ? formatDays(metrics.actualDuration)
            : "Not recorded";
      }
      var sumDiff = document.getElementById(ids.sumDiff);
      if (sumDiff) {
        sumDiff.textContent =
          metrics.approvedDuration !== null &&
          metrics.approvedDuration >= 0 &&
          metrics.actualDuration !== null &&
          metrics.actualDuration >= 0
            ? formatDurationDiff(metrics.durationDiff)
            : "-";
      }
      var sumDp = document.getElementById(ids.sumDp);
      if (sumDp) sumDp.textContent = metrics.dpRate || "-";
      var sumPerDay = document.getElementById(ids.sumPerDay);
      if (sumPerDay) {
        sumPerDay.textContent =
          metrics.perDayAllowance !== null
            ? formatMoney(metrics.perDayAllowance, metrics.currency) + " / day"
            : "-";
      }
      var sumTotal = document.getElementById(ids.sumTotal);
      if (sumTotal) {
        sumTotal.textContent =
          metrics.estimatedTotal !== null
            ? formatMoney(metrics.estimatedTotal, metrics.currency)
            : "-";
      }

      var noteEl = document.getElementById(ids.sumNote);
      if (noteEl) {
        if (metrics.estimatedTotal !== null && metrics.eligibleDays !== null) {
          var srcLabel =
            metrics.eligibleSource === "actual"
              ? "actual days"
              : metrics.eligibleSource === "approved"
                ? "approved days"
                : "entered days";
          noteEl.textContent = "Based on " + metrics.eligibleDays + " " + srcLabel;
        } else {
          noteEl.textContent = "Awaiting dates & rate";
        }
      }
    }

    function bindSummaryListeners(ids) {
      [ids.approvedFrom, ids.approvedTo, ids.actualFrom, ids.actualTo].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        ["input", "change"].forEach(function (evt) {
          el.addEventListener(evt, function () {
            syncDurationAndSummary(ids, true);
          });
        });
      });
      [ids.dp, ids.perDay, ids.currency].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
          var evt = el.tagName === "SELECT" ? "change" : "input";
          el.addEventListener(evt, function () {
            syncDurationAndSummary(ids, false);
          });
        }
      });
      var fyEl = document.getElementById(ids.fiscalYear);
      if (fyEl) {
        fyEl.addEventListener("input", function () {
          fyEl.dataset.manualFy = fyEl.value.trim() ? "1" : "";
        });
      }
      [ids.ta, ids.da].forEach(function (id) {
        var el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("change", function () {
          updateTaDaHint(ids);
        });
        el.addEventListener("input", function () {
          updateTaDaHint(ids);
        });
      });
    }

    function validateVisitPayload(vals, db, allowLegacyBlankProviders, ids) {
      var fieldIds = ids || ADD_FORM_IDS;
      var emp = null;
      for (var i = 0; i < employees.length; i++) {
        if (employees[i].id === vals.empId) {
          emp = employees[i];
          break;
        }
      }
      if (!emp) {
        return {
          ok: false,
          field: fieldIds.emp,
          error: "Please select a valid employee (type name or EID and pick from the list)."
        };
      }
      if (user.role === "DIRECTORATE" && Number(emp.directorateId) !== Number(user.directorateId)) {
        return {
          ok: false,
          field: fieldIds.emp,
          error: "You can only create visits for employees in your Directorate."
        };
      }

      var dir = null;
      for (var j = 0; j < directorates.length; j++) {
        if (Number(directorates[j].id) === Number(vals.dirId)) {
          dir = directorates[j];
          break;
        }
      }
      if (!dir) {
        return { ok: false, field: fieldIds.sending, error: "Please select a valid sending office." };
      }
      if (Number(emp.directorateId) !== Number(dir.id)) {
        return {
          ok: false,
          field: fieldIds.sending,
          error: "Assigned directorate must match the employee's directorate."
        };
      }

      if (!vals.sending_arrangement) {
        return {
          ok: false,
          field: fieldIds.sendingArrangement,
          error: "Please select a sending arrangement."
        };
      }
      if (!SENDING_ARRANGEMENT_LABELS[vals.sending_arrangement] || vals.sending_arrangement === "") {
        return {
          ok: false,
          field: fieldIds.sendingArrangement,
          error:
            "Invalid sending arrangement. Choose Own Office, Another Office, or Agency."
        };
      }
      if (vals.sending_arrangement !== "ANOTHER_AGENCY" && !vals.sending_office_or_agency) {
        return {
          ok: false,
          field: fieldIds.sender,
          error:
            "Enter the sending office name for the selected sending arrangement."
        };
      }

      if (!vals.country) {
        return { ok: false, field: fieldIds.country, error: "Destination country is required." };
      }
      if (isPlaceholderCountry(vals.country)) {
        return {
          ok: false,
          field: fieldIds.country,
          error: "Enter the actual destination country; 'Other Countries' is not stored as a country."
        };
      }
      if (!vals.purpose) {
        return { ok: false, field: fieldIds.purpose, error: "Purpose of visit is required." };
      }
      if (vals.dates_valid) {
        if (!vals.dates_valid.approvedFrom) {
          return {
            ok: false,
            field: fieldIds.approvedFrom,
            error: "Invalid Approved Departure Date. Please pick a valid date from the calendar."
          };
        }
        if (!vals.dates_valid.approvedTo) {
          return {
            ok: false,
            field: fieldIds.approvedTo,
            error: "Invalid Approved Arrival Date. Please pick a valid date from the calendar."
          };
        }
        if (!vals.dates_valid.actualFrom) {
          return {
            ok: false,
            field: fieldIds.actualFrom,
            error: "Invalid Actual Departure Date. Please pick a valid date from the calendar."
          };
        }
        if (!vals.dates_valid.actualTo) {
          return {
            ok: false,
            field: fieldIds.actualTo,
            error: "Invalid Actual Arrival Date. Please pick a valid date from the calendar."
          };
        }
      }
      if (vals.fiscal_year && NDL && NDL.normalizeFiscalYear) {
        var normFy = NDL.normalizeFiscalYear(vals.fiscal_year);
        if (!normFy) {
          return {
            ok: false,
            field: fieldIds.fiscalYear,
            error: "Invalid Nepali Fiscal Year format. Use e.g. '2083/84'."
          };
        }
        vals.fiscal_year = normFy;
      }
      if (!vals.approved_departure_date) {
        return {
          ok: false,
          field: fieldIds.approvedFrom,
          error: "Approved Departure Date is required."
        };
      }
      if (!vals.approved_arrival_date) {
        return {
          ok: false,
          field: fieldIds.approvedTo,
          error: "Approved Arrival Date is required."
        };
      }
      if (vals.approved_arrival_date < vals.approved_departure_date) {
        return {
          ok: false,
          field: fieldIds.approvedTo,
          error: "Approved Arrival Date cannot precede Approved Departure Date."
        };
      }
      if (
        vals.actual_departure_date &&
        vals.actual_arrival_date &&
        vals.actual_arrival_date < vals.actual_departure_date
      ) {
        return {
          ok: false,
          field: fieldIds.actualTo,
          error: "Actual Arrival Date cannot precede Actual Departure Date."
        };
      }

      // Approved dates can be past or future (e.g. entering Dec 15 when today is Dec 26).
      // Actual dates are historical — they should not be in the future.
      var todayIso = new Date().toISOString().slice(0, 10);
      if (vals.actual_departure_date && vals.actual_departure_date > todayIso) {
        return {
          ok: false,
          field: fieldIds.actualFrom,
          error: "Actual Departure Date cannot be in the future. Use Approved Departure Date for planned trips."
        };
      }
      if (vals.actual_arrival_date && vals.actual_arrival_date > todayIso) {
        return {
          ok: false,
          field: fieldIds.actualTo,
          error: "Actual Arrival Date cannot be in the future. Use Approved Arrival Date for planned trips."
        };
      }
      if (vals.perDayRaw !== "" && (isNaN(vals.per_day_allowance) || vals.per_day_allowance < 0)) {
        return {
          ok: false,
          field: fieldIds.perDay,
          error: "Per Day Allowance must be a non-negative number."
        };
      }

      var ta = vals.ta_provider;
      var da = vals.da_provider;
      if (!ta && !da) {
        if (!allowLegacyBlankProviders) {
          return {
            ok: false,
            field: fieldIds.ta,
            error: "Please select both TA Provider and DA Provider."
          };
        }
      } else if (!categoryKeyFor(ta, da)) {
        return {
          ok: false,
          field: !ta ? fieldIds.ta : fieldIds.da,
          error:
            "Invalid TA/DA provider combination. Allowed categories: " +
            "Category 1 (TA: NEA, DA: NEA), Category 2 (TA: Agency, DA: NEA), " +
            "Category 3 (TA: Agency, DA: Agency), Category 4 (TA: Self, DA: NEA), " +
            "Category 5 (TA: NEA, DA: Self), Category 6 (TA: Self, DA: Self)."
        };
      }

      return { ok: true, employee: emp, directorate: dir };
    }

    function focusVisitValidationError(check, form) {
      if (!check || check.ok || !window.NEAUI) return;
      if (check.field) {
        window.NEAUI.setFieldError(check.field, check.error);
        window.NEAUI.focusField(check.field);
      }
    }

    function focusVisitApiError(error, ids) {
      if (!window.NEAUI || !window.NEAUI.focusFirstApiError) return;
      var map = {
        employee: ids.emp,
        directorate: ids.sending,
        sending_office: ids.sending,
        sending_arrangement: ids.sendingArrangement,
        sending_office_or_agency: ids.sender,
        sponsor_agency_name: ids.agency,
        approving_authority: ids.approvingAuthority,
        nomination_letter: ids.nominationLetter,
        departure_approval_letter: ids.departureApprovalLetter,
        country: ids.country,
        purpose: ids.purpose,
        remarks: ids.purpose,
        visit_from: ids.approvedFrom,
        visit_to: ids.approvedTo,
        actual_departure_date: ids.actualFrom,
        actual_arrival_date: ids.actualTo,
        fiscal_year: ids.fiscalYear,
        ta_provider: ids.ta,
        da_provider: ids.da,
        per_day_allowance: ids.perDay
      };
      window.NEAUI.focusFirstApiError(error, map);
    }

    function buildVisitPayload(vals, check) {
      return {
        employee: check.employee.id,
        directorate: check.directorate.id,
        sending_office: check.directorate.name,
        sponsor_agency_name: vals.sponsor_agency_name || "",
        sending_arrangement: vals.sending_arrangement,
        sending_office_or_agency: vals.sending_office_or_agency,
        fiscal_year: vals.fiscal_year,
        visit_category: vals.visit_category,
        policy_reference: vals.policy_reference,
        approving_authority: vals.approving_authority,
        approval_reference: vals.approval_reference,
        country: vals.country,
        purpose: vals.purpose,
        remarks: vals.remarks,
        visit_from: vals.approved_departure_date,
        visit_to: vals.approved_arrival_date,
        actual_departure_date: vals.actual_departure_date || null,
        actual_arrival_date: vals.actual_arrival_date || null,
        duration_days: vals.duration_days !== null ? vals.duration_days : null,
        ta_provider: vals.ta_provider,
        da_provider: vals.da_provider,
        dp_rate: vals.dp_rate,
        per_day_allowance: vals.per_day_allowance !== null ? vals.per_day_allowance : null,
        allowance_currency: vals.allowance_currency,
        nomination_letter: vals.nomination_letter || null,
        departure_approval_letter: vals.departure_approval_letter || null
      };
    }

    function buildVisitFormData(payload) {
      var formData = new FormData();
      Object.keys(payload).forEach(function (key) {
        var value = payload[key];
        if (typeof File !== "undefined" && value instanceof File) {
          if (value.size > 0) formData.append(key, value);
          return;
        }
        if (
          key === "actual_departure_date" ||
          key === "actual_arrival_date" ||
          key === "per_day_allowance"
        ) {
          formData.append(
            key,
            value === null || value === undefined ? "" : String(value)
          );
          return;
        }
        if (value === null || value === undefined) return;
        formData.append(key, String(value));
      });
      return formData;
    }

    function matchSendingOffice(empSelect, sendingSelect) {
      if (!empSelect || !sendingSelect || user.role !== "ADMIN") return;
      var empId = Number(empSelect.value);
      for (var i = 0; i < employees.length; i++) {
        if (employees[i].id === empId && employees[i].directorateId != null) {
          sendingSelect.value = String(employees[i].directorateId);
          return;
        }
      }
    }

    bindSummaryListeners(ADD_FORM_IDS);
    bindSummaryListeners(EDIT_FORM_IDS);

    [addArrangementSelect, editArrangementSelect].forEach(function (sel) {
      if (!sel) return;
      sel.addEventListener("change", function () {
        var ids = sel === addArrangementSelect ? ADD_FORM_IDS : EDIT_FORM_IDS;
        syncAgencyFields(ids, { arrangementChanged: true });
        syncDurationAndSummary(ids, false);
      });
    });
    [addSendingSelect, editSendingSelect].forEach(function (sel) {
      if (!sel) return;
      sel.addEventListener("change", function () {
        var ids = sel === addSendingSelect ? ADD_FORM_IDS : EDIT_FORM_IDS;
        syncSenderField(ids, {});
      });
    });
    [addSenderInput, editSenderInput].forEach(function (input) {
      if (!input) return;
      input.addEventListener("input", function () {
        input.dataset.autofilled = "";
      });
    });
    syncAgencyFields(ADD_FORM_IDS);

    // --- Calendar mode toggles (AD <-> BS) with live value conversion --------
    function initCalToggle(ids, adBtnId, bsBtnId) {
      var adBtn = document.getElementById(adBtnId);
      var bsBtn = document.getElementById(bsBtnId);
      if (!adBtn || !bsBtn) return;
      var dateIds = [ids.approvedFrom, ids.approvedTo, ids.actualFrom, ids.actualTo];
      function applyMode(mode) {
        setCalModeForIds(ids, mode);
        adBtn.classList.toggle("active", mode === "ad");
        bsBtn.classList.toggle("active", mode === "bs");
        var controllers = dateIds.map(function (id) { return pickersForIds(ids)[id]; });
        if (NDP) {
          NDP.setGroupMode(controllers, mode);
        }
        syncDurationAndSummary(ids, false);
      }
      adBtn.addEventListener("click", function () { applyMode("ad"); });
      bsBtn.addEventListener("click", function () { applyMode("bs"); });
    }
    initCalToggle(ADD_FORM_IDS, "addVisitCalAd", "addVisitCalBs");
    initCalToggle(EDIT_FORM_IDS, "editVisitCalAd", "editVisitCalBs");

    // Filter bar AD <-> BS calendar toggle
    (function initFilterCalToggle() {
      var adBtn = document.getElementById("visitFilterCalAd");
      var bsBtn = document.getElementById("visitFilterCalBs");
      if (!adBtn || !bsBtn || !NDP) return;
      function applyFilterMode(mode) {
        adBtn.classList.toggle("active", mode === "ad");
        bsBtn.classList.toggle("active", mode === "bs");
        NDP.setGroupMode([filterFromPicker, filterToPicker], mode);
        renderVisitFilterUI(meta ? meta.count : visits.length);
      }
      adBtn.addEventListener("click", function () { applyFilterMode("ad"); });
      bsBtn.addEventListener("click", function () { applyFilterMode("bs"); });
    })();

    // Default create-form country state: blank (manual typing).
    if (addCountryInput) addCountryInput.value = "";

    // --- Create Foreign Visit --------------------------------------------

    var addForm = document.getElementById("addVisitForm");
    var addMsg = document.getElementById("addVisitMsg");
    if (addForm) {
      addForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var vals = readVisitFormValues(ADD_FORM_IDS);
        var check = validateVisitPayload(vals, currentDb(), false, ADD_FORM_IDS);
        if (!check.ok) {
          if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);
          showMsg(addMsg, "error", check.error);
          focusVisitValidationError(check, addForm);
          return;
        }
        if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);

        var submitBtn = addForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          await Api.post(
            "/foreign-visits/",
            buildVisitFormData(buildVisitPayload(vals, check))
          );

          addForm.reset();
          setCurrentFileHint("visitNominationLetterCurrent", "");
          setCurrentFileHint("visitDepartureApprovalLetterCurrent", "");
          if (addEmpHidden) addEmpHidden.value = "";
          if (addEmpEidInput) addEmpEidInput.value = "";
          if (addSenderInput) {
            addSenderInput.value = "";
            addSenderInput.readOnly = false;
            addSenderInput.dataset.autofilled = "";
          }
          var addFyEl = document.getElementById(ADD_FORM_IDS.fiscalYear);
          if (addFyEl) addFyEl.dataset.manualFy = "";
          if (window.addEmpCombo) window.addEmpCombo.setValue("", "");
          if (window.addCountryCombo) window.addCountryCombo.setValue("", "");
          if (window.addTaCombo) window.addTaCombo.setValue("", "");
          if (window.addDaCombo) window.addDaCombo.setValue("", "");
          if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);
          refreshPickerPreviews(ADD_FORM_IDS);
          populateFormDropdowns();
          syncDurationAndSummary(ADD_FORM_IDS, true);
          updateTaDaHint(ADD_FORM_IDS);
          addMsg.hidden = true;
          window.NEAUI.showToast("Foreign visit record saved.", "success");
          currentPage = 1;
          await loadVisits();
          await refreshOptionsOnly();
        } catch (error) {
          focusVisitApiError(error, ADD_FORM_IDS);
          showMsg(addMsg, "error", error.message || "Unable to save foreign visit record.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // --- Edit Foreign Visit ----------------------------------------------

    var editForm = document.getElementById("editVisitForm");
    var editMsg = document.getElementById("editVisitMsg");
    if (editForm) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var visitId = Number(valueOf("editVisitId"));
        var visit = findVisit(visitId);
        if (
          !visit ||
          (user.role === "DIRECTORATE" && Number(visit.directorateId) !== Number(user.directorateId))
        ) {
          showMsg(editMsg, "error", "Permission denied for this visit record.");
          return;
        }

        var vals = readVisitFormValues(EDIT_FORM_IDS);
        var legacyBlankProviders =
          !visit.ta_provider &&
          !visit.da_provider &&
          visit.ta_da_category === "UNCLASSIFIED";
        var check = validateVisitPayload(vals, currentDb(), legacyBlankProviders, EDIT_FORM_IDS);
        if (!check.ok) {
          if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(editForm);
          showMsg(editMsg, "error", check.error);
          focusVisitValidationError(check, editForm);
          return;
        }
        if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(editForm);

        var submitBtn = editForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          await Api.put(
            "/foreign-visits/" + visitId + "/",
            buildVisitFormData(buildVisitPayload(vals, check))
          );
          editMsg.hidden = true;
          window.NEAUI.closeModal("editVisitModal");
          window.NEAUI.showToast("Foreign visit updated.", "success");
          await loadVisits();
          await refreshOptionsOnly();
        } catch (error) {
          focusVisitApiError(error, EDIT_FORM_IDS);
          showMsg(editMsg, "error", error.message || "Unable to update foreign visit.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // --- Table actions ----------------------------------------------------

    function openViewModal(v) {
      var emp = null;
      for (var i = 0; i < employees.length; i++) {
        if (employees[i].id === v.employeeId) {
          emp = employees[i];
          break;
        }
      }
      var status = v.status || Store.getVisitStatus(v);
      var metrics = Store.calculateVisitMetrics(v);
      var actualDates =
        v.actual_departure_date || v.actual_arrival_date
          ? (v.actual_departure_date || "?") + " to " + (v.actual_arrival_date || "?")
          : "Not recorded";
      var agencyInfo = v.agency_name || v.sponsor_agency_name || "Not specified";
      var category = v.ta_da_category || categoryKeyFor(v.ta_provider, v.da_provider) || "UNCLASSIFIED";
      var categoryLabelText =
        v.ta_da_category_label || categoryLabel(category);

      document.getElementById("viewVisitBody").innerHTML =
        '<dl class="detail-list">' +
        "<dt>Employee ID (EID)</dt><dd><strong>" +
        Store.escapeHtml(v.employee_eid || (emp ? emp.employee_id : "-")) +
        "</strong></dd>" +
        "<dt>Employee Name</dt><dd><strong>" +
        Store.escapeHtml(v.employee_name || (emp ? emp.full_name : "-")) +
        "</strong></dd>" +
        "<dt>PAN Number</dt><dd>" +
        Store.escapeHtml(v.employee_pan || (emp ? emp.pan_number : "-")) +
        "</dd>" +
        "<dt>Designation</dt><dd>" +
        Store.escapeHtml(v.employee_designation || (emp ? emp.designation : "-")) +
        "</dd>" +
        "<dt>Working Office</dt><dd>" +
        Store.escapeHtml(v.working_office || (emp ? emp.working_office : "-")) +
        "</dd>" +
        "<dt>Assigned Directorate</dt><dd>" + Store.escapeHtml(v.sending_office) + "</dd>" +
        "<dt>Sending Arrangement</dt><dd>" +
        Store.escapeHtml(v.sending_arrangement_label || arrangementLabel(v.sending_arrangement)) +
        "</dd>" +
        "<dt>Sending Office</dt><dd>" +
        Store.escapeHtml(v.sending_office_or_agency || "Not recorded") +
        "</dd>" +
        "<dt>Visit Type</dt><dd>" +
        Store.escapeHtml(v.visit_type_label || visitTypeLabel(v.visit_type || v.ta_da_category)) +
        "</dd>" +
        "<dt>Visit Category</dt><dd>" + Store.escapeHtml(v.visit_category || "Not recorded") + "</dd>" +
        "<dt>Applicable Policy / Regulation</dt><dd>" +
        Store.escapeHtml(v.policy_reference || "Not recorded") +
        "</dd>" +
        "<dt>Approved By</dt><dd>" +
        Store.escapeHtml(v.approving_authority || "Not recorded") +
        "</dd>" +
        "<dt>Approval Reference / Document No.</dt><dd>" +
        Store.escapeHtml(v.approval_reference || "Not recorded") +
        "</dd>" +
        "<dt>Nomination Letter</dt><dd>" +
        fileLinkHtml(v.nomination_letter, documentUrl(v, "nomination_letter")) +
        "</dd>" +
        "<dt>Departure Approval Letter</dt><dd>" +
        fileLinkHtml(
          v.departure_approval_letter,
          documentUrl(v, "departure_approval_letter")
        ) +
        "</dd>" +
        "<dt>Agency / Sponsor</dt><dd>" + Store.escapeHtml(agencyInfo) + "</dd>" +
        "<dt>Destination Country</dt><dd>" + Store.escapeHtml(v.country) + "</dd>" +
        "<dt>Fiscal Year</dt><dd>" + Store.escapeHtml(v.fiscal_year || "-") + "</dd>" +
        "<dt>Purpose</dt><dd>" + Store.escapeHtml(v.purpose || v.display_purpose || v.remarks || "-") + "</dd>" +
        "<dt>Approved Dates (AD)</dt><dd>" +
        Store.escapeHtml((v.visit_from || "-") + " to " + (v.visit_to || "-")) +
        "</dd>" +
        "<dt>Approved Dates (BS)</dt><dd>" +
        Store.escapeHtml(
          (v.visit_from_bs || (Store.adToBs && v.visit_from ? (Store.adToBs(v.visit_from) || {}).formatted : "")) &&
          (v.visit_to_bs || (Store.adToBs && v.visit_to ? (Store.adToBs(v.visit_to) || {}).formatted : ""))
            ? (v.visit_from_bs || Store.adToBs(v.visit_from).formatted) + " to " + (v.visit_to_bs || Store.adToBs(v.visit_to).formatted) + " BS"
            : "-"
        ) +
        "</dd>" +
        "<dt>Actual Dates</dt><dd>" + Store.escapeHtml(actualDates) +
        ((v.actual_departure_date_bs || v.actual_arrival_date_bs)
          ? " <span style='color:#64748b;font-size:12px;'>(BS: " + Store.escapeHtml((v.actual_departure_date_bs || "?") + " to " + (v.actual_arrival_date_bs || "?")) + ")</span>"
          : "") +
        "</dd>" +
        "<dt>Approved Duration</dt><dd>" + Store.escapeHtml(formatDays(metrics.approvedDuration)) + "</dd>" +
        "<dt>Actual Duration</dt><dd>" + Store.escapeHtml(formatDays(metrics.actualDuration, "Not recorded")) + "</dd>" +
        "<dt>Duration Difference</dt><dd>" + Store.escapeHtml(formatDurationDiff(metrics.durationDiff)) + "</dd>" +
        "<dt>Recorded Duration</dt><dd>" +
        Store.escapeHtml(v.duration_days !== null && v.duration_days !== undefined ? v.duration_days + " d" : "-") +
        "</dd>" +
        "<dt>Status</dt><dd>" + statusBadge(status) + "</dd>" +
        "<dt>TA Provider</dt><dd>" + Store.escapeHtml(formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v)) + "</dd>" +
        "<dt>DA Provider</dt><dd>" + Store.escapeHtml(formatProviderWithAgency(v.da_provider, v.da_provider_label, v)) + "</dd>" +
        "<dt>TA / DA Category</dt><dd>" + Store.escapeHtml(categoryLabelText) + "</dd>" +
        "<dt>Daily Per Diem (DP)</dt><dd>" + Store.escapeHtml(metrics.dpRate || "-") + "</dd>" +
        "<dt>Per Day Allowance (Legacy)</dt><dd>" +
        Store.escapeHtml(metrics.perDayAllowance !== null ? formatMoney(metrics.perDayAllowance, metrics.currency) + " / day" : "-") +
        "</dd>" +
        "<dt>Estimated Total (Legacy)</dt><dd><strong>" +
        Store.escapeHtml(metrics.estimatedTotal !== null ? formatMoney(metrics.estimatedTotal, metrics.currency) : "-") +
        "</strong></dd>" +
        "<dt>Remarks</dt><dd>" + Store.escapeHtml(v.remarks || "-") + "</dd>" +
        "</dl>";
      window.NEAUI.openModal("viewVisitModal");
    }

    function openEditModal(ev) {
      populateFormDropdowns();

      document.getElementById("editVisitId").value = ev.id;
      // Employee fields: separate EID + name, plus hidden id for the FK.
      var editEmpRecord = getFormEmployee(ev.employeeId || ev.employee || 0);
      var editEmpEid = ev.employee_eid || (editEmpRecord ? editEmpRecord.employee_id : "") || "";
      var editEmpName = ev.employee_name || (editEmpRecord ? editEmpRecord.full_name : "") || "";
      var editEmpDesig = ev.employee_designation || (editEmpRecord ? editEmpRecord.designation : "") || "";
      if (editEmpEidInput) editEmpEidInput.value = editEmpEid;
      if (window.editEmpCombo) {
        var empLabel = editEmpName + (editEmpDesig ? " (" + editEmpDesig + ")" : "");
        window.editEmpCombo.setValue(empLabel, ev.employeeId || ev.employee || "");
      } else if (editEmpSelect) {
        editEmpSelect.value = String(ev.employeeId || ev.employee || "");
      }
      if (editSendingSelect) {
        editSendingSelect.value = String(ev.directorateId || ev.directorate || "");
      }
      if (editArrangementSelect) {
        editArrangementSelect.value = ev.sending_arrangement || "";
      }
      if (editSenderInput) {
        editSenderInput.value = ev.sending_office_or_agency || "";
        editSenderInput.dataset.autofilled = "";
      }
      if (editCategoryInput) editCategoryInput.value = ev.visit_category || "";
      if (editPolicyInput) editPolicyInput.value = ev.policy_reference || "";
      setSelectValueOrAddOption(editApprovingInput, ev.approving_authority || "");
      if (editApprovalRefInput) editApprovalRefInput.value = ev.approval_reference || "";
      var editNominationInput = document.getElementById("editVisitNominationLetter");
      if (editNominationInput) editNominationInput.value = "";
      var editDepartureInput = document.getElementById("editVisitDepartureApprovalLetter");
      if (editDepartureInput) editDepartureInput.value = "";
      setCurrentFileHint(
        "editVisitNominationLetterCurrent",
        ev.nomination_letter,
        documentUrl(ev, "nomination_letter")
      );
      setCurrentFileHint(
        "editVisitDepartureApprovalLetterCurrent",
        ev.departure_approval_letter,
        documentUrl(ev, "departure_approval_letter")
      );

      var fyEl = document.getElementById("editVisitFiscalYear");
      if (fyEl) {
        fyEl.value = ev.fiscal_year || "";
        fyEl.dataset.manualFy = "";
      }

      if (editCountryInput) editCountryInput.value = ev.country || "";
      // Country is manual typing; no read-only India logic anymore.

      if (editAgencySelect) {
        editAgencySelect.value =
          ev.agency_name ||
          ev.sponsor_agency_name ||
          (ev.sending_arrangement === "ANOTHER_AGENCY"
            ? ev.sending_office_or_agency
            : "") ||
          "";
      }
      var purposeEl = document.getElementById("editVisitPurpose");
      if (purposeEl) purposeEl.value = ev.purpose || ev.display_purpose || "";
      var remarksEl = document.getElementById("editVisitRemarks");
      if (remarksEl) remarksEl.value = ev.remarks || "";
      setDateFieldFromAd(EDIT_FORM_IDS, "editVisitFrom", ev.visit_from || "");
      setDateFieldFromAd(EDIT_FORM_IDS, "editVisitTo", ev.visit_to || "");
      setDateFieldFromAd(EDIT_FORM_IDS, "editVisitActualFrom", ev.actual_departure_date || "");
      setDateFieldFromAd(EDIT_FORM_IDS, "editVisitActualTo", ev.actual_arrival_date || "");
      var taEl = document.getElementById("editVisitTa");
      if (window.editTaCombo) {
        window.editTaCombo.setValue(
          PROVIDER_LABELS[ev.ta_provider] || ev.ta_provider || "",
          ev.ta_provider || ""
        );
      } else if (taEl) {
        taEl.value = ev.ta_provider || "";
      }
      var daEl = document.getElementById("editVisitDa");
      if (window.editDaCombo) {
        window.editDaCombo.setValue(
          PROVIDER_LABELS[ev.da_provider] || ev.da_provider || "",
          ev.da_provider || ""
        );
      } else if (daEl) {
        daEl.value = ev.da_provider || "";
      }
      var dpEl = document.getElementById("editVisitDp");
      if (dpEl) dpEl.value = ev.dp_rate || "";
      var perDayEl = document.getElementById("editVisitPerDayAllowance");
      if (perDayEl) {
        perDayEl.value =
          ev.per_day_allowance !== undefined && ev.per_day_allowance !== null
            ? ev.per_day_allowance
            : "";
      }
      var currencyEl = document.getElementById("editVisitCurrency");
      if (currencyEl) currencyEl.value = ev.allowance_currency || "USD";

      syncDurationAndSummary(EDIT_FORM_IDS, false);
      var editRefDate = ev.actual_departure_date || ev.visit_from || "";
      var editFyHint = document.getElementById("editVisitFiscalYearHint");
      if (editFyHint && editRefDate && Store.adToBs) {
        var editBs = Store.adToBs(editRefDate);
        var editFy = Store.deriveNepaliFiscalYear ? Store.deriveNepaliFiscalYear(editRefDate) : "";
        if (editBs && editFy) {
          var editQ = NDL ? NDL.getFiscalQuarterFromBsMonth(editBs.month) : 0;
          editFyHint.textContent =
            "BS: " + editBs.day + " " + editBs.monthName + " " + editBs.year +
            " (" + editBs.formatted + ") • FY " + editFy + (editQ ? " Q" + editQ : "");
        }
      }
      updateTaDaHint(EDIT_FORM_IDS);
      editMsg.hidden = true;
      if (window.NEAUI && window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(editForm);
      window.NEAUI.openModal("editVisitModal");
    }

    if (tableBody) {
      tableBody.addEventListener("click", function (e) {
        var viewBtn = e.target.closest ? e.target.closest("[data-view-visit]") : null;
        var editBtn = e.target.closest ? e.target.closest("[data-edit-visit]") : null;
        var delBtn = e.target.closest ? e.target.closest("[data-del-visit]") : null;

        var viewId = viewBtn ? viewBtn.getAttribute("data-view-visit") : null;
        var editId = editBtn ? editBtn.getAttribute("data-edit-visit") : null;
        var delId = delBtn ? delBtn.getAttribute("data-del-visit") : null;

        if (viewId) {
          var v = findVisit(viewId);
          if (!v || (user.role === "DIRECTORATE" && Number(v.directorateId) !== Number(user.directorateId))) {
            return;
          }
          openViewModal(v);
        } else if (editId) {
          var ev = findVisit(editId);
          if (!ev || (user.role === "DIRECTORATE" && Number(ev.directorateId) !== Number(user.directorateId))) {
            return;
          }
          openEditModal(ev);
        } else if (delId) {
          var dv = findVisit(delId);
          if (!dv || (user.role === "DIRECTORATE" && Number(dv.directorateId) !== Number(user.directorateId))) {
            return;
          }
          window.NEAUI.confirmDialog(
            "Delete Foreign Visit",
            "Delete foreign visit to " +
              (dv.country || "-") +
              " for " +
              (dv.employee_name || "this employee") +
              "?",
            async function () {
              try {
                await Api.delete("/foreign-visits/" + dv.id + "/");
                window.NEAUI.showToast("Foreign visit record deleted.", "success");
                await loadVisits();
                if (visits.length === 0 && currentPage > 1) {
                  currentPage--;
                  await loadVisits();
                }
                await refreshOptionsOnly();
              } catch (error) {
                window.NEAUI.showToast(
                  error.message || "Unable to delete foreign visit record.",
                  "error"
                );
              }
            }
          );
        }
      });
    }

    // --- Filter listeners --------------------------------------------------

    if (searchEl) {
      searchEl.addEventListener("input", function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(reloadFromFirstPage, 250);
      });
    }

    [
      employeeFilter,
      agencyFilter,
      countryFilter,
      officeFilter,
      workingOfficeFilter,
      directorateFilter,
      fiscalYearFilter,
      statusFilter,
      tadaFilter,
      taProviderFilter,
      daProviderFilter,
      arrangementFilter,
      senderFilter,
      visitTypeFilter,
      categoryFilter,
      policyFilter,
      approvingAuthorityFilter,
      durationThresholdFilter,
      dateFromFilter,
      dateToFilter,
      sortSelect
    ].forEach(function (el) {
      if (!el) return;
      el.addEventListener("change", reloadFromFirstPage);
    });

    async function downloadVisitsExport(format) {
      try {
        var params = buildVisitQuery();
        delete params.page;
        delete params.page_size;
        delete params.paginate;
        params.format = format;
        var response = await fetch(
          Api.baseUrl + "/foreign-visits/export/" + Api.buildQuery(params),
          { credentials: "include" }
        );
        if (!response.ok) {
          var errorText = await response.text();
          throw new Error(errorText || "Unable to export foreign visit records.");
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
        window.NEAUI.showToast("Foreign visits exported.", "success");
      } catch (error) {
        window.NEAUI.showToast(
          error.message || "Unable to export foreign visit records.",
          "error"
        );
      }
    }

    if (exportCsvBtn) {
      exportCsvBtn.addEventListener("click", function () {
        downloadVisitsExport("csv");
      });
    }
    if (exportExcelBtn) {
      exportExcelBtn.addEventListener("click", function () {
        downloadVisitsExport("xls");
      });
    }

    if (toggleAdvancedBtn) {
      toggleAdvancedBtn.addEventListener("click", function () {
        setAdvancedVisitFiltersOpen(advancedPanel ? advancedPanel.hidden : false);
      });
    }

    if (activeFilterChips) {
      activeFilterChips.addEventListener("click", function (event) {
        var chip = event.target.closest
          ? event.target.closest("[data-remove-visit-filter]")
          : null;
        if (!chip) return;
        clearVisitFilter(chip.getAttribute("data-remove-visit-filter"));
        reloadFromFirstPage();
      });
    }

    if (resetFiltersBtn) {
      resetFiltersBtn.addEventListener("click", function () {
        clearAllVisitFilters();
        setAdvancedVisitFiltersOpen(false);
        reloadFromFirstPage();
      });
    }

    try {
      await loadInitialData();
    } catch (error) {
      showLoadError(error);
      if (tableBody) {
        tableBody.innerHTML =
          '<tr><td colspan="18"><div class="empty-state"><strong>Unable to load foreign visits</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateAllOptions();
    syncDurationAndSummary(ADD_FORM_IDS, false);
    updateTaDaHint(ADD_FORM_IDS);
    await loadVisits();
  });
})(window);
