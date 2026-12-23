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
      pill.textContent = "Agencies";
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
    var statusFilterEl = document.getElementById("agencyStatusFilter");
    var pageSizeEl = document.getElementById("agencyPageSize");
    var tbody = document.getElementById("agenciesTableBody");
    var paginationBox = document.getElementById("agenciesPagination");
    var countBadge = document.getElementById("agencyCountBadge");
    var historyCard = document.getElementById("agencyHistoryCard");

    var agencies = [];
    var agencyTypes = [];
    var agencyCountries = [];
    var agencyCountryCodes = {};
    var currentPage = 1;
    var pageSize = 15;
    var debounceTimer = null;
    var sortField = "created_at";
    var sortDir = "desc";

    // ISO country name -> international calling code. Defaults to +977 (Nepal)
    // when a country is not listed.
    var COUNTRY_CALLING_CODES = {
      "Afghanistan": "+93",
      "Albania": "+355",
      "Algeria": "+213",
      "American Samoa": "+1-684",
      "Andorra": "+376",
      "Angola": "+244",
      "Anguilla": "+1-264",
      "Antigua and Barbuda": "+1-268",
      "Argentina": "+54",
      "Armenia": "+374",
      "Aruba": "+297",
      "Australia": "+61",
      "Austria": "+43",
      "Azerbaijan": "+994",
      "Bahamas": "+1-242",
      "Bahrain": "+973",
      "Bangladesh": "+880",
      "Barbados": "+1-246",
      "Belarus": "+375",
      "Belgium": "+32",
      "Belize": "+501",
      "Benin": "+229",
      "Bermuda": "+1-441",
      "Bhutan": "+975",
      "Bolivia": "+591",
      "Bosnia and Herzegovina": "+387",
      "Botswana": "+267",
      "Brazil": "+55",
      "Brunei": "+673",
      "Bulgaria": "+359",
      "Burkina Faso": "+226",
      "Burundi": "+257",
      "Cabo Verde": "+238",
      "Cambodia": "+855",
      "Cameroon": "+237",
      "Canada": "+1",
      "Cayman Islands": "+1-345",
      "Central African Republic": "+236",
      "Chad": "+235",
      "Chile": "+56",
      "China": "+86",
      "Colombia": "+57",
      "Comoros": "+269",
      "Congo": "+242",
      "Costa Rica": "+506",
      "Croatia": "+385",
      "Cuba": "+53",
      "Curaçao": "+599",
      "Cyprus": "+357",
      "Czechia": "+420",
      "Cote d'Ivoire": "+225",
      "Democratic Republic of the Congo": "+243",
      "Denmark": "+45",
      "Djibouti": "+253",
      "Dominica": "+1-767",
      "Dominican Republic": "+1-809",
      "Ecuador": "+593",
      "Egypt": "+20",
      "El Salvador": "+503",
      "Equatorial Guinea": "+240",
      "Eritrea": "+291",
      "Estonia": "+372",
      "Eswatini": "+268",
      "Ethiopia": "+251",
      "Fiji": "+679",
      "Finland": "+358",
      "France": "+33",
      "Gabon": "+241",
      "Gambia": "+220",
      "Georgia": "+995",
      "Germany": "+49",
      "Ghana": "+233",
      "Greece": "+30",
      "Grenada": "+1-473",
      "Guatemala": "+502",
      "Guinea": "+224",
      "Guinea-Bissau": "+245",
      "Guyana": "+592",
      "Haiti": "+509",
      "Honduras": "+504",
      "Hong Kong": "+852",
      "Hungary": "+36",
      "Iceland": "+354",
      "India": "+91",
      "Indonesia": "+62",
      "Iran": "+98",
      "Iraq": "+964",
      "Ireland": "+353",
      "Israel": "+972",
      "Italy": "+39",
      "Jamaica": "+1-876",
      "Japan": "+81",
      "Jordan": "+962",
      "Kazakhstan": "+7",
      "Kenya": "+254",
      "Kiribati": "+686",
      "Kuwait": "+965",
      "Kyrgyzstan": "+996",
      "Laos": "+856",
      "Latvia": "+371",
      "Lebanon": "+961",
      "Lesotho": "+266",
      "Liberia": "+231",
      "Libya": "+218",
      "Liechtenstein": "+423",
      "Lithuania": "+370",
      "Luxembourg": "+352",
      "Macao": "+853",
      "Madagascar": "+261",
      "Malawi": "+265",
      "Malaysia": "+60",
      "Maldives": "+960",
      "Mali": "+223",
      "Malta": "+356",
      "Marshall Islands": "+692",
      "Mauritania": "+222",
      "Mauritius": "+230",
      "Mexico": "+52",
      "Micronesia": "+691",
      "Moldova": "+373",
      "Monaco": "+377",
      "Mongolia": "+976",
      "Montenegro": "+382",
      "Morocco": "+212",
      "Mozambique": "+258",
      "Myanmar": "+95",
      "Namibia": "+264",
      "Nauru": "+674",
      "Nepal": "+977",
      "Netherlands": "+31",
      "New Zealand": "+64",
      "Nicaragua": "+505",
      "Niger": "+227",
      "Nigeria": "+234",
      "North Korea": "+850",
      "North Macedonia": "+389",
      "Norway": "+47",
      "Oman": "+968",
      "Pakistan": "+92",
      "Palau": "+680",
      "Palestine": "+970",
      "Panama": "+507",
      "Papua New Guinea": "+675",
      "Paraguay": "+595",
      "Peru": "+51",
      "Philippines": "+63",
      "Poland": "+48",
      "Portugal": "+351",
      "Qatar": "+974",
      "Réunion": "+262",
      "Romania": "+40",
      "Russia": "+7",
      "Rwanda": "+250",
      "Samoa": "+685",
      "San Marino": "+378",
      "Saudi Arabia": "+966",
      "Senegal": "+221",
      "Serbia": "+381",
      "Seychelles": "+248",
      "Sierra Leone": "+232",
      "Singapore": "+65",
      "Slovakia": "+421",
      "Slovenia": "+386",
      "Solomon Islands": "+677",
      "Somalia": "+252",
      "South Africa": "+27",
      "South Korea": "+82",
      "South Sudan": "+211",
      "Spain": "+34",
      "Sri Lanka": "+94",
      "Sudan": "+249",
      "Suriname": "+597",
      "Sweden": "+46",
      "Switzerland": "+41",
      "Syria": "+963",
      "Taiwan": "+886",
      "Tajikistan": "+992",
      "Tanzania": "+255",
      "Thailand": "+66",
      "Timor-Leste": "+670",
      "Togo": "+228",
      "Tonga": "+676",
      "Trinidad and Tobago": "+1-868",
      "Tunisia": "+216",
      "Turkey": "+90",
      "Turkmenistan": "+993",
      "Uganda": "+256",
      "Ukraine": "+380",
      "United Arab Emirates": "+971",
      "United Kingdom": "+44",
      "United States": "+1",
      "Uruguay": "+598",
      "Uzbekistan": "+998",
      "Vanuatu": "+678",
      "Vatican City": "+379",
      "Venezuela": "+58",
      "Vietnam": "+84",
      "Yemen": "+967",
      "Zambia": "+260",
      "Zimbabwe": "+263",
      "Antarctica": "+672",
      "Bonaire, Sint Eustatius and Saba": "+599",
      "Bouvet Island": "+47",
      "British Indian Ocean Territory": "+246",
      "British Virgin Islands": "+1-284",
      "Christmas Island": "+61",
      "Cocos (Keeling) Islands": "+61",
      "Cook Islands": "+682",
      "Falkland Islands": "+500",
      "Faroe Islands": "+298",
      "French Guiana": "+594",
      "French Polynesia": "+689",
      "French Southern Territories": "+262",
      "Gibraltar": "+350",
      "Greenland": "+299",
      "Guadeloupe": "+590",
      "Guam": "+1-671",
      "Guernsey": "+44",
      "Heard Island and McDonald Islands": "+61",
      "Isle of Man": "+44",
      "Jersey": "+44",
      "Kosovo": "+383",
      "Martinique": "+596",
      "Mayotte": "+262",
      "Montserrat": "+1-664",
      "New Caledonia": "+687",
      "Niue": "+683",
      "Norfolk Island": "+672",
      "Northern Mariana Islands": "+1-670",
      "Pitcairn Islands": "+64",
      "Puerto Rico": "+1-787",
      "Saint Barthélemy": "+590",
      "Saint Helena, Ascension and Tristan da Cunha": "+290",
      "Saint Kitts and Nevis": "+1-869",
      "Saint Lucia": "+1-758",
      "Saint Martin (French part)": "+590",
      "Saint Pierre and Miquelon": "+508",
      "Saint Vincent and the Grenadines": "+1-784",
      "Sao Tome and Principe": "+239",
      "Sint Maarten (Dutch part)": "+1-721",
      "South Georgia and the South Sandwich Islands": "+500",
      "Svalbard and Jan Mayen": "+47",
      "Tokelau": "+690",
      "Turks and Caicos Islands": "+1-649",
      "Tuvalu": "+688",
      "U.S. Virgin Islands": "+1-340",
      "United States Minor Outlying Islands": "+1",
      "Wallis and Futuna": "+681",
      "Western Sahara": "+212",
      "Åland Islands": "+358"
    };

    function countryCallingCode(country) {
      if (!country) return "+977";
      return COUNTRY_CALLING_CODES[country] || "";
    }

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

    function populateCountrySelects() {
      [document.getElementById("agencyCountry"), document.getElementById("editAgencyCountry")].forEach(function (sel) {
        if (!sel) return;
        var previous = sel.value;
        sel.innerHTML = '<option value="">-- Select Country --</option>';
        agencyCountries.forEach(function (c) {
          var opt = document.createElement("option");
          opt.value = c;
          opt.textContent = c;
          sel.appendChild(opt);
        });
        if (previous && agencyCountries.indexOf(previous) !== -1) {
          sel.value = previous;
        }
        // Auto-fill the matching country calling code whenever the country changes.
        sel.addEventListener("change", function () {
          var codeEl = document.getElementById(sel.id === "agencyCountry" ? "agencyPhoneCode" : "editAgencyPhoneCode");
          if (codeEl) {
            codeEl.value = countryCallingCode(sel.value);
          }
        });
        // Initialize the code for the current selection (e.g. when editing).
        var codeEl = document.getElementById(sel.id === "agencyCountry" ? "agencyPhoneCode" : "editAgencyPhoneCode");
        if (codeEl && sel.value) {
          codeEl.value = countryCallingCode(sel.value);
        }
      });
    }

    function populateCountryFilter() {
      if (!countryFilterEl) return;
      var previous = countryFilterEl.value || "ALL";
      countryFilterEl.innerHTML = '<option value="ALL">All Countries</option>';
      agencyCountries.forEach(function (c) {
        var opt = document.createElement("option");
        opt.value = c;
        opt.textContent = c;
        countryFilterEl.appendChild(opt);
      });
      countryFilterEl.value = previous;
      if (countryFilterEl.value !== previous) {
        countryFilterEl.value = "ALL";
      }
    }

    function orderingParam() {
      return (sortDir === "desc" ? "-" : "") + sortField;
    }

    function updateSortHeaders() {
      var headers = document.querySelectorAll("#agenciesTable th[data-sort]");
      for (var i = 0; i < headers.length; i++) {
        var th = headers[i];
        var active = th.getAttribute("data-sort") === sortField;
        var indicator = th.querySelector(".sort-indicator");
        th.classList.toggle("sorted", active);
        th.setAttribute(
          "aria-sort",
          active ? (sortDir === "asc" ? "ascending" : "descending") : "none"
        );
        if (indicator) {
          indicator.textContent = active ? (sortDir === "asc" ? "\u25B2" : "\u25BC") : "\u21C5";
        }
      }
    }

    function renderPagination(meta) {
      if (!meta) {
        paginationBox.hidden = true;
        paginationBox.innerHTML = "";
        return;
      }
      paginationBox.hidden = false;
      var start = meta.count === 0 ? 0 : (meta.page - 1) * meta.page_size + 1;
      var end = Math.min(meta.page * meta.page_size, meta.count);
      paginationBox.innerHTML =
        "<span>Showing " + start + "\u2013" + end + " of " + meta.count + " " + (meta.count === 1 ? "agency" : "agencies") + "</span>" +
        '<div class="pagination-controls">' +
        '<button type="button" class="btn btn-light btn-sm" id="agPrevPage"' + (meta.page <= 1 ? " disabled" : "") + ">Previous</button>" +
        "<span>Page " + meta.page + " of " + Math.max(meta.total_pages, 1) + "</span>" +
        '<button type="button" class="btn btn-light btn-sm" id="agNextPage"' + (meta.page >= meta.total_pages ? " disabled" : "") + ">Next</button>" +
        "</div>";
      var prev = document.getElementById("agPrevPage");
      var next = document.getElementById("agNextPage");
      if (prev) prev.addEventListener("click", function () { if (currentPage > 1) { currentPage--; loadAgencies(); } });
      if (next) next.addEventListener("click", function () { if (currentPage < meta.total_pages) { currentPage++; loadAgencies(); } });
    }

    async function loadAgencies() {
      try {
        var statusValue = statusFilterEl ? statusFilterEl.value : "ALL";
        var payload = await Api.get(
          "/agencies/" +
            Api.buildQuery({
              search: searchEl ? searchEl.value.trim() : "",
              agency_type: filterTypeSel ? filterTypeSel.value : "ALL",
              country: countryFilterEl ? countryFilterEl.value : "ALL",
              is_active: statusValue === "ACTIVE" ? "true" : (statusValue === "INACTIVE" ? "false" : ""),
              ordering: orderingParam(),
              page: currentPage,
              page_size: pageSize
            })
        );
        var parsed = Api.extractResults(payload);
        if (parsed.meta && parsed.meta.page) currentPage = parsed.meta.page;
        agencies = parsed.items.map(Api.mapAgency);
        var total = parsed.meta ? parsed.meta.count : agencies.length;
        if (countBadge) countBadge.textContent = total + (total === 1 ? " agency" : " agencies");
        renderPagination(parsed.meta);

        if (agencies.length === 0) {
          tbody.innerHTML =
            '<tr><td colspan="10"><div class="empty-state"><strong>No agencies found</strong>' +
            (isAdmin ? "Add a centralized agency above or adjust your search." : "No agencies match your search criteria.") +
            "</div></td></tr>";
          return;
        }

        tbody.innerHTML = agencies
          .map(function (a) {
            var actions =
              '<button type="button" class="btn btn-light btn-sm" data-history-agency="' + a.id + '" title="View agency history and analytics">History</button>';
            if (isAdmin) {
              actions +=
                ' <button type="button" class="btn btn-light btn-sm" data-edit-agency="' + a.id + '" title="Edit agency details">Edit</button>' +
                ' <button type="button" class="btn btn-danger btn-sm" data-del-agency="' + a.id + '" title="Delete agency">Delete</button>';
            }

            var contacts = [];
            if (a.phone) {
              var telHref = "tel:" + String(a.phone).replace(/[^\d+]/g, "");
              contacts.push(
                '<a class="contact-link" href="' + Store.escapeHtml(telHref) + '" title="Call ' + Store.escapeHtml(a.phone) + '">' +
                  Store.escapeHtml(a.phone) +
                  "</a>"
              );
            }
            if (a.email) {
              contacts.push(
                '<a class="contact-link" href="mailto:' + Store.escapeHtml(a.email) + '" title="Email ' + Store.escapeHtml(a.email) + '">' +
                  Store.escapeHtml(a.email) +
                  "</a>"
              );
            }
            var contactCell = contacts.length
              ? '<div class="contact-stack">' + contacts.join("") + "</div>"
              : '<span class="muted-dash">&mdash;</span>';

            return (
              "<tr>" +
              '<td><strong class="agency-name">' + Store.escapeHtml(a.name) + "</strong></td>" +
              '<td><span class="type-pill">' + Store.escapeHtml(a.typeLabel) + "</span></td>" +
              "<td>" + Store.escapeHtml(a.country || "-") + "</td>" +
              "<td style='white-space:nowrap;'>" + Store.escapeHtml(a.createdAt ? Store.formatDateTime(a.createdAt) : "-") + "</td>" +
              "<td>" + contactCell + "</td>" +
              "<td>" + (a.website ? '<a href="' + Store.escapeHtml(a.website) + '" target="_blank" rel="noopener noreferrer" class="contact-link" title="Visit website">' + Store.escapeHtml(a.website) + "</a>" : '<span class="muted-dash">&mdash;</span>') + "</td>" +
              '<td class="num-cell"><span class="count-badge' + (a.visitCount ? "" : " is-zero") + '">' + a.visitCount + "</span></td>" +
              '<td class="num-cell"><span class="count-badge' + (a.employeeCount ? "" : " is-zero") + '">' + a.employeeCount + "</span></td>" +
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

    function agencyFieldIds(prefix) {
      var base = prefix ? "editAgency" : "agency";
      return {
        name: base + "Name",
        type: base + "Type",
        country: base + "Country",
        phoneCode: base + "PhoneCode",
        phone: base + "Phone",
        email: base + "Email",
        website: base + "Website",
        description: base + "Description",
        active: "editAgencyActive"
      };
    }

    function readAgencyPhone(prefix) {
      var ids = agencyFieldIds(prefix);
      var codeEl = document.getElementById(ids.phoneCode);
      var numberEl = document.getElementById(ids.phone);
      return {
        code: codeEl ? codeEl.value.trim() : "",
        number: numberEl ? numberEl.value.trim().replace(/[\s\-().]/g, "") : ""
      };
    }

    function buildAgencyPhone(prefix) {
      var phone = readAgencyPhone(prefix);
      return phone.number ? phone.code + " " + phone.number : "";
    }

    function splitAgencyPhone(value) {
      var raw = String(value || "").trim();
      if (!raw) return { code: "+977", number: "" };
      var match = /^\+([1-9]\d{0,2}(?:-\d{1,4})?)[\s-]+(.+)$/.exec(raw);
      if (match) {
        return {
          code: "+" + match[1],
          number: match[2].replace(/[\s\-().]/g, "")
        };
      }
      return { code: "+977", number: raw.replace(/\D/g, "") };
    }

    function validateAgencyForm(form, prefix) {
      var patterns = window.NEAUI.patterns;
      var ids = agencyFieldIds(prefix);
      var nameEl = document.getElementById(ids.name);
      var typeEl = document.getElementById(ids.type);
      var countryEl = document.getElementById(ids.country);
      var phoneCodeEl = document.getElementById(ids.phoneCode);
      var phoneEl = document.getElementById(ids.phone);
      var emailEl = document.getElementById(ids.email);
      var websiteEl = document.getElementById(ids.website);
      var descEl = document.getElementById(ids.description);
      var activeEl = document.getElementById(ids.active);

      var nameValue = nameEl ? nameEl.value.trim() : "";
      var typeValue = typeEl ? String(typeEl.value || "") : "";
      var countryValue = countryEl ? countryEl.value.trim() : "";
      var phone = readAgencyPhone(prefix);
      var emailValue = emailEl ? emailEl.value.trim() : "";
      var websiteValue = websiteEl ? websiteEl.value.trim() : "";
      var descValue = descEl ? descEl.value.trim() : "";

      var checks = [
        {
          field: nameEl,
          valid: !!nameValue,
          message: "Agency name is required."
        }
      ];
      if (nameValue && !patterns.orgName.test(nameValue)) {
        checks.push({
          field: nameEl,
          valid: false,
          message:
            "Agency name must be 1-255 characters using letters, numbers, spaces or basic punctuation."
        });
      }
      checks.push({
        field: typeEl,
        valid: patterns.agencyType.test(typeValue),
        message: "Select a valid agency type."
      });
      checks.push({
        field: countryEl,
        valid: !!countryValue,
        message: "Please select a country."
      });
      if (countryValue && !patterns.country.test(countryValue)) {
        checks.push({
          field: countryEl,
          valid: false,
          message:
            "Country can contain letters, spaces, periods, apostrophes, commas, hyphens and parentheses only."
        });
      }
      if (phone.code || phone.number) {
        if (!phone.code || !patterns.phoneCode.test(phone.code)) {
          checks.push({
            field: phoneCodeEl,
            valid: false,
            message: "Enter a valid country code starting with + (e.g. +977)."
          });
        }
        if (phone.number && !patterns.phoneNumber.test(phone.number)) {
          checks.push({
            field: phoneEl,
            valid: false,
            message: "Phone number must be 9-11 digits (numbers only)."
          });
        }
      }
      if (emailValue && !patterns.email.test(emailValue)) {
        checks.push({
          field: emailEl,
          valid: false,
          message: "Enter a valid email address (e.g. name@agency.org)."
        });
      }
      if (websiteValue && !patterns.website.test(websiteValue)) {
        checks.push({
          field: websiteEl,
          valid: false,
          message: "Enter a valid website URL starting with http:// or https://."
        });
      }
      if (descValue && (!patterns.longText.test(descValue) || descValue.length > 2000)) {
        checks.push({
          field: descEl,
          valid: false,
          message: "Description must be 2000 characters or fewer without special angle brackets."
        });
      }
      if (activeEl && !patterns.status.test(String(activeEl.value || ""))) {
        checks.push({
          field: activeEl,
          valid: false,
          message: "Select a valid agency status."
        });
      }
      return window.NEAUI.validateFields(checks, form);
    }

    function focusAgencyApiError(error, form, nameId) {
      if (!error || !error.data || typeof error.data !== "object") return;
      var keys = [
        "name",
        "agency_type",
        "country",
        "email",
        "phone",
        "website",
        "description"
      ];
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (!error.data[key]) continue;
        var fieldId =
          form === editForm
            ? key === "name"
              ? nameId
              : "editAgency" + key.charAt(0).toUpperCase() + key.slice(1)
            : "agency" + key.charAt(0).toUpperCase() + key.slice(1);
        var el = document.getElementById(fieldId);
        if (!el) continue;
        var detail = Array.isArray(error.data[key])
          ? error.data[key][0]
          : String(error.data[key]);
        window.NEAUI.setFieldError(el, detail);
        window.NEAUI.focusField(el);
        break;
      }
    }

    if (addForm && isAdmin) {
      addForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var name = document.getElementById("agencyName").value.trim();
        var agencyCheck = validateAgencyForm(addForm, false);
        if (!agencyCheck.ok) {
          showMsg(addMsg, "error", agencyCheck.message);
          return;
        }
        try {
          await Api.post("/agencies/", {
            name: name,
            agency_type: addTypeSel.value,
            country: document.getElementById("agencyCountry").value.trim(),
            email: document.getElementById("agencyEmail").value.trim(),
            phone: buildAgencyPhone(false),
            website: document.getElementById("agencyWebsite").value.trim(),
            description: document.getElementById("agencyDescription").value.trim()
          });
          addForm.reset();
          if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(addForm);
          addMsg.hidden = true;
          window.NEAUI.showToast("Agency '" + name + "' added.", "success");
          currentPage = 1;
          await loadAgencies();
        } catch (error) {
          focusAgencyApiError(error, addForm, "agencyName");
          showMsg(addMsg, "error", error.message || "Unable to create agency.");
        }
      });
    }

    if (editForm && isAdmin) {
      editForm.addEventListener("submit", async function (e) {
        e.preventDefault();
        var id = document.getElementById("editAgencyId").value;
        var name = document.getElementById("editAgencyName").value.trim();
        var editAgencyCheck = validateAgencyForm(editForm, true);
        if (!editAgencyCheck.ok) {
          showMsg(editMsg, "error", editAgencyCheck.message);
          return;
        }
        try {
          await Api.put("/agencies/" + id + "/", {
            name: name,
            agency_type: editTypeSel.value,
            country: document.getElementById("editAgencyCountry").value.trim(),
            email: document.getElementById("editAgencyEmail").value.trim(),
            phone: buildAgencyPhone(true),
            website: document.getElementById("editAgencyWebsite").value.trim(),
            is_active: document.getElementById("editAgencyActive").value === "true",
            description: document.getElementById("editAgencyDescription").value.trim()
          });
          window.NEAUI.closeModal("editAgencyModal");
          window.NEAUI.showToast("Agency updated.", "success");
          await loadAgencies();
        } catch (error) {
          focusAgencyApiError(error, editForm, "editAgencyName");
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
        document.getElementById("editAgencyEmail").value = ag.email || "";
        var phoneParts = splitAgencyPhone(ag.phone || "");
        // Country code always follows the selected country.
        document.getElementById("editAgencyPhoneCode").value = countryCallingCode(ag.country || "");
        document.getElementById("editAgencyPhone").value = phoneParts.number;
        document.getElementById("editAgencyWebsite").value = ag.website || "";
        document.getElementById("editAgencyActive").value = ag.isActive ? "true" : "false";
        document.getElementById("editAgencyDescription").value = ag.description || "";
        editMsg.hidden = true;
        if (window.NEAUI.clearFormErrors) window.NEAUI.clearFormErrors(editForm);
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

    if (searchEl) {
      searchEl.addEventListener("input", function () {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(function () {
          currentPage = 1;
          loadAgencies();
        }, 250);
      });
    }
    [filterTypeSel, countryFilterEl, statusFilterEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener("change", function () {
        currentPage = 1;
        loadAgencies();
      });
    });
    if (pageSizeEl) {
      pageSizeEl.addEventListener("change", function () {
        var next = parseInt(pageSizeEl.value, 10);
        pageSize = next > 0 ? next : 15;
        currentPage = 1;
        loadAgencies();
      });
    }

    var sortHeaders = document.querySelectorAll("#agenciesTable th[data-sort]");
    for (var h = 0; h < sortHeaders.length; h++) {
      (function (th) {
        function activateSort() {
          var key = th.getAttribute("data-sort");
          if (!key) return;
          if (sortField === key) {
            sortDir = sortDir === "asc" ? "desc" : "asc";
          } else {
            sortField = key;
            sortDir = "asc";
          }
          currentPage = 1;
          updateSortHeaders();
          loadAgencies();
        }
        th.addEventListener("click", activateSort);
        th.addEventListener("keydown", function (e) {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activateSort();
          }
        });
      })(sortHeaders[h]);
    }
    updateSortHeaders();

    try {
      var opts = await Api.get("/foreign-visits/options/");
      agencyTypes = opts.agency_types || [];
      agencyCountries = opts.countries || [];
    } catch {
      agencyTypes = [{ value: "OTHER", label: "Other" }];
      agencyCountries = [];
    }
    populateTypeSelects();
    populateCountrySelects();
    populateCountryFilter();
    await loadAgencies();

    var params = new URLSearchParams(window.location.search);
    if (params.get("id")) {
      await loadAgencyHistory(params.get("id"));
    }
  });
})(window);
