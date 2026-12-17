// Foreign Visit Management module (foreign-visits.html) with date validation,
// automatic status calculation (Upcoming / Ongoing / Completed), and role scoping.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;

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

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("visitRolePill");
    if (pill) {
      pill.textContent = user.role === "ADMIN" ? "All Directorates • FY 2082/83" : user.directorateName + " • FY 2082/83";
    }

    var addEmpSelect = document.getElementById("visitEmployee");
    var addSendingSelect = document.getElementById("visitSendingOffice");
    var editEmpSelect = document.getElementById("editVisitEmployee");
    var editSendingSelect = document.getElementById("editVisitSendingOffice");

    var searchEl = document.getElementById("visitSearch");
    var countryFilter = document.getElementById("visitCountryFilter");
    var officeFilter = document.getElementById("visitOfficeFilter");
    var statusFilter = document.getElementById("visitStatusFilter");
    var tadaFilter = document.getElementById("visitTaDaFilter");
    var dateFromFilter = document.getElementById("visitDateFromFilter");
    var tableBody = document.getElementById("visitsTableBody");

    var employees = [];
    var visits = [];
    var directorates = [];

    function currentDb() {
      return {
        employees: employees,
        foreignVisits: visits,
        directorates: directorates
      };
    }

    function findEmployee(id) {
      return Store.findEmployeeById(Number(id), currentDb());
    }

    function findDirectorate(id) {
      return Store.findDirectorateById(Number(id), currentDb());
    }

    function findVisit(id) {
      var numericId = Number(id);
      for (var i = 0; i < visits.length; i++) {
        if (visits[i].id === numericId) return visits[i];
      }
      return null;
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
      visits = results[1].map(Api.mapVisit);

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

    function populateFormDropdowns() {
      [addEmpSelect, editEmpSelect].forEach(function (sel) {
        if (!sel) return;
        sel.innerHTML = '<option value="">-- Select Employee --</option>';
        employees.forEach(function (emp) {
          var opt = document.createElement("option");
          opt.value = String(emp.id);
          opt.textContent = emp.employee_id + " — " + emp.full_name + " (" + emp.designation + ")";
          sel.appendChild(opt);
        });
      });

      [addSendingSelect, editSendingSelect].forEach(function (sel) {
        if (!sel) return;
        sel.innerHTML = "";
        if (user.role === "DIRECTORATE") {
          var ownOption = document.createElement("option");
          ownOption.value = String(user.directorateId);
          ownOption.textContent = user.directorateName;
          sel.appendChild(ownOption);
          sel.value = String(user.directorateId);
          sel.disabled = true;
        } else {
          if (directorates.length === 0) {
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
          }
        }
      });
    }

    function matchSendingOffice(empSelect, sendingSelect) {
      if (!empSelect || !sendingSelect || user.role !== "ADMIN") return;
      var emp = findEmployee(empSelect.value);
      if (emp && emp.directorateId != null) {
        sendingSelect.value = String(emp.directorateId);
      }
    }

    // Auto-match sending office when Admin selects an employee
    if (addEmpSelect) {
      addEmpSelect.addEventListener("change", function () {
        matchSendingOffice(addEmpSelect, addSendingSelect);
      });
    }
    if (editEmpSelect) {
      editEmpSelect.addEventListener("change", function () {
        matchSendingOffice(editEmpSelect, editSendingSelect);
      });
    }

    function populateFilterOptions(scopedVisits) {
      var countries = {};
      var offices = {};
      scopedVisits.forEach(function (v) {
        if (v.country) countries[v.country] = true;
        if (v.sending_office) offices[v.sending_office] = true;
      });

      if (countryFilter) {
        var curCountry = countryFilter.value;
        countryFilter.innerHTML = '<option value="ALL">All Countries</option>';
        Object.keys(countries).sort().forEach(function (c) {
          var opt = document.createElement("option");
          opt.value = c;
          opt.textContent = c;
          countryFilter.appendChild(opt);
        });
        if (countries[curCountry]) countryFilter.value = curCountry;
      }

      if (officeFilter) {
        if (user.role === "DIRECTORATE") {
          officeFilter.style.display = "none";
        } else {
          var curOffice = officeFilter.value;
          officeFilter.innerHTML = '<option value="ALL">All Sending Offices</option>';
          Object.keys(offices).sort().forEach(function (o) {
            var opt = document.createElement("option");
            opt.value = o;
            opt.textContent = o;
            officeFilter.appendChild(opt);
          });
          if (offices[curOffice]) officeFilter.value = curOffice;
        }
      }
    }

    function renderVisits() {
      var db = currentDb();
      populateFilterOptions(visits);

      var q = searchEl ? searchEl.value.trim().toLowerCase() : "";
      var cVal = countryFilter ? countryFilter.value : "ALL";
      var oVal = user.role === "DIRECTORATE" || !officeFilter ? "ALL" : officeFilter.value;
      var sVal = statusFilter ? statusFilter.value : "ALL";
      var tdVal = tadaFilter ? tadaFilter.value : "ALL";
      var fromDateVal = dateFromFilter ? dateFromFilter.value : "";

      var filtered = visits
        .slice()
        .sort(function (a, b) { return String(b.visit_from).localeCompare(String(a.visit_from)); })
        .filter(function (v) {
          var emp = Store.findEmployeeById(v.employeeId, db);
          var status = Store.getVisitStatus(v);

          if (cVal !== "ALL" && v.country !== cVal) return false;
          if (oVal !== "ALL" && v.sending_office !== oVal) return false;
          if (sVal !== "ALL" && status !== sVal) return false;
          if (fromDateVal && v.visit_from < fromDateVal) return false;

          if (tdVal === "TA_YES" && !v.ta_provided) return false;
          if (tdVal === "DA_YES" && !v.da_provided) return false;
          if (tdVal === "BOTH" && !(v.ta_provided && v.da_provided)) return false;
          if (tdVal === "NONE" && (v.ta_provided || v.da_provided)) return false;

          if (!q) return true;
          var haystack = [
            emp ? emp.employee_id : "",
            emp ? emp.full_name : "",
            emp ? emp.designation : "",
            v.country,
            v.sending_office,
            v.remarks
          ].join(" ").toLowerCase();
          return haystack.indexOf(q) !== -1;
        });

      var countEl = document.getElementById("visitCountBadge");
      if (countEl) countEl.textContent = filtered.length + " record(s)";

      if (filtered.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="11"><div class="empty-state"><strong>No foreign visit records found</strong>Try clearing filters or record a new foreign visit above.</div></td></tr>';
        return;
      }

      tableBody.innerHTML = filtered
        .map(function (v) {
          var emp = Store.findEmployeeById(v.employeeId, db);
          var status = Store.getVisitStatus(v);
          var metrics = Store.calculateVisitMetrics(v);
          var approvedFrom = v.approved_departure_date || v.visit_from;
          var approvedTo = v.approved_arrival_date || v.visit_to;
          var durationText = metrics.durationDays !== null ? metrics.durationDays + " d" : "-";
          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(emp ? emp.employee_id : "-") + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp ? emp.full_name + " (" + emp.designation + ")" : "Unknown") + "</td>" +
            "<td>" + Store.escapeHtml(emp ? emp.working_office : "-") + "</td>" +
            "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
            '<td><span class="' + (v.ta_provided ? "yes" : "no") + '">' + (v.ta_provided ? "Yes" : "No") + "</span></td>" +
            '<td><span class="' + (v.da_provided ? "yes" : "no") + '">' + (v.da_provided ? "Yes" : "No") + "</span></td>" +
            "<td>" + Store.escapeHtml(v.country) + "</td>" +
            "<td style='white-space:nowrap;'>" + Store.escapeHtml(approvedFrom + " to " + approvedTo) + "</td>" +
            "<td style='white-space:nowrap;'>" + Store.escapeHtml(durationText) + "</td>" +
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
    }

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
      sending: "visitSendingOffice",
      country: "visitCountry",
      duration: "visitDuration",
      remarks: "visitRemarks",
      approvedFrom: "visitFrom",
      approvedTo: "visitTo",
      actualFrom: "visitActualFrom",
      actualTo: "visitActualTo",
      ta: "visitTa",
      da: "visitDa",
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
      sending: "editVisitSendingOffice",
      country: "editVisitCountry",
      duration: "editVisitDuration",
      remarks: "editVisitRemarks",
      approvedFrom: "editVisitFrom",
      approvedTo: "editVisitTo",
      actualFrom: "editVisitActualFrom",
      actualTo: "editVisitActualTo",
      ta: "editVisitTa",
      da: "editVisitDa",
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

    function readVisitFormValues(ids) {
      var durRaw = document.getElementById(ids.duration).value.trim();
      var perDayRaw = document.getElementById(ids.perDay).value.trim();
      return {
        empId: Number(document.getElementById(ids.emp).value),
        dirId: user.role === "DIRECTORATE" ? user.directorateId : Number(document.getElementById(ids.sending).value),
        country: document.getElementById(ids.country).value.trim(),
        durationRaw: durRaw,
        duration_days: durRaw === "" ? null : Number(durRaw),
        remarks: document.getElementById(ids.remarks).value.trim(),
        approved_departure_date: document.getElementById(ids.approvedFrom).value,
        approved_arrival_date: document.getElementById(ids.approvedTo).value,
        actual_departure_date: document.getElementById(ids.actualFrom).value,
        actual_arrival_date: document.getElementById(ids.actualTo).value,
        ta_provided: document.getElementById(ids.ta).value === "yes",
        da_provided: document.getElementById(ids.da).value === "yes",
        dp_rate: document.getElementById(ids.dp).value.trim(),
        perDayRaw: perDayRaw,
        per_day_allowance: perDayRaw === "" ? null : Number(perDayRaw),
        allowance_currency: document.getElementById(ids.currency).value || "USD"
      };
    }

    function syncDurationAndSummary(ids, autoFillDuration) {
      var vals = readVisitFormValues(ids);
      var metrics = Store.calculateVisitMetrics(vals);

      if (autoFillDuration) {
        var durInput = document.getElementById(ids.duration);
        if (durInput) {
          if (metrics.actualDuration !== null && metrics.actualDuration >= 0) {
            durInput.value = metrics.actualDuration;
          } else if (metrics.approvedDuration !== null && metrics.approvedDuration >= 0) {
            durInput.value = metrics.approvedDuration;
          } else {
            durInput.value = "";
          }
        }
        vals = readVisitFormValues(ids);
        metrics = Store.calculateVisitMetrics(vals);
      }

      document.getElementById(ids.sumApproved).textContent =
        metrics.approvedDuration !== null && metrics.approvedDuration >= 0
          ? formatDays(metrics.approvedDuration)
          : "-";
      document.getElementById(ids.sumActual).textContent =
        metrics.actualDuration !== null && metrics.actualDuration >= 0
          ? formatDays(metrics.actualDuration)
          : "Not recorded";
      document.getElementById(ids.sumDiff).textContent =
        metrics.approvedDuration !== null &&
        metrics.approvedDuration >= 0 &&
        metrics.actualDuration !== null &&
        metrics.actualDuration >= 0
          ? formatDurationDiff(metrics.durationDiff)
          : "-";
      document.getElementById(ids.sumDp).textContent = metrics.dpRate || "-";
      document.getElementById(ids.sumPerDay).textContent =
        metrics.perDayAllowance !== null
          ? formatMoney(metrics.perDayAllowance, metrics.currency) + " / day"
          : "-";
      document.getElementById(ids.sumTotal).textContent =
        metrics.estimatedTotal !== null
          ? formatMoney(metrics.estimatedTotal, metrics.currency)
          : "-";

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
      [ids.duration, ids.dp, ids.perDay, ids.currency].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) {
          var evt = el.tagName === "SELECT" ? "change" : "input";
          el.addEventListener(evt, function () {
            syncDurationAndSummary(ids, false);
          });
        }
      });
    }

    function validateVisitPayload(vals, db) {
      var emp = Store.findEmployeeById(vals.empId, db);
      if (!emp) return { ok: false, error: "Please select a valid employee." };
      if (user.role === "DIRECTORATE" && Number(emp.directorateId) !== Number(user.directorateId)) {
        return { ok: false, error: "You can only create visits for employees in your Directorate." };
      }
      var dir = Store.findDirectorateById(vals.dirId, db);
      if (!dir) return { ok: false, error: "Please select a valid sending office." };
      if (Number(emp.directorateId) !== Number(dir.id)) {
        return { ok: false, error: "Selected sending office must match the employee's directorate." };
      }
      if (!vals.country) return { ok: false, error: "Visiting country is required." };
      if (!vals.approved_departure_date || !vals.approved_arrival_date) {
        return { ok: false, error: "Both Approved Departure Date and Approved Arrival Date are required." };
      }
      if (vals.approved_arrival_date < vals.approved_departure_date) {
        return { ok: false, error: "Approved Arrival Date cannot precede Approved Departure Date." };
      }
      if (vals.actual_departure_date && vals.actual_arrival_date && vals.actual_arrival_date < vals.actual_departure_date) {
        return { ok: false, error: "Actual Arrival Date cannot precede Actual Departure Date." };
      }
      if (vals.durationRaw !== "" && (isNaN(vals.duration_days) || vals.duration_days < 0 || !Number.isInteger(vals.duration_days))) {
        return { ok: false, error: "Duration must be a non-negative whole number of days." };
      }
      if (vals.perDayRaw !== "" && (isNaN(vals.per_day_allowance) || vals.per_day_allowance < 0)) {
        return { ok: false, error: "Per Day Allowance must be a non-negative number." };
      }
      if (!vals.remarks) return { ok: false, error: "Please provide visit remarks / purpose." };
      return { ok: true, employee: emp, directorate: dir };
    }

    function buildVisitPayload(vals, check) {
      return {
        employee: check.employee.id,
        directorate: check.directorate.id,
        sending_office: check.directorate.name,
        country: vals.country,
        visit_from: vals.approved_departure_date,
        visit_to: vals.approved_arrival_date,
        actual_departure_date: vals.actual_departure_date || null,
        actual_arrival_date: vals.actual_arrival_date || null,
        duration_days: vals.duration_days !== null ? vals.duration_days : null,
        ta_provided: vals.ta_provided,
        da_provided: vals.da_provided,
        dp_rate: vals.dp_rate,
        per_day_allowance: vals.per_day_allowance !== null ? vals.per_day_allowance : null,
        allowance_currency: vals.allowance_currency,
        remarks: vals.remarks
      };
    }

    bindSummaryListeners(ADD_FORM_IDS);
    bindSummaryListeners(EDIT_FORM_IDS);

    // Create Foreign Visit
    var addForm = document.getElementById("addVisitForm");
    var addMsg = document.getElementById("addVisitMsg");
    if (addForm) {
      addForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var vals = readVisitFormValues(ADD_FORM_IDS);
        var check = validateVisitPayload(vals, currentDb());
        if (!check.ok) {
          showMsg(addMsg, "error", check.error);
          return;
        }

        var submitBtn = addForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          var created = await Api.post("/foreign-visits/", buildVisitPayload(vals, check));
          visits.push(Api.mapVisit(created));

          addForm.reset();
          populateFormDropdowns();
          syncDurationAndSummary(ADD_FORM_IDS, false);
          addMsg.hidden = true;
          window.NEAUI.showToast("Foreign visit record saved.", "success");
          renderVisits();
        } catch (error) {
          showMsg(addMsg, "error", error.message || "Unable to save foreign visit record.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Edit Foreign Visit
    var editForm = document.getElementById("editVisitForm");
    var editMsg = document.getElementById("editVisitMsg");
    if (editForm) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var visitId = Number(document.getElementById("editVisitId").value);
        var visit = findVisit(visitId);
        if (!visit || (user.role === "DIRECTORATE" && Number(visit.directorateId) !== Number(user.directorateId))) {
          showMsg(editMsg, "error", "Permission denied for this visit record.");
          return;
        }

        var vals = readVisitFormValues(EDIT_FORM_IDS);
        var check = validateVisitPayload(vals, currentDb());
        if (!check.ok) {
          showMsg(editMsg, "error", check.error);
          return;
        }

        var submitBtn = editForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          var updated = await Api.put("/foreign-visits/" + visitId + "/", buildVisitPayload(vals, check));
          for (var i = 0; i < visits.length; i++) {
            if (visits[i].id === visitId) {
              visits[i] = Api.mapVisit(updated);
              break;
            }
          }

          editMsg.hidden = true;
          window.NEAUI.closeModal("editVisitModal");
          window.NEAUI.showToast("Foreign visit updated.", "success");
          renderVisits();
        } catch (error) {
          showMsg(editMsg, "error", error.message || "Unable to update foreign visit.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Table Actions
    tableBody.addEventListener("click", function (e) {
      var viewId = e.target.getAttribute("data-view-visit");
      var editId = e.target.getAttribute("data-edit-visit");
      var delId = e.target.getAttribute("data-del-visit");
      var db = currentDb();

      if (viewId) {
        var v = findVisit(viewId);
        if (!v || (user.role === "DIRECTORATE" && Number(v.directorateId) !== Number(user.directorateId))) return;
        var emp = Store.findEmployeeById(v.employeeId, db);
        var st = Store.getVisitStatus(v);
        var m = Store.calculateVisitMetrics(v);
        var appFrom = v.approved_departure_date || v.visit_from || "-";
        var appTo = v.approved_arrival_date || v.visit_to || "-";
        var actDates = (v.actual_departure_date || v.actual_arrival_date)
          ? (v.actual_departure_date || "?") + " to " + (v.actual_arrival_date || "?")
          : "Not recorded";

        document.getElementById("viewVisitBody").innerHTML =
          '<dl class="detail-list">' +
          "<dt>Employee</dt><dd><strong>" + Store.escapeHtml(emp ? emp.employee_id + " - " + emp.full_name : "-") + "</strong></dd>" +
          "<dt>PAN Number</dt><dd>" + Store.escapeHtml(emp ? emp.pan_number : "-") + "</dd>" +
          "<dt>Designation</dt><dd>" + Store.escapeHtml(emp ? emp.designation : "-") + "</dd>" +
          "<dt>Working Office</dt><dd>" + Store.escapeHtml(emp ? emp.working_office : "-") + "</dd>" +
          "<dt>Sending Office</dt><dd>" + Store.escapeHtml(v.sending_office) + "</dd>" +
          "<dt>Country</dt><dd>" + Store.escapeHtml(v.country) + "</dd>" +
          "<dt>Approved Dates</dt><dd>" + Store.escapeHtml(appFrom + " to " + appTo) + "</dd>" +
          "<dt>Actual Dates</dt><dd>" + Store.escapeHtml(actDates) + "</dd>" +
          "<dt>Approved Duration</dt><dd>" + Store.escapeHtml(formatDays(m.approvedDuration)) + "</dd>" +
          "<dt>Actual Duration</dt><dd>" + Store.escapeHtml(formatDays(m.actualDuration, "Not recorded")) + "</dd>" +
          "<dt>Duration Difference</dt><dd>" + Store.escapeHtml(formatDurationDiff(m.durationDiff)) + "</dd>" +
          "<dt>Status</dt><dd>" + statusBadge(st) + "</dd>" +
          "<dt>TA Provided</dt><dd>" + (v.ta_provided ? "Yes" : "No") + "</dd>" +
          "<dt>DA Provided</dt><dd>" + (v.da_provided ? "Yes" : "No") + "</dd>" +
          "<dt>Daily Per Diem (DP)</dt><dd>" + Store.escapeHtml(m.dpRate || "-") + "</dd>" +
          "<dt>Per Day Allowance</dt><dd>" + Store.escapeHtml(m.perDayAllowance !== null ? formatMoney(m.perDayAllowance, m.currency) + " / day" : "-") + "</dd>" +
          "<dt>Estimated Total</dt><dd><strong>" + Store.escapeHtml(m.estimatedTotal !== null ? formatMoney(m.estimatedTotal, m.currency) : "-") + "</strong></dd>" +
          "<dt>Remarks</dt><dd>" + Store.escapeHtml(v.remarks) + "</dd>" +
          "</dl>";
        window.NEAUI.openModal("viewVisitModal");
      } else if (editId) {
        var ev = findVisit(editId);
        if (!ev || (user.role === "DIRECTORATE" && Number(ev.directorateId) !== Number(user.directorateId))) return;
        populateFormDropdowns();
        document.getElementById("editVisitId").value = ev.id;
        editEmpSelect.value = String(ev.employeeId);
        editSendingSelect.value = String(ev.directorateId);
        document.getElementById("editVisitCountry").value = ev.country;
        document.getElementById("editVisitDuration").value = ev.duration_days !== undefined && ev.duration_days !== null ? ev.duration_days : "";
        document.getElementById("editVisitTa").value = ev.ta_provided ? "yes" : "no";
        document.getElementById("editVisitDa").value = ev.da_provided ? "yes" : "no";
        document.getElementById("editVisitFrom").value = ev.approved_departure_date || ev.visit_from || "";
        document.getElementById("editVisitTo").value = ev.approved_arrival_date || ev.visit_to || "";
        document.getElementById("editVisitActualFrom").value = ev.actual_departure_date || "";
        document.getElementById("editVisitActualTo").value = ev.actual_arrival_date || "";
        document.getElementById("editVisitDp").value = ev.dp_rate || "";
        document.getElementById("editVisitPerDayAllowance").value =
          ev.per_day_allowance !== undefined && ev.per_day_allowance !== null ? ev.per_day_allowance : "";
        document.getElementById("editVisitCurrency").value = ev.allowance_currency || "USD";
        document.getElementById("editVisitRemarks").value = ev.remarks;
        syncDurationAndSummary(EDIT_FORM_IDS, true);
        editMsg.hidden = true;
        window.NEAUI.openModal("editVisitModal");
      } else if (delId) {
        var dv = findVisit(delId);
        if (!dv || (user.role === "DIRECTORATE" && Number(dv.directorateId) !== Number(user.directorateId))) return;
        var demp = Store.findEmployeeById(dv.employeeId, db);
        window.NEAUI.confirmDialog(
          "Delete Foreign Visit",
          "Delete foreign visit to " + dv.country + " for " + (demp ? demp.full_name : "this employee") + "?",
          async function () {
            try {
              await Api.delete("/foreign-visits/" + dv.id + "/");
              visits = visits.filter(function (item) { return item.id !== dv.id; });
              window.NEAUI.showToast("Foreign visit record deleted.", "success");
              renderVisits();
            } catch (error) {
              window.NEAUI.showToast(error.message || "Unable to delete foreign visit record.", "error");
            }
          }
        );
      }
    });

    [searchEl, countryFilter, officeFilter, statusFilter, tadaFilter, dateFromFilter].forEach(function (el) {
      if (!el) return;
      el.addEventListener(el.tagName === "INPUT" && el.type === "text" ? "input" : "change", renderVisits);
    });

    try {
      await loadData();
    } catch (error) {
      showLoadError(error);
      if (tableBody) {
        tableBody.innerHTML =
          '<tr><td colspan="11"><div class="empty-state"><strong>Unable to load foreign visits</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateFormDropdowns();
    renderVisits();
  });
})(window);
