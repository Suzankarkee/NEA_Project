  (async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;
    var Api = window.NEAApi;
    var Store = window.NEAStore;
    var users = [];
    var orgCascade = await window.NEAOrgCombo.createCascade({
      dirInputId: "usrDirInput", dirHiddenId: "usrDirId", dirListId: "usrDirList",
      deptInputId: "usrDeptInput", deptHiddenId: "usrDeptId", deptListId: "usrDeptList",
      branchInputId: "usrBranchInput", branchHiddenId: "usrBranchId", branchListId: "usrBranchList",
      subInputId: "usrSubInput", subHiddenId: "usrSubId", subListId: "usrSubList",
      scopeAll: true
    });

    function renderUsers() {
      var q = (document.getElementById("userSearch").value || "").toLowerCase();
      var filtered = users.filter(function (u) {
        return !q || [u.username, u.full_name, u.designation, u.email, u.directorate_name, u.department_name, u.branch_name].some(function (v) {
          return String(v || "").toLowerCase().includes(q);
        });
      });
      document.getElementById("usersTableBody").innerHTML = filtered.map(function (u) {
        var orgParts = [u.directorate_name, u.department_name, u.branch_name, u.sub_branch_name].filter(Boolean);
        var perms = [
          u.can_manage_employees ? "Emp" : "",
          u.can_manage_visits ? "Visits" : "",
          u.can_export_reports ? "Reports" : "",
          u.can_manage_org ? "Org" : ""
        ].filter(Boolean).join(", ");
        return "<tr>" +
          "<td><strong>@" + Store.escapeHtml(u.username) + "</strong></td>" +
          "<td>" + Store.escapeHtml(u.full_name || "—") + "<br><small>" + Store.escapeHtml([u.designation, u.email, u.phone].filter(Boolean).join(" • ") || "No personnel info") + "</small></td>" +
          "<td><span class='badge'>" + Store.escapeHtml(u.role) + "</span></td>" +
          "<td>" + Store.escapeHtml(orgParts.join(" → ") || "Central Administration") + "</td>" +
          "<td><small>" + Store.escapeHtml(perms || "Read-only") + "</small></td>" +
          "<td><span class='badge " + (u.is_active ? "badge-success" : "badge-muted") + "'>" + (u.is_active ? "Active" : "Inactive") + "</span></td>" +
          "<td>" +
            "<button class='btn btn-light btn-sm' data-edit-user='" + u.id + "'>Edit</button> " +
            "<button class='btn btn-light btn-sm' data-reset-pwd='" + u.id + "'>Reset Pwd</button> " +
            "<button class='btn btn-light btn-sm' data-toggle-user='" + u.id + "'>" + (u.is_active ? "Deactivate" : "Activate") + "</button>" +
          "</td></tr>";
      }).join("") || "<tr><td colspan='7'>No users found.</td></tr>";
    }

    async function loadUsers() {
      users = await Api.get("/employees/users/");
      renderUsers();
    }

    document.getElementById("usrRole").addEventListener("change", function () {
      document.getElementById("usrOrgSection").hidden = this.value === "ADMIN";
    });

    document.getElementById("btnNewUser").addEventListener("click", function () {
      document.getElementById("editUserId").value = "";
      document.getElementById("userModalTitle").textContent = "Create User Account";
      document.getElementById("usrPasswordGroup").hidden = false;
      document.getElementById("usrPassword").required = true;
      document.getElementById("userForm").reset();
      document.getElementById("usrOrgSection").hidden = false;
      orgCascade.setSelection({});
      window.NEAUI.openModal("userModal");
    });

    document.addEventListener("click", async function (e) {
      var editBtn = e.target.closest("[data-edit-user]");
      if (editBtn) {
        var u = users.find(function (x) { return x.id === Number(editBtn.getAttribute("data-edit-user")); });
        if (!u) return;
        document.getElementById("editUserId").value = u.id;
        document.getElementById("userModalTitle").textContent = "Edit User: @" + u.username;
        document.getElementById("usrPasswordGroup").hidden = true;
        document.getElementById("usrPassword").required = false;
        document.getElementById("usrUsername").value = u.username;
        document.getElementById("usrRole").value = u.role || "DIRECTORATE";
        document.getElementById("usrFullName").value = u.full_name || "";
        document.getElementById("usrDesignation").value = u.designation || "";
        document.getElementById("usrEmail").value = u.email || "";
        document.getElementById("usrPhone").value = u.phone || "";
        document.getElementById("permEmp").checked = !!u.can_manage_employees;
        document.getElementById("permVisit").checked = !!u.can_manage_visits;
        document.getElementById("permExport").checked = !!u.can_export_reports;
        document.getElementById("permOrg").checked = !!u.can_manage_org;
        document.getElementById("usrOrgSection").hidden = u.role === "ADMIN";
        await orgCascade.setSelection({
          directorate: u.directorate, directorateName: u.directorate_name,
          department: u.department, departmentName: u.department_name,
          branch: u.branch, branchName: u.branch_name,
          subBranch: u.sub_branch, subBranchName: u.sub_branch_name
        });
        window.NEAUI.openModal("userModal");
      }
      var pwdBtn = e.target.closest("[data-reset-pwd]");
      if (pwdBtn) {
        document.getElementById("resetUserId").value = pwdBtn.getAttribute("data-reset-pwd");
        document.getElementById("resetPwdForm").reset();
        window.NEAUI.openModal("resetPwdModal");
      }
      var togBtn = e.target.closest("[data-toggle-user]");
      if (togBtn) {
        var target = users.find(function (x) { return x.id === Number(togBtn.getAttribute("data-toggle-user")); });
        if (!target) return;
        await Api.patch("/employees/users/" + target.id + "/", { is_active: !target.is_active });
        window.NEAUI.showToast("Updated user status.", "success");
        await loadUsers();
      }
    });

    document.getElementById("userForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var id = document.getElementById("editUserId").value;
      var sel = orgCascade.getSelection();
      var payload = {
        username: document.getElementById("usrUsername").value.trim(),
        role: document.getElementById("usrRole").value,
        full_name: document.getElementById("usrFullName").value.trim(),
        designation: document.getElementById("usrDesignation").value.trim(),
        email: document.getElementById("usrEmail").value.trim(),
        phone: document.getElementById("usrPhone").value.trim(),
        directorate: sel.directorate || null,
        department: sel.department || null,
        branch: sel.branch || null,
        sub_branch: sel.sub_branch || null,
        can_manage_employees: document.getElementById("permEmp").checked,
        can_manage_visits: document.getElementById("permVisit").checked,
        can_export_reports: document.getElementById("permExport").checked,
        can_manage_org: document.getElementById("permOrg").checked
      };
      if (!id) payload.password = document.getElementById("usrPassword").value;
      try {
        if (id) await Api.patch("/employees/users/" + id + "/", payload);
        else await Api.post("/employees/users/", payload);
        window.NEAUI.closeModal("userModal");
        window.NEAUI.showToast("User saved.", "success");
        await loadUsers();
      } catch (err) {
        var msg = document.getElementById("userModalMsg");
        msg.textContent = err.message || "Failed to save user.";
        msg.className = "form-message error";
        msg.hidden = false;
      }
    });

    document.getElementById("resetPwdForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var id = document.getElementById("resetUserId").value;
      await Api.post("/employees/users/" + id + "/reset-password/", {
        new_password: document.getElementById("resetNewPwd").value,
        confirm_password: document.getElementById("resetConfirmPwd").value
      });
      window.NEAUI.closeModal("resetPwdModal");
      window.NEAUI.showToast("Password reset.", "success");
    });

    document.getElementById("userSearch").addEventListener("input", window.NEAUI.debounce(renderUsers, 180));
    await loadUsers();
  })();
