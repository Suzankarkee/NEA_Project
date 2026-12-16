// Employee Management module (employees.html) with Admin & Directorate role scoping.

(function (window) {
  "use strict";

  var Store = window.NEAStore;

  function showFormMsg(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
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

  window.addEventListener("DOMContentLoaded", function () {
    var user = window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var pill = document.getElementById("empRolePill");
    if (pill) {
      pill.textContent = user.role === "ADMIN" ? "All Directorates • Admin" : user.directorateName;
    }

    var searchEl = document.getElementById("empSearch");
    var desigFilter = document.getElementById("empDesigFilter");
    var officeFilter = document.getElementById("empOfficeFilter");
    var tableBody = document.getElementById("employeesTableBody");

    // Configure Directorate selector on Add/Edit forms
    var addDirSelect = document.getElementById("empDirectorate");
    var editDirSelect = document.getElementById("editEmpDirectorate");

    function populateDirectorateDropdowns() {
      var db = Store.loadData();
      [addDirSelect, editDirSelect].forEach(function (sel) {
        if (!sel) return;
        sel.innerHTML = "";
        if (user.role === "DIRECTORATE") {
          var own = Store.findDirectorateById(user.directorateId, db);
          var opt = document.createElement("option");
          opt.value = user.directorateId;
          opt.textContent = own ? own.name : user.directorateName;
          sel.appendChild(opt);
          sel.disabled = true;
        } else {
          db.directorates.forEach(function (d) {
            var opt = document.createElement("option");
            opt.value = d.id;
            opt.textContent = d.name;
            sel.appendChild(opt);
          });
          sel.disabled = false;
        }
      });
    }

    function refreshFiltersAndTable() {
      var db = Store.loadData();
      var scoped = Store.getScopedEmployees(user, db);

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
          emp.employee_id.toLowerCase().indexOf(q) !== -1 ||
          emp.full_name.toLowerCase().indexOf(q) !== -1 ||
          emp.pan_number.toLowerCase().indexOf(q) !== -1
        );
      });

      var countEl = document.getElementById("empCountBadge");
      if (countEl) countEl.textContent = filtered.length + " employee(s)";

      if (filtered.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="7"><div class="empty-state"><strong>No employees found</strong>Add an employee record or adjust your search/filter criteria.</div></td></tr>';
        return;
      }

      tableBody.innerHTML = filtered
        .map(function (emp) {
          var dir = Store.findDirectorateById(emp.directorateId, db);
          var visitCount = db.foreignVisits.filter(function (v) { return v.employeeId === emp.id; }).length;
          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(emp.employee_id) + "</strong></td>" +
            "<td>" + Store.escapeHtml(emp.pan_number) + "</td>" +
            "<td>" + Store.escapeHtml(emp.full_name) + "</td>" +
            "<td>" + Store.escapeHtml(emp.designation) + "</td>" +
            "<td>" + Store.escapeHtml(emp.working_office) + "<br /><span style='color:#64748b;font-size:11px;'>" +
            Store.escapeHtml(dir ? dir.name : "-") + "</span></td>" +
            "<td>" + visitCount + "</td>" +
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

    function checkEidExists(eid, excludeId, db) {
      var norm = eid.trim().toLowerCase();
      for (var i = 0; i < db.employees.length; i++) {
        if (db.employees[i].id !== excludeId && db.employees[i].employee_id.toLowerCase() === norm) {
          return true;
        }
      }
      return false;
    }

    // Add Employee
    var addForm = document.getElementById("addEmployeeForm");
    var addMsg = document.getElementById("addEmpMsg");
    if (addForm) {
      addForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var eid = document.getElementById("empEid").value.trim().toUpperCase();
        var pan = document.getElementById("empPan").value.trim();
        var fullName = document.getElementById("empFullName").value.trim();
        var designation = document.getElementById("empDesignation").value.trim();
        var workingOffice = document.getElementById("empWorkingOffice").value.trim();
        var directorateId = user.role === "DIRECTORATE" ? user.directorateId : Number(addDirSelect.value);

        if (!eid || !pan || !fullName || !designation || !workingOffice || !directorateId) {
          showFormMsg(addMsg, "error", "Please fill in all required employee fields.");
          return;
        }

        var db = Store.loadData();
        if (checkEidExists(eid, null, db)) {
          showFormMsg(addMsg, "error", "Employee ID '" + eid + "' already exists.");
          return;
        }

        var newEmp = {
          id: Store.nextId(db.employees),
          employee_id: eid,
          pan_number: pan,
          full_name: fullName,
          designation: designation,
          working_office: workingOffice,
          directorateId: directorateId
        };

        db.employees.push(newEmp);
        Store.saveData(db);
        Store.addActivityLog(user, "CREATE_EMPLOYEE", "Added employee " + eid + " (" + fullName + ").");
        addForm.reset();
        populateDirectorateDropdowns();
        addMsg.hidden = true;
        window.NEAUI.showToast("Employee " + eid + " added.", "success");
        refreshFiltersAndTable();
      });
    }

    // Edit Employee
    var editForm = document.getElementById("editEmployeeForm");
    var editMsg = document.getElementById("editEmpMsg");
    if (editForm) {
      editForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("editEmpId").value);
        var eid = document.getElementById("editEmpEid").value.trim().toUpperCase();
        var pan = document.getElementById("editEmpPan").value.trim();
        var fullName = document.getElementById("editEmpFullName").value.trim();
        var designation = document.getElementById("editEmpDesignation").value.trim();
        var workingOffice = document.getElementById("editEmpWorkingOffice").value.trim();
        var directorateId = user.role === "DIRECTORATE" ? user.directorateId : Number(editDirSelect.value);

        if (!eid || !pan || !fullName || !designation || !workingOffice) {
          showFormMsg(editMsg, "error", "All employee fields are required.");
          return;
        }

        var db = Store.loadData();
        var target = Store.findEmployeeById(id, db);
        if (!target || (user.role === "DIRECTORATE" && target.directorateId !== user.directorateId)) {
          showFormMsg(editMsg, "error", "Permission denied for this employee record.");
          return;
        }

        if (checkEidExists(eid, id, db)) {
          showFormMsg(editMsg, "error", "Employee ID '" + eid + "' is already used by another employee.");
          return;
        }

        target.employee_id = eid;
        target.pan_number = pan;
        target.full_name = fullName;
        target.designation = designation;
        target.working_office = workingOffice;
        target.directorateId = directorateId;

        Store.saveData(db);
        Store.addActivityLog(user, "UPDATE_EMPLOYEE", "Updated employee " + eid + " (" + fullName + ").");
        window.NEAUI.closeModal("editEmployeeModal");
        window.NEAUI.showToast("Employee updated.", "success");
        refreshFiltersAndTable();
      });
    }

    // Table actions
    tableBody.addEventListener("click", function (e) {
      var viewId = e.target.getAttribute("data-view-emp");
      var editId = e.target.getAttribute("data-edit-emp");
      var delId = e.target.getAttribute("data-del-emp");
      var db = Store.loadData();

      if (viewId) {
        var emp = Store.findEmployeeById(viewId, db);
        if (!emp || (user.role === "DIRECTORATE" && emp.directorateId !== user.directorateId)) return;
        var dir = Store.findDirectorateById(emp.directorateId, db);
        var empVisits = db.foreignVisits.filter(function (v) { return v.employeeId === emp.id; });

        var detailsHtml =
          '<dl class="detail-list">' +
          "<dt>Employee ID (EID)</dt><dd><strong>" + Store.escapeHtml(emp.employee_id) + "</strong></dd>" +
          "<dt>PAN Number</dt><dd>" + Store.escapeHtml(emp.pan_number) + "</dd>" +
          "<dt>Full Name</dt><dd>" + Store.escapeHtml(emp.full_name) + "</dd>" +
          "<dt>Designation</dt><dd>" + Store.escapeHtml(emp.designation) + "</dd>" +
          "<dt>Working Office</dt><dd>" + Store.escapeHtml(emp.working_office) + "</dd>" +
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
        var editEmp = Store.findEmployeeById(editId, db);
        if (!editEmp || (user.role === "DIRECTORATE" && editEmp.directorateId !== user.directorateId)) return;
        populateDirectorateDropdowns();
        document.getElementById("editEmpId").value = editEmp.id;
        document.getElementById("editEmpEid").value = editEmp.employee_id;
        document.getElementById("editEmpPan").value = editEmp.pan_number;
        document.getElementById("editEmpFullName").value = editEmp.full_name;
        document.getElementById("editEmpDesignation").value = editEmp.designation;
        document.getElementById("editEmpWorkingOffice").value = editEmp.working_office;
        document.getElementById("editEmpDirectorate").value = editEmp.directorateId;
        editMsg.hidden = true;
        window.NEAUI.openModal("editEmployeeModal");
      } else if (delId) {
        var delEmp = Store.findEmployeeById(delId, db);
        if (!delEmp || (user.role === "DIRECTORATE" && delEmp.directorateId !== user.directorateId)) return;
        var linkedCount = db.foreignVisits.filter(function (v) { return v.employeeId === delEmp.id; }).length;
        var extraWarn = linkedCount > 0 ? " This will also remove " + linkedCount + " linked foreign visit record(s)." : "";
        window.NEAUI.confirmDialog(
          "Delete Employee",
          "Delete employee " + delEmp.employee_id + " (" + delEmp.full_name + ")?" + extraWarn,
          function () {
            var latest = Store.loadData();
            latest.employees = latest.employees.filter(function (item) { return item.id !== delEmp.id; });
            latest.foreignVisits = latest.foreignVisits.filter(function (v) { return v.employeeId !== delEmp.id; });
            Store.saveData(latest);
            Store.addActivityLog(user, "DELETE_EMPLOYEE", "Deleted employee " + delEmp.employee_id + " (" + delEmp.full_name + ").");
            window.NEAUI.showToast("Employee deleted.", "success");
            refreshFiltersAndTable();
          }
        );
      }
    });

    if (searchEl) searchEl.addEventListener("input", refreshFiltersAndTable);
    if (desigFilter) desigFilter.addEventListener("change", refreshFiltersAndTable);
    if (officeFilter) officeFilter.addEventListener("change", refreshFiltersAndTable);

    populateDirectorateDropdowns();
    refreshFiltersAndTable();
  });
})(window);
