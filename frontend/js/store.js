// Centralized client-side store and helpers for the NEA Foreign Visit Portal.
// Structured to mirror the Django models (Directorate/User, Employee, ForeignVisit, ActivityLog)
// until connected to the Django + PostgreSQL backend.

(function (window) {
  "use strict";

  var STORAGE_KEY = "nea_fvms_data_v3";
  var SESSION_KEY = "nea_fvms_session_v1";

  // Deterministic lightweight hash so passwords are never stored in plain text
  // even when opened directly over file:// where crypto.subtle may be unavailable.
  function hashPassword(plain) {
    var str = "nea_fvms_salt_2082::" + String(plain || "");
    var h1 = 0xdeadbeef;
    var h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return "hash$" + (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }

  function createSeedData() {
    var users = [
      {
        id: 1,
        username: "admin",
        displayName: "NEA Central Administration",
        role: "ADMIN",
        directorateId: null,
        passwordHash: hashPassword("admin123"),
        isActive: true,
        createdAt: "2026-01-01T08:00:00Z"
      }
    ];

    return {
      directorates: [
        {
          id: 1,
          name: "Transmission Directorate",
          code: "TD",
          username: "transmission",
          passwordHash: hashPassword("nea@123"),
          isActive: true,
          createdAt: "2026-01-12T09:15:00Z"
        }
      ],
      users: users,
      employees: [],
      foreignVisits: [],
      activityLogs: []
    };
  }

  function loadData() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw);
      }
    } catch (e) {
      // Fallback to fresh seed if localStorage is unavailable or malformed
    }
    var seeded = createSeedData();
    saveData(seeded);
    return seeded;
  }

  function saveData(data) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      // Ignore storage quota errors in restricted modes
    }
  }

  function resetDemoData() {
    var seeded = createSeedData();
    saveData(seeded);
    return seeded;
  }

  function nextId(list) {
    var max = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id > max) max = list[i].id;
    }
    return max + 1;
  }

  function addActivityLog(user, action, description) {
    var data = loadData();
    data.activityLogs.unshift({
      id: nextId(data.activityLogs),
      user: user ? user.username : "system",
      role: user ? user.role : "SYSTEM",
      action: action,
      description: description,
      timestamp: new Date().toISOString()
    });
    saveData(data);
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function todayIso() {
    var d = new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function getVisitStatus(visit) {
    var today = todayIso();
    if (visit.visit_from > today) return "Upcoming";
    if (visit.visit_to < today) return "Completed";
    return "Ongoing";
  }

  function formatDateTime(iso) {
    if (!iso) return "-";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return d.toLocaleString("en-GB", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  function formatDate(iso) {
    if (!iso) return "-";
    return iso;
  }

  /**
   * Convert Gregorian ISO date (YYYY-MM-DD) to exact Bikram Sambat (BS) date.
   * Delegates to window.NepaliDateLib (SandipGhimire/Nepali-Date-Library, 1976-2100 BS).
   */
  function adToBs(iso) {
    if (!iso || typeof iso !== "string") return null;
    if (window.NepaliDateLib && window.NepaliDateLib.adToBsInfo) {
      return window.NepaliDateLib.adToBsInfo(iso);
    }
    return null;
  }

  /**
   * Convert Bikram Sambat date (YYYY-MM-DD BS) to Gregorian ISO date (YYYY-MM-DD AD).
   * Delegates to window.NepaliDateLib (SandipGhimire/Nepali-Date-Library, 1976-2100 BS).
   */
  function bsToAd(bsIso) {
    if (!bsIso || typeof bsIso !== "string") return null;
    if (window.NepaliDateLib && window.NepaliDateLib.BStoAD) {
      return window.NepaliDateLib.BStoAD(bsIso);
    }
    return null;
  }

  /**
   * Derive Nepali Fiscal Year (e.g. "2083/84") from an ISO YYYY-MM-DD date string
   * using exact Bikram Sambat conversion (1 Shrawan = BS month 4 start).
   */
  function deriveNepaliFiscalYear(iso) {
    if (!iso || typeof iso !== "string") return "";
    if (window.NepaliDateLib && window.NepaliDateLib.deriveFiscalYear) {
      var exactFy = window.NepaliDateLib.deriveFiscalYear(iso);
      if (exactFy) return exactFy;
    }
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!match) return "";
    var year = Number(match[1]);
    var month = Number(match[2]);
    var day = Number(match[3]);
    var bsStart = (month > 7 || (month === 7 && day >= 17)) ? year + 57 : year + 56;
    var bsEndShort = String((bsStart + 1) % 100).padStart(2, "0");
    return bsStart + "/" + bsEndShort;
  }

  function parseIsoDateUtc(iso) {
    if (!iso || typeof iso !== "string") return null;
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
    if (!match) return null;
    var y = Number(match[1]);
    var m = Number(match[2]) - 1;
    var d = Number(match[3]);
    var ms = Date.UTC(y, m, d);
    var dt = new Date(ms);
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
    return ms;
  }

  function diffDays(fromIso, toIso) {
    var fromMs = parseIsoDateUtc(fromIso);
    var toMs = parseIsoDateUtc(toIso);
    if (fromMs === null || toMs === null) return null;
    return Math.round((toMs - fromMs) / 86400000);
  }

  function calculateVisitMetrics(visit) {
    var v = visit || {};
    var approvedDep = v.approved_departure_date || v.visit_from || "";
    var approvedArr = v.approved_arrival_date || v.visit_to || "";
    var actualDep = v.actual_departure_date || "";
    var actualArr = v.actual_arrival_date || "";

    var approvedDuration = diffDays(approvedDep, approvedArr);
    var actualDuration = diffDays(actualDep, actualArr);

    var explicitDuration =
      v.duration_days !== undefined && v.duration_days !== null && v.duration_days !== ""
        ? Number(v.duration_days)
        : null;
    if (explicitDuration !== null && (isNaN(explicitDuration) || explicitDuration < 0)) {
      explicitDuration = null;
    }

    // Eligible travel days: use Actual Duration when entered, otherwise fall back to Approved Duration (or explicit duration)
    var eligibleDays = null;
    var eligibleSource = null;
    if (actualDuration !== null && actualDuration >= 0) {
      eligibleDays = actualDuration;
      eligibleSource = "actual";
    } else if (approvedDuration !== null && approvedDuration >= 0) {
      eligibleDays = approvedDuration;
      eligibleSource = "approved";
    } else if (explicitDuration !== null) {
      eligibleDays = explicitDuration;
      eligibleSource = "manual";
    }

    var perDay =
      v.per_day_allowance !== undefined && v.per_day_allowance !== null && v.per_day_allowance !== ""
        ? Number(v.per_day_allowance)
        : null;
    if (perDay !== null && (isNaN(perDay) || perDay < 0)) {
      perDay = null;
    }

    var currency = v.allowance_currency || "USD";
    var estimatedTotal =
      perDay !== null && eligibleDays !== null
        ? Math.round(perDay * eligibleDays * 100) / 100
        : null;

    var durationDiff =
      actualDuration !== null && approvedDuration !== null
        ? actualDuration - approvedDuration
        : null;

    return {
      approvedDuration: approvedDuration,
      actualDuration: actualDuration,
      // Always derive duration from dates when available. A stored/manual
      // duration is only used when no complete date pair exists.
      durationDays: eligibleDays,
      eligibleDays: eligibleDays,
      eligibleSource: eligibleSource,
      dpRate: v.dp_rate || "",
      perDayAllowance: perDay,
      currency: currency,
      estimatedTotal: estimatedTotal,
      durationDiff: durationDiff
    };
  }

  function getScopedEmployees(user, data) {
    var db = data || loadData();
    if (!user) return [];
    if (user.role === "ADMIN") return db.employees.slice();
    return db.employees.filter(function (emp) {
      return emp.directorateId === user.directorateId;
    });
  }

  function getScopedVisits(user, data) {
    var db = data || loadData();
    if (!user) return [];
    if (user.role === "ADMIN") return db.foreignVisits.slice();
    return db.foreignVisits.filter(function (visit) {
      return visit.directorateId === user.directorateId;
    });
  }

  function findEmployeeById(id, data) {
    var db = data || loadData();
    for (var i = 0; i < db.employees.length; i++) {
      if (db.employees[i].id === Number(id)) return db.employees[i];
    }
    return null;
  }

  function findDirectorateById(id, data) {
    var db = data || loadData();
    for (var i = 0; i < db.directorates.length; i++) {
      if (db.directorates[i].id === Number(id)) return db.directorates[i];
    }
    return null;
  }

  function csvCell(val) {
    var str = String(val === null || val === undefined ? "" : val);
    return '"' + str.replace(/"/g, '""') + '"';
  }

  function downloadBlob(filename, mimeType, content) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function exportToCsv(filename, headers, rows) {
    var lines = [headers.map(csvCell).join(",")];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(csvCell).join(","));
    }
    downloadBlob(filename, "text/csv;charset=utf-8;", "\uFEFF" + lines.join("\r\n"));
  }

  function exportToExcel(filename, title, headers, rows) {
    var html =
      '<html><head><meta charset="UTF-8"><style>' +
      "table{border-collapse:collapse;font-family:Arial,sans-serif;font-size:12px;}" +
      "th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}" +
      "th{background:#0f3d73;color:#ffffff;}" +
      "</style></head><body>" +
      "<h3>" + escapeHtml(title) + "</h3>" +
      "<table><thead><tr>" +
      headers.map(function (h) { return "<th>" + escapeHtml(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" +
      rows.map(function (r) {
        return "<tr>" + r.map(function (c) { return "<td>" + escapeHtml(c) + "</td>"; }).join("") + "</tr>";
      }).join("") +
      "</tbody></table></body></html>";
    downloadBlob(filename, "application/vnd.ms-excel;charset=utf-8;", html);
  }

  window.NEAStore = {
    STORAGE_KEY: STORAGE_KEY,
    SESSION_KEY: SESSION_KEY,
    hashPassword: hashPassword,
    loadData: loadData,
    saveData: saveData,
    resetDemoData: resetDemoData,
    nextId: nextId,
    addActivityLog: addActivityLog,
    escapeHtml: escapeHtml,
    todayIso: todayIso,
    getVisitStatus: getVisitStatus,
    formatDateTime: formatDateTime,
    formatDate: formatDate,
    adToBs: adToBs,
    bsToAd: bsToAd,
    deriveNepaliFiscalYear: deriveNepaliFiscalYear,
    diffDays: diffDays,
    calculateVisitMetrics: calculateVisitMetrics,
    getScopedEmployees: getScopedEmployees,
    getScopedVisits: getScopedVisits,
    findEmployeeById: findEmployeeById,
    findDirectorateById: findDirectorateById,
    exportToCsv: exportToCsv,
    exportToExcel: exportToExcel
  };
})(window);
