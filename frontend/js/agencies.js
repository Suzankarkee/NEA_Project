// Centralized Agency Management & Historical Analytics (agencies.html).

(function (window) {
  "use strict";

  var Store = window.NEAStore;
  var Api = window.NEAApi;
  var Charts = window.NEACharts;

  function showMsg(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
  }

  window.addEventListener("DOMContentLoaded", async function () {
    var user = await window.NEAAuth.requireAuth(["ADMIN", "DIRECTORATE"]);
    if (!user) return;

    var isAdmin = user.role === "ADMIN";
    var pill = document.getElementById("agencyRolePill");
    if (pill) {
      pill.textContent = isAdmin ? "Central Master • Admin" : "View & History • " + user.directorateName;
    }

    var addCard = document.getElementById("addAgencyCard");
    if (addCard) addCard.hidden = false;

    var addForm = document.getElementById("addAgencyForm");
    var addMsg = document.getElementById("addAgencyMsg");
    var editForm = document.getElementById("editAgencyForm");
    var editMsg = document.getElementById("editAgencyMsg");
    var addTypeSel = document.getElementById("agencyType");
    var editTypeSel = document.getElementById("editAgencyType");
    var filterTypeSel = document.getElementById("agencyTypeFilter");
    var searchEl = document.getElementById("agencySearch");
    var countryFilterEl = document.getElementById("agencyCountryFilter");
    var tbody = document.getElementById("agenciesTableBody");
    var paginationBox = document.getElementById("agenciesPagination");
    var countBadge = document.getElementById("agencyCountBadge");
    var historyCard = document.getElementById("agencyHistoryCard");

    var agencies = [];
    var agencyTypes = [];
    var currentPage = 1;
    var pageSize = 15;
    var debounceTimer = null;

    function populateTypeSelects() {
      [addTypeSel, editTypeSel].forEach(function (sel) {
        if (!sel) return;
        sel.innerHTML = "";
        agencyTypes.forEach(function (t) {
          var opt = document.createElement("option");
          opt.value = t.value;
          opt.textContent = t.label;
          sel.appendChild(opt);
        });
      });
      if (filterTypeSel) {
        filterTypeSel.innerHTML = '<option value="ALL">All Types</option>';
        agencyTypes.forEach(function (t) {
          var opt = document.createElement("option");
          opt.value = t.value;
          opt.textContent = t.label;
          filterTypeSel.appendChild(opt);
        });
      }
    }

    function renderPagination(meta) {
      if (!meta || meta.total_pages <= 1) {
        paginationBox.hidden = true;
        paginationBox.innerHTML = "";
        return;
      }
      paginationBox.hidden = false;
      paginationBox.innerHTML =
        "<span>Page " + meta.page + " of " + meta.total_pages + " (" + meta.count + " agencies)</span>" +
        '<div class="pagination-controls">' +
        '<button type="button" class="btn btn-light btn-sm" id="agPrevPage"' + (meta.page <= 1 ? " disabled" : "") + ">Previous</button>" +
        '<button type="button" class="btn btn-light btn-sm" id="agNextPage"' + (meta.page >= meta.total_pages ? " disabled" : "") + ">Next</button>" +
        "</div>";
      var prev = document.getElementById("agPrevPage");
      var next = document.getElementById("agNextPage");
      if (prev) prev.addEventListener("click", function () { if (currentPage > 1) { currentPage--; loadAgencies(); } });
      if (next) next.addEventListener("click", function () { if (currentPage < meta.total_pages) { currentPage++; loadAgencies(); } });
    }

    async function loadAgencies() {
      try {
        var payload = await Api.get(
          "/agencies/" +
            Api.buildQuery({
              search: searchEl ? searchEl.value.trim() : "",
              agency_type: filterTypeSel ? filterTypeSel.value : "ALL",
              country: countryFilterEl ? countryFilterEl.value.trim() : "",
              page: currentPage,
              page_size: pageSize
            })
        );
        var parsed = Api.extractResults(payload);
        agencies = parsed.items.map(Api.mapAgency);
        var total = parsed.meta ? parsed.meta.count : agencies.length;
        if (countBadge) countBadge.textContent = total + " agency(ies)";
        renderPagination(parsed.meta);

        if (agencies.length === 0) {
          tbody.innerHTML =
            '<tr><td colspan="8"><div class="empty-state"><strong>No agencies found</strong>' +
            (isAdmin ? "Add a centralized agency above or adjust your search." : "No agencies match your search criteria.") +
            "</div></td></tr>";
          return;
        }

        tbody.innerHTML = agencies
          .map(function (a) {
            var actions =
              '<button type="button" class="btn btn-light btn-sm" data-history-agency="' + a.id + '">History</button>';
            if (isAdmin) {
              actions +=
                ' <button type="button" class="btn btn-light btn-sm" data-edit-agency="' + a.id + '">Edit</button>' +
                ' <button type="button" class="btn btn-danger btn-sm" data-del-agency="' + a.id + '">Delete</button>';
            }
            return (
              "<tr>" +
              "<td><strong>" + Store.escapeHtml(a.name) + "</strong></td>" +
              "<td>" + Store.escapeHtml(a.typeLabel) + "</td>" +
              "<td>" + Store.escapeHtml(a.country || "-") + "</td>" +
              "<td>" + Store.escapeHtml(a.contact_person || a.email || "-") + "</td>" +
              "<td>" + a.visitCount + "</td>" +
              "<td>" + a.employeeCount + "</td>" +
              '<td><span class="badge ' + (a.isActive ? "badge-active" : "badge-inactive") + '">' + (a.isActive ? "Active" : "Inactive") + "</span></td>" +
              '<td><div class="actions-cell">' + actions + "</div></td>" +
              "</tr>"
            );
          })
          .join("");
      } catch (error) {
        if (window.NEAUI) window.NEAUI.showToast(error.message || "Unable to load agencies.", "error");
      }
    }

    async function loadAgencyHistory(id) {
      try {
        var data = await Api.get("/agencies/" + id + "/analytics/");
        var a = data.agency;
        var s = data.summary;

        historyCard.hidden = false;
        document.getElementById("agencyHistoryTitle").textContent = a.name + " — Historical Analytics";
        document.getElementById("agencyProfileBanner").innerHTML =
          "<div><h2>" + Store.escapeHtml(a.name) + "</h2>" +
          '<span class="pill">' + Store.escapeHtml(a.agency_type_label || a.agency_type) + "</span></div>" +
          '<div class="profile-meta-grid">' +
          '<div class="profile-meta-item"><span>Country</span>' + Store.escapeHtml(a.country || "-") + "</div>" +
          '<div class="profile-meta-item"><span>Contact Person</span>' + Store.escapeHtml(a.contact_person || "-") + "</div>" +
          '<div class="profile-meta-item"><span>Email</span>' + Store.escapeHtml(a.email || "-") + "</div>" +
          '<div class="profile-meta-item"><span>Phone</span>' + Store.escapeHtml(a.phone || "-") + "</div>" +
          '<div class="profile-meta-item"><span>Website</span>' + Store.escapeHtml(a.website || "-") + "</div>" +
          '<div class="profile-meta-item"><span>Description</span>' + Store.escapeHtml(a.description || "-") + "</div>" +
          "</div>";

        document.getElementById("agStatVisits").textContent = s.total_visits;
        document.getElementById("agStatDays").textContent = s.total_days;
        document.getElementById("agStatEmployees").textContent = s.unique_employees;
        document.getElementById("agStatCountries").textContent = s.unique_countries;

        Charts.renderTaDaCategories(document.getElementById("agTaDaChart"), data.ta_da_distribution || []);
        Charts.renderVerticalBarChart(
          document.getElementById("agFiscalChart"),
          (data.fiscal_year_stats || []).map(function (r) {
            return { label: r.fiscal_year || "Unknown", value: r.visit_count };
          }),
          { color: "#1d4ed8" }
        );

        var empBox = document.getElementById("agEmployeesBox");
        var emps = data.employees || [];
        if (emps.length === 0) {
          empBox.innerHTML = '<div class="empty-state"><strong>No employees yet</strong>No foreign visits are linked to this agency.</div>';
        } else {
          empBox.innerHTML =
            '<div class="table-box"><table><thead><tr><th>EID</th><th>Employee Name</th><th>Designation</th><th>Working Office</th><th>Visits</th><th>Total Days</th></tr></thead><tbody>' +
            emps
              .map(function (e) {
                return (
                  "<tr>" +
                  '<td><a href="employee-bi.html?id=' + e.id + '" style="color:#0f3d73;font-weight:bold;">' + Store.escapeHtml(e.employee_id) + "</a></td>" +
                  "<td>" + Store.escapeHtml(e.full_name) + "</td>" +
                  "<td>" + Store.escapeHtml(e.designation) + "</td>" +
                  "<td>" + Store.escapeHtml(e.working_office) + "</td>" +
                  "<td>" + e.visit_count + "</td>" +
                  "<td>" + e.total_days + " d</td>" +
                  "</tr>"
                );
              })
              .join("") +
            "</tbody></table></div>";
        }

        var visitBox = document.getElementById("agVisitsBox");
        var visits = data.visits || [];
        if (visits.length === 0) {
          visitBox.innerHTML = '<div class="empty-state"><strong>No visit records</strong>Visits linked to this agency will appear here.</div>';
        } else {
          visitBox.innerHTML =
            '<div class="table-box"><table><thead><tr><th>Fiscal Year</th><th>Employee</th><th>Country</th><th>Sending Office</th><th>Dates</th><th>Duration</th><th>TA / DA</th><th>Purpose</th></tr></thead><tbody>' +
            visits
              .map(function (v) {
                return (
                  "<tr>" +
                  "<td><strong>" + Store.escapeHtml(v.fiscal_year || "-") + "</strong></td>" +
                  "<td>" + Store.escapeHtml((v.employee_eid ? v.employee_eid + " — " : "") + (v.employee_name || "")) + "</td>" +
                  "<td>" + Store.escapeHtml(v.country) + "</td>" +
                  "<td>" + Store.escapeHtml(v.sending_office) + "</td>" +
                  "<td style='white-space:nowrap;'>" + Store.escapeHtml(v.visit_from + " to " + v.visit_to) + "</td>" +
                  "<td>" + Store.escapeHtml(v.duration_days !== null ? v.duration_days + " d" : "-") + "</td>" +
                  "<td>TA: " + Store.escapeHtml(v.ta_provider_label) + "<br />DA: " + Store.escapeHtml(v.da_provider_label) + "</td>" +
                  "<td>" + Store.escapeHtml(v.display_purpose || v.remarks || "-") + "</td>" +
                  "</tr>"
                );
              })
              .join("") +
            "</tbody></table></div>";
        }

        historyCard.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (error) {
        if (window.NEAUI) window.NEAUI.showToast(error.message || "Unable to load agency history.", "error");
      }
    }

    if (addForm && isAdmin) {
      addForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var name = document.getElementById("agencyName").value.trim();
        if (!name) {
          showMsg(addMsg, "error", "Agency name is required.");
          return;
        }
        try {
          await Api.post("/agencies/", {
            name: name,
            agency_type: addTypeSel.value,
            country: document.getElementById("agencyCountry").value.trim(),
            contact_person: document.getElementById("agencyContact").value.trim(),
            email: document.getElementById("agencyEmail").value.trim(),
            phone: document.getElementById("agencyPhone").value.trim(),
            website: document.getElementById("agencyWebsite").value.trim(),
            description: document.getElementById("agencyDescription").value.trim()
          });
          addForm.reset();
          addMsg.hidden = true;
          window.NEAUI.showToast("Agency '" + name + "' added.", "success");
          currentPage = 1;
          await loadAgencies();
        } catch (error) {
          showMsg(addMsg, "error", error.message || "Unable to create agency.");
        }
      });
    }

    if (editForm && isAdmin) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var id = document.getElementById("editAgencyId").value;
        var name = document.getElementById("editAgencyName").value.trim();
        if (!name) {
          showMsg(editMsg, "error", "Agency name is required.");
          return;
        }
        try {
          await Api.put("/agencies/" + id + "/", {
            name: name,
            agency_type: editTypeSel.value,
            country: document.getElementById("editAgencyCountry").value.trim(),
            contact_person: document.getElementById("editAgencyContact").value.trim(),
            email: document.getElementById("editAgencyEmail").value.trim(),
            phone: document.getElementById("editAgencyPhone").value.trim(),
            website: document.getElementById("editAgencyWebsite").value.trim(),
            is_active: document.getElementById("editAgencyActive").value === "true",
            description: document.getElementById("editAgencyDescription").value.trim()
          });
          window.NEAUI.closeModal("editAgencyModal");
          window.NEAUI.showToast("Agency updated.", "success");
          await loadAgencies();
        } catch (error) {
          showMsg(editMsg, "error", error.message || "Unable to update agency.");
        }
      });
    }

    tbody.addEventListener("click", function (e) {
      var histId = e.target.getAttribute("data-history-agency");
      var editId = e.target.getAttribute("data-edit-agency");
      var delId = e.target.getAttribute("data-del-agency");

      if (histId) {
        loadAgencyHistory(histId);
      } else if (editId && isAdmin) {
        var ag = agencies.find(function (x) { return x.id === Number(editId); });
        if (!ag) return;
        document.getElementById("editAgencyId").value = ag.id;
        document.getElementById("editAgencyName").value = ag.name;
        editTypeSel.value = ag.agency_type;
        document.getElementById("editAgencyCountry").value = ag.country || "";
        document.getElementById("editAgencyContact").value = ag.contact_person || "";
        document.getElementById("editAgencyEmail").value = ag.email || "";
        document.getElementById("editAgencyPhone").value = ag.phone || "";
        document.getElementById("editAgencyWebsite").value = ag.website || "";
        document.getElementById("editAgencyActive").value = ag.isActive ? "true" : "false";
        document.getElementById("editAgencyDescription").value = ag.description || "";
        editMsg.hidden = true;
        window.NEAUI.openModal("editAgencyModal");
      } else if (delId && isAdmin) {
        var delAg = agencies.find(function (x) { return x.id === Number(delId); });
        if (!delAg) return;
        window.NEAUI.confirmDialog(
          "Delete Agency",
          "Delete agency '" + delAg.name + "'?" + (delAg.visitCount > 0 ? " Note: Agencies with linked visits cannot be deleted." : ""),
          async function () {
            try {
              await Api.delete("/agencies/" + delAg.id + "/");
              window.NEAUI.showToast("Agency deleted.", "success");
              await loadAgencies();
            } catch (error) {
              window.NEAUI.showToast(error.message || "Unable to delete agency.", "error");
            }
          }
        );
      }
    });

    document.getElementById("btnCloseAgencyHistory").addEventListener("click", function () {
      historyCard.hidden = true;
    });

    [searchEl, countryFilterEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener("input", function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          currentPage = 1;
          loadAgencies();
        }, 250);
      });
    });
    if (filterTypeSel) {
      filterTypeSel.addEventListener("change", function () {
        currentPage = 1;
        loadAgencies();
      });
    }

    try {
      var opts = await Api.get("/foreign-visits/options/");
      agencyTypes = opts.agency_types || [];
    } catch {
      agencyTypes = [{ value: "OTHER", label: "Other" }];
    }
    populateTypeSelects();
    await loadAgencies();

    var params = new URLSearchParams(window.location.search);
    if (params.get("id")) {
      await loadAgencyHistory(params.get("id"));
    }
  });
})(window);
