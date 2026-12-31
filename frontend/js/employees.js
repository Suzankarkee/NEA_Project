// Employee Management module (employees.html) with Admin & Directorate role scoping.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;

  function showFormMsg(el, type, text) {
    window.NEAUI.showFormMsg(el, type, text);
  }

  function showLoadError(error) {
    window.NEAUI.showLoadError("employee data", error);
  }

  function uniqueValues(list, getter) {
    var seen = {};
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var val = getter(list[i]);
      if (val && !seen[val]) {
        seen[val] = true;
        out.push(val);
      }
    }
    return out.sort();
  }

  function populateSelect(selectEl, values, defaultLabel) {
    if (!selectEl) return;
    var current = selectEl.value;
    selectEl.innerHTML = '<option value="ALL">' + Store.escapeHtml(defaultLabel) + "</option>";
    values.forEach(function (val) {
      var opt = document.createElement("option");
      opt.value = val;
      opt.textContent = val;
      selectEl.appendChild(opt);
    });
    if (values.indexOf(current) !== -1) selectEl.value = current;
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("empRolePill");
    if (pill) {
      pill.textContent = "Employees";
    }

    var searchEl = document.getElementById("empSearch");
    var desigFilter = document.getElementById("empDesigFilter");
    var officeFilter = document.getElementById("empOfficeFilter");
    var tableBody = document.getElementById("employeesTableBody");

    // Configure Directorate selector on Add/Edit forms
    var addDirSelect = document.getElementById("empDirectorate");
    var editDirSelect = document.getElementById("editEmpDirectorate");

    var orgDepts = [], orgBranches = [], orgSubs = [];

    function initOrgCombos(prefix) {
      var dirInput = document.getElementById(prefix + "DirectorateInput");
      var dirHidden = document.getElementById(prefix + "Directorate");
      var workingOfficeEl = document.getElementById(prefix + "WorkingOffice");
      if (workingOfficeEl) {
        workingOfficeEl.addEventListener("input", function () {
          workingOfficeEl.dataset.autoValue = "";
        });
      }

      function updateWorkingOfficeAuto() {
        if (!workingOfficeEl) return;
        var currentVal = workingOfficeEl.value.trim();
        var prevAuto = workingOfficeEl.dataset.autoValue || "";
        if (currentVal && currentVal !== prevAuto) return;

        var subInput = document.getElementById(prefix + "SubBranchInput");
        var brInput = document.getElementById(prefix + "BranchInput");
        var deptInput = document.getElementById(prefix + "DeptInput");
        var subId = document.getElementById(prefix + "SubBranchId");
        var brId = document.getElementById(prefix + "BranchId");
        var deptId = document.getElementById(prefix + "DeptId");

        var nextVal = "";
        if (subId && subId.value && subInput && subInput.value.trim()) {
          nextVal = subInput.value.trim();
        } else if (brId && brId.value && brInput && brInput.value.trim()) {
          nextVal = brInput.value.trim();
        } else if (deptId && deptId.value && deptInput && deptInput.value.trim()) {
          nextVal = deptInput.value.trim();
        } else if (dirHidden && dirHidden.value && dirInput && dirInput.value.trim()) {
          nextVal = dirInput.value.trim();
        }

        workingOfficeEl.value = nextVal;
        workingOfficeEl.dataset.autoValue = nextVal;
      }

      var dirCombo = window.NEAOrgCombo && window.NEAOrgCombo.attachCombo({
        inputId: prefix + "DirectorateInput",
        hiddenId: prefix + "Directorate",
        listId: prefix + "DirectorateList",
        onChange: function () {
          syncDir(true);
        }
      });

      var deptCombo = window.NEAOrgCombo && window.NEAOrgCombo.attachCombo({
        inputId: prefix + "DeptInput",
        hiddenId: prefix + "DeptId",
        listId: prefix + "DeptList",
        onChange: function (deptId) {
          branchCombo.setValue("", "");
          subCombo.setValue("", "");
          branchCombo.setItems(deptId ? orgBranches.filter(function (b) { return String(b.department) === String(deptId); }) : []);
          subCombo.setItems([]);
          updateWorkingOfficeAuto();
        }
      });
      var branchCombo = window.NEAOrgCombo && window.NEAOrgCombo.attachCombo({
        inputId: prefix + "BranchInput",
        hiddenId: prefix + "BranchId",
        listId: prefix + "BranchList",
        onChange: function (brId) {
          subCombo.setValue("", "");
          subCombo.setItems(brId ? orgSubs.filter(function (s) { return String(s.branch) === String(brId); }) : []);
          updateWorkingOfficeAuto();
        }
      });
      var subCombo = window.NEAOrgCombo && window.NEAOrgCombo.attachCombo({
        inputId: prefix + "SubBranchInput",
        hiddenId: prefix + "SubBranchId",
        listId: prefix + "SubBranchList",
        onChange: function () {
          updateWorkingOfficeAuto();
        }
      });
      function syncDir(resetChildren) {
        var dirId = dirHidden ? dirHidden.value : "";
        if (resetChildren) {
          if (deptCombo) deptCombo.setValue("", "");
          if (branchCombo) branchCombo.setValue("", "");
          if (subCombo) subCombo.setValue("", "");
          if (branchCombo) branchCombo.setItems([]);
          if (subCombo) subCombo.setItems([]);
          updateWorkingOfficeAuto();
        }
        if (deptCombo) {
          deptCombo.setItems(dirId ? orgDepts.filter(function (d) { return String(d.directorate) === String(dirId); }) : []);
        }
      }
      return {
        dir: dirCombo,
        dept: deptCombo,
        branch: branchCombo,
        sub: subCombo,
        syncDir: syncDir
      };
    }

    var addOrg = initOrgCombos("emp");
    var editOrg = initOrgCombos("editEmp");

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

    function findEmployee(id) {
      return Store.findEmployeeById(Number(id), currentDb());
    }

    async function loadData() {
      var requests = [
        Api.get("/employees/"),
        Api.get("/foreign-visits/"),
        Api.get("/foreign-visits/options/"),
        Api.get("/employees/org/departments/?active_only=1"),
        Api.get("/employees/org/branches/?active_only=1"),
        Api.get("/employees/org/sub-branches/?active_only=1")
      ];

      if (user.role === "ADMIN") {
        requests.push(Api.get("/dashboard/directorates/"));
      }

      var results = await Promise.all(requests);
      employees = results[0].map(Api.mapEmployee);
      foreignVisits = results[1].map(Api.mapVisit);
      var options = results[2] || {};
      orgDepts = results[3] || [];
      orgBranches = results[4] || [];
      orgSubs = results[5] || [];

      if (user.role === "ADMIN") {
        directorates = results[6].map(Api.mapDirectorate);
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
            ? "All Directorates • Admin" + fy
            : user.directorateName + fy;
      }
    }

    function populateDirectorateDropdowns() {
      [
        { prefix: "emp", org: addOrg, hidden: addDirSelect },
        { prefix: "editEmp", org: editOrg, hidden: editDirSelect }
      ].forEach(function (entry) {
        var inputEl = document.getElementById(entry.prefix + "DirectorateInput");
        if (!entry.org || !entry.org.dir || !inputEl) return;

        if (user.role === "DIRECTORATE") {
          entry.org.dir.setItems([{ id: user.directorateId, name: user.directorateName }]);
          entry.org.dir.setValue(user.directorateId, user.directorateName);
          inputEl.disabled = true;
        } else {
          entry.org.dir.setItems(directorates);
          if (directorates.length === 0) {
            entry.org.dir.setValue("", "");
            inputEl.placeholder = "No directorates available";
            inputEl.disabled = true;
          } else {
            inputEl.placeholder = "Type or select directorate...";
            inputEl.disabled = false;
            var prevId = entry.hidden ? entry.hidden.value : "";
            if (prevId) {
              var matched = directorates.find(function (d) { return String(d.id) === String(prevId); });
              if (matched) {
                entry.org.dir.setValue(matched.id, matched.name);
              } else {
                entry.org.dir.setValue("", "");
              }
            }
          }
        }
      });
    }

    function refreshFiltersAndTable() {
      var db = currentDb();
      var scoped = employees.slice();

      populateSelect(desigFilter, uniqueValues(scoped, function (e) { return e.designation; }), "All Designations");
      populateSelect(officeFilter, uniqueValues(scoped, function (e) { return e.working_office; }), "All Working Offices");

      var q = searchEl ? searchEl.value.trim().toLowerCase() : "";
      var dVal = desigFilter ? desigFilter.value : "ALL";
      var oVal = officeFilter ? officeFilter.value : "ALL";

      var filtered = scoped.filter(function (emp) {
        if (dVal !== "ALL" && emp.designation !== dVal) return false;
        if (oVal !== "ALL" && emp.working_office !== oVal) return false;
        if (!q) return true;
        return (
          String(emp.employee_id || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.full_name || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.pan_number || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.designation || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.directorate_name || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.assigned_department_name || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.assigned_branch_name || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.assigned_sub_branch_name || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.phone || "").toLowerCase().indexOf(q) !== -1 ||
          String(emp.working_office || "").toLowerCase().indexOf(q) !== -1
        );
      });

      var countEl = document.getElementById("empCountBadge");
      if (countEl) countEl.textContent = filtered.length + " employee(s)";

      if (filtered.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="12"><div class="empty-state"><strong>No employees found</strong>Add an employee record or adjust your search/filter criteria.</div></td></tr>';
        return;
      }

      var directorateById = {};
      for (var dIdx = 0; dIdx < directorates.length; dIdx++) {
        directorateById[Number(directorates[dIdx].id)] = directorates[dIdx];
      }
      var visitCountByEmployeeId = {};
      for (var vIdx = 0; vIdx < foreignVisits.length; vIdx++) {
        var eidKey = Number(foreignVisits[vIdx].employeeId);
        visitCountByEmployeeId[eidKey] = (visitCountByEmployeeId[eidKey] || 0) + 1;
      }

      tableBody.innerHTML = filtered
        .map(function (emp, idx) {
          var dir = directorateById[Number(emp.directorateId)] || null;
          var visitCount = visitCountByEmployeeId[Number(emp.id)] || 0;
          var dirName = emp.directorate_name || (dir ? dir.name : "-");
          var deptName = emp.assigned_department_name || "-";
          var branchName = emp.assigned_branch_name || "-";
          var subBranchName = emp.assigned_sub_branch_name || "-";
          return (
            "<tr>" +
            "<td>" + (idx + 1) + "</td>" +
            "<td><strong>" + Store.escapeHtml(emp.employee_id) + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp.pan_number) + "</td>" +
            "<td><strong>" + Store.escapeHtml(emp.full_name) + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp.designation) + "</td>" +
            "<td>" + Store.escapeHtml(dirName) + "</td>" +
            "<td>" + Store.escapeHtml(deptName) + "</td>" +
            "<td>" + Store.escapeHtml(branchName) + "</td>" +
            "<td>" + Store.escapeHtml(subBranchName) + "</td>" +
            "<td>" + Store.escapeHtml(emp.phone || "-") + "</td>" +
            "<td><span class='badge'>" + visitCount + "</span></td>" +
            '<td><div class="actions-cell">' +
            '<button type="button" class="btn btn-light btn-sm" data-view-emp="' + emp.id + '">View</button>' +
            '<button type="button" class="btn btn-light btn-sm" data-edit-emp="' + emp.id + '">Edit</button>' +
            '<button type="button" class="btn btn-danger btn-sm" data-del-emp="' + emp.id + '">Delete</button>' +
            "</div></td>" +
            "</tr>"
          );
        })
        .join("");
    }

    function checkEidExists(eid, excludeId) {
      var norm = eid.trim().toLowerCase();
      for (var i = 0; i < employees.length; i++) {
        if (employees[i].id !== excludeId && String(employees[i].employee_id || "").toLowerCase() === norm) {
          return true;
        }
      }
      return false;
    }

    // Add Employee
    var addForm = document.getElementById("addEmployeeForm");
    var addMsg = document.getElementById("addEmpMsg");
    if (addForm) {
      addForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var eid = document.getElementById("empEid").value.trim().toUpperCase();
        var pan = document.getElementById("empPan").value.trim();
        var fullName = document.getElementById("empFullName").value.trim();
        var designation = document.getElementById("empDesignation").value.trim();
        var workingOffice = document.getElementById("empWorkingOffice").value.trim();
        var directorateId = user.role === "DIRECTORATE" ? user.directorateId : Number(addDirSelect ? addDirSelect.value : 0);
        var deptId = document.getElementById("empDeptId") ? document.getElementById("empDeptId").value : "";
        var branchId = document.getElementById("empBranchId") ? document.getElementById("empBranchId").value : "";
        var subBranchId = document.getElementById("empSubBranchId") ? document.getElementById("empSubBranchId").value : "";
        var phone = document.getElementById("empPhone") ? document.getElementById("empPhone").value.trim() : "";

        if (phone && !/^(97|98)\d{8}$/.test(phone)) {
          window.NEAUI.setFieldError("empPhone", "Enter a 10-digit Nepalese NTC/Ncell number starting with 97 or 98.");
          window.NEAUI.focusField("empPhone");
          showFormMsg(addMsg, "error", "Phone must be a 10-digit Nepalese NTC/Ncell number (e.g. 9841234567 or 9801234567).");
          return;
        }

        var requiredCheck = window.NEAUI.validateFields(
          [
            { field: "empEid", valid: !!eid, message: "Employee ID (EID) is required." },
            { field: "empPan", valid: !!pan, message: "PAN Number is required." },
            { field: "empFullName", valid: !!fullName, message: "Full Name is required." },
            { field: "empDesignation", valid: !!designation, message: "Designation is required." },
            { field: "empDirectorateInput", valid: !!directorateId, message: "Assigned Directorate is required." }
          ],
          addForm
        );
        if (!requiredCheck.ok) {
          showFormMsg(addMsg, "error", "Please fill in all required employee fields. " + requiredCheck.message);
          return;
        }

        if (checkEidExists(eid, null)) {
          window.NEAUI.setFieldError("empEid", "Employee ID '" + eid + "' already exists.");
          window.NEAUI.focusField("empEid");
          showFormMsg(addMsg, "error", "Employee ID '" + eid + "' already exists.");
          return;
        }

        var submitBtn = addForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          var created = await Api.post("/employees/", {
            employee_id: eid,
            pan_number: pan,
            full_name: fullName,
            designation: designation,
            working_office: workingOffice,
            phone: phone,
            directorate: directorateId,
            assigned_department: deptId ? Number(deptId) : null,
            assigned_branch: branchId ? Number(branchId) : null,
            assigned_sub_branch: subBranchId ? Number(subBranchId) : null
          });

          employees.push(Api.mapEmployee(created));
          employees.sort(function (a, b) {
            return String(a.employee_id).localeCompare(String(b.employee_id));
          });

          addForm.reset();
          if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);
          if (addOrg.dir && user.role !== "DIRECTORATE") addOrg.dir.setValue("", "");
          populateDirectorateDropdowns();
          addOrg.syncDir(true);
          addMsg.hidden = true;
          window.NEAUI.showToast("Employee " + eid + " added.", "success");
          refreshFiltersAndTable();
        } catch (error) {
          if (window.NEAUI && window.NEAUI.focusFirstApiError) {
            window.NEAUI.focusFirstApiError(error, {
              employee_id: "empEid",
              pan_number: "empPan",
              full_name: "empFullName",
              designation: "empDesignation",
              working_office: "empWorkingOffice",
              directorate: "empDirectorateInput"
            });
          }
          showFormMsg(addMsg, "error", error.message || "Unable to add employee.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Edit Employee
    var editForm = document.getElementById("editEmployeeForm");
    var editMsg = document.getElementById("editEmpMsg");
    if (editForm) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("editEmpId").value);
        var eid = document.getElementById("editEmpEid").value.trim().toUpperCase();
        var pan = document.getElementById("editEmpPan").value.trim();
        var fullName = document.getElementById("editEmpFullName").value.trim();
        var designation = document.getElementById("editEmpDesignation").value.trim();
        var workingOffice = document.getElementById("editEmpWorkingOffice").value.trim();
        var directorateId = user.role === "DIRECTORATE" ? user.directorateId : Number(editDirSelect ? editDirSelect.value : 0);
        var editDeptId = document.getElementById("editEmpDeptId") ? document.getElementById("editEmpDeptId").value : "";
        var editBranchId = document.getElementById("editEmpBranchId") ? document.getElementById("editEmpBranchId").value : "";
        var editSubBranchId = document.getElementById("editEmpSubBranchId") ? document.getElementById("editEmpSubBranchId").value : "";
        var editPhone = document.getElementById("editEmpPhone") ? document.getElementById("editEmpPhone").value.trim() : "";

        if (editPhone && !/^(97|98)\d{8}$/.test(editPhone)) {
          window.NEAUI.setFieldError("editEmpPhone", "Enter a 10-digit Nepalese NTC/Ncell number starting with 97 or 98.");
          window.NEAUI.focusField("editEmpPhone");
          showFormMsg(editMsg, "error", "Phone must be a 10-digit Nepalese NTC/Ncell number (e.g. 9841234567 or 9801234567).");
          return;
        }

        var editRequiredCheck = window.NEAUI.validateFields(
          [
            { field: "editEmpEid", valid: !!eid, message: "Employee ID (EID) is required." },
            { field: "editEmpPan", valid: !!pan, message: "PAN Number is required." },
            { field: "editEmpFullName", valid: !!fullName, message: "Full Name is required." },
            { field: "editEmpDesignation", valid: !!designation, message: "Designation is required." },
            { field: "editEmpDirectorateInput", valid: !!directorateId, message: "Assigned Directorate is required." }
          ],
          editForm
        );
        if (!editRequiredCheck.ok) {
          showFormMsg(editMsg, "error", "All employee fields are required. " + editRequiredCheck.message);
          return;
        }

        var target = findEmployee(id);
        if (!target || (user.role === "DIRECTORATE" && target.directorateId !== user.directorateId)) {
          showFormMsg(editMsg, "error", "Permission denied for this employee record.");
          return;
        }

        if (checkEidExists(eid, id)) {
          window.NEAUI.setFieldError("editEmpEid", "Employee ID '" + eid + "' is already used by another employee.");
          window.NEAUI.focusField("editEmpEid");
          showFormMsg(editMsg, "error", "Employee ID '" + eid + "' is already used by another employee.");
          return;
        }

        var submitBtn = editForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          var updated = await Api.put("/employees/" + id + "/", {
            employee_id: eid,
            pan_number: pan,
            full_name: fullName,
            designation: designation,
            working_office: workingOffice,
            phone: editPhone,
            directorate: directorateId,
            assigned_department: editDeptId ? Number(editDeptId) : null,
            assigned_branch: editBranchId ? Number(editBranchId) : null,
            assigned_sub_branch: editSubBranchId ? Number(editSubBranchId) : null
          });

          for (var i = 0; i < employees.length; i++) {
            if (employees[i].id === id) {
              employees[i] = Api.mapEmployee(updated);
              break;
            }
          }
          employees.sort(function (a, b) {
            return String(a.employee_id).localeCompare(String(b.employee_id));
          });

          editMsg.hidden = true;
          window.NEAUI.closeModal("editEmployeeModal");
          window.NEAUI.showToast("Employee updated.", "success");
          refreshFiltersAndTable();
        } catch (error) {
          if (window.NEAUI && window.NEAUI.focusFirstApiError) {
            window.NEAUI.focusFirstApiError(error, {
              employee_id: "editEmpEid",
              pan_number: "editEmpPan",
              full_name: "editEmpFullName",
              designation: "editEmpDesignation",
              working_office: "editEmpWorkingOffice",
              directorate: "editEmpDirectorateInput"
            });
          }
          showFormMsg(editMsg, "error", error.message || "Unable to update employee.");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    // Table actions
    tableBody.addEventListener("click", function (e) {
      var viewId = e.target.getAttribute("data-view-emp");
      var editId = e.target.getAttribute("data-edit-emp");
      var delId = e.target.getAttribute("data-del-emp");
      var db = currentDb();

      if (viewId) {
        var emp = findEmployee(viewId);
        if (!emp || (user.role === "DIRECTORATE" && emp.directorateId !== user.directorateId)) return;
        var dir = Store.findDirectorateById(emp.directorateId, db);
        var empVisits = foreignVisits.filter(function (v) { return v.employeeId === emp.id; });

        var detailsHtml =
          '<dl class="detail-list">' +
          "<dt>Employee ID (EID)</dt><dd><strong>" + Store.escapeHtml(emp.employee_id) + "</strong></dd>" +
          "<dt>PAN Number</dt><dd>" + Store.escapeHtml(emp.pan_number) + "</dd>" +
          "<dt>Full Name</dt><dd>" + Store.escapeHtml(emp.full_name) + "</dd>" +
          "<dt>Designation</dt><dd>" + Store.escapeHtml(emp.designation) + "</dd>" +
          "<dt>Working Office</dt><dd>" + Store.escapeHtml(emp.working_office) + "</dd>" +
          "<dt>Phone (NTC / Ncell)</dt><dd>" + Store.escapeHtml(emp.phone || "-") + "</dd>" +
          "<dt>Directorate</dt><dd>" + Store.escapeHtml(dir ? dir.name : "-") + "</dd>" +
          "<dt>Foreign Visits</dt><dd>" + empVisits.length + " record(s)</dd>" +
          "</dl>";

        if (empVisits.length > 0) {
          detailsHtml +=
            '<h4 style="margin:16px 0 8px;color:#0f3d73;font-size:13px;">Visit History</h4>' +
            '<div class="table-box"><table><thead><tr><th>Country</th><th>Dates</th><th>Status</th></tr></thead><tbody>' +
            empVisits
              .map(function (v) {
                return (
                  "<tr><td>" + Store.escapeHtml(v.country) + "</td>" +
                  "<td>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
                  "<td>" + Store.escapeHtml(Store.getVisitStatus(v)) + "</td></tr>"
                );
              })
              .join("") +
            "</tbody></table></div>";
        }

        document.getElementById("viewEmployeeBody").innerHTML = detailsHtml;
        window.NEAUI.openModal("viewEmployeeModal");
      } else if (editId) {
        var editEmp = findEmployee(editId);
        if (!editEmp || (user.role === "DIRECTORATE" && editEmp.directorateId !== user.directorateId)) return;
        populateDirectorateDropdowns();
        document.getElementById("editEmpId").value = editEmp.id;
        document.getElementById("editEmpEid").value = editEmp.employee_id;
        document.getElementById("editEmpPan").value = editEmp.pan_number;
        document.getElementById("editEmpFullName").value = editEmp.full_name;
        document.getElementById("editEmpDesignation").value = editEmp.designation;
        document.getElementById("editEmpWorkingOffice").value = editEmp.working_office || "";
        if (document.getElementById("editEmpPhone")) {
          document.getElementById("editEmpPhone").value = editEmp.phone || "";
        }
        if (editOrg.dir) {
          var matchedDir = directorates.find(function (d) { return String(d.id) === String(editEmp.directorateId); });
          editOrg.dir.setValue(editEmp.directorateId || "", matchedDir ? matchedDir.name : (editEmp.directorate_name || ""));
        }
        editOrg.syncDir(false);
        if (editOrg.dept) {
          editOrg.dept.setValue(editEmp.assigned_department || "", editEmp.assigned_department_name || editEmp.department || "");
        }
        if (editOrg.branch) {
          editOrg.branch.setItems(editEmp.assigned_department ? orgBranches.filter(function (b) { return String(b.department) === String(editEmp.assigned_department); }) : []);
          editOrg.branch.setValue(editEmp.assigned_branch || "", editEmp.assigned_branch_name || "");
        }
        if (editOrg.sub) {
          editOrg.sub.setItems(editEmp.assigned_branch ? orgSubs.filter(function (s) { return String(s.branch) === String(editEmp.assigned_branch); }) : []);
          editOrg.sub.setValue(editEmp.assigned_sub_branch || "", editEmp.assigned_sub_branch_name || "");
        }
        editMsg.hidden = true;
        if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(editForm);
        window.NEAUI.openModal("editEmployeeModal");
      } else if (delId) {
        var delEmp = findEmployee(delId);
        if (!delEmp || (user.role === "DIRECTORATE" && delEmp.directorateId !== user.directorateId)) return;
        var linkedCount = foreignVisits.filter(function (v) { return v.employeeId === delEmp.id; }).length;
        var extraWarn = linkedCount > 0
          ? " This employee has " + linkedCount + " linked foreign visit record(s); employees with visit history cannot be deleted."
          : "";
        window.NEAUI.confirmDialog(
          "Delete Employee",
          "Delete employee " + delEmp.employee_id + " (" + delEmp.full_name + ")?" + extraWarn,
          async function () {
            try {
              await Api.delete("/employees/" + delEmp.id + "/");
              employees = employees.filter(function (item) { return item.id !== delEmp.id; });
              window.NEAUI.showToast("Employee deleted.", "success");
              refreshFiltersAndTable();
            } catch (error) {
              window.NEAUI.showToast(error.message || "Unable to delete employee.", "error");
            }
          }
        );
      }
    });

    if (searchEl) searchEl.addEventListener("input", window.NEAUI.debounce(refreshFiltersAndTable, 180));
    if (desigFilter) desigFilter.addEventListener("change", refreshFiltersAndTable);
    if (officeFilter) officeFilter.addEventListener("change", refreshFiltersAndTable);
    var clearEmpFiltersBtn = document.getElementById("btnEmpClearFilters");
    if (clearEmpFiltersBtn) {
      clearEmpFiltersBtn.addEventListener("click", function () {
        if (searchEl) searchEl.value = "";
        if (desigFilter) desigFilter.value = "ALL";
        if (officeFilter) officeFilter.value = "ALL";
        refreshFiltersAndTable();
      });
    }

    try {
      await loadData();
    } catch (error) {
      showLoadError(error);
      if (tableBody) {
        tableBody.innerHTML =
          '<tr><td colspan="12"><div class="empty-state"><strong>Unable to load employees</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateDirectorateDropdowns();
    addOrg.syncDir(false);
    refreshFiltersAndTable();
  });
})(window);
