// Authentication, session management, role-based access enforcement, and shared navigation.

(function (window) {
  "use strict";

  var Store = window.NEAStore;

  function getSession() {
    try {
      var raw = window.sessionStorage.getItem(Store.SESSION_KEY) || window.localStorage.getItem(Store.SESSION_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function setSession(userObj) {
    var serialized = JSON.stringify(userObj);
    try {
      window.sessionStorage.setItem(Store.SESSION_KEY, serialized);
      window.localStorage.setItem(Store.SESSION_KEY, serialized);
    } catch (e) {
      // Ignore storage errors
    }
  }

  function clearSession() {
    try {
      window.sessionStorage.removeItem(Store.SESSION_KEY);
      window.localStorage.removeItem(Store.SESSION_KEY);
    } catch (e) {
      // Ignore
    }
  }

  function getCurrentUser() {
    var session = getSession();
    if (!session) return null;

    var data = Store.loadData();
    if (session.role === "ADMIN") {
      for (var i = 0; i < data.users.length; i++) {
        if (data.users[i].id === session.userId && data.users[i].role === "ADMIN") {
          return data.users[i].isActive
            ? {
                userId: data.users[i].id,
                username: data.users[i].username,
                displayName: data.users[i].displayName,
                role: "ADMIN",
                directorateId: null,
                directorateName: "Central Administration"
              }
            : null;
        }
      }
      return null;
    }

    if (session.role === "DIRECTORATE") {
      for (var j = 0; j < data.directorates.length; j++) {
        var dir = data.directorates[j];
        if (dir.id === session.directorateId) {
          if (!dir.isActive) return null;
          return {
            userId: dir.id,
            username: dir.username,
            displayName: dir.name,
            role: "DIRECTORATE",
            directorateId: dir.id,
            directorateName: dir.name
          };
        }
      }
    }

    return null;
  }

  function authenticate(username, password, selectedRole) {
    var uname = String(username || "").trim();
    var pwd = String(password || "");
    var portal = selectedRole ? String(selectedRole).toLowerCase() : "";
    if (!uname || !pwd) {
      return { ok: false, error: "Please enter both username and password." };
    }

    var data = Store.loadData();
    var hashed = Store.hashPassword(pwd);

    // Check Admin accounts
    for (var i = 0; i < data.users.length; i++) {
      var u = data.users[i];
      if (u.username.toLowerCase() === uname.toLowerCase()) {
        if (portal && portal !== "admin") {
          return { ok: false, error: "This account belongs to Admin Portal. Please select 'प्रशासन (Admin Portal)'." };
        }
        if (!u.isActive) {
          return { ok: false, error: "This account is deactivated. Contact system administrator." };
        }
        if (u.passwordHash !== hashed) {
          return { ok: false, error: "Invalid username or password." };
        }
        var adminSession = {
          userId: u.id,
          username: u.username,
          displayName: u.displayName,
          role: "ADMIN",
          directorateId: null,
          directorateName: "Central Administration"
        };
        setSession(adminSession);
        Store.addActivityLog(adminSession, "LOGIN", "Admin user '" + u.username + "' logged in.");
        return { ok: true, user: adminSession };
      }
    }

    // Check Directorate accounts
    for (var j = 0; j < data.directorates.length; j++) {
      var dir = data.directorates[j];
      if (dir.username.toLowerCase() === uname.toLowerCase()) {
        if (portal && portal !== "directorate") {
          return { ok: false, error: "This account belongs to Directorate Portal. Please select 'निर्देशनालय (Directorate Portal)'." };
        }
        if (!dir.isActive) {
          return { ok: false, error: "This Directorate account has been deactivated by Admin." };
        }
        if (dir.passwordHash !== hashed) {
          return { ok: false, error: "Invalid username or password." };
        }
        var dirSession = {
          userId: dir.id,
          username: dir.username,
          displayName: dir.name,
          role: "DIRECTORATE",
          directorateId: dir.id,
          directorateName: dir.name
        };
        setSession(dirSession);
        Store.addActivityLog(dirSession, "LOGIN", "Directorate '" + dir.name + "' (" + dir.username + ") logged in.");
        return { ok: true, user: dirSession };
      }
    }

    return { ok: false, error: "Invalid username or password." };
  }

  function logout() {
    var user = getCurrentUser();
    if (user) {
      Store.addActivityLog(user, "LOGOUT", "User '" + user.username + "' logged out.");
    }
    clearSession();
    window.location.href = "index.html";
  }

  function redirectByRole(user) {
    if (!user) {
      window.location.href = "index.html";
      return;
    }
    window.location.href = user.role === "ADMIN" ? "dashboard.html" : "directorate.html";
  }

  // Enforce authentication & allowed roles on every protected page
  function requireAuth(allowedRoles) {
    var user = getCurrentUser();
    if (!user) {
      clearSession();
      window.location.href = "index.html?reason=auth";
      return null;
    }

    if (allowedRoles && allowedRoles.length > 0 && allowedRoles.indexOf(user.role) === -1) {
      window.location.href = user.role === "ADMIN" ? "dashboard.html?denied=1" : "directorate.html?denied=1";
      return null;
    }

    renderSidebar(user);
    return user;
  }

  function renderSidebar(user) {
    var aside = document.getElementById("appSidebar");
    if (!aside) return;

    var currentPage = window.location.pathname.split("/").pop() || "dashboard.html";

    var navItems =
      user.role === "ADMIN"
        ? [
            { href: "dashboard.html", label: "Admin Dashboard" },
            { href: "admin.html", label: "Directorate Accounts" },
            { href: "create-directorate.html", label: "Create Directorate" },
            { href: "employees.html", label: "Employees" },
            { href: "foreign-visits.html", label: "Foreign Visits" },
            { href: "insights.html", label: "Insights & Reports" },
            { href: "activity-logs.html", label: "Activity Logs" }
          ]
        : [
            { href: "directorate.html", label: "Directorate Dashboard" },
            { href: "employees.html", label: "Office Employees" },
            { href: "foreign-visits.html", label: "Foreign Visits" },
            { href: "insights.html", label: "Office Insights & Reports" }
          ];

    var linksHtml = navItems
      .map(function (item) {
        var cls = item.href === currentPage ? ' class="active"' : "";
        return '<a href="' + item.href + '"' + cls + ">" + Store.escapeHtml(item.label) + "</a>";
      })
      .join("");

    var roleSubtitle = user.role === "ADMIN" ? "प्रशासन (Admin)" : "निर्देशनालय (Directorate)";

    aside.innerHTML =
      "<div>" +
      '<div class="logo">' +
      '<img src="assets/nea-emblem.png" alt="Nepal Electricity Authority logo" />' +
      "<div><h2>NEA Portal</h2><span>Foreign Visit System</span></div>" +
      '<button type="button" class="sidebar-close-btn" id="btnCloseSidebar" aria-label="Close navigation">&times;</button>' +
      "</div>" +
      '<div class="sidebar-user">' +
      "<strong>" + Store.escapeHtml(user.displayName) + "</strong>" +
      "<span>" + Store.escapeHtml(roleSubtitle) + " • @" + Store.escapeHtml(user.username) + "</span>" +
      "</div>" +
      '<nav class="menu">' + linksHtml + "</nav>" +
      "</div>" +
      '<div class="sidebar-footer">' +
      '<button type="button" class="btn btn-light btn-sm" id="btnChangeOwnPwd" style="width:100%;">Change Password</button>' +
      '<a href="#" class="logout" id="btnLogout">Logout</a>' +
      "</div>";

    var backdrop = document.getElementById("sidebarBackdrop");
    if (!backdrop) {
      backdrop = document.createElement("div");
      backdrop.id = "sidebarBackdrop";
      backdrop.className = "sidebar-backdrop";
      document.body.appendChild(backdrop);
    }

    function setSidebarOpen(isOpen) {
      aside.classList.toggle("open", isOpen);
      backdrop.classList.toggle("open", isOpen);
    }

    var headerEl = document.querySelector(".main .header");
    if (headerEl && !document.getElementById("btnToggleSidebar")) {
      var toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.id = "btnToggleSidebar";
      toggleBtn.className = "sidebar-toggle-btn";
      toggleBtn.setAttribute("aria-label", "Open navigation");
      toggleBtn.innerHTML = "&#9776;";
      toggleBtn.addEventListener("click", function () {
        setSidebarOpen(!aside.classList.contains("open"));
      });
      headerEl.insertBefore(toggleBtn, headerEl.firstChild);
    }

    var closeSidebarBtn = document.getElementById("btnCloseSidebar");
    if (closeSidebarBtn) {
      closeSidebarBtn.addEventListener("click", function () {
        setSidebarOpen(false);
      });
    }

    backdrop.addEventListener("click", function () {
      setSidebarOpen(false);
    });

    aside.querySelectorAll(".menu a").forEach(function (link) {
      link.addEventListener("click", function () {
        setSidebarOpen(false);
      });
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && aside.classList.contains("open")) {
        setSidebarOpen(false);
      }
    });

    var logoutBtn = document.getElementById("btnLogout");
    if (logoutBtn) {
      logoutBtn.addEventListener("click", function (e) {
        e.preventDefault();
        logout();
      });
    }

    var pwdBtn = document.getElementById("btnChangeOwnPwd");
    if (pwdBtn) {
      pwdBtn.addEventListener("click", function () {
        openChangePasswordModal(user);
      });
    }
  }

  function openChangePasswordModal(user) {
    var existing = document.getElementById("ownPasswordModal");
    if (!existing) {
      existing = document.createElement("div");
      existing.id = "ownPasswordModal";
      existing.className = "modal-backdrop";
      existing.innerHTML =
        '<div class="modal" style="max-width:440px;">' +
        '<div class="modal-header"><h3>Change Account Password</h3>' +
        '<button type="button" class="modal-close" data-close-modal="ownPasswordModal">&times;</button></div>' +
        '<div id="ownPwdMsg" class="form-message" hidden></div>' +
        '<form id="ownPwdForm">' +
        '<div class="form-group"><label for="ownCurrentPwd">Current Password</label>' +
        '<input id="ownCurrentPwd" type="password" required /></div>' +
        '<div class="form-group"><label for="ownNewPwd">New Password (min 6 characters)</label>' +
        '<input id="ownNewPwd" type="password" minlength="6" required /></div>' +
        '<div class="form-group"><label for="ownConfirmPwd">Confirm New Password</label>' +
        '<input id="ownConfirmPwd" type="password" minlength="6" required /></div>' +
        '<div class="form-actions" style="justify-content:flex-end;">' +
        '<button type="button" class="btn btn-light" data-close-modal="ownPasswordModal">Cancel</button>' +
        '<button type="submit" class="btn">Update Password</button>' +
        "</div></form></div>";
      document.body.appendChild(existing);
    }

    var msgBox = document.getElementById("ownPwdMsg");
    msgBox.hidden = true;
    var form = document.getElementById("ownPwdForm");
    form.reset();

    var cloned = form.cloneNode(true);
    form.parentNode.replaceChild(cloned, form);
    cloned.addEventListener("submit", function (e) {
      e.preventDefault();
      var currentPwd = document.getElementById("ownCurrentPwd").value;
      var newPwd = document.getElementById("ownNewPwd").value;
      var confirmPwd = document.getElementById("ownConfirmPwd").value;
      var msg = document.getElementById("ownPwdMsg");

      if (newPwd.length < 6) {
        msg.className = "form-message error";
        msg.textContent = "New password must be at least 6 characters.";
        msg.hidden = false;
        return;
      }
      if (newPwd !== confirmPwd) {
        msg.className = "form-message error";
        msg.textContent = "New password and confirmation do not match.";
        msg.hidden = false;
        return;
      }

      var db = Store.loadData();
      var currentHash = Store.hashPassword(currentPwd);
      var newHash = Store.hashPassword(newPwd);
      var updated = false;

      if (user.role === "ADMIN") {
        for (var i = 0; i < db.users.length; i++) {
          if (db.users[i].id === user.userId) {
            if (db.users[i].passwordHash !== currentHash) {
              msg.className = "form-message error";
              msg.textContent = "Current password is incorrect.";
              msg.hidden = false;
              return;
            }
            db.users[i].passwordHash = newHash;
            updated = true;
            break;
          }
        }
      } else {
        for (var j = 0; j < db.directorates.length; j++) {
          if (db.directorates[j].id === user.directorateId) {
            if (db.directorates[j].passwordHash !== currentHash) {
              msg.className = "form-message error";
              msg.textContent = "Current password is incorrect.";
              msg.hidden = false;
              return;
            }
            db.directorates[j].passwordHash = newHash;
            updated = true;
            break;
          }
        }
      }

      if (updated) {
        Store.saveData(db);
        Store.addActivityLog(user, "CHANGE_PASSWORD", "Account '@" + user.username + "' updated its password.");
        window.NEAUI.closeModal("ownPasswordModal");
        window.NEAUI.showToast("Password updated successfully.", "success");
      }
    });

    window.NEAUI.openModal("ownPasswordModal");
  }

  // Initialize Login Page when present
  window.addEventListener("DOMContentLoaded", function () {
    var loginForm = document.getElementById("loginForm");
    if (!loginForm) return;

    var existingUser = getCurrentUser();
    if (existingUser) {
      redirectByRole(existingUser);
      return;
    }

    var params = new URLSearchParams(window.location.search);
    var loginMsg = document.getElementById("loginMessage");
    if (params.get("reason") === "auth" && loginMsg) {
      loginMsg.className = "form-message error";
      loginMsg.textContent = "Please sign in to access the NEA Foreign Visit Portal.";
      loginMsg.hidden = false;
    }

    loginForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var roleEl = document.getElementById("role");
      var selectedRole = roleEl ? roleEl.value : "";
      var username = document.getElementById("username").value;
      var password = document.getElementById("password").value;

      var result = authenticate(username, password, selectedRole);
      if (!result.ok) {
        if (loginMsg) {
          loginMsg.className = "form-message error";
          loginMsg.textContent = result.error;
          loginMsg.hidden = false;
        }
        return;
      }

      redirectByRole(result.user);
    });

    var resetBtn = document.getElementById("resetDemoBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        Store.resetDemoData();
        if (loginMsg) {
          loginMsg.className = "form-message success";
          loginMsg.textContent = "Demo database reset to initial state.";
          loginMsg.hidden = false;
        }
      });
    }
  });

  window.NEAAuth = {
    getCurrentUser: getCurrentUser,
    authenticate: authenticate,
    logout: logout,
    requireAuth: requireAuth,
    redirectByRole: redirectByRole
  };
})(window);
