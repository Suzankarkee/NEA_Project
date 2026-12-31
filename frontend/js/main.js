// Shared UI helpers (splash intro, toast notifications, modal & confirm dialogs).

(function (window) {
  "use strict";

  var EYE_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path>' +
    '<circle cx="12" cy="12" r="3"></circle>' +
    "</svg>";

  var EYE_OFF_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"></path>' +
    '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"></path>' +
    '<line x1="1" y1="1" x2="23" y2="23"></line>' +
    "</svg>";

  function initPasswordToggles(root) {
    var scope = root || document;
    var inputs = scope.querySelectorAll('input[type="password"]');
    for (var i = 0; i < inputs.length; i++) {
      var input = inputs[i];
      if (input.dataset.pwdToggleReady === "1") continue;
      if (input.parentNode && input.parentNode.classList.contains("password-input-wrap")) {
        input.dataset.pwdToggleReady = "1";
        continue;
      }

      var wrap = document.createElement("div");
      wrap.className = "password-input-wrap";
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);

      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "password-toggle-btn";
      btn.setAttribute("aria-label", "Show password");
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("title", "Show password");
      btn.innerHTML = EYE_ICON;
      wrap.appendChild(btn);

      input.dataset.pwdToggleReady = "1";
    }
  }

  function resolveField(target) {
    if (!target) return null;
    if (typeof target === "string") {
      return document.getElementById(target) || document.querySelector(target);
    }
    if (target.nodeType === 1) {
      if (target.tagName === "LABEL") {
        var forId = target.getAttribute("for");
        if (forId) {
          var byFor = document.getElementById(forId);
          if (byFor) return byFor;
        }
        var group = target.closest ? target.closest(".form-group, .slicer-field") : null;
        if (group) {
          return group.querySelector(
            'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])'
          );
        }
      }
      return target;
    }
    return null;
  }

  function fieldGroupFor(el) {
    if (!el || !el.closest) return null;
    return el.closest(".form-group, .slicer-field") || el.parentElement;
  }

  function clearFieldError(target) {
    var el = resolveField(target);
    if (!el) return;
    var group = fieldGroupFor(el);
    el.classList.remove("field-attention", "field-invalid");
    el.removeAttribute("aria-invalid");
    if (group) {
      group.classList.remove("field-invalid");
      var errors = group.querySelectorAll(".field-error-text");
      for (var i = 0; i < errors.length; i++) {
        errors[i].parentNode.removeChild(errors[i]);
      }
    }
  }

  function setFieldError(target, message) {
    var el = resolveField(target);
    if (!el) return;
    var group = fieldGroupFor(el);
    el.classList.add("field-invalid");
    el.setAttribute("aria-invalid", "true");
    if (!group) return;
    group.classList.add("field-invalid");
    var existing = group.querySelector(".field-error-text");
    if (existing) {
      existing.textContent = message || "This field is required.";
      return;
    }
    var note = document.createElement("span");
    note.className = "field-error-text";
    note.setAttribute("role", "alert");
    note.textContent = message || "This field is required.";
    group.appendChild(note);
  }

  function focusField(target, options) {
    var el = resolveField(target);
    if (!el) return null;
    var opts = options || {};
    var modal = el.closest ? el.closest(".modal-backdrop") : null;
    if (modal && !modal.classList.contains("open") && modal.id) {
      openModal(modal.id);
    }
    try {
      el.scrollIntoView({
        behavior: opts.instant ? "auto" : "smooth",
        block: "center",
        inline: "nearest"
      });
    } catch (e) {
      // Older browsers may not support options; focus still works.
    }
    try {
      el.focus({ preventScroll: true });
    } catch (e2) {
      el.focus();
    }
    if (opts.flash !== false) {
      el.classList.remove("field-attention");
      // Force reflow so the animation can replay on repeated validation.
      void el.offsetWidth;
      el.classList.add("field-attention");
      setTimeout(function () {
        el.classList.remove("field-attention");
      }, 1600);
    }
    return el;
  }

  function fieldLabel(el) {
    if (!el) return "This field";
    var id = el.id;
    if (id) {
      var label = document.querySelector('label[for="' + id.replace(/"/g, '\\"') + '"]');
      if (label) {
        var clone = label.cloneNode(true);
        var star = clone.querySelector(".required-star");
        if (star) star.parentNode.removeChild(star);
        var text = String(clone.textContent || "").replace(/\s+/g, " ").trim();
        if (text) return text;
      }
    }
    if (el.getAttribute && el.getAttribute("aria-label")) {
      return el.getAttribute("aria-label");
    }
    if (el.placeholder) return el.placeholder;
    return "This field";
  }

  function clearFormErrors(scope) {
    var root = scope || document;
    var oldErrors = root.querySelectorAll(".field-invalid");
    for (var r = 0; r < oldErrors.length; r++) {
      oldErrors[r].classList.remove("field-invalid", "field-attention");
      oldErrors[r].removeAttribute("aria-invalid");
    }
    var oldNotes = root.querySelectorAll(".field-error-text");
    for (var n = 0; n < oldNotes.length; n++) {
      if (oldNotes[n].parentNode) oldNotes[n].parentNode.removeChild(oldNotes[n]);
    }
  }

  // Validate an ordered list of { field, valid, message } checks.
  // Marks every invalid field and focuses/scrolls to the first one.
  function validateFields(checks, form) {
    var first = null;
    clearFormErrors(form || document);
    (checks || []).forEach(function (check) {
      if (!check || check.valid) return;
      var message = check.message || fieldLabel(resolveField(check.field)) + " is required.";
      setFieldError(check.field, message);
      if (!first) first = { field: check.field, message: message };
    });
    if (first) {
      focusField(first.field);
      return { ok: false, field: resolveField(first.field), message: first.message };
    }
    return { ok: true };
  }

  function validateRequiredFields(form) {
    if (!form) return { ok: true };
    var checks = [];
    var controls = form.querySelectorAll("[required]");
    for (var i = 0; i < controls.length; i++) {
      var el = controls[i];
      if (el.disabled) continue;
      var group = fieldGroupFor(el);
      if (el.hidden || (group && group.hidden)) continue;
      if (el.offsetParent === null && el.tagName !== "INPUT") continue;
      var value = String(el.value || "").trim();
      var valid = el.type === "checkbox" || el.type === "radio" ? el.checked : !!value;
      if (!valid) {
        checks.push({
          field: el,
          valid: false,
          message: fieldLabel(el) + " is required."
        });
      }
    }
    return validateFields(checks, form);
  }

  function focusFirstApiError(error, fieldMap) {
    if (!error || !error.data || typeof error.data !== "object") return false;
    var payload =
      error.data.errors && typeof error.data.errors === "object"
        ? error.data.errors
        : error.data;
    var map = fieldMap || {};
    var keys = Object.keys(payload || {});
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      if (key === "non_field_errors" || key === "detail" || key === "message") continue;
      var targetId = map[key] || key;
      var el = document.getElementById(targetId);
      if (!el) continue;
      var raw = payload[key];
      var message = Array.isArray(raw) ? raw[0] : String(raw || "");
      if (typeof message === "object" && message !== null) {
        message = Object.values(message)[0] || "Please check this field.";
      }
      setFieldError(el, message || "Please check this field.");
      focusField(el);
      return true;
    }
    return false;
  }

  function initLabelFocusNavigation(root) {
    var scope = root || document;
    if (scope.dataset && scope.dataset.labelNavReady === "1") return;
    if (scope.dataset) scope.dataset.labelNavReady = "1";
    scope.addEventListener("click", function (event) {
      var label = event.target.closest ? event.target.closest("label") : null;
      if (!label || !scope.contains(label)) return;
      if (label.querySelector("input, select, textarea")) return;
      var target = resolveField(label);
      if (!target || target.disabled) return;
      event.preventDefault();
      focusField(target, { flash: false });
    });
  }

  function initAutoHideFilterPanels(root) {
    // Keep filter panels in normal document flow; toggling display/visibility on
    // scroll causes layout shifts and scroll-bounce lag when scrolling insights.
    var scope = root || document;
    var panels = scope.querySelectorAll(".auto-hide-filter.is-auto-hidden");
    Array.prototype.forEach.call(panels, function (panel) {
      panel.classList.remove("is-auto-hidden");
      panel.removeAttribute("aria-hidden");
    });
  }

  window.addEventListener("DOMContentLoaded", function () {
    initPasswordToggles(document);
    initLabelFocusNavigation(document);
    initAutoHideFilterPanels(document);

    // Clear validation styling as soon as the user edits or selects a value.
    document.addEventListener("input", function (event) {
      var el = event.target;
      if (el && el.classList && el.classList.contains("field-invalid")) {
        clearFieldError(el);
      }
    });
    document.addEventListener("change", function (event) {
      var el = event.target;
      if (el && el.classList && el.classList.contains("field-invalid")) {
        clearFieldError(el);
      }
    });

    var splash = document.getElementById("splashScreen");
    var login = document.getElementById("loginContainer");

    if (splash) {
      setTimeout(function () {
        splash.classList.add("hide");
        if (login) login.style.display = "block";

        setTimeout(function () {
          splash.style.display = "none";
        }, 600);
      }, 1500);
    } else if (login) {
      login.style.display = "block";
    }

    // Password visibility toggle & modal backdrop close
    document.addEventListener("click", function (event) {
      var toggleBtn = event.target.closest(".password-toggle-btn");
      if (toggleBtn) {
        var wrap = toggleBtn.closest(".password-input-wrap");
        var input = wrap ? wrap.querySelector("input") : null;
        if (input) {
          var showing = input.type === "text";
          input.type = showing ? "password" : "text";
          toggleBtn.setAttribute("aria-pressed", showing ? "false" : "true");
          toggleBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
          toggleBtn.setAttribute("title", showing ? "Show password" : "Hide password");
          toggleBtn.innerHTML = showing ? EYE_ICON : EYE_OFF_ICON;
        }
        return;
      }

      var closeTrigger = event.target.closest("[data-close-modal]");
      if (closeTrigger) {
        var modalId = closeTrigger.getAttribute("data-close-modal");
        if (modalId) closeModal(modalId);
        return;
      }
      if (event.target.classList && event.target.classList.contains("modal-backdrop")) {
        event.target.classList.remove("open");
      }
    });
  });

  function ensureToastContainer() {
    var container = document.getElementById("toastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "toastContainer";
      container.className = "toast-container";
      document.body.appendChild(container);
    }
    return container;
  }

  function showToast(message, type) {
    var container = ensureToastContainer();
    var toast = document.createElement("div");
    toast.className = "toast " + (type || "");
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 3400);
  }

  function openModal(id) {
    var el = document.getElementById(id);
    if (el) el.classList.add("open");
  }

  function closeModal(id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove("open");
  }

  function confirmDialog(title, message, onConfirm, options) {
    options = options || {};
    var existing = document.getElementById("neaConfirmModal");
    if (!existing) {
      existing = document.createElement("div");
      existing.id = "neaConfirmModal";
      existing.className = "modal-backdrop";
      existing.innerHTML =
        '<div class="modal" style="max-width:420px;">' +
        '<div class="modal-header"><h3 id="neaConfirmTitle">Confirm Action</h3>' +
        '<button type="button" class="modal-close" data-close-modal="neaConfirmModal">&times;</button></div>' +
        '<p id="neaConfirmMsg" style="margin-bottom:18px;color:#334155;"></p>' +
        '<div class="form-actions" style="justify-content:flex-end;">' +
        '<button type="button" class="btn btn-light" data-close-modal="neaConfirmModal">Cancel</button>' +
        '<button type="button" class="btn btn-danger" id="neaConfirmBtn">Confirm</button>' +
        "</div></div>";
      document.body.appendChild(existing);
    }

    document.getElementById("neaConfirmTitle").textContent = title || "Confirm Action";
    document.getElementById("neaConfirmMsg").textContent = message || "Are you sure?";
    var btn = document.getElementById("neaConfirmBtn");
    var cloned = btn.cloneNode(true);
    cloned.textContent = options.confirmLabel || "Confirm";
    cloned.className = "btn " + (options.confirmClass || "btn-danger");
    btn.parentNode.replaceChild(cloned, btn);
    cloned.addEventListener("click", function () {
      closeModal("neaConfirmModal");
      if (typeof onConfirm === "function") onConfirm();
    });
    openModal("neaConfirmModal");
  }

  // Shared regex rules for validating every form field on the client. These
  // intentionally mirror the backend validators in
  // backend/apps/employees/validators.py so both sides agree.
  var REGEX_PATTERNS = {
    username: /^[A-Za-z0-9_.-]{3,30}$/,
    loginPassword: /^\S{1,128}$/,
    password: /^(?=.*[A-Za-z])(?=.*\d)\S{8,128}$/,
    employeeId: /^[A-Z0-9][A-Z0-9_-]{1,19}$/,
    pan: /^\d{9}$/,
    personName:
      /^[A-Za-z\u00C0-\u024F\u0900-\u097F][A-Za-z\u00C0-\u024F\u0900-\u097F\s.'-]{1,254}$/,
    designation:
      /^[A-Za-z\u00C0-\u024F\u0900-\u097F][A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.&()\/'-]{1,99}$/,
    orgName:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F][A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,&()\/'_-]{0,254}$/,
    directorateName:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F][A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,&()\/'_-]{1,254}$/,
    directorateCode: /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/,
    email: /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/,
    website:
      /^https?:\/\/(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,63}(?::\d{1,5})?(?:[\/?#]\S*)?$/i,
    country:
      /^[A-Za-z\u00C0-\u024F\u0900-\u097F][A-Za-z\u00C0-\u024F\u0900-\u097F\s.'(),&-]{1,99}$/,
    phoneCode: /^\+[1-9]\d{0,2}(?:-\d{1,4})?$/,
    phoneNumber: /^\d{9,11}$/,
    status: /^(true|false)$/,
    freeText255:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F][A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,;:&()\/#'"!?%+\-_]{0,254}$/,
    freeText500:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F][A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,;:&()\/#'"!?%+\-_]{0,499}$/,
    longText:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,;:&()\/#'"!?%+\-_]{0,2000}$/,
    dpRate:
      /^[A-Za-z0-9\u00C0-\u024F\u0900-\u097F\s.,&()\/:'_-]{0,100}$/,
    fiscalYear: /^\d{4}\s*[\/-]\s*(?:\d{2}|\d{4})$/,
    dateIso: /^\d{4}-\d{2}-\d{2}$/,
    duration: /^\d+$/,
    decimal: /^\d+(\.\d{1,2})?$/,
    currency: /^(USD|NPR|EUR|GBP|INR|JPY|SGD|CNY)$/,
    provider: /^(NEA|OTHER_AGENCY|NONE)$/,
    arrangement: /^(OWN_OFFICE|ANOTHER_OFFICE|ANOTHER_AGENCY)$/,
    role: /^(admin|directorate)$/
  };

  function initSearchableFilterCombo(config) {
    var input = config && config.input;
    var hidden = config && config.hidden;
    var listEl = config && config.list;
    var allLabel = (config && config.allLabel) || "All Countries";
    var onChange = config && typeof config.onChange === "function" ? config.onChange : null;

    if (!input || !hidden || !listEl) {
      return {
        setItems: function () {},
        setValue: function () {},
        getValue: function () { return "ALL"; },
        clear: function () {}
      };
    }

    var items = [];
    var activeIndex = -1;

    function esc(str) {
      if (window.NEAStore && typeof window.NEAStore.escapeHtml === "function") {
        return window.NEAStore.escapeHtml(str);
      }
      return String(str == null ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
    }

    function getSelectedLabel() {
      var val = hidden.value || "ALL";
      if (val === "ALL") return "";
      for (var i = 0; i < items.length; i++) {
        if (items[i].value === val) return items[i].label;
      }
      return val;
    }

    function closeList() {
      listEl.classList.remove("open");
      activeIndex = -1;
    }

    function renderList(filterText) {
      var q = String(filterText || "").trim().toLowerCase();
      var selectedLabel = getSelectedLabel().toLowerCase();
      // When the input matches the currently selected country, show the full list on focus.
      var effectiveQuery = q && q !== selectedLabel ? q : "";
      var filtered = effectiveQuery
        ? items.filter(function (item) {
            return item.label.toLowerCase().indexOf(effectiveQuery) !== -1;
          })
        : items;

      var html = [];
      if (!effectiveQuery) {
        html.push(
          '<div class="combo-item' +
            (hidden.value === "ALL" ? " active" : "") +
            '" role="option" data-combo-val="ALL">' +
            "<strong>" + esc(allLabel) + "</strong>" +
            "</div>"
        );
      }

      if (filtered.length === 0) {
        html.push('<div class="combo-empty">No matching country found</div>');
      } else {
        for (var i = 0; i < filtered.length; i++) {
          var item = filtered[i];
          var isSel = hidden.value === item.value;
          html.push(
            '<div class="combo-item' +
              (isSel ? " active" : "") +
              '" role="option" data-combo-val="' +
              esc(item.value) +
              '">' +
              esc(item.label) +
              "</div>"
          );
        }
      }

      listEl.innerHTML = html.join("");
      listEl.classList.add("open");
      activeIndex = -1;
    }

    function selectValue(val, triggerChange) {
      var nextVal = val && val !== "ALL" ? String(val) : "ALL";
      var prevVal = hidden.value || "ALL";
      hidden.value = nextVal;
      input.value = nextVal === "ALL" ? "" : getSelectedLabel();
      closeList();
      if (triggerChange && nextVal !== prevVal && onChange) {
        onChange(nextVal);
      }
    }

    input.addEventListener("focus", function () {
      renderList(input.value);
    });

    input.addEventListener("click", function () {
      renderList(input.value);
    });

    input.addEventListener("input", function () {
      var raw = input.value.trim();
      if (!raw) {
        var prev = hidden.value || "ALL";
        hidden.value = "ALL";
        if (prev !== "ALL" && onChange) onChange("ALL");
      }
      renderList(raw);
    });

    input.addEventListener("keydown", function (e) {
      var options = listEl.querySelectorAll(".combo-item[data-combo-val]");
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!listEl.classList.contains("open")) renderList(input.value);
        options = listEl.querySelectorAll(".combo-item[data-combo-val]");
        if (options.length > 0) {
          activeIndex = (activeIndex + 1) % options.length;
          for (var i = 0; i < options.length; i++) {
            options[i].classList.toggle("active", i === activeIndex);
          }
          options[activeIndex].scrollIntoView({ block: "nearest" });
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (options.length > 0) {
          activeIndex = (activeIndex - 1 + options.length) % options.length;
          for (var j = 0; j < options.length; j++) {
            options[j].classList.toggle("active", j === activeIndex);
          }
          options[activeIndex].scrollIntoView({ block: "nearest" });
        }
      } else if (e.key === "Enter") {
        if (listEl.classList.contains("open") && options.length > 0) {
          e.preventDefault();
          var target = activeIndex >= 0 ? options[activeIndex] : options[0];
          if (target) {
            selectValue(target.getAttribute("data-combo-val"), true);
          }
        }
      } else if (e.key === "Escape") {
        input.value = getSelectedLabel();
        closeList();
      }
    });

    listEl.addEventListener("mousedown", function (e) {
      var item = e.target.closest ? e.target.closest(".combo-item[data-combo-val]") : null;
      if (!item) return;
      e.preventDefault();
      selectValue(item.getAttribute("data-combo-val"), true);
    });

    document.addEventListener("click", function (e) {
      if (!listEl.contains(e.target) && e.target !== input) {
        if (listEl.classList.contains("open")) {
          input.value = getSelectedLabel();
          closeList();
        }
      }
    });

    return {
      setItems: function (newItems) {
        items = (newItems || []).slice();
        var cur = hidden.value || "ALL";
        if (cur !== "ALL") {
          var exists = items.some(function (it) { return it.value === cur; });
          if (!exists) {
            hidden.value = "ALL";
            input.value = "";
          } else {
            input.value = getSelectedLabel();
          }
        }
      },
      setValue: function (val) {
        selectValue(val, false);
      },
      getValue: function () {
        return hidden.value || "ALL";
      },
      clear: function () {
        hidden.value = "ALL";
        input.value = "";
        closeList();
      }
    };
  }

  function debounce(fn, delayMs) {
    var timer = null;
    var wait = typeof delayMs === "number" ? delayMs : 180;
    return function () {
      var ctx = this;
      var args = arguments;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () {
        timer = null;
        fn.apply(ctx, args);
      }, wait);
    };
  }

  function showLoadError(contextLabel, error) {
    var label = contextLabel || "data";
    console.error("Unable to load " + label + ":", error);
    showToast(
      (error && error.message) || ("Unable to load " + label + ". Please try again."),
      "error"
    );
  }

  function showFormMsg(el, type, text) {
    if (!el) return;
    el.className = "form-message " + type;
    el.textContent = text;
    el.hidden = false;
  }

  function statusBadge(status) {
    if (status === "Upcoming") return '<span class="badge badge-upcoming">Upcoming</span>';
    if (status === "Ongoing") return '<span class="badge badge-ongoing">Ongoing</span>';
    return '<span class="badge badge-completed">Completed</span>';
  }

  function providerLabel(code) {
    if (code === "NEA") return "NEA";
    if (code === "OTHER_AGENCY") return "Agency";
    if (code === "NONE") return "None (Self-sponsored)";
    return "Not specified";
  }

  function formatProviderWithAgency(code, label, visit) {
    if (String(code || "").toUpperCase() === "OTHER_AGENCY" && visit) {
      var agency = String(
        visit.agency_name || visit.sponsor_agency_name || visit.sending_office_or_agency || ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (agency) return agency;
    }
    return label || providerLabel(code);
  }

  function resolveMediaUrl(url, apiBaseUrl) {
    var raw = String(url || "").trim();
    if (!raw) return "";
    if (/^(https?:)?\/\//i.test(raw) || /^(blob|data):/i.test(raw)) return raw;
    var base = String(apiBaseUrl || (window.NEAApi && window.NEAApi.baseUrl) || "");
    if (/^https?:\/\//i.test(base)) {
      var origin = base.replace(/\/api\/?$/, "");
      return origin + (raw.charAt(0) === "/" ? raw : "/" + raw);
    }
    return raw;
  }

  function documentUrl(visit, field) {
    if (!visit) return "";
    return visit[field + "_download_url"] || visit[field] || "";
  }

  async function downloadBlobResponse(endpoint, fallbackFilename) {
    var base = (window.NEAApi && window.NEAApi.baseUrl) || "/api";
    var response = await fetch(base + endpoint, {
      method: "GET",
      credentials: "include"
    });
    if (!response.ok) {
      throw new Error("Export failed (" + response.status + ").");
    }
    var blob = await response.blob();
    var disposition = response.headers.get("Content-Disposition") || "";
    var match = /filename\*?=(?:UTF-8''|")?([^";\r\n]+)"?/i.exec(disposition);
    var filename = match ? decodeURIComponent(match[1]) : fallbackFilename;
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

  window.NEAUI = {
    showToast: showToast,
    openModal: openModal,
    closeModal: closeModal,
    confirmDialog: confirmDialog,
    initPasswordToggles: initPasswordToggles,
    initLabelFocusNavigation: initLabelFocusNavigation,
    initSearchableFilterCombo: initSearchableFilterCombo,
    initAutoHideFilterPanels: initAutoHideFilterPanels,
    focusField: focusField,
    setFieldError: setFieldError,
    clearFieldError: clearFieldError,
    clearFormErrors: clearFormErrors,
    validateFields: validateFields,
    validateRequiredFields: validateRequiredFields,
    focusFirstApiError: focusFirstApiError,
    fieldLabel: fieldLabel,
    patterns: REGEX_PATTERNS,
    debounce: debounce,
    showLoadError: showLoadError,
    showFormMsg: showFormMsg,
    statusBadge: statusBadge,
    providerLabel: providerLabel,
    formatProviderWithAgency: formatProviderWithAgency,
    resolveMediaUrl: resolveMediaUrl,
    documentUrl: documentUrl,
    downloadBlobResponse: downloadBlobResponse
  };
})(window);
