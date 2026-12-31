
// Authentication, session management, role-based access enforcement, and shared navigation.

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var currentUser = null;

  // --------------------------------------------------
  // Session management
  // Django session cookies are the authentication source.
  // --------------------------------------------------

  function clearSession() {
    currentUser = null;

    // Remove old mock sessions so they cannot be reused.
    try {
      if (Store.SESSION_KEY) {
        window.sessionStorage.removeItem(Store.SESSION_KEY);
        window.localStorage.removeItem(Store.SESSION_KEY);
      }
    } catch (e) {
      // Ignore storage errors.
    }
  }

  // Convert the Django /auth/me/ response into the
  // frontend user structure used by existing pages.
  function mapBackendUser(data) {
    if (!data || !data.username) return null;

    var role = null;
    var isScoped =
      data.role === "DIRECTORATE" ||
      data.role === "DEPARTMENT" ||
      data.role === "BRANCH" ||
      data.role === "SUB_BRANCH";

    if (data.is_superuser === true) {
      role = "ADMIN";
    } else if (data.role === "ADMIN" && !data.directorate) {
      role = "ADMIN";
    } else if (
      isScoped &&
      data.directorate &&
      data.directorate.id != null &&
      data.directorate.name
    ) {
      role = "DIRECTORATE";
    }

    if (!role) return null;

    return {
      userId: data.id || null,
      username: data.username,
      fullName: data.full_name || "",
      designation: data.designation || "",
      email: data.email || "",
      phone: data.phone || "",
      actualRole: data.role || role,
      displayName:
        data.full_name ||
        (role === "DIRECTORATE"
          ? data.directorate.name
          : "Central Administration"),
      role: role,
      directorateId:
        role === "DIRECTORATE" ? data.directorate.id : null,
      directorateName:
        role === "DIRECTORATE"
          ? data.directorate.name
          : "Central Administration",
      departmentId: data.department ? data.department.id : null,
      departmentName: data.department ? data.department.name : "",
      branchId: data.branch ? data.branch.id : null,
      branchName: data.branch ? data.branch.name : "",
      subBranchId: data.sub_branch ? data.sub_branch.id : null,
      subBranchName: data.sub_branch ? data.sub_branch.name : "",
      permissions: data.permissions || {}
    };
  }

  // --------------------------------------------------
  // Current user
  // --------------------------------------------------

  async function getCurrentUser() {
    try {
      var data = await window.NEAApi.get("/employees/auth/me/");

      currentUser = mapBackendUser(data);

      return currentUser;
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        currentUser = null;
        return null;
      }

      throw error;
    }
  }

  // --------------------------------------------------
  // Login
  // --------------------------------------------------

  async function authenticate(username, password, selectedRole) {
    var uname = String(username || "").trim();
    var pwd = String(password || "");
    var portal = selectedRole
      ? String(selectedRole).toLowerCase()
      : "";

    if (!uname || !pwd) {
      return {
        ok: false,
        error: "Please enter both username and password."
      };
    }

    try {
      // Authenticate against Django.
      await window.NEAApi.post("/employees/auth/login/", {
        username: uname,
        password: pwd
      });

      // Fetch the authenticated user's actual role.
      var data = await window.NEAApi.get("/employees/auth/me/");
      var user = mapBackendUser(data);

      if (!user) {
        await window.NEAApi.post("/employees/auth/logout/", {});
        return {
          ok: false,
          error:
            "Your account does not have a valid portal role. Contact the system administrator."
        };
      }

      // Validate the selected login portal.
      var expectedRole = null;

      if (portal === "admin") {
        expectedRole = "ADMIN";
      } else if (portal === "directorate") {
        expectedRole = "DIRECTORATE";
      }

      if (expectedRole && user.role !== expectedRole) {
        await window.NEAApi.post("/employees/auth/logout/", {});

        return {
          ok: false,
          error:
            user.role === "ADMIN"
              ? "This account belongs to Admin Portal. Please select 'प्रशासन (Admin Portal)'."
              : "This account belongs to Directorate Portal. Please select 'निर्देशनालय (Directorate Portal)'."
        };
      }

      currentUser = user;

      return {
        ok: true,
        user: user
      };
    } catch (error) {
      currentUser = null;

      return {
        ok: false,
        error:
          error.message ||
          "Unable to sign in. Please check your connection and try again."
      };
    }
  }

  // --------------------------------------------------
  // Logout
  // --------------------------------------------------

  async function logout() {
    try {
      await window.NEAApi.post("/employees/auth/logout/", {});
    } catch (error) {
      console.error("Logout request failed:", error);
    } finally {
      clearSession();
      window.location.href = "index.html";
    }
  }

  // --------------------------------------------------
  // Role-based redirects
  // --------------------------------------------------

  function redirectByRole(user) {
    if (!user) {
      window.location.href = "index.html";
      return;
    }

    if (user.role === "ADMIN") {
      window.location.href = "dashboard.html";
    } else if (user.role === "DIRECTORATE") {
      window.location.href = "directorate.html";
    } else {
      window.location.href = "index.html";
    }
  }

  // --------------------------------------------------
  // Protected page authentication
  // --------------------------------------------------

  async function requireAuth(allowedRoles) {
    var user;

    try {
      user = await getCurrentUser();
    } catch (error) {
      console.error("Unable to verify authentication:", error);

      if (window.NEAUI && window.NEAUI.showToast) {
        window.NEAUI.showToast(
          "Unable to connect to the server. Please try again.",
          "error"
        );
      }

      return null;
    }

    if (!user) {
      clearSession();
      window.location.href = "index.html?reason=auth";
      return null;
    }

    if (
      allowedRoles &&
      allowedRoles.length > 0 &&
      allowedRoles.indexOf(user.role) === -1
    ) {
      window.location.href =
        user.role === "ADMIN"
          ? "dashboard.html?denied=1"
          : "directorate.html?denied=1";

      return null;
    }

    renderSidebar(user);

    return user;
  }

  // --------------------------------------------------
  // Shared sidebar
  // Existing navigation and layout preserved.
  // --------------------------------------------------

  function renderSidebar(user) {
    var aside = document.getElementById("appSidebar");
    if (!aside) return;

    var currentPage =
      window.location.pathname.split("/").pop() || "dashboard.html";

    var navItems =
      user.role === "ADMIN"
        ? [
            { href: "dashboard.html", label: "Dashboard" },
            { href: "admin.html", label: "Directorate Accounts" },
            { href: "create-directorate.html", label: "Create Directorate" },
            { href: "org-management.html", label: "Organization Management" },
            { href: "employees.html", label: "Employee Management" },
            { href: "foreign-visits.html", label: "Foreign Visits" },
            { href: "employee-bi.html", label: "Employee BI" },
            { href: "insights.html", label: "Reports & Analytics" },
            { href: "activity-logs.html", label: "Activity Logs" },
            { href: "settings.html", label: "Settings" }
          ]
        : [
            { href: "directorate.html", label: "Dashboard" },
            { href: "my-organization.html", label: "My Organization" },
            { href: "employees.html", label: "Employees" },
            { href: "foreign-visits.html", label: "Foreign Visits" },
            { href: "employee-bi.html", label: "Employee BI" },
            { href: "insights.html", label: "Reports" },
            { href: "settings.html", label: "Profile / Settings" }
          ];

    var linksHtml = navItems
      .map(function (item) {
        var cls = item.href === currentPage ? ' class="active"' : "";

        return (
          '<a href="' +
          item.href +
          '"' +
          cls +
          ">" +
          Store.escapeHtml(item.label) +
          "</a>"
        );
      })
      .join("");

    var roleSubtitle =
      user.role === "ADMIN"
        ? "प्रशासन (Admin)"
        : "निर्देशनालय (Directorate)";

    var dashboardHref =
      user.role === "ADMIN" ? "dashboard.html" : "directorate.html";

    aside.innerHTML =
      "<div>" +
      '<div class="logo">' +
      '<a class="logo-link" href="' +
      dashboardHref +
      '" title="Go to dashboard">' +
      '<img src="assets/nea-emblem.png" alt="Nepal Electricity Authority logo" />' +
      "<div><h2>NEA Portal</h2><span>Foreign Visit System</span></div>" +
      "</a>" +
      '<button type="button" class="sidebar-close-btn" id="btnCloseSidebar" aria-label="Close navigation">&times;</button>' +
      "</div>" +
      '<div class="sidebar-user">' +
      "<strong>" +
      Store.escapeHtml(user.displayName) +
      "</strong>" +
      "<span>" +
      Store.escapeHtml(roleSubtitle) +
      " • @" +
      Store.escapeHtml(user.username) +
      "</span>" +
      "</div>" +
      '<nav class="menu">' +
      linksHtml +
      "</nav>" +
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

      var sidebarHovered = false;

      toggleBtn.addEventListener("click", function () {
        setSidebarOpen(!aside.classList.contains("open"));
      });

      // Hover to open: sidebar slides out when hovering the hamburger button.
      toggleBtn.addEventListener("mouseenter", function () {
        setSidebarOpen(true);
      });
      toggleBtn.addEventListener("mouseleave", function () {
        window.setTimeout(function () {
          if (!sidebarHovered && aside.classList.contains("open")) {
            setSidebarOpen(false);
          }
        }, 250);
      });

      aside.addEventListener("mouseenter", function () {
        sidebarHovered = true;
      });
      aside.addEventListener("mouseleave", function () {
        sidebarHovered = false;
        setSidebarOpen(false);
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
        if (window.NEAUI && window.NEAUI.confirmDialog) {
          window.NEAUI.confirmDialog(
            "Log Out",
            "Do you want to log out?",
            function () {
              logout();
            },
            { confirmLabel: "Log Out", confirmClass: "btn-danger" }
          );
          return;
        }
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

  // --------------------------------------------------
  // Change password
  // Existing modal design preserved.
  // --------------------------------------------------

  function getPasswordError(error) {
    var data = error.data;

    if (data) {
      if (typeof data.detail === "string") return data.detail;
      if (typeof data.error === "string") return data.error;
      if (typeof data.message === "string") return data.message;

      if (data.errors && typeof data.errors === "object") {
        return Object.keys(data.errors)
          .map(function (key) {
            var value = data.errors[key];
            return Array.isArray(value) ? value.join(" ") : String(value);
          })
          .join(" ");
      }

      var messages = Object.keys(data)
        .map(function (key) {
          var value = data[key];
          return Array.isArray(value) ? value.join(" ") : String(value);
        })
        .filter(Boolean);

      if (messages.length) return messages.join(" ");
    }

    return error.message || "Unable to update password. Please try again.";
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
        '<div class="form-group"><label for="ownCurrentPwd">Current Password <span class="required-star" aria-hidden="true">*</span></label>' +
        '<input id="ownCurrentPwd" type="password" required /></div>' +
        '<div class="form-group"><label for="ownNewPwd">New Password (min 8 characters) <span class="required-star" aria-hidden="true">*</span></label>' +
        '<input id="ownNewPwd" type="password" minlength="8" required /></div>' +
        '<div class="form-group"><label for="ownConfirmPwd">Confirm New Password <span class="required-star" aria-hidden="true">*</span></label>' +
        '<input id="ownConfirmPwd" type="password" minlength="8" required /></div>' +
        '<div class="form-actions" style="justify-content:flex-end;">' +
        '<button type="button" class="btn btn-light" data-close-modal="ownPasswordModal">Cancel</button>' +
        '<button type="submit" class="btn">Update Password</button>' +
        "</div></form></div>";

      document.body.appendChild(existing);
    }

    if (window.NEAUI && typeof window.NEAUI.initPasswordToggles === "function") {
      window.NEAUI.initPasswordToggles(existing);
    }

    var msgBox = document.getElementById("ownPwdMsg");
    msgBox.hidden = true;

    var form = document.getElementById("ownPwdForm");
    form.reset();

    var cloned = form.cloneNode(true);
    form.parentNode.replaceChild(cloned, form);

    cloned.addEventListener("submit", async function (e) {
      e.preventDefault();

      var currentPwd = document.getElementById("ownCurrentPwd").value;
      var newPwd = document.getElementById("ownNewPwd").value;
      var confirmPwd = document.getElementById("ownConfirmPwd").value;
      var msg = document.getElementById("ownPwdMsg");
      var submitBtn = cloned.querySelector('button[type="submit"]');

      var pwdChecks = [
        { field: "ownCurrentPwd", valid: !!currentPwd, message: "Current Password is required." },
        { field: "ownNewPwd", valid: !!newPwd, message: "New Password is required." },
        { field: "ownConfirmPwd", valid: !!confirmPwd, message: "Confirm New Password is required." }
      ];
      if (newPwd && newPwd.length < 8) {
        pwdChecks.push({
          field: "ownNewPwd",
          valid: false,
          message: "New password must be at least 8 characters."
        });
      }
      if (newPwd && confirmPwd && newPwd !== confirmPwd) {
        pwdChecks.push({
          field: "ownConfirmPwd",
          valid: false,
          message: "New password and confirmation do not match."
        });
      }
      if (window.NEAUI && window.NEAUI.validateFields) {
        var pwdCheck = window.NEAUI.validateFields(pwdChecks, cloned);
        if (!pwdCheck.ok) {
          msg.className = "form-message error";
          msg.textContent = pwdCheck.message;
          msg.hidden = false;
          return;
        }
      } else if (newPwd.length < 8) {
        msg.className = "form-message error";
        msg.textContent = "New password must be at least 8 characters.";
        msg.hidden = false;
        return;
      } else if (newPwd !== confirmPwd) {
        msg.className = "form-message error";
        msg.textContent = "New password and confirmation do not match.";
        msg.hidden = false;
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = "Updating...";

      try {
        await window.NEAApi.post("/employees/auth/change-password/", {
          old_password: currentPwd,
          new_password: newPwd,
          confirm_password: confirmPwd
        });

        window.NEAUI.closeModal("ownPasswordModal");
        window.NEAUI.showToast(
          "Password updated successfully.",
          "success"
        );
      } catch (error) {
        msg.className = "form-message error";
        msg.textContent = getPasswordError(error);
        msg.hidden = false;
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Update Password";
      }
    });

    window.NEAUI.openModal("ownPasswordModal");
  }

  // --------------------------------------------------
  // Login page initialization
  // --------------------------------------------------

  window.addEventListener("DOMContentLoaded", function () {
    var loginForm = document.getElementById("loginForm");
    if (!loginForm) return;

    var loginMsg = document.getElementById("loginMessage");
    var submitBtn = loginForm.querySelector('button[type="submit"]');

    var params = new URLSearchParams(window.location.search);

    if (params.get("reason") === "auth" && loginMsg) {
      loginMsg.className = "form-message error";
      loginMsg.textContent =
        "Please sign in to access the NEA Foreign Visit Portal.";
      loginMsg.hidden = false;
    }

    if (params.get("denied") === "1" && loginMsg) {
      loginMsg.className = "form-message error";
      loginMsg.textContent =
        "You do not have permission to access that page.";
      loginMsg.hidden = false;
    }

    // Note: We intentionally do NOT auto-redirect to the dashboard here.
    // Opening the backend root (localhost:8000/) should always show the login
    // page. Users who are already logged in can navigate directly to
    // dashboard.html / directorate.html, or log in again from this page.

    loginForm.addEventListener("submit", async function (e) {
      e.preventDefault();

      var roleEl = document.getElementById("role");
      var selectedRole = roleEl ? roleEl.value : "";
      var username = document.getElementById("username").value;
      var password = document.getElementById("password").value;

      if (window.NEAUI && window.NEAUI.validateFields) {
        var loginCheck = window.NEAUI.validateFields(
          [
            { field: "username", valid: !!username.trim(), message: "Username is required." },
            { field: "password", valid: !!password, message: "Password is required." }
          ],
          loginForm
        );
        if (!loginCheck.ok) {
          if (loginMsg) {
            loginMsg.className = "form-message error";
            loginMsg.textContent = loginCheck.message;
            loginMsg.hidden = false;
          }
          return;
        }
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "Signing In...";
      }

      if (loginMsg) {
        loginMsg.hidden = true;
      }

      var result = await authenticate(
        username,
        password,
        selectedRole
      );

      if (!result.ok) {
        if (loginMsg) {
          loginMsg.className = "form-message error";
          loginMsg.textContent = result.error;
          loginMsg.hidden = false;
        }

        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = "Sign In";
        }
        if (
          window.NEAUI &&
          window.NEAUI.focusFirstApiError &&
          result &&
          result.data &&
          !window.NEAUI.focusFirstApiError(result, {
            username: "username",
            password: "password",
            role: "role"
          })
        ) {
          // Fall back to the most likely field when the API only returns a
          // generic credential error.
        }
        if (window.NEAUI && window.NEAUI.focusField) {
          var focusId = /password/i.test(result.error || "") ? "password" : "username";
          window.NEAUI.focusField(focusId);
        }

        return;
      }

      redirectByRole(result.user);
    });
  });

  // --------------------------------------------------
  // Public authentication interface
  // --------------------------------------------------

  window.NEAAuth = {
    getCurrentUser: getCurrentUser,
    authenticate: authenticate,
    logout: logout,
    requireAuth: requireAuth,
    redirectByRole: redirectByRole
  };

})(window);
