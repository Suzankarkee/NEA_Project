// Shared UI helpers (splash intro, toast notifications, modal & confirm dialogs).

(function (window) {
  "use strict";

  window.addEventListener("DOMContentLoaded", function () {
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

    // Close modal when clicking backdrop or [data-close-modal]
    document.addEventListener("click", function (event) {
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
    confirmDialog: confirmDialog
  };
})(window);
