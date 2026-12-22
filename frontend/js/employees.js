// Employee Management module (employees.html) with Admin & Directorate role scoping.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;

  function showFormMsg(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
  }

  function showLoadError(error) {
    console.error("Unable to load employee data:", error);
    if (window.NEAUI && window.NEAUI.showToast) {
      window.NEAUI.showToast(
        error.message || "Unable to load employee data. Please try again.",
        "error"
      );
    }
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
        Api.get("/foreign-visits/options/")
      ];

      if (user.role === "ADMIN") {
        requests.push(Api.get("/dashboard/directorates/"));
      }

      var results = await Promise.all(requests);
      employees = results[0].map(Api.mapEmployee);
      foreignVisits = results[1].map(Api.mapVisit);
      var options = results[2] || {};

      if (user.role === "ADMIN") {
        directorates = results[3].map(Api.mapDirectorate);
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
      [addDirSelect, editDirSelect].forEach(function (sel) {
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
            if (previous) {
              sel.value = previous;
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
          String(emp.pan_number || "").toLowerCase().indexOf(q) !== -1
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
          var visitCount = foreignVisits.filter(function (v) { return v.employeeId === emp.id; }).length;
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

        var requiredCheck = window.NEAUI.validateFields(
          [
            { field: "empEid", valid: !!eid, message: "Employee ID (EID) is required." },
            { field: "empPan", valid: !!pan, message: "PAN Number is required." },
            { field: "empFullName", valid: !!fullName, message: "Full Name is required." },
            { field: "empDesignation", valid: !!designation, message: "Designation is required." },
            { field: "empWorkingOffice", valid: !!workingOffice, message: "Working Office is required." },
            { field: "empDirectorate", valid: !!directorateId, message: "Assigned Directorate is required." }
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
            directorate: directorateId
          });

          employees.push(Api.mapEmployee(created));
          employees.sort(function (a, b) {
            return String(a.employee_id).localeCompare(String(b.employee_id));
          });

          addForm.reset();
          if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);
          populateDirectorateDropdowns();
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
              directorate: "empDirectorate"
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

        var editRequiredCheck = window.NEAUI.validateFields(
          [
            { field: "editEmpEid", valid: !!eid, message: "Employee ID (EID) is required." },
            { field: "editEmpPan", valid: !!pan, message: "PAN Number is required." },
            { field: "editEmpFullName", valid: !!fullName, message: "Full Name is required." },
            { field: "editEmpDesignation", valid: !!designation, message: "Designation is required." },
            { field: "editEmpWorkingOffice", valid: !!workingOffice, message: "Working Office is required." },
            { field: "editEmpDirectorate", valid: !!directorateId, message: "Assigned Directorate is required." }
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
            directorate: directorateId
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
              directorate: "editEmpDirectorate"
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
        document.getElementById("editEmpWorkingOffice").value = editEmp.working_office;
        document.getElementById("editEmpDirectorate").value = String(editEmp.directorateId);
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

    if (searchEl) searchEl.addEventListener("input", refreshFiltersAndTable);
    if (desigFilter) desigFilter.addEventListener("change", refreshFiltersAndTable);
    if (officeFilter) officeFilter.addEventListener("change", refreshFiltersAndTable);

    try {
      await loadData();
    } catch (error) {
      showLoadError(error);
      if (tableBody) {
        tableBody.innerHTML =
          '<tr><td colspan="7"><div class="empty-state"><strong>Unable to load employees</strong>Please refresh the page or try again.</div></td></tr>';
      }
      return;
    }

    populateDirectorateDropdowns();
    refreshFiltersAndTable();
  });
})(window);
