  (async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;
    var Api = window.NEAApi;
    var Store = window.NEAStore;
    var UI = window.NEAUI;

    var directorates = [], depts = [], branches = [], subs = [];
    var allRows = [];
    var activeLevel = "ALL";

    document.getElementById("myOrgHeading").textContent =
      user.directorateName || "Organization Structure";

    function rowKey(kind, id) {
      return kind + ":" + id;
    }

    function findRow(kind, id) {
      for (var i = 0; i < allRows.length; i++) {
        if (allRows[i].kind === kind && String(allRows[i].id) === String(id)) {
          return allRows[i];
        }
      }
      return null;
    }

    function render() {
      var q = (document.getElementById("myOrgSearch").value || "").trim().toLowerCase();
      var rows = allRows.filter(function (r) {
        if (activeLevel !== "ALL" && r.kind !== activeLevel) return false;
        return (
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.parent.toLowerCase().includes(q) ||
          r.email.toLowerCase().includes(q) ||
          r.code.toLowerCase().includes(q)
        );
      });

      document.getElementById("myOrgTableBody").innerHTML = rows
        .map(function (r) {
          var status = r.isActive
            ? ""
            : " <span class='badge badge-muted'>Inactive</span>";
          return (
            "<tr>" +
            "<td><span class='badge'>" + Store.escapeHtml(r.level) + "</span></td>" +
            "<td><strong>" + Store.escapeHtml(r.name) + "</strong>" + status + "</td>" +
            "<td>" + Store.escapeHtml(r.parent || "—") + "</td>" +
            "<td>" + Store.escapeHtml(r.email || "—") + "</td>" +
            "<td>" + Store.escapeHtml(r.code || "—") + "</td>" +
            "<td>" + Number(r.emp || 0) + "</td>" +
            "<td><div class='actions-cell'>" +
            "<button type='button' class='btn btn-light btn-sm' data-edit-org-unit='" + rowKey(r.kind, r.id) + "'>Edit</button>" +
            "<button type='button' class='btn btn-danger btn-sm' data-delete-org-unit='" + rowKey(r.kind, r.id) + "'>Delete</button>" +
            "</div></td>" +
            "</tr>"
          );
        })
        .join("") || "<tr><td colspan='7'>No organizational units found.</td></tr>";
    }

    function rebuildRows() {
      allRows = []
        .concat(
          depts.map(function (d) {
            return {
              kind: "departments",
              level: "Department",
              id: d.id,
              name: d.name,
              parent: d.directorate_name,
              email: d.email || "",
              code: d.code || "",
              unitType: d.unit_type || "DEPARTMENT",
              emp: d.employee_count,
              isActive: d.is_active !== false
            };
          })
        )
        .concat(
          branches.map(function (b) {
            return {
              kind: "branches",
              level: "Branch / Office",
              id: b.id,
              name: b.name,
              parent: b.department_name,
              email: b.email || "",
              code: b.code || "",
              emp: b.employee_count,
              isActive: b.is_active !== false
            };
          })
        )
        .concat(
          subs.map(function (s) {
            return {
              kind: "sub-branches",
              level: "Sub Branch",
              id: s.id,
              name: s.name,
              parent: s.branch_name,
              email: s.email || "",
              code: s.code || "",
              emp: s.employee_count,
              isActive: s.is_active !== false
            };
          })
        );

      document.getElementById("myOrgDeptCount").textContent = depts.length;
      document.getElementById("myOrgBranchCount").textContent = branches.length;
      document.getElementById("myOrgSubCount").textContent = subs.length;
      render();
    }

    async function loadAll() {
      var requests = [
        Api.get("/employees/org/departments/"),
        Api.get("/employees/org/branches/"),
        Api.get("/employees/org/sub-branches/")
      ];
      if (user.role === "ADMIN") {
        requests.push(Api.get("/employees/org/directorates/"));
      }
      var res = await Promise.all(requests);
      depts = res[0] || [];
      branches = res[1] || [];
      subs = res[2] || [];
      if (user.role === "ADMIN") {
        directorates = res[3] || [];
      }
      rebuildRows();
    }

    function populateParentOptions(kind) {
      var parentGroup = document.getElementById("editOrgParentGroup");
      var parentLabel = document.getElementById("editOrgParentLabel");
      var parentSelect = document.getElementById("editOrgParent");
      var options = [];

      if (kind === "departments") {
        if (user.role !== "ADMIN" && user.directorateId) {
          parentGroup.hidden = true;
          parentSelect.innerHTML = "";
          return true;
        }
        parentLabel.innerHTML = 'Directorate <span class="required-star">*</span>';
        options = directorates.map(function (d) {
          return { id: d.id, name: d.name };
        });
      } else if (kind === "branches") {
        parentLabel.innerHTML = 'Department / Province <span class="required-star">*</span>';
        options = depts.map(function (d) {
          return { id: d.id, name: d.name };
        });
      } else if (kind === "sub-branches") {
        parentLabel.innerHTML = 'Branch / Office <span class="required-star">*</span>';
        options = branches.map(function (b) {
          return { id: b.id, name: b.name + " (" + b.department_name + ")" };
        });
      }

      if (!options.length) {
        UI.showToast(
          kind === "branches"
            ? "Please add a Department first before adding a Branch."
            : kind === "sub-branches"
            ? "Please add a Branch / Office first before adding a Sub Branch."
            : "No parent directorate available.",
          "error"
        );
        return false;
      }

      parentSelect.innerHTML = options
        .map(function (opt) {
          return '<option value="' + Store.escapeHtml(opt.id) + '">' + Store.escapeHtml(opt.name) + "</option>";
        })
        .join("");
      parentGroup.hidden = false;
      return true;
    }

    function openAddModal(kind) {
      if (!populateParentOptions(kind)) return;
      var levelLabels = {
        departments: "Department",
        branches: "Branch / Office",
        "sub-branches": "Sub Branch"
      };
      document.getElementById("editOrgMode").value = "add";
      document.getElementById("editOrgKind").value = kind;
      document.getElementById("editOrgId").value = "";
      document.getElementById("editOrgUnitTitle").textContent = "Add " + (levelLabels[kind] || "Unit");
      document.getElementById("editOrgUnitTypeGroup").hidden = kind !== "departments";
      document.getElementById("editOrgUnitType").value = "DEPARTMENT";
      document.getElementById("editOrgName").value = "";
      document.getElementById("editOrgEmail").value = "";
      document.getElementById("editOrgCode").value = "";
      document.getElementById("editOrgActive").value = "true";
      document.getElementById("editOrgSaveBtn").textContent = "Create";
      var msg = document.getElementById("editOrgUnitMsg");
      msg.hidden = true;
      msg.textContent = "";
      UI.openModal("editOrgUnitModal");
    }

    function openEditModal(row) {
      document.getElementById("editOrgMode").value = "edit";
      document.getElementById("editOrgKind").value = row.kind;
      document.getElementById("editOrgId").value = row.id;
      document.getElementById("editOrgParentGroup").hidden = true;
      document.getElementById("editOrgUnitTypeGroup").hidden = row.kind !== "departments";
      document.getElementById("editOrgUnitType").value = row.unitType || "DEPARTMENT";
      document.getElementById("editOrgUnitTitle").textContent = "Edit " + row.level;
      document.getElementById("editOrgName").value = row.name || "";
      document.getElementById("editOrgEmail").value = row.email || "";
      document.getElementById("editOrgCode").value = row.code || "";
      document.getElementById("editOrgActive").value = row.isActive ? "true" : "false";
      document.getElementById("editOrgSaveBtn").textContent = "Save Changes";
      var msg = document.getElementById("editOrgUnitMsg");
      msg.hidden = true;
      msg.textContent = "";
      UI.openModal("editOrgUnitModal");
    }

    document.getElementById("myOrgSearch").addEventListener("input", window.NEAUI.debounce(render, 180));

    document.getElementById("btnMyOrgClearSearch").addEventListener("click", function () {
      document.getElementById("myOrgSearch").value = "";
      render();
    });

    document.getElementById("myOrgLevelTabs").addEventListener("click", function (e) {
      var btn = e.target.closest ? e.target.closest("[data-org-level]") : null;
      if (!btn) return;
      activeLevel = btn.getAttribute("data-org-level") || "ALL";
      var allBtns = document.querySelectorAll("#myOrgLevelTabs [data-org-level]");
      for (var i = 0; i < allBtns.length; i++) {
        allBtns[i].classList.toggle("active", allBtns[i] === btn);
      }
      render();
    });

    document.getElementById("btnMyOrgAddDept").addEventListener("click", function () {
      openAddModal("departments");
    });
    document.getElementById("btnMyOrgAddBranch").addEventListener("click", function () {
      openAddModal("branches");
    });
    document.getElementById("btnMyOrgAddSub").addEventListener("click", function () {
      openAddModal("sub-branches");
    });

    document.getElementById("myOrgTableBody").addEventListener("click", function (e) {
      var editBtn = e.target.closest ? e.target.closest("[data-edit-org-unit]") : null;
      var delBtn = e.target.closest ? e.target.closest("[data-delete-org-unit]") : null;
      if (editBtn) {
        var key = editBtn.getAttribute("data-edit-org-unit") || "";
        var parts = key.split(":");
        var row = findRow(parts[0], parts[1]);
        if (row) openEditModal(row);
      } else if (delBtn) {
        var dkey = delBtn.getAttribute("data-delete-org-unit") || "";
        var dparts = dkey.split(":");
        var drow = findRow(dparts[0], dparts[1]);
        if (!drow) return;
        UI.confirmDialog(
          "Delete " + drow.level,
          "Delete " + drow.level.toLowerCase() + ' "' + drow.name + '"? ' +
            "This cannot be undone and may be blocked if employees, children, or visits depend on it.",
          async function () {
            try {
              await Api.delete("/employees/org/" + drow.kind + "/" + drow.id + "/");
              UI.showToast(drow.level + " deleted.", "success");
              await loadAll();
            } catch (error) {
              UI.showToast(error.message || "Unable to delete organizational unit.", "error");
            }
          }
        );
      }
    });

    document.getElementById("editOrgUnitForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var mode = document.getElementById("editOrgMode").value || "edit";
      var kind = document.getElementById("editOrgKind").value;
      var id = document.getElementById("editOrgId").value;
      var name = document.getElementById("editOrgName").value.trim();
      var email = document.getElementById("editOrgEmail").value.trim();
      var code = document.getElementById("editOrgCode").value.trim();
      var isActive = document.getElementById("editOrgActive").value === "true";
      var unitType = document.getElementById("editOrgUnitType").value || "DEPARTMENT";
      var parentId = document.getElementById("editOrgParent").value;
      var msg = document.getElementById("editOrgUnitMsg");

      if (!name) {
        msg.textContent = "Unit name is required.";
        msg.className = "form-message error";
        msg.hidden = false;
        return;
      }
      if (email && !/^[A-Za-z0-9._%+-]+@nea\.org\.np$/i.test(email)) {
        msg.textContent = "Official email must end with @nea.org.np (e.g. office@nea.org.np).";
        msg.className = "form-message error";
        msg.hidden = false;
        return;
      }

      var payload = {
        name: name,
        email: email,
        code: code,
        is_active: isActive
      };
      if (kind === "departments") {
        payload.unit_type = unitType;
      }

      var btn = document.getElementById("editOrgSaveBtn");
      btn.disabled = true;
      try {
        if (mode === "add") {
          if (kind === "departments" && user.role === "ADMIN") {
            payload.directorate = Number(parentId);
          } else if (kind === "branches") {
            payload.department = Number(parentId);
          } else if (kind === "sub-branches") {
            payload.branch = Number(parentId);
          }
          await Api.post("/employees/org/" + kind + "/", payload);
          UI.closeModal("editOrgUnitModal");
          UI.showToast("Organizational unit created.", "success");
        } else {
          await Api.patch("/employees/org/" + kind + "/" + id + "/", payload);
          UI.closeModal("editOrgUnitModal");
          UI.showToast("Organizational unit updated.", "success");
        }
        await loadAll();
      } catch (error) {
        msg.textContent = error.message || "Unable to save changes.";
        msg.className = "form-message error";
        msg.hidden = false;
      } finally {
        btn.disabled = false;
      }
    });

    try {
      await loadAll();
    } catch (error) {
      document.getElementById("myOrgTableBody").innerHTML =
        "<tr><td colspan='7'>Unable to load organization structure. Please refresh the page.</td></tr>";
      if (UI && UI.showToast) {
        UI.showToast(error.message || "Unable to load organization structure.", "error");
      }
    }
  })();
