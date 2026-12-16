// Admin-only Activity Logs page (activity-logs.html).

(function (window) {
  "use strict";

  var Store = window.NEAStore;

  function matchesCategory(action, category) {
    if (category === "ALL") return true;
    if (category === "DIRECTORATE") return action.indexOf("DIRECTORATE") !== -1;
    if (category === "PASSWORD") return action.indexOf("PASSWORD") !== -1;
    if (category === "EMPLOYEE") return action.indexOf("EMPLOYEE") !== -1;
    if (category === "VISIT") return action.indexOf("VISIT") !== -1;
    if (category === "AUTH") return action === "LOGIN" || action === "LOGOUT";
    return true;
  }

  window.addEventListener("DOMContentLoaded", function () {
    var user = window.NEAAuth.requireAuth(["ADMIN"]);
    if (!user) return;

    var searchEl = document.getElementById("logSearch");
    var categoryEl = document.getElementById("logCategoryFilter");
    var bodyEl = document.getElementById("activityLogsBody");
    var countBadge = document.getElementById("logCountBadge");

    function renderLogs() {
      var db = Store.loadData();
      var q = searchEl ? searchEl.value.trim().toLowerCase() : "";
      var cat = categoryEl ? categoryEl.value : "ALL";

      var filtered = db.activityLogs.filter(function (log) {
        if (!matchesCategory(log.action, cat)) return false;
        if (!q) return true;
        return (
          log.user.toLowerCase().indexOf(q) !== -1 ||
          log.action.toLowerCase().indexOf(q) !== -1 ||
          log.description.toLowerCase().indexOf(q) !== -1
        );
      });

      if (countBadge) countBadge.textContent = filtered.length + " event(s)";

      if (filtered.length === 0) {
        bodyEl.innerHTML =
          '<tr><td colspan="5"><div class="empty-state"><strong>No activity logs match</strong>System actions will be recorded here automatically.</div></td></tr>';
        return;
      }

      bodyEl.innerHTML = filtered
        .map(function (log) {
          return (
            "<tr>" +
            "<td><strong>@" + Store.escapeHtml(log.user) + "</strong></td>" +
            "<td>" + Store.escapeHtml(log.role) + "</td>" +
            '<td><span class="badge badge-role">' + Store.escapeHtml(log.action) + "</span></td>" +
            "<td>" + Store.escapeHtml(log.description) + "</td>" +
            "<td style='white-space:nowrap;color:#64748b;'>" + Store.escapeHtml(Store.formatDateTime(log.timestamp)) + "</td>" +
            "</tr>"
          );
        })
        .join("");
    }

    if (searchEl) searchEl.addEventListener("input", renderLogs);
    if (categoryEl) categoryEl.addEventListener("change", renderLogs);
    renderLogs();
  });
})(window);
