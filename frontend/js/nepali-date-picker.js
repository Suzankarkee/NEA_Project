// Interactive Nepali (Bikram Sambat) / Gregorian (AD) dual date picker widget.
// Depends on window.NepaliDateLib (js/nepali-date.js). Zero external dependencies.

(function (window, document) {
  "use strict";

  var ND = window.NepaliDateLib;
  if (!ND) {
    console.warn("NepaliDatePicker: window.NepaliDateLib not loaded.");
    return;
  }

  var activePopup = null;
  var activeController = null;
  var globalListenersBound = false;

  function createEl(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function closePopup() {
    if (activePopup && activePopup.parentNode) {
      activePopup.parentNode.removeChild(activePopup);
    }
    activePopup = null;
    if (activeController && activeController._onPopupClosed) {
      activeController._onPopupClosed();
    }
    activeController = null;
  }

  function bindGlobalListeners() {
    if (globalListenersBound) return;
    globalListenersBound = true;

    document.addEventListener("mousedown", function (e) {
      if (!activePopup) return;
      if (activePopup.contains(e.target)) return;
      if (activeController && activeController.wrap && activeController.wrap.contains(e.target)) {
        return;
      }
      closePopup();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && activePopup) {
        closePopup();
      }
    });

    window.addEventListener("resize", function () {
      if (activePopup && activeController) {
        positionPopup(activePopup, activeController.input);
      }
    });

    window.addEventListener(
      "scroll",
      function (e) {
        if (!activePopup || !activeController) return;
        // Keep open while scrolling inside the popup (e.g. year dropdown)
        if (activePopup.contains(e.target)) return;
        positionPopup(activePopup, activeController.input);
      },
      true
    );
  }

  function positionPopup(popup, anchor) {
    if (!popup || !anchor) return;
    var rect = anchor.getBoundingClientRect();
    var vw = window.innerWidth || document.documentElement.clientWidth;
    var vh = window.innerHeight || document.documentElement.clientHeight;
    var popW = popup.offsetWidth || 308;
    var popH = popup.offsetHeight || 355;

    var top = rect.bottom + 6;
    if (top + popH > vh - 10 && rect.top - popH - 6 > 10) {
      top = rect.top - popH - 6;
    } else if (top + popH > vh - 10) {
      top = Math.max(10, vh - popH - 10);
    }

    var left = rect.left;
    if (left + popW > vw - 10) {
      left = Math.max(10, vw - popW - 10);
    }
    if (left < 10) left = 10;

    popup.style.top = Math.round(top) + "px";
    popup.style.left = Math.round(left) + "px";
  }

  function buildPopup(controller) {
    closePopup();
    bindGlobalListeners();

    var todayBsInfo = ND.todayBs();
    var selectedBsInfo = null;
    var currentVal = (controller.input.value || "").trim();
    if (controller.mode === "bs" && currentVal) {
      var parsedAd = ND.bsToAdInfo(currentVal);
      if (parsedAd) selectedBsInfo = ND.adToBsInfo(parsedAd.formatted);
    } else if (controller.mode === "ad" && currentVal) {
      selectedBsInfo = ND.adToBsInfo(currentVal);
    }

    var viewYear = selectedBsInfo ? selectedBsInfo.year : (todayBsInfo ? todayBsInfo.year : 2083);
    var viewMonth = selectedBsInfo ? selectedBsInfo.month : (todayBsInfo ? todayBsInfo.month : 1);

    var popup = createEl("div", "ndp-popup");
    popup.setAttribute("role", "dialog");
    popup.setAttribute("aria-label", "Nepali Date Picker (Bikram Sambat)");

    var header = createEl("div", "ndp-header");
    var prevBtn = createEl("button", "ndp-nav-btn", "‹");
    prevBtn.type = "button";
    prevBtn.title = "Previous Month";
    prevBtn.setAttribute("aria-label", "Previous Month");

    var selectors = createEl("div", "ndp-selectors");
    var monthSelect = createEl("select", "ndp-select ndp-month-select");
    monthSelect.setAttribute("aria-label", "Select Nepali month");
    for (var m = 0; m < 12; m++) {
      var mOpt = document.createElement("option");
      mOpt.value = String(m + 1);
      mOpt.textContent = ND.MONTH_EN[m] + " (" + ND.MONTH_NP[m] + ")";
      monthSelect.appendChild(mOpt);
    }

    var yearSelect = createEl("select", "ndp-select ndp-year-select");
    yearSelect.setAttribute("aria-label", "Select Nepali year");
    for (var y = ND.MIN_YEAR; y <= ND.MAX_YEAR; y++) {
      var yOpt = document.createElement("option");
      yOpt.value = String(y);
      yOpt.textContent = String(y);
      yearSelect.appendChild(yOpt);
    }

    selectors.appendChild(monthSelect);
    selectors.appendChild(yearSelect);

    var nextBtn = createEl("button", "ndp-nav-btn", "›");
    nextBtn.type = "button";
    nextBtn.title = "Next Month";
    nextBtn.setAttribute("aria-label", "Next Month");

    header.appendChild(prevBtn);
    header.appendChild(selectors);
    header.appendChild(nextBtn);
    popup.appendChild(header);

    var weekRow = createEl("div", "ndp-weekdays");
    for (var w = 0; w < 7; w++) {
      var wd = createEl("div", "ndp-weekday" + (w === 6 ? " is-sat" : ""), ND.WEEK_SHORT_EN[w]);
      wd.title = ND.WEEK_SHORT_NP[w];
      weekRow.appendChild(wd);
    }
    popup.appendChild(weekRow);

    var grid = createEl("div", "ndp-days");
    popup.appendChild(grid);

    var footer = createEl("div", "ndp-footer");
    var fyBadge = createEl("span", "ndp-fy-badge", "");
    var actions = createEl("div", "ndp-footer-actions");
    var todayBtn = createEl("button", "ndp-action-btn ndp-today-btn", "Today (आज)");
    todayBtn.type = "button";
    var clearBtn = createEl("button", "ndp-action-btn ndp-clear-btn", "Clear");
    clearBtn.type = "button";
    actions.appendChild(todayBtn);
    actions.appendChild(clearBtn);
    footer.appendChild(fyBadge);
    footer.appendChild(actions);
    popup.appendChild(footer);

    function renderGrid() {
      monthSelect.value = String(viewMonth);
      yearSelect.value = String(viewYear);

      var cal = ND.getCalendarDays(viewYear, viewMonth);
      if (!cal) return;

      var q = ND.getFiscalQuarterFromBsMonth(viewMonth);
      var fy = ND.deriveFiscalYearFromBs(viewYear, viewMonth);
      fyBadge.textContent = "FY " + fy + " • Q" + q;

      grid.innerHTML = "";
      cal.cells.forEach(function (cell) {
        var btn = createEl("button", "ndp-day");
        btn.type = "button";
        if (!cell.inCurrentMonth) btn.classList.add("is-outside");
        if (cell.weekDay === 6) btn.classList.add("is-sat");

        if (
          todayBsInfo &&
          cell.year === todayBsInfo.year &&
          cell.month === todayBsInfo.month &&
          cell.day === todayBsInfo.day
        ) {
          btn.classList.add("is-today");
        }
        if (
          selectedBsInfo &&
          cell.year === selectedBsInfo.year &&
          cell.month === selectedBsInfo.month &&
          cell.day === selectedBsInfo.day
        ) {
          btn.classList.add("is-selected");
        }

        var bsSpan = createEl("span", "ndp-day-bs", String(cell.day));
        var adSpan = createEl("span", "ndp-day-ad", String(cell.adDay));
        btn.appendChild(bsSpan);
        btn.appendChild(adSpan);

        var bsStr = cell.year + "-" + ND.pad2(cell.month) + "-" + ND.pad2(cell.day);
        btn.title =
          cell.day + " " + ND.MONTH_EN[cell.month - 1] + " " + cell.year + " BS" +
          (cell.ad ? "  |  " + cell.ad + " AD" : "");

        btn.addEventListener("click", function () {
          controller._selectBsDate(bsStr, cell.ad);
          closePopup();
        });
        grid.appendChild(btn);
      });
    }

    prevBtn.addEventListener("click", function () {
      viewMonth--;
      if (viewMonth < 1) {
        if (viewYear > ND.MIN_YEAR) {
          viewYear--;
          viewMonth = 12;
        } else {
          viewMonth = 1;
        }
      }
      renderGrid();
    });

    nextBtn.addEventListener("click", function () {
      viewMonth++;
      if (viewMonth > 12) {
        if (viewYear < ND.MAX_YEAR) {
          viewYear++;
          viewMonth = 1;
        } else {
          viewMonth = 12;
        }
      }
      renderGrid();
    });

    monthSelect.addEventListener("change", function () {
      viewMonth = Number(monthSelect.value);
      renderGrid();
    });

    yearSelect.addEventListener("change", function () {
      viewYear = Number(yearSelect.value);
      renderGrid();
    });

    todayBtn.addEventListener("click", function () {
      var tAd = ND.todayAd();
      var tBs = ND.adToBsInfo(tAd);
      if (tBs) {
        controller._selectBsDate(tBs.formatted, tAd);
      }
      closePopup();
    });

    clearBtn.addEventListener("click", function () {
      controller.input.value = "";
      controller.refreshPreview();
      controller._emitChange();
      closePopup();
    });

    renderGrid();
    document.body.appendChild(popup);
    positionPopup(popup, controller.input);

    activePopup = popup;
    activeController = controller;
  }

  function attach(inputEl, options) {
    if (!inputEl) return null;
    if (inputEl._ndpController) return inputEl._ndpController;

    var opts = options || {};
    var showPreview = opts.showPreview !== false;
    var mode = opts.mode === "bs" ? "bs" : "ad";

    // Wrap the input cleanly so the calendar icon sits inside right edge
    var wrap = createEl("div", "ndp-input-wrap");
    inputEl.parentNode.insertBefore(wrap, inputEl);
    wrap.appendChild(inputEl);

    var triggerBtn = createEl("button", "ndp-trigger-btn");
    triggerBtn.type = "button";
    triggerBtn.title = "Open Nepali (BS) Calendar";
    triggerBtn.setAttribute("aria-label", "Open Nepali calendar picker");
    triggerBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>' +
      '<line x1="16" y1="2" x2="16" y2="6"></line>' +
      '<line x1="8" y1="2" x2="8" y2="6"></line>' +
      '<line x1="3" y1="10" x2="21" y2="10"></line>' +
      "</svg>";
    wrap.appendChild(triggerBtn);

    var previewEl = null;
    if (showPreview) {
      previewEl = createEl("span", "ndp-preview");
      wrap.parentNode.insertBefore(previewEl, wrap.nextSibling);
    }

    var controller = {
      input: inputEl,
      wrap: wrap,
      triggerBtn: triggerBtn,
      previewEl: previewEl,
      mode: mode,
      getMode: function () {
        return controller.mode;
      },
      getAdValue: function () {
        var raw = (inputEl.value || "").trim();
        if (!raw) return "";
        if (controller.mode === "bs") {
          return ND.BStoAD(raw) || "";
        }
        var parts = ND.parseDateParts(raw);
        if (parts && ND.isValidAdDate(parts.year, parts.month, parts.day)) {
          return parts.year + "-" + ND.pad2(parts.month) + "-" + ND.pad2(parts.day);
        }
        return "";
      },
      getBsValue: function () {
        var raw = (inputEl.value || "").trim();
        if (!raw) return "";
        if (controller.mode === "bs") {
          var info = ND.bsToAdInfo(raw);
          return info ? ND.ADtoBS(info.formatted) || "" : "";
        }
        return ND.ADtoBS(raw) || "";
      },
      isValidOrEmpty: function () {
        var raw = (inputEl.value || "").trim();
        if (!raw) return true;
        if (controller.mode === "bs") return Boolean(ND.BStoAD(raw));
        var parts = ND.parseDateParts(raw);
        return Boolean(parts && ND.isValidAdDate(parts.year, parts.month, parts.day));
      },
      setAdValue: function (adIso) {
        if (!adIso) {
          inputEl.value = "";
        } else if (controller.mode === "bs") {
          inputEl.value = ND.ADtoBS(adIso) || "";
        } else {
          inputEl.value = adIso;
        }
        controller.refreshPreview();
      },
      setMode: function (nextMode) {
        var target = nextMode === "bs" ? "bs" : "ad";
        if (target === controller.mode) {
          controller._applyInputAttrs();
          controller.refreshPreview();
          return;
        }
        var adBefore = controller.getAdValue();
        controller.mode = target;
        controller._applyInputAttrs();
        if (adBefore) {
          inputEl.value = target === "bs" ? (ND.ADtoBS(adBefore) || "") : adBefore;
        } else if (target === "bs" && (inputEl.value || "").trim()) {
          // Invalid previous AD value: leave blank so we don't leak bogus text
          inputEl.value = "";
        }
        controller.refreshPreview();
        if (activeController === controller) closePopup();
      },
      _applyInputAttrs: function () {
        if (controller.mode === "bs") {
          inputEl.type = "text";
          inputEl.placeholder = "YYYY-MM-DD (BS)";
          inputEl.autocomplete = "off";
          wrap.classList.add("is-bs");
          triggerBtn.hidden = false;
          triggerBtn.style.display = "inline-flex";
        } else {
          inputEl.type = "date";
          inputEl.placeholder = "";
          wrap.classList.remove("is-bs");
          triggerBtn.hidden = true;
          triggerBtn.style.display = "none";
        }
      },
      refreshPreview: function () {
        if (!previewEl) return;
        var raw = (inputEl.value || "").trim();
        previewEl.classList.remove("is-error");
        if (!raw) {
          previewEl.textContent = "";
          inputEl.classList.remove("ndp-invalid");
          return;
        }
        if (controller.mode === "bs") {
          var adInfo = ND.bsToAdInfo(raw);
          if (!adInfo) {
            previewEl.textContent = "Invalid BS date (use YYYY-MM-DD, e.g. 2083-01-01)";
            previewEl.classList.add("is-error");
            inputEl.classList.add("ndp-invalid");
            return;
          }
          inputEl.classList.remove("ndp-invalid");
          var bsInfo = ND.adToBsInfo(adInfo.formatted);
          var fy = ND.deriveFiscalYear(adInfo.formatted);
          previewEl.textContent =
            "AD: " + adInfo.formatted +
            (bsInfo ? " (" + bsInfo.day + " " + bsInfo.monthName + ")" : "") +
            (fy ? " • FY " + fy : "");
        } else {
          var converted = ND.adToBsInfo(raw);
          inputEl.classList.remove("ndp-invalid");
          if (!converted) {
            previewEl.textContent = "";
            return;
          }
          var fyAd = ND.deriveFiscalYear(raw);
          previewEl.textContent =
            "BS: " + converted.formatted +
            " (" + converted.day + " " + converted.monthName + ")" +
            (fyAd ? " • FY " + fyAd : "");
        }
      },
      _selectBsDate: function (bsStr, adStr) {
        if (controller.mode === "bs") {
          inputEl.value = bsStr;
        } else {
          inputEl.value = adStr;
        }
        controller.refreshPreview();
        controller._emitChange();
      },
      _emitChange: function () {
        inputEl.dispatchEvent(new Event("input", { bubbles: true }));
        inputEl.dispatchEvent(new Event("change", { bubbles: true }));
        if (typeof opts.onChange === "function") {
          opts.onChange(controller.getAdValue(), controller.getBsValue(), controller);
        }
      },
      open: function () {
        buildPopup(controller);
      },
      close: closePopup
    };

    controller._applyInputAttrs();
    controller.refreshPreview();

    triggerBtn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (activeController === controller && activePopup) {
        closePopup();
      } else {
        buildPopup(controller);
      }
    });

    inputEl.addEventListener("click", function () {
      if (controller.mode === "bs") {
        buildPopup(controller);
      }
    });

    inputEl.addEventListener("focus", function () {
      if (controller.mode === "bs" && !activePopup) {
        buildPopup(controller);
      }
    });

    ["input", "change"].forEach(function (evt) {
      inputEl.addEventListener(evt, function () {
        controller.refreshPreview();
      });
    });

    inputEl._ndpController = controller;
    return controller;
  }

  function setGroupMode(controllers, mode) {
    (controllers || []).forEach(function (ctrl) {
      if (ctrl && typeof ctrl.setMode === "function") {
        ctrl.setMode(mode);
      }
    });
  }

  window.NepaliDatePicker = {
    attach: attach,
    setGroupMode: setGroupMode,
    close: closePopup
  };
})(window, document);
