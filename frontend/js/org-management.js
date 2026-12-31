  (async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;
    var Store = window.NEAStore;
    var Api = window.NEAApi;
    var OrgCombo = window.NEAOrgCombo;

    var dirs = [], depts = [], branches = [], subs = [];
    var parentCombo = null;
    var filterCombos = null;

    function switchTab(tab) {
      document.querySelectorAll("#orgTabNav .tab-btn").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-org-tab") === tab);
      });
      document.querySelectorAll(".org-tab-panel").forEach(function (p) {
        p.hidden = p.id !== "tab-" + tab;
      });
    }
    document.querySelectorAll("#orgTabNav .tab-btn").forEach(function (b) {
      b.addEventListener("click", function () { switchTab(b.getAttribute("data-org-tab")); });
    });

    function orgEndpoint(level) {
      return "/employees/org/" + (level === "directorate" ? "directorates" : level === "department" ? "departments" : level === "branch" ? "branches" : "sub-branches") + "/";
    }

    function unitActionButtons(level, item) {
      if (level !== "directorate") {
        return "<div class='actions-cell'>" +
          "<button type='button' class='btn btn-light btn-sm' data-edit-org='" + level + "' data-id='" + item.id + "'>Edit</button>" +
          "<button type='button' class='btn btn-danger btn-sm' data-delete-org='" + level + "' data-id='" + item.id + "'>Delete</button>" +
          "</div>";
      }
      var active = item.is_active !== false;
      var toggleLabel = active ? "Deactivate" : "Activate";
      var toggleCls = active ? "btn-warning" : "btn-success";
      return "<div class='actions-cell'>" +
        "<button type='button' class='btn btn-light btn-sm' data-edit-org='directorate' data-id='" + item.id + "'>Edit</button>" +
        "<button type='button' class='btn btn-sm' style='background:#2563eb;color:#fff;' data-reset-dir-pwd='" + item.id + "'>Reset Password</button>" +
        "<button type='button' class='btn btn-sm " + toggleCls + "' data-toggle-org='directorate' data-id='" + item.id + "'>" + toggleLabel + "</button>" +
        "<button type='button' class='btn btn-danger btn-sm' data-delete-org='directorate' data-id='" + item.id + "'>Delete</button>" +
        "</div>";
    }

    function renderDirs() {
      var q = (document.getElementById("searchDir").value || "").toLowerCase();
      var selId = document.getElementById("searchDirId").value;
      var rows = dirs.filter(function (d) {
        if (selId) return String(d.id) === String(selId);
        return !q || d.name.toLowerCase().includes(q) || (d.code || "").toLowerCase().includes(q) || (d.email || "").toLowerCase().includes(q);
      });
      document.getElementById("tbodyDir").innerHTML = rows.map(function (d) {
        var emailOrUser = d.username_ref || d.email || "—";
        return "<tr><td><strong>" + Store.escapeHtml(d.name) + "</strong></td><td>" + Store.escapeHtml(d.code) + "</td><td>" + Store.escapeHtml(emailOrUser) + "</td><td>" + d.department_count + "</td><td>" + d.employee_count + "</td><td><span class='badge " + (d.is_active ? "badge-success" : "badge-muted") + "'>" + (d.is_active ? "Active" : "Inactive") + "</span></td><td>" + unitActionButtons("directorate", d) + "</td></tr>";
      }).join("") || "<tr><td colspan='7'>No directorates found.</td></tr>";
    }

    function renderDepts() {
      var dirId = document.getElementById("filterDeptDirId").value;
      var q = (document.getElementById("searchDept").value || "").toLowerCase();
      var selId = document.getElementById("searchDeptId").value;
      var rows = depts.filter(function (d) {
        if (dirId && String(d.directorate) !== String(dirId)) return false;
        if (selId) return String(d.id) === String(selId);
        return !q || d.name.toLowerCase().includes(q) || (d.code || "").toLowerCase().includes(q) || (d.email || "").toLowerCase().includes(q);
      });
      document.getElementById("tbodyDept").innerHTML = rows.map(function (d) {
        var statusBadge = d.is_active === false ? " <span class='badge badge-muted'>Inactive</span>" : "";
        return "<tr><td><strong>" + Store.escapeHtml(d.name) + "</strong>" + statusBadge + "</td><td>" + Store.escapeHtml(d.directorate_name) + "</td><td>" + Store.escapeHtml(d.unit_type) + "</td><td>" + Store.escapeHtml(d.email || "—") + "</td><td>" + d.branch_count + "</td><td>" + d.employee_count + "</td><td>" + unitActionButtons("department", d) + "</td></tr>";
      }).join("") || "<tr><td colspan='7'>No departments found.</td></tr>";
    }

    function renderBranches() {
      var dirId = document.getElementById("filterBrDirId").value;
      var deptId = document.getElementById("filterBrDeptId").value;
      var q = (document.getElementById("searchBranch").value || "").toLowerCase();
      var selId = document.getElementById("searchBranchId").value;
      var rows = branches.filter(function (b) {
        if (dirId && String(b.directorate) !== String(dirId)) return false;
        if (deptId && String(b.department) !== String(deptId)) return false;
        if (selId) return String(b.id) === String(selId);
        return !q || b.name.toLowerCase().includes(q) || (b.email || "").toLowerCase().includes(q);
      });
      document.getElementById("tbodyBranch").innerHTML = rows.map(function (b) {
        var statusBadge = b.is_active === false ? " <span class='badge badge-muted'>Inactive</span>" : "";
        return "<tr><td><strong>" + Store.escapeHtml(b.name) + "</strong>" + statusBadge + "</td><td>" + Store.escapeHtml(b.department_name) + "</td><td>" + Store.escapeHtml(b.directorate_name) + "</td><td>" + Store.escapeHtml(b.email || "—") + "</td><td>" + b.sub_branch_count + "</td><td>" + b.employee_count + "</td><td>" + unitActionButtons("branch", b) + "</td></tr>";
      }).join("") || "<tr><td colspan='7'>No branches found.</td></tr>";
    }

    function renderSubs() {
      var dirId = document.getElementById("filterSbDirId").value;
      var deptId = document.getElementById("filterSbDeptId").value;
      var brId = document.getElementById("filterSbBrId").value;
      var q = (document.getElementById("searchSub").value || "").toLowerCase();
      var selId = document.getElementById("searchSubId").value;
      var rows = subs.filter(function (s) {
        if (dirId && String(s.directorate) !== String(dirId)) return false;
        if (deptId && String(s.department) !== String(deptId)) return false;
        if (brId && String(s.branch) !== String(brId)) return false;
        if (selId) return String(s.id) === String(selId);
        return !q || s.name.toLowerCase().includes(q) || (s.email || "").toLowerCase().includes(q);
      });
      document.getElementById("tbodySub").innerHTML = rows.map(function (s) {
        var statusBadge = s.is_active === false ? " <span class='badge badge-muted'>Inactive</span>" : "";
        return "<tr><td><strong>" + Store.escapeHtml(s.name) + "</strong>" + statusBadge + "</td><td>" + Store.escapeHtml(s.branch_name) + "</td><td>" + Store.escapeHtml(s.department_name) + "</td><td>" + Store.escapeHtml(s.directorate_name) + "</td><td>" + Store.escapeHtml(s.email || "—") + "</td><td>" + s.employee_count + "</td><td>" + unitActionButtons("sub-branch", s) + "</td></tr>";
      }).join("") || "<tr><td colspan='7'>No sub branches found.</td></tr>";
    }

    async function loadAll() {
      var res = await Promise.all([
        Api.get("/employees/org/directorates/"),
        Api.get("/employees/org/departments/"),
        Api.get("/employees/org/branches/"),
        Api.get("/employees/org/sub-branches/")
      ]);
      dirs = res[0]; depts = res[1]; branches = res[2]; subs = res[3];
      document.getElementById("orgCountDir").textContent = dirs.length;
      document.getElementById("orgCountDept").textContent = depts.length;
      document.getElementById("orgCountBranch").textContent = branches.length;
      document.getElementById("orgCountSub").textContent = subs.length;
      renderDirs(); renderDepts(); renderBranches(); renderSubs();

      if (!filterCombos) {
        var deptDirCombo = OrgCombo.attachCombo({
          inputId: "filterDeptDirInput", hiddenId: "filterDeptDirId", listId: "filterDeptDirList",
          allLabel: "All Directorates", onChange: renderDepts
        });
        var brDeptCombo = OrgCombo.attachCombo({
          inputId: "filterBrDeptInput", hiddenId: "filterBrDeptId", listId: "filterBrDeptList",
          allLabel: "All Departments", onChange: renderBranches
        });
        var brDirCombo = OrgCombo.attachCombo({
          inputId: "filterBrDirInput", hiddenId: "filterBrDirId", listId: "filterBrDirList",
          allLabel: "All Directorates",
          onChange: function (dirId) {
            brDeptCombo.setValue("", "");
            brDeptCombo.setItems(dirId ? depts.filter(function (d) { return String(d.directorate) === String(dirId); }) : depts);
            renderBranches();
          }
        });
        var sbBrCombo = OrgCombo.attachCombo({
          inputId: "filterSbBrInput", hiddenId: "filterSbBrId", listId: "filterSbBrList",
          allLabel: "All Branches", onChange: renderSubs
        });
        var sbDeptCombo = OrgCombo.attachCombo({
          inputId: "filterSbDeptInput", hiddenId: "filterSbDeptId", listId: "filterSbDeptList",
          allLabel: "All Departments",
          onChange: function (deptId) {
            sbBrCombo.setValue("", "");
            sbBrCombo.setItems(deptId ? branches.filter(function (b) { return String(b.department) === String(deptId); }) : branches);
            renderSubs();
          }
        });
        var sbDirCombo = OrgCombo.attachCombo({
          inputId: "filterSbDirInput", hiddenId: "filterSbDirId", listId: "filterSbDirList",
          allLabel: "All Directorates",
          onChange: function (dirId) {
            sbDeptCombo.setValue("", ""); sbBrCombo.setValue("", "");
            sbDeptCombo.setItems(dirId ? depts.filter(function (d) { return String(d.directorate) === String(dirId); }) : depts);
            sbBrCombo.setItems(dirId ? branches.filter(function (b) { return String(b.directorate) === String(dirId); }) : branches);
            renderSubs();
          }
        });
        var searchDirCombo = OrgCombo.attachCombo({
          inputId: "searchDir", hiddenId: "searchDirId", listId: "searchDirList",
          onChange: renderDirs, onInput: renderDirs
        });
        var searchDeptCombo = OrgCombo.attachCombo({
          inputId: "searchDept", hiddenId: "searchDeptId", listId: "searchDeptList",
          onChange: renderDepts, onInput: renderDepts
        });
        var searchBranchCombo = OrgCombo.attachCombo({
          inputId: "searchBranch", hiddenId: "searchBranchId", listId: "searchBranchList",
          onChange: renderBranches, onInput: renderBranches
        });
        var searchSubCombo = OrgCombo.attachCombo({
          inputId: "searchSub", hiddenId: "searchSubId", listId: "searchSubList",
          onChange: renderSubs, onInput: renderSubs
        });
        filterCombos = {
          deptDir: deptDirCombo, brDept: brDeptCombo, brDir: brDirCombo,
          sbBr: sbBrCombo, sbDept: sbDeptCombo, sbDir: sbDirCombo,
          searchDir: searchDirCombo, searchDept: searchDeptCombo,
          searchBranch: searchBranchCombo, searchSub: searchSubCombo
        };
      }

      filterCombos.deptDir.setItems(dirs);
      filterCombos.brDept.setItems(depts);
      filterCombos.brDir.setItems(dirs);
      filterCombos.sbBr.setItems(branches);
      filterCombos.sbDept.setItems(depts);
      filterCombos.sbDir.setItems(dirs);
      filterCombos.searchDir.setItems(dirs);
      filterCombos.searchDept.setItems(depts);
      filterCombos.searchBranch.setItems(branches);
      filterCombos.searchSub.setItems(subs);
    }

    parentCombo = OrgCombo.attachCombo({ inputId: "orgParentInput", hiddenId: "orgParentId", listId: "orgParentList" });

    function openModal(level, item) {
      document.getElementById("orgModalLevel").value = level;
      document.getElementById("orgModalId").value = item ? item.id : "";
      document.getElementById("orgUnitName").value = item ? item.name : "";
      document.getElementById("orgUnitCode").value = item ? (item.code || "") : "";
      document.getElementById("orgUnitEmail").value = item ? (item.username_ref || item.email || "") : "";
      document.getElementById("orgUnitEmailLabel").textContent = level === "directorate" ? "Official Email (Username)" : "Official Email (Optional)";
      document.getElementById("orgUnitActive").value = item && item.is_active === false ? "false" : "true";
      document.getElementById("orgModalMsg").hidden = true;
      document.getElementById("orgUnitTypeGroup").hidden = level !== "department";
      document.getElementById("orgParentGroup").hidden = level === "directorate";

      if (level === "department") {
        document.getElementById("orgParentLabel").textContent = "Parent Directorate *";
        parentCombo.setItems(dirs);
        parentCombo.setValue(item ? item.directorate : "", item ? item.directorate_name : "");
        if (item && item.unit_type) document.getElementById("orgUnitType").value = item.unit_type;
      } else if (level === "branch") {
        document.getElementById("orgParentLabel").textContent = "Parent Department / Province *";
        parentCombo.setItems(depts);
        parentCombo.setValue(item ? item.department : "", item ? item.department_name : "");
      } else if (level === "sub-branch") {
        document.getElementById("orgParentLabel").textContent = "Parent Branch / Office *";
        parentCombo.setItems(branches);
        parentCombo.setValue(item ? item.branch : "", item ? item.branch_name : "");
      }
      document.getElementById("orgModalTitle").textContent = (item ? "Edit " : "Add ") + level.replace("-", " ").toUpperCase();
      document.getElementById("orgUnitSubmitBtn").textContent = item ? "Update" : "Create";
      window.NEAUI.openModal("orgUnitModal");
    }

    document.getElementById("btnAddDept").addEventListener("click", function () { openModal("department", null); });
    document.getElementById("btnAddBranch").addEventListener("click", function () { openModal("branch", null); });
    document.getElementById("btnAddSub").addEventListener("click", function () { openModal("sub-branch", null); });

    document.getElementById("btnQuickAddDept").addEventListener("click", function () { switchTab("departments"); openModal("department", null); });
    document.getElementById("btnQuickAddBranch").addEventListener("click", function () { switchTab("branches"); openModal("branch", null); });
    document.getElementById("btnQuickAddSub").addEventListener("click", function () { switchTab("sub-branches"); openModal("sub-branch", null); });

    function findUnit(lvl, id) {
      var list = lvl === "directorate" ? dirs : lvl === "department" ? depts : lvl === "branch" ? branches : subs;
      return list.find(function (x) { return x.id === id; });
    }

    document.addEventListener("click", function (e) {
      var editBtn = e.target.closest ? e.target.closest("[data-edit-org]") : null;
      if (editBtn) {
        var lvl = editBtn.getAttribute("data-edit-org");
        var id = Number(editBtn.getAttribute("data-id"));
        var item = findUnit(lvl, id);
        if (item) openModal(lvl, item);
        return;
      }

      var resetBtn = e.target.closest ? e.target.closest("[data-reset-dir-pwd]") : null;
      if (resetBtn) {
        var dirId = Number(resetBtn.getAttribute("data-reset-dir-pwd"));
        var dir = findUnit("directorate", dirId);
        if (!dir) return;
        document.getElementById("orgResetPwdForm").reset();
        document.getElementById("orgResetPwdId").value = dir.id;
        document.getElementById("orgResetPwdTarget").textContent = dir.name;
        document.getElementById("orgResetPwdMsg").hidden = true;
        window.NEAUI.openModal("orgResetPwdModal");
        return;
      }

      var toggleBtn = e.target.closest ? e.target.closest("[data-toggle-org]") : null;
      if (toggleBtn) {
        var tLvl = toggleBtn.getAttribute("data-toggle-org");
        var tId = Number(toggleBtn.getAttribute("data-id"));
        var tItem = findUnit(tLvl, tId);
        if (!tItem) return;
        var nextActive = tItem.is_active === false;
        var actionWord = nextActive ? "Activate" : "Deactivate";
        window.NEAUI.confirmDialog(
          actionWord + " " + tItem.name,
          actionWord + ' "' + tItem.name + '"?',
          async function () {
            try {
              await Api.patch(orgEndpoint(tLvl) + tId + "/", { is_active: nextActive });
              window.NEAUI.showToast(tItem.name + " " + (nextActive ? "activated" : "deactivated") + ".", "success");
              try {
      await loadAll();
    } catch (err) {
      if (window.NEAUI && window.NEAUI.showToast) {
        window.NEAUI.showToast(err.message || "Unable to load organization structure.", "error");
      }
    }
            } catch (err) {
              window.NEAUI.showToast(err.message || "Unable to update status.", "error");
            }
          },
          { confirmLabel: actionWord, confirmClass: nextActive ? "btn-success" : "btn-warning" }
        );
        return;
      }

      var delBtn = e.target.closest ? e.target.closest("[data-delete-org]") : null;
      if (delBtn) {
        var dLvl = delBtn.getAttribute("data-delete-org");
        var dId = Number(delBtn.getAttribute("data-id"));
        var dItem = findUnit(dLvl, dId);
        if (!dItem) return;
        window.NEAUI.confirmDialog(
          "Delete " + dItem.name,
          'Permanently delete "' + dItem.name + '"? This cannot be undone and may be blocked if linked records exist.',
          async function () {
            try {
              await Api.delete(orgEndpoint(dLvl) + dId + "/");
              window.NEAUI.showToast("Organizational unit deleted.", "success");
              try {
      await loadAll();
    } catch (err) {
      if (window.NEAUI && window.NEAUI.showToast) {
        window.NEAUI.showToast(err.message || "Unable to load organization structure.", "error");
      }
    }
            } catch (err) {
              window.NEAUI.showToast(err.message || "Unable to delete organizational unit.", "error");
            }
          }
        );
      }
    });

    document.getElementById("orgUnitForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var level = document.getElementById("orgModalLevel").value;
      var id = document.getElementById("orgModalId").value;
      var email = document.getElementById("orgUnitEmail").value.trim();
      if (email && !/^[A-Za-z0-9._%+-]+@nea\.org\.np$/i.test(email)) {
        var emsg = document.getElementById("orgModalMsg");
        emsg.textContent = "Official email must end with @nea.org.np (e.g. office@nea.org.np).";
        emsg.className = "form-message error";
        emsg.hidden = false;
        return;
      }
      var payload = {
        name: document.getElementById("orgUnitName").value.trim(),
        code: document.getElementById("orgUnitCode").value.trim(),
        email: email,
        is_active: document.getElementById("orgUnitActive").value === "true"
      };
      var parentId = document.getElementById("orgParentId").value;
      if (level !== "directorate" && !parentId) {
        var pmsg = document.getElementById("orgModalMsg");
        pmsg.textContent = "Please select a parent unit from the dropdown list.";
        pmsg.className = "form-message error";
        pmsg.hidden = false;
        return;
      }
      if (level === "department") {
        payload.directorate = parentId;
        payload.unit_type = document.getElementById("orgUnitType").value;
      } else if (level === "branch") {
        payload.department = parentId;
      } else if (level === "sub-branch") {
        payload.branch = parentId;
      }
      var base = orgEndpoint(level);
      try {
        if (id) await Api.patch(base + id + "/", payload);
        else await Api.post(base, payload);
        window.NEAUI.closeModal("orgUnitModal");
        window.NEAUI.showToast("Saved organizational unit.", "success");
        try {
      await loadAll();
    } catch (err) {
      if (window.NEAUI && window.NEAUI.showToast) {
        window.NEAUI.showToast(err.message || "Unable to load organization structure.", "error");
      }
    }
      } catch (err) {
        var msg = document.getElementById("orgModalMsg");
        msg.textContent = err.message || "Save failed.";
        msg.className = "form-message error";
        msg.hidden = false;
      }
    });

    document.getElementById("orgResetPwdForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var dirId = Number(document.getElementById("orgResetPwdId").value);
      var pwd = document.getElementById("orgResetNewPwd").value;
      var conf = document.getElementById("orgResetConfirmPwd").value;
      var msg = document.getElementById("orgResetPwdMsg");
      if (!pwd || pwd.length < 8) {
        msg.textContent = "New password must be at least 8 characters.";
        msg.className = "form-message error";
        msg.hidden = false;
        return;
      }
      if (pwd !== conf) {
        msg.textContent = "Passwords do not match.";
        msg.className = "form-message error";
        msg.hidden = false;
        return;
      }
      try {
        await Api.post("/employees/directorates/" + dirId + "/reset-password/", {
          new_password: pwd,
          confirm_password: conf
        });
        window.NEAUI.closeModal("orgResetPwdModal");
        window.NEAUI.showToast("Directorate password reset successfully.", "success");
      } catch (err) {
        msg.textContent = err.message || "Unable to reset password.";
        msg.className = "form-message error";
        msg.hidden = false;
      }
    });

    document.getElementById("searchDir").addEventListener("input", window.NEAUI.debounce(renderDirs, 180));
    document.getElementById("searchDept").addEventListener("input", window.NEAUI.debounce(renderDepts, 180));
    document.getElementById("searchBranch").addEventListener("input", window.NEAUI.debounce(renderBranches, 180));
    document.getElementById("searchSub").addEventListener("input", window.NEAUI.debounce(renderSubs, 180));

    var bulkBackupBtn = document.getElementById("btnBulkBackup");
    if (bulkBackupBtn) {
      bulkBackupBtn.addEventListener("click", async function () {
        bulkBackupBtn.disabled = true;
        try {
          var data = await Api.get("/employees/org/bulk-export/");
          var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = "nea_full_backup_" + new Date().toISOString().slice(0, 10) + ".json";
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
          window.NEAUI.showToast("Full backup downloaded.", "success");
        } catch (err) {
          window.NEAUI.showToast((err && err.message) || "Backup failed.", "error");
        } finally {
          bulkBackupBtn.disabled = false;
        }
      });
    }

    var bulkImportBtn = document.getElementById("btnBulkImport");
    if (bulkImportBtn) {
      bulkImportBtn.addEventListener("click", function () {
        document.getElementById("orgBulkImportForm").reset();
        document.getElementById("orgBulkImportMsg").hidden = true;
        document.getElementById("orgBulkImportResult").hidden = true;
        window.NEAUI.openModal("orgBulkImportModal");
      });
    }

    var bulkImportForm = document.getElementById("orgBulkImportForm");
    if (bulkImportForm) {
      bulkImportForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var fileInput = document.getElementById("orgBulkImportFile");
        var msg = document.getElementById("orgBulkImportMsg");
        var resultBox = document.getElementById("orgBulkImportResult");
        var submitBtn = document.getElementById("orgBulkImportSubmitBtn");

        msg.hidden = true;
        resultBox.hidden = true;
        if (!fileInput.files || !fileInput.files.length) {
          msg.textContent = "Please choose a .xlsx, .csv, or .json file.";
          msg.className = "form-message error";
          msg.hidden = false;
          return;
        }

        var file = fileInput.files[0];

        async function executeBulkImport() {
          var formData = new FormData();
          formData.append("file", file);

          submitBtn.disabled = true;
          submitBtn.textContent = "Importing...";

          try {
            var res = await Api.request("/employees/org/bulk-import/", {
              method: "POST",
              body: formData
            });
            var summaryHtml =
              "<strong>Import Completed</strong>" +
              "<div style='margin-top:8px;'><strong>Created:</strong> " + Store.escapeHtml(JSON.stringify(res.created)) + "</div>" +
              "<div style='margin-top:4px;'><strong>Updated:</strong> " + Store.escapeHtml(JSON.stringify(res.updated)) + "</div>";
            resultBox.innerHTML = summaryHtml;
            resultBox.hidden = false;
            msg.textContent = "Bulk import completed successfully.";
            msg.className = "form-message success";
            msg.hidden = false;
            await loadAll();
          } catch (err) {
            var errData = err && err.data ? err.data : null;
            msg.textContent = (err && err.message) || "Bulk import failed.";
            msg.className = "form-message error";
            msg.hidden = false;
            if (errData && Array.isArray(errData.errors) && errData.errors.length) {
              resultBox.innerHTML = "<strong>Validation Errors (" + errData.errors.length + "):</strong><ul style='margin:6px 0 0 18px;max-height:200px;overflow:auto;'>" +
                errData.errors.map(function (item) {
                  return "<li><code>" + Store.escapeHtml(item.section || "general") +
                    (item.row ? " #" + Store.escapeHtml(String(item.row)) : "") +
                    (item.field ? " (" + Store.escapeHtml(item.field) + ")" : "") +
                    "</code>: " + Store.escapeHtml(item.message || "") + "</li>";
                }).join("") +
                "</ul>";
              resultBox.hidden = false;
            }
          } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = "Run Import";
          }
        }

        if (window.NEAUI && window.NEAUI.confirmDialog) {
          window.NEAUI.confirmDialog(
            "Confirm Bulk Import",
            'Are you ready to import "' + file.name + '"? This will save the imported records to the database.',
            executeBulkImport,
            { confirmLabel: "Yes, Import", confirmClass: "btn" }
          );
        } else {
          await executeBulkImport();
        }
      });
    }

    try {
      await loadAll();
    } catch (err) {
      if (window.NEAUI && window.NEAUI.showToast) {
        window.NEAUI.showToast(err.message || "Unable to load organization structure.", "error");
      }
    }
  })();
