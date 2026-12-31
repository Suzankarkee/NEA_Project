// Admin-only Directorate account management (admin.html & create-directorate.html).

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;

  function showMessage(el, type, text) {
    window.NEAUI.showFormMsg(el, type, text);
  }

  function showLoadError(error) {
    window.NEAUI.showLoadError("directorate accounts", error);
  }

  function setSubmitting(form, isSubmitting, busyLabel) {
    var btn = form ? form.querySelector('button[type="submit"]') : null;
    if (!btn) return;
    if (isSubmitting) {
      btn.dataset.originalLabel = btn.textContent;
      btn.disabled = true;
      if (busyLabel) btn.textContent = busyLabel;
    } else {
      btn.disabled = false;
      if (btn.dataset.originalLabel) btn.textContent = btn.dataset.originalLabel;
    }
  }

  function initCreateDirectorate(user) {
    var form = document.getElementById("createDirectorateForm");
    var msgEl = document.getElementById("createDirMessage");
    if (!form) return;

    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      var name = document.getElementById("dirName").value.trim();
      var code = document.getElementById("dirCode").value.trim();
      var username = document.getElementById("dirUsername").value.trim();
      var password = document.getElementById("dirPassword").value;
      var confirmPassword = document.getElementById("dirConfirmPassword").value;

      var checks = [
        { field: "dirName", valid: !!name, message: "Directorate / Office Name is required." },
        { field: "dirUsername", valid: !!username, message: "Username is required." },
        { field: "dirPassword", valid: !!password, message: "Temporary Password is required." },
        { field: "dirConfirmPassword", valid: !!confirmPassword, message: "Confirm Password is required." }
      ];
      if (username && !/^[A-Za-z0-9._%+-]+@nea\.org\.np$/i.test(username)) {
        checks.push({
          field: "dirUsername",
          valid: false,
          message: "Username must be a valid @nea.org.np email (e.g. pmitd@nea.org.np)."
        });
      }
      if (password && password.length < 8) {
        checks.push({
          field: "dirPassword",
          valid: false,
          message: "Temporary password must be at least 8 characters."
        });
      }
      if (password && confirmPassword && password !== confirmPassword) {
        checks.push({
          field: "dirConfirmPassword",
          valid: false,
          message: "Password and Confirm Password do not match."
        });
      }
      var createCheck = window.NEAUI.validateFields(checks, form);
      if (!createCheck.ok) {
        showMessage(msgEl, "error", createCheck.message);
        return;
      }

      setSubmitting(form, true, "Creating...");

      try {
        var created = await Api.post("/employees/directorates/", {
          name: name,
          code: code,
          username: username,
          password: password
        });

        form.reset();
        if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(form);
        var createdName = created && created.name ? created.name : name;
        var createdUsername = created && created.username ? created.username : username;
        showMessage(
          msgEl,
          "success",
          "Directorate account '" + createdName + "' (@" + createdUsername + ") created successfully. Share the credentials securely with the Directorate."
        );
        window.NEAUI.showToast("Directorate account created.", "success");
      } catch (error) {
        if (window.NEAUI && window.NEAUI.focusFirstApiError) {
          window.NEAUI.focusFirstApiError(error, {
            name: "dirName",
            code: "dirCode",
            username: "dirUsername",
            password: "dirPassword"
          });
        }
        showMessage(msgEl, "error", error.message || "Unable to create directorate account.");
      } finally {
        setSubmitting(form, false);
      }
    });
  }

  function initManageDirectorates(user) {
    var tableBody = document.getElementById("directoratesTableBody");
    var searchInput = document.getElementById("dirSearch");
    var statusFilter = document.getElementById("dirStatusFilter");
    if (!tableBody) return;

    var directorates = [];

    function findDirectorate(id) {
      var numericId = Number(id);
      for (var i = 0; i < directorates.length; i++) {
        if (directorates[i].id === numericId) return directorates[i];
      }
      return null;
    }

    function renderTable() {
      var q = searchInput ? searchInput.value.trim().toLowerCase() : "";
      var st = statusFilter ? statusFilter.value : "ALL";

      var list = directorates.filter(function (d) {
        if (st === "ACTIVE" && !d.isActive) return false;
        if (st === "INACTIVE" && d.isActive) return false;
        if (!q) return true;
        return (
          String(d.name || "").toLowerCase().indexOf(q) !== -1 ||
          String(d.username || "").toLowerCase().indexOf(q) !== -1 ||
          String(d.code || "").toLowerCase().indexOf(q) !== -1
        );
      });

      var totalEl = document.getElementById("dirTotalCount");
      var activeEl = document.getElementById("dirActiveCount");
      var inactiveEl = document.getElementById("dirInactiveCount");
      if (totalEl) totalEl.textContent = directorates.length;
      if (activeEl) activeEl.textContent = directorates.filter(function (d) { return d.isActive; }).length;
      if (inactiveEl) inactiveEl.textContent = directorates.filter(function (d) { return !d.isActive; }).length;

      if (list.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="7"><div class="empty-state"><strong>No Directorate accounts match</strong>Adjust your search or create a new Directorate account.</div></td></tr>';
        return;
      }

      tableBody.innerHTML = list
        .map(function (d) {
          var empCount = Number(d.employeeCount) || 0;
          var visitCount = Number(d.visitCount) || 0;
          var statusHtml = d.isActive
            ? '<span class="badge badge-active">Active</span>'
            : '<span class="badge badge-inactive">Deactivated</span>';
          var toggleLabel = d.isActive ? "Deactivate" : "Activate";
          var toggleClass = d.isActive ? "btn-warning" : "btn-success";
          var usernameHtml = d.username
            ? "<code>@" + Store.escapeHtml(d.username) + "</code>"
            : "<span style='color:#94a3b8;'>No account</span>";

          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(d.name) + "</strong><br /><span style='color:#64748b;font-size:11px;'>Code: " + Store.escapeHtml(d.code || "-") + "</span></td>" +
            "<td>" + usernameHtml + "</td>" +
            "<td>" + empCount + " employees / " + visitCount + " visits</td>" +
            "<td>" + Store.escapeHtml(Store.formatDateTime(d.createdAt)) + "</td>" +
            "<td>" + statusHtml + "</td>" +
            '<td><div class="actions-cell">' +
            '<button type="button" class="btn btn-light btn-sm" data-edit-dir="' + d.id + '">Edit</button>' +
            '<button type="button" class="btn btn-light btn-sm" data-reset-dir="' + d.id + '">Reset Password</button>' +
            '<button type="button" class="btn btn-sm ' + toggleClass + '" data-toggle-dir="' + d.id + '">' + toggleLabel + "</button>" +
            '<button type="button" class="btn btn-danger btn-sm" data-del-dir="' + d.id + '">Delete</button>' +
            "</div></td>" +
            "</tr>"
          );
        })
        .join("");
    }

    async function loadDirectorates() {
      try {
        var data = await Api.get("/employees/directorates/");
        directorates = data.map(Api.mapDirectorate);
        renderTable();
      } catch (error) {
        showLoadError(error);
        tableBody.innerHTML =
          '<tr><td colspan="7"><div class="empty-state"><strong>Unable to load Directorate accounts</strong>Please refresh the page or try again.</div></td></tr>';
      }
    }

    // Edit Directorate modal
    var editForm = document.getElementById("editDirectorateForm");
    if (editForm) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("editDirId").value);
        var name = document.getElementById("editDirName").value.trim();
        var code = document.getElementById("editDirCode").value.trim();
        var username = document.getElementById("editDirUsername").value.trim();
        var msg = document.getElementById("editDirMsg");

        var editChecks = [
          { field: "editDirName", valid: !!name, message: "Directorate / Office Name is required." },
          { field: "editDirUsername", valid: !!username, message: "Username is required." }
        ];
        if (username && !/^[A-Za-z0-9._%+-]+@nea\.org\.np$/i.test(username)) {
          editChecks.push({
            field: "editDirUsername",
            valid: false,
            message: "Username must be a valid @nea.org.np email (e.g. office@nea.org.np)."
          });
        }
        var editCheck = window.NEAUI.validateFields(editChecks, editForm);
        if (!editCheck.ok) {
          showMessage(msg, "error", editCheck.message);
          return;
        }

        setSubmitting(editForm, true, "Saving...");

        try {
          await Api.patch("/employees/directorates/" + id + "/", {
            name: name,
            code: code,
            username: username
          });
          window.NEAUI.closeModal("editDirectorateModal");
          window.NEAUI.showToast("Directorate details updated.", "success");
          await loadDirectorates();
        } catch (error) {
          if (window.NEAUI && window.NEAUI.focusFirstApiError) {
            window.NEAUI.focusFirstApiError(error, {
              name: "editDirName",
              code: "editDirCode",
              username: "editDirUsername"
            });
          }
          showMessage(msg, "error", error.message || "Unable to update Directorate details.");
        } finally {
          setSubmitting(editForm, false);
        }
      });
    }

    // Reset password modal
    var resetForm = document.getElementById("resetDirPasswordForm");
    if (resetForm) {
      resetForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("resetDirId").value);
        var pwd = document.getElementById("resetTempPwd").value;
        var confirmPwd = document.getElementById("resetConfirmPwd").value;
        var msg = document.getElementById("resetDirMsg");

        if (!id) {
          showMessage(msg, "error", "Please select a Directorate account.");
          return;
        }
        var resetChecks = [
          { field: "resetTempPwd", valid: !!pwd, message: "New Temporary Password is required." },
          { field: "resetConfirmPwd", valid: !!confirmPwd, message: "Confirm Password is required." }
        ];
        if (pwd && pwd.length < 8) {
          resetChecks.push({
            field: "resetTempPwd",
            valid: false,
            message: "Temporary password must be at least 8 characters."
          });
        }
        if (pwd && confirmPwd && pwd !== confirmPwd) {
          resetChecks.push({
            field: "resetConfirmPwd",
            valid: false,
            message: "Temporary password and confirmation do not match."
          });
        }
        var resetCheck = window.NEAUI.validateFields(resetChecks, resetForm);
        if (!resetCheck.ok) {
          showMessage(msg, "error", resetCheck.message);
          return;
        }

        setSubmitting(resetForm, true, "Resetting...");

        try {
          await Api.post("/employees/directorates/" + id + "/reset-password/", {
            new_password: pwd,
            confirm_password: confirmPwd
          });
          window.NEAUI.closeModal("resetDirPasswordModal");
          window.NEAUI.showToast("Password reset successfully.", "success");
          await loadDirectorates();
        } catch (error) {
          if (window.NEAUI && window.NEAUI.focusFirstApiError) {
            window.NEAUI.focusFirstApiError(error, {
              new_password: "resetTempPwd",
              confirm_password: "resetConfirmPwd"
            });
          }
          showMessage(msg, "error", error.message || "Unable to reset password.");
        } finally {
          setSubmitting(resetForm, false);
        }
      });
    }

    tableBody.addEventListener("click", function (e) {
      var editBtn = e.target.closest ? e.target.closest("[data-edit-dir]") : null;
      var resetBtn = e.target.closest ? e.target.closest("[data-reset-dir]") : null;
      var toggleBtn = e.target.closest ? e.target.closest("[data-toggle-dir]") : null;
      var delBtn = e.target.closest ? e.target.closest("[data-del-dir]") : null;
      var editId = editBtn ? editBtn.getAttribute("data-edit-dir") : null;
      var resetId = resetBtn ? resetBtn.getAttribute("data-reset-dir") : null;
      var toggleId = toggleBtn ? toggleBtn.getAttribute("data-toggle-dir") : null;
      var delId = delBtn ? delBtn.getAttribute("data-del-dir") : null;

      if (editId) {
        var dir = findDirectorate(editId);
        if (!dir) return;
        document.getElementById("editDirId").value = dir.id;
        document.getElementById("editDirName").value = dir.name;
        document.getElementById("editDirCode").value = dir.code || "";
        document.getElementById("editDirUsername").value = dir.username || "";
        document.getElementById("editDirMsg").hidden = true;
        if (window.NEAUI.clearFormErrors && editForm) window.NEAUI.clearFormErrors(editForm);
        window.NEAUI.openModal("editDirectorateModal");
      } else if (resetId) {
        var resetDir = findDirectorate(resetId);
        if (!resetDir) return;
        resetForm.reset();
        document.getElementById("resetDirId").value = resetDir.id;
        document.getElementById("resetDirTarget").textContent = resetDir.name + " (@" + (resetDir.username || "") + ")";
        document.getElementById("resetDirMsg").hidden = true;
        if (window.NEAUI.clearFormErrors && resetForm) window.NEAUI.clearFormErrors(resetForm);
        window.NEAUI.openModal("resetDirPasswordModal");
      } else if (toggleId) {
        var target = findDirectorate(toggleId);
        if (!target) return;
        var nextState = !target.isActive;
        var actionWord = nextState ? "Activate" : "Deactivate";
        window.NEAUI.confirmDialog(
          actionWord + " Directorate Account",
          actionWord + " account '@" + (target.username || "") + "' (" + target.name + ")? " +
            (nextState ? "They will regain portal access." : "They will immediately be prevented from logging in."),
          async function () {
            try {
              await Api.patch("/employees/directorates/" + target.id + "/", {
                is_active: nextState
              });
              window.NEAUI.showToast("Account " + actionWord.toLowerCase() + "d.", "success");
              await loadDirectorates();
            } catch (error) {
              window.NEAUI.showToast(error.message || "Unable to update account status.", "error");
            }
          }
        );
      } else if (delId) {
        var delDir = findDirectorate(delId);
        if (!delDir) return;
        var linkedEmpCount = Number(delDir.employeeCount) || 0;
        var linkedVisitCount = Number(delDir.visitCount) || 0;
        var extraWarn = linkedEmpCount > 0 || linkedVisitCount > 0
          ? " This directorate has " + linkedEmpCount + " employee(s) and " + linkedVisitCount + " foreign visit record(s); it cannot be deleted until those records are removed."
          : " This action cannot be undone.";
        window.NEAUI.confirmDialog(
          "Delete Directorate Account",
          "Permanently delete Directorate account '@" + (delDir.username || "") + "' (" + delDir.name + ")?" + extraWarn,
          async function () {
            try {
              await Api.delete("/employees/directorates/" + delDir.id + "/");
              window.NEAUI.showToast("Directorate account deleted.", "success");
              await loadDirectorates();
            } catch (error) {
              window.NEAUI.showToast(error.message || "Unable to delete Directorate account.", "error");
            }
          }
        );
      }
    });

    if (searchInput) searchInput.addEventListener("input", window.NEAUI.debounce(renderTable, 180));
    if (statusFilter) statusFilter.addEventListener("change", renderTable);
    var clearBtn = document.getElementById("btnDirClearSearch");
    if (clearBtn) {
      clearBtn.addEventListener("click", function () {
        if (searchInput) searchInput.value = "";
        if (statusFilter) statusFilter.value = "ALL";
        renderTable();
      });
    }
    loadDirectorates();
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;

    var page = document.body.getAttribute("data-page");
    if (page === "create-directorate") initCreateDirectorate(user);
    if (page === "manage-directorates") initManageDirectorates(user);
  });
})(window);
