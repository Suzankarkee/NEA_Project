  (async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;
    var Api = window.NEAApi;

    document.getElementById("profUsername").value = "@" + user.username;
    var orgParts = [user.directorateName, user.departmentName, user.branchName, user.subBranchName].filter(Boolean);
    document.getElementById("profOrgUnit").value = orgParts.join(" → ") || "Central Administration";
    document.getElementById("profFullName").value = user.fullName || "";
    document.getElementById("profDesignation").value = user.designation || "";
    document.getElementById("profEmail").value = user.email || "";
    document.getElementById("profPhone").value = user.phone || "";

    document.getElementById("profileForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var msg = document.getElementById("profileMsg");
      var emailVal = document.getElementById("profEmail").value.trim();
      if (emailVal && !/^[A-Za-z0-9._%+-]+@nea\.org\.np$/i.test(emailVal)) {
        msg.textContent = "Official email must end with @nea.org.np (e.g. name@nea.org.np).";
        msg.className = "form-message error";
        msg.hidden = false;
        return;
      }
      try {
        await Api.patch("/employees/auth/profile/", {
          full_name: document.getElementById("profFullName").value.trim(),
          designation: document.getElementById("profDesignation").value.trim(),
          email: emailVal,
          phone: document.getElementById("profPhone").value.trim()
        });
        msg.textContent = "Personnel information updated.";
        msg.className = "form-message success";
        msg.hidden = false;
      } catch (err) {
        msg.textContent = err.message || "Update failed.";
        msg.className = "form-message error";
        msg.hidden = false;
      }
    });

    document.getElementById("pwdForm").addEventListener("submit", async function (e) {
      e.preventDefault();
      var msg = document.getElementById("pwdMsg");
      try {
        await Api.post("/employees/auth/change-password/", {
          old_password: document.getElementById("oldPwd").value,
          new_password: document.getElementById("newPwd").value,
          confirm_password: document.getElementById("confPwd").value
        });
        document.getElementById("pwdForm").reset();
        msg.textContent = "Password updated successfully.";
        msg.className = "form-message success";
        msg.hidden = false;
      } catch (err) {
        msg.textContent = err.message || "Password change failed.";
        msg.className = "form-message error";
        msg.hidden = false;
      }
    });
  })();
