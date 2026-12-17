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

  window.addEventListener("DOMContentLoaded", function () {
    initPasswordToggles(document);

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

  function confirmDialog(title, message, onConfirm) {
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
    btn.parentNode.replaceChild(cloned, btn);
    cloned.addEventListener("click", function () {
      closeModal("neaConfirmModal");
      if (typeof onConfirm === "function") onConfirm();
    });
    openModal("neaConfirmModal");
  }

  window.NEAUI = {
    showToast: showToast,
    openModal: openModal,
    closeModal: closeModal,
    confirmDialog: confirmDialog,
    initPasswordToggles: initPasswordToggles
  };
})(window);
