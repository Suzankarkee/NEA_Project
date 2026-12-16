// Admin-only Directorate account management (admin.html & create-directorate.html).

(function (window) {
  "use strict";

  var Store = window.NEAStore;

  function usernameExists(username, excludeDirectorateId, db) {
    var lower = String(username || "").trim().toLowerCase();
    for (var i = 0; i < db.users.length; i++) {
      if (db.users[i].username.toLowerCase() === lower) return true;
    }
    for (var j = 0; j < db.directorates.length; j++) {
      if (db.directorates[j].id !== excludeDirectorateId && db.directorates[j].username.toLowerCase() === lower) {
        return true;
      }
    }
    return false;
  }

  function showMessage(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
  }

  function initCreateDirectorate(user) {
    var form = document.getElementById("createDirectorateForm");
    var msgEl = document.getElementById("createDirMessage");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = document.getElementById("dirName").value.trim();
      var code = document.getElementById("dirCode").value.trim();
      var username = document.getElementById("dirUsername").value.trim();
      var password = document.getElementById("dirPassword").value;
      var confirmPassword = document.getElementById("dirConfirmPassword").value;

      if (!name || !username || !password || !confirmPassword) {
        showMessage(msgEl, "error", "Please complete all required fields.");
        return;
      }
      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(username)) {
        showMessage(msgEl, "error", "Username must be 3-30 characters (letters, numbers, _, ., -).");
        return;
      }
      if (password.length < 6) {
        showMessage(msgEl, "error", "Temporary password must be at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        showMessage(msgEl, "error", "Password and Confirm Password do not match.");
        return;
      }

      var db = Store.loadData();
      if (usernameExists(username, null, db)) {
        showMessage(msgEl, "error", "Username '" + username + "' is already in use. Choose a unique username.");
        return;
      }

      var newDir = {
        id: Store.nextId(db.directorates),
        name: name,
        code: code || name.split(" ").map(function (w) { return w[0] || ""; }).join("").toUpperCase().slice(0, 6),
        username: username,
        passwordHash: Store.hashPassword(password),
        isActive: true,
        createdAt: new Date().toISOString()
      };

      db.directorates.push(newDir);
      Store.saveData(db);
      Store.addActivityLog(
        user,
        "CREATE_DIRECTORATE",
        "Created Directorate account '@" + username + "' for " + name + "."
      );

      form.reset();
      showMessage(
        msgEl,
        "success",
        "Directorate account '" + name + "' (@" + username + ") created successfully. Share the credentials securely with the Directorate."
      );
      window.NEAUI.showToast("Directorate account created.", "success");
    });
  }

  function initManageDirectorates(user) {
    var tableBody = document.getElementById("directoratesTableBody");
    var searchInput = document.getElementById("dirSearch");
    var statusFilter = document.getElementById("dirStatusFilter");
    if (!tableBody) return;

    function renderTable() {
      var db = Store.loadData();
      var q = searchInput ? searchInput.value.trim().toLowerCase() : "";
      var st = statusFilter ? statusFilter.value : "ALL";

      var list = db.directorates.filter(function (d) {
        if (st === "ACTIVE" && !d.isActive) return false;
        if (st === "INACTIVE" && d.isActive) return false;
        if (!q) return true;
        return (
          d.name.toLowerCase().indexOf(q) !== -1 ||
          d.username.toLowerCase().indexOf(q) !== -1 ||
          (d.code || "").toLowerCase().indexOf(q) !== -1
        );
      });

      document.getElementById("dirTotalCount").textContent = db.directorates.length;
      document.getElementById("dirActiveCount").textContent = db.directorates.filter(function (d) { return d.isActive; }).length;
      document.getElementById("dirInactiveCount").textContent = db.directorates.filter(function (d) { return !d.isActive; }).length;

      if (list.length === 0) {
        tableBody.innerHTML =
          '<tr><td colspan="7"><div class="empty-state"><strong>No Directorate accounts match</strong>Adjust your search or create a new Directorate account.</div></td></tr>';
        return;
      }

      tableBody.innerHTML = list
        .map(function (d) {
          var empCount = db.employees.filter(function (e) { return e.directorateId === d.id; }).length;
          var visitCount = db.foreignVisits.filter(function (v) { return v.directorateId === d.id; }).length;
          var statusHtml = d.isActive
            ? '<span class="badge badge-active">Active</span>'
            : '<span class="badge badge-inactive">Deactivated</span>';
          var toggleLabel = d.isActive ? "Deactivate" : "Activate";
          var toggleClass = d.isActive ? "btn-warning" : "btn-success";

          return (
            "<tr>" +
            "<td><strong>" + Store.escapeHtml(d.name) + "</strong><br /><span style='color:#64748b;font-size:11px;'>Code: " + Store.escapeHtml(d.code || "-") + "</span></td>" +
            "<td><code>@" + Store.escapeHtml(d.username) + "</code></td>" +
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

    // Edit Directorate modal
    var editForm = document.getElementById("editDirectorateForm");
    if (editForm) {
      editForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("editDirId").value);
        var name = document.getElementById("editDirName").value.trim();
        var code = document.getElementById("editDirCode").value.trim();
        var username = document.getElementById("editDirUsername").value.trim();
        var msg = document.getElementById("editDirMsg");

        if (!name || !username) {
          showMessage(msg, "error", "Directorate name and username are required.");
          return;
        }

        var db = Store.loadData();
        if (usernameExists(username, id, db)) {
          showMessage(msg, "error", "Username '" + username + "' is already used by another account.");
          return;
        }

        var oldName = "";
        for (var i = 0; i < db.directorates.length; i++) {
          if (db.directorates[i].id === id) {
            oldName = db.directorates[i].name;
            db.directorates[i].name = name;
            db.directorates[i].code = code;
            db.directorates[i].username = username;
            break;
          }
        }
        // Keep sending_office consistent if Directorate name changed
        if (oldName && oldName !== name) {
          for (var k = 0; k < db.foreignVisits.length; k++) {
            if (db.foreignVisits[k].directorateId === id) {
              db.foreignVisits[k].sending_office = name;
            }
          }
        }

        Store.saveData(db);
        Store.addActivityLog(user, "UPDATE_DIRECTORATE", "Updated Directorate '" + name + "' (@" + username + ").");
        window.NEAUI.closeModal("editDirectorateModal");
        window.NEAUI.showToast("Directorate details updated.", "success");
        renderTable();
      });
    }

    // Reset password modal
    var resetForm = document.getElementById("resetDirPasswordForm");
    if (resetForm) {
      resetForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var id = Number(document.getElementById("resetDirId").value);
        var pwd = document.getElementById("resetTempPwd").value;
        var confirmPwd = document.getElementById("resetConfirmPwd").value;
        var msg = document.getElementById("resetDirMsg");

        if (pwd.length < 6) {
          showMessage(msg, "error", "Temporary password must be at least 6 characters.");
          return;
        }
        if (pwd !== confirmPwd) {
          showMessage(msg, "error", "Temporary password and confirmation do not match.");
          return;
        }

        var db = Store.loadData();
        var targetName = "";
        for (var i = 0; i < db.directorates.length; i++) {
          if (db.directorates[i].id === id) {
            db.directorates[i].passwordHash = Store.hashPassword(pwd);
            targetName = db.directorates[i].name + " (@" + db.directorates[i].username + ")";
            break;
          }
        }
        Store.saveData(db);
        Store.addActivityLog(user, "RESET_PASSWORD", "Admin reset password for Directorate " + targetName + ".");
        window.NEAUI.closeModal("resetDirPasswordModal");
        window.NEAUI.showToast("Password reset successfully.", "success");
      });
    }

    tableBody.addEventListener("click", function (e) {
      var editId = e.target.getAttribute("data-edit-dir");
      var resetId = e.target.getAttribute("data-reset-dir");
      var toggleId = e.target.getAttribute("data-toggle-dir");
      var delId = e.target.getAttribute("data-del-dir");

      if (editId) {
        var dir = Store.findDirectorateById(editId);
        if (!dir) return;
        document.getElementById("editDirId").value = dir.id;
        document.getElementById("editDirName").value = dir.name;
        document.getElementById("editDirCode").value = dir.code || "";
        document.getElementById("editDirUsername").value = dir.username;
        document.getElementById("editDirMsg").hidden = true;
        window.NEAUI.openModal("editDirectorateModal");
      } else if (resetId) {
        var resetDir = Store.findDirectorateById(resetId);
        if (!resetDir) return;
        document.getElementById("resetDirId").value = resetDir.id;
        document.getElementById("resetDirTarget").textContent = resetDir.name + " (@" + resetDir.username + ")";
        document.getElementById("resetDirPasswordForm").reset();
        document.getElementById("resetDirMsg").hidden = true;
        window.NEAUI.openModal("resetDirPasswordModal");
      } else if (toggleId) {
        var target = Store.findDirectorateById(toggleId);
        if (!target) return;
        var nextState = !target.isActive;
        var actionWord = nextState ? "Activate" : "Deactivate";
        window.NEAUI.confirmDialog(
          actionWord + " Directorate Account",
          actionWord + " account '@" + target.username + "' (" + target.name + ")? " +
            (nextState ? "They will regain portal access." : "They will immediately be prevented from logging in."),
          function () {
            var db = Store.loadData();
            for (var i = 0; i < db.directorates.length; i++) {
              if (db.directorates[i].id === target.id) {
                db.directorates[i].isActive = nextState;
                break;
              }
            }
            Store.saveData(db);
            Store.addActivityLog(
              user,
              nextState ? "ACTIVATE_DIRECTORATE" : "DEACTIVATE_DIRECTORATE",
              actionWord + "d Directorate account '@" + target.username + "' (" + target.name + ")."
            );
            window.NEAUI.showToast("Account " + actionWord.toLowerCase() + "d.", "success");
            renderTable();
          }
        );
      } else if (delId) {
        var delDir = Store.findDirectorateById(delId);
        if (!delDir) return;
        var latestDb = Store.loadData();
        var linkedEmpCount = latestDb.employees.filter(function (emp) { return emp.directorateId === delDir.id; }).length;
        var linkedVisitCount = latestDb.foreignVisits.filter(function (v) { return v.directorateId === delDir.id; }).length;
        var extraParts = [];
        if (linkedEmpCount > 0) extraParts.push(linkedEmpCount + " employee(s)");
        if (linkedVisitCount > 0) extraParts.push(linkedVisitCount + " foreign visit record(s)");
        var extraWarn = extraParts.length > 0
          ? " This will also remove " + extraParts.join(" and ") + " assigned to this directorate."
          : "";
        window.NEAUI.confirmDialog(
          "Delete Directorate Account",
          "Permanently delete Directorate account '@" + delDir.username + "' (" + delDir.name + ")?" + extraWarn,
          function () {
            var db = Store.loadData();
            var deletedEmpIds = {};
            db.directorates = db.directorates.filter(function (item) { return item.id !== delDir.id; });
            db.employees = db.employees.filter(function (emp) {
              if (emp.directorateId === delDir.id) {
                deletedEmpIds[emp.id] = true;
                return false;
              }
              return true;
            });
            db.foreignVisits = db.foreignVisits.filter(function (v) {
              return v.directorateId !== delDir.id && !deletedEmpIds[v.employeeId];
            });
            Store.saveData(db);
            Store.addActivityLog(
              user,
              "DELETE_DIRECTORATE",
              "Deleted Directorate account '@" + delDir.username + "' (" + delDir.name + ")."
            );
            window.NEAUI.showToast("Directorate account deleted.", "success");
            renderTable();
          }
        );
      }
    });

    if (searchInput) searchInput.addEventListener("input", renderTable);
    if (statusFilter) statusFilter.addEventListener("change", renderTable);
    renderTable();
  }

  window.addEventListener("DOMContentLoaded", function () {
    var user = window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;

    var page = document.body.getAttribute("data-page");
    if (page === "create-directorate") initCreateDirectorate(user);
    if (page === "manage-directorates") initManageDirectorates(user);
  });
})(window);
