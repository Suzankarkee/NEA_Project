// Lightweight, zero-dependency SVG chart renderers so analytics work 100% offline.

(function (window) {
  "use strict";

  function emptyMessage(container, msg) {
    container.innerHTML =
      '<div class="empty-state"><strong>No analytics data</strong>' +
      window.NEAStore.escapeHtml(msg || "No records match the current scope or filter.") +
      "</div>";
  }

  // ---------- Shared hover tooltip for charts ----------
  var tooltipEl = null;
  function ensureTooltip() {
    if (!tooltipEl) {
      tooltipEl = document.createElement("div");
      tooltipEl.className = "nea-chart-tooltip";
      tooltipEl.style.cssText =
        "position:fixed;pointer-events:none;background:#0f172a;color:#ffffff;" +
        "padding:7px 11px;border-radius:6px;font-size:12px;line-height:1.3;" +
        "z-index:1000;opacity:0;transition:opacity 0.15s ease;white-space:nowrap;" +
        "box-shadow:0 4px 6px rgba(0,0,0,0.15);border:1px solid #334155;";
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }
  function moveTooltip(el, clientX, clientY) {
    el.style.left = (clientX + 14) + "px";
    el.style.top = (clientY + 14) + "px";
  }
  function showTooltip(el, html) {
    el.innerHTML = html;
    el.style.opacity = "1";
  }
  function hideTooltip(el) {
    el.style.opacity = "0";
  }

  // Vertical bar chart (e.g. Monthly Trends or Yearly Comparison)
  function renderVerticalBarChart(container, items, options) {
    if (!container) return;
    if (!items || items.length === 0) {
      emptyMessage(container);
      return;
    }

    var opts = options || {};
    var color = opts.color || "#0f3d73";
    var formatValue = typeof opts.formatValue === "function" ? opts.formatValue : function (v) { return String(v); };
    var formatAxis = typeof opts.formatAxis === "function" ? opts.formatAxis : function (v) { return String(v); };
    var width = 560;
    var height = 210;
    var padLeft = opts.padLeft || 36;
    var padRight = 14;
    var padTop = 22;
    var padBottom = 38;
    var plotW = width - padLeft - padRight;
    var plotH = height - padTop - padBottom;

    var maxVal = 1;
    for (var i = 0; i < items.length; i++) {
      if (items[i].value > maxVal) maxVal = items[i].value;
    }

    var isHistogram = !!opts.histogram;
    var step = plotW / items.length;
    var barW = isHistogram
      ? Math.max(8, step - 2)
      : Math.min(36, Math.max(14, step * 0.58));

    var svg = [];
    svg.push('<svg viewBox="0 0 ' + width + " " + height + '" style="width:100%;height:auto;display:block;">');

    // Horizontal grid lines
    var gridSteps = 4;
    for (var g = 0; g <= gridSteps; g++) {
      var gy = padTop + plotH - (plotH * g) / gridSteps;
      var tickVal = Math.round((maxVal * g) / gridSteps);
      svg.push('<line x1="' + padLeft + '" y1="' + gy + '" x2="' + (width - padRight) + '" y2="' + gy + '" stroke="#e2e8f0" stroke-width="1" />');
      svg.push('<text x="' + (padLeft - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#64748b">' + window.NEAStore.escapeHtml(formatAxis(tickVal)) + "</text>");
    }

    // Bars
    for (var j = 0; j < items.length; j++) {
      var item = items[j];
      var bh = (item.value / maxVal) * plotH;
      var bx = padLeft + j * step + (step - barW) / 2;
      var by = padTop + plotH - bh;
      var tipLabel = window.NEAStore.escapeHtml(item.label);
      var tipValue = window.NEAStore.escapeHtml(formatValue(item.value));
      svg.push('<rect data-index="' + j + '" data-tip-label="' + tipLabel + '" data-tip-value="' + tipValue + '" x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="' + (isHistogram ? "0" : "4") + '" fill="' + color + '" style="cursor:pointer;" />');
      svg.push('<text x="' + (bx + barW / 2).toFixed(1) + '" y="' + (by - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#0f3d73">' + window.NEAStore.escapeHtml(formatValue(item.value)) + "</text>");
      svg.push('<text x="' + (bx + barW / 2).toFixed(1) + '" y="' + (height - 14) + '" text-anchor="middle" font-size="10.5" fill="#475569">' + window.NEAStore.escapeHtml(item.label) + "</text>");
    }

    svg.push("</svg>");
    container.innerHTML = svg.join("");

    // Hover tooltips on bars
    var tip = ensureTooltip();
    var svgEl = container.querySelector("svg");
    var currentRect = null;
    if (svgEl) {
      svgEl.addEventListener("mouseover", function (e) {
        var rect = e.target.closest ? e.target.closest("[data-index]") : null;
        if (!rect) return;
        currentRect = rect;
        var idx = rect.getAttribute("data-index");
        var item = items[idx];
        if (!item) return;
        var html = window.NEAStore.escapeHtml(item.label) + ": <strong>" + window.NEAStore.escapeHtml(formatValue(item.value)) + "</strong>";
        showTooltip(tip, html);
      });
      svgEl.addEventListener("mousemove", function (e) {
        if (!currentRect) return;
        moveTooltip(tip, e.clientX, e.clientY);
      });
      svgEl.addEventListener("mouseout", function (e) {
        if (!currentRect) return;
        if (e.relatedTarget && svgEl.contains(e.relatedTarget)) return;
        hideTooltip(tip);
        currentRect = null;
      });
    }
  }

  // Histogram: contiguous vertical bins (e.g. duration distribution).
  function renderHistogram(container, items, options) {
    var opts = Object.assign({}, options || {});
    opts.histogram = true;
    renderVerticalBarChart(container, items, opts);
  }

  // Horizontal progress bar list (Directorate-wise, Country-wise, Employee frequency)
  function renderHorizontalBars(container, items, options) {
    if (!container) return;
    if (!items || items.length === 0) {
      emptyMessage(container);
      return;
    }

    var opts = options || {};
    var color = opts.color || "#0f3d73";
    var formatValue = typeof opts.formatValue === "function" ? opts.formatValue : function (v) { return String(v); };
    var maxVal = 1;
    for (var i = 0; i < items.length; i++) {
      if (items[i].value > maxVal) maxVal = items[i].value;
    }

    var html = items
      .map(function (item, idx) {
        var val = Number(item.value || 0);
        var pct = val > 0 ? Math.max(4, Math.round((val / maxVal) * 100)) : 0;
        var marginStyle = idx === items.length - 1 ? ' style="margin-bottom:0;"' : "";
        var tipLabel = window.NEAStore.escapeHtml(item.label);
        var tipValue = window.NEAStore.escapeHtml(formatValue(item.value));
        return (
          '<div class="bar-row"' + marginStyle + " data-tip-label='" + tipLabel + "' data-tip-value='" + tipValue + "'>" +
          '<div class="bar-text"><span>' + tipLabel + "</span><strong>" + tipValue + "</strong></div>" +
          '<div class="bar-bg"><div class="bar-fill" style="width:' + pct + "%;background:" + color + ';"></div></div>' +
          "</div>"
        );
      })
      .join("");

    container.innerHTML = html;

    // Hover tooltips on horizontal bars (attach listeners once per container)
    if (!container.dataset.tooltipReady) {
      container.dataset.tooltipReady = "1";
      var tip = ensureTooltip();
      var currentRow = null;
      container.addEventListener("mouseover", function (e) {
        var row = e.target.closest ? e.target.closest("[data-tip-label]") : null;
        if (!row) return;
        currentRow = row;
        var esc = window.NEAStore.escapeHtml;
        var html = esc(row.getAttribute("data-tip-label") || "") + ": <strong>" + esc(row.getAttribute("data-tip-value") || "") + "</strong>";
        showTooltip(tip, html);
      });
      container.addEventListener("mousemove", function (e) {
        if (!currentRow) return;
        moveTooltip(tip, e.clientX, e.clientY);
      });
      container.addEventListener("mouseout", function (e) {
        if (!currentRow) return;
        if (e.relatedTarget && container.contains(e.relatedTarget)) return;
        hideTooltip(tip);
        currentRow = null;
      });
    }
  }

  // Grouped comparison bars for confirmed TA/DA provider categories.
  function renderTaDaSummary(container, visits) {
    if (!container) return;
    if (!visits || visits.length === 0) {
      emptyMessage(container);
      return;
    }

    var total = visits.length;
    var counts = {
      CAT_1: 0,
      CAT_2: 0,
      CAT_3: 0,
      CAT_4: 0,
      CAT_5: 0,
      CAT_6: 0,
      UNCLASSIFIED: 0
    };

    for (var i = 0; i < visits.length; i++) {
      var v = visits[i];
      var category = v.ta_da_category;
      if (!category || category === "UNCLASSIFIED") {
        if (v.ta_provider === "NEA" && v.da_provider === "NEA") category = "CAT_1";
        else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "NEA") category = "CAT_2";
        else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "OTHER_AGENCY") category = "CAT_3";
        else if (v.ta_provider === "NONE" && v.da_provider === "NEA") category = "CAT_4";
        else if (v.ta_provider === "NEA" && v.da_provider === "NONE") category = "CAT_5";
        else if (v.ta_provider === "NONE" && v.da_provider === "NONE") category = "CAT_6";
        else category = "UNCLASSIFIED";
      }
      counts[category] = (counts[category] || 0) + 1;
    }

    var segments = [
      { label: "Category 1 (TA: NEA, DA: NEA)", value: counts.CAT_1, color: "#0f3d73" },
      { label: "Category 2 (TA: Agency, DA: NEA)", value: counts.CAT_2, color: "#2563eb" },
      { label: "Category 3 (TA: Agency, DA: Agency)", value: counts.CAT_3, color: "#059669" },
      { label: "Category 4 (TA: Self, DA: NEA)", value: counts.CAT_4, color: "#d97706" },
      { label: "Category 5 (TA: NEA, DA: Self)", value: counts.CAT_5, color: "#7c3aed" },
      { label: "Category 6 (TA: Self, DA: Self)", value: counts.CAT_6, color: "#0d9488" },
      { label: "Unclassified / Legacy", value: counts.UNCLASSIFIED, color: "#94a3b8" }
    ];

    var barParts = segments
      .filter(function (s) { return s.value > 0; })
      .map(function (s) {
        var pct = ((s.value / total) * 100).toFixed(1);
        return '<div title="' + window.NEAStore.escapeHtml(s.label + ": " + s.value) + '" style="width:' + pct + "%;background:" + s.color + ';height:18px;"></div>';
      })
      .join("");

    var legend = segments
      .map(function (s) {
        var pct = Math.round((s.value / total) * 100);
        return (
          '<div class="bar-row">' +
          '<div class="bar-text"><span><span class="legend-dot" style="background:' + s.color + ';margin-right:6px;"></span>' +
          window.NEAStore.escapeHtml(s.label) +
          "</span><strong>" + s.value + " (" + pct + "%)</strong></div>" +
          "</div>"
        );
      })
      .join("");

    container.innerHTML =
      '<div style="display:flex;overflow:hidden;border-radius:8px;background:#eef4fc;margin-bottom:16px;">' +
      barParts +
      "</div>" +
      legend;
  }

  // Render confirmed TA/DA category distribution returned by backend BI APIs.
  function renderTaDaCategories(container, distribution) {
    if (!container) return;
    if (!distribution || distribution.length === 0) {
      emptyMessage(container);
      return;
    }

    var colors = {
      CAT_1: "#0f3d73",
      CAT_2: "#2563eb",
      CAT_3: "#059669",
      CAT_4: "#d97706",
      CAT_5: "#7c3aed",
      CAT_6: "#0d9488",
      UNCLASSIFIED: "#94a3b8"
    };

    var total = 0;
    for (var i = 0; i < distribution.length; i++) {
      total += Number(distribution[i].count || 0);
    }

    if (total === 0) {
      emptyMessage(container, "No TA/DA category records in the current selection.");
      return;
    }

    var barParts = distribution
      .filter(function (item) { return item.count > 0; })
      .map(function (item) {
        var pct = ((item.count / total) * 100).toFixed(1);
        var color = colors[item.category] || "#64748b";
        return '<div title="' + window.NEAStore.escapeHtml(item.label + ": " + item.count) + '" style="width:' + pct + "%;background:" + color + ';height:18px;"></div>';
      })
      .join("");

    var legend = distribution
      .map(function (item) {
        var pct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        var color = colors[item.category] || "#64748b";
        return (
          '<div class="bar-row">' +
          '<div class="bar-text"><span><span class="legend-dot" style="background:' + color + ';margin-right:6px;"></span>' +
          window.NEAStore.escapeHtml(item.label) +
          "</span><strong>" + item.count + " (" + pct + "%)</strong></div>" +
          "</div>"
        );
      })
      .join("");

    container.innerHTML =
      '<div style="display:flex;overflow:hidden;border-radius:8px;background:#eef4fc;margin-bottom:16px;">' +
      barParts +
      "</div>" +
      legend;
  }

  // ---------- Line chart (SVG, zero dependency) ----------
  function renderLineChart(container, items, options) {
    if (!container) return;
    if (!items || items.length === 0) {
      emptyMessage(container);
      return;
    }

    var opts = options || {};
    var color = opts.color || "#0f3d73";
    var pointColor = opts.pointColor || "#1d4ed8";
    var formatValue = typeof opts.formatValue === "function" ? opts.formatValue : function (v) { return String(v); };
    var formatAxis = typeof opts.formatAxis === "function" ? opts.formatAxis : function (v) { return String(v); };
    var formatPoint = typeof opts.formatPoint === "function" ? opts.formatPoint : formatValue;

    var width = 560;
    var height = 220;
    var padLeft = opts.padLeft || 44;
    var padRight = 24;
    var padTop = 22;
    var padBottom = 44;
    var plotW = width - padLeft - padRight;
    var plotH = height - padTop - padBottom;

    var values = items.map(function (it) { return Number(it.value || 0); });
    var maxVal = 1;
    for (var i = 0; i < values.length; i++) {
      if (values[i] > maxVal) maxVal = values[i];
    }

    var stepX = items.length > 1 ? plotW / (items.length - 1) : plotW;

    var svg = [];
    svg.push('<svg viewBox="0 0 ' + width + " " + height + '" style="width:100%;height:auto;display:block;">');

    // Horizontal grid lines
    var gridSteps = 4;
    for (var g = 0; g <= gridSteps; g++) {
      var gy = padTop + plotH - (plotH * g) / gridSteps;
      var tickVal = Math.round((maxVal * g) / gridSteps);
      svg.push('<line x1="' + padLeft + '" y1="' + gy + '" x2="' + (width - padRight) + '" y2="' + gy + '" stroke="#e2e8f0" stroke-width="1" />');
      svg.push('<text x="' + (padLeft - 6) + '" y="' + (gy + 4) + '" text-anchor="end" font-size="10" fill="#64748b">' +
        window.NEAStore.escapeHtml(formatAxis(tickVal)) + "</text>");
    }

    // Line path
    var points = [];
    for (var i = 0; i < items.length; i++) {
      var x = items.length === 1 ? padLeft + plotW / 2 : padLeft + i * stepX;
      var y = padTop + plotH - (values[i] / maxVal) * plotH;
      points.push(x + "," + y);
    }
    if (points.length > 1) {
      svg.push('<polyline points="' + points.join(" ") + '" fill="none" stroke="' + color +
        '" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"></polyline>');
    }

    // Points + labels
    for (var i = 0; i < items.length; i++) {
      var x = items.length === 1 ? padLeft + plotW / 2 : padLeft + i * stepX;
      var y = padTop + plotH - (values[i] / maxVal) * plotH;
      var tipLabel = window.NEAStore.escapeHtml(items[i].label);
      var tipValue = window.NEAStore.escapeHtml(formatPoint(items[i].value));
      svg.push('<circle data-index="' + i + '" data-tip-label="' + tipLabel + '" data-tip-value="' + tipValue + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" fill="' + pointColor + '" stroke="#ffffff" stroke-width="1.5" style="cursor:pointer;"></circle>');
      if (opts.showPointLabels !== false) {
        svg.push('<text x="' + x.toFixed(1) + '" y="' + (y - 8).toFixed(1) +
          '" text-anchor="middle" font-size="10" font-weight="bold" fill="#0f3d73">' +
          window.NEAStore.escapeHtml(formatPoint(items[i].value)) + "</text>");
      }
    }

    // X axis labels
    for (var i = 0; i < items.length; i++) {
      var x = items.length === 1 ? padLeft + plotW / 2 : padLeft + i * stepX;
      svg.push('<text x="' + x.toFixed(1) + '" y="' + (height - 10).toFixed(1) +
        '" text-anchor="middle" font-size="10.5" fill="#475569">' +
        window.NEAStore.escapeHtml(items[i].label) + "</text>");
    }

    svg.push("</svg>");
    container.innerHTML = svg.join("");

    // Hover tooltips on line points
    var tip = ensureTooltip();
    var svgEl = container.querySelector("svg");
    var currentPoint = null;
    if (svgEl) {
      svgEl.addEventListener("mouseover", function (e) {
        var circ = e.target.closest ? e.target.closest("[data-index]") : null;
        if (!circ) return;
        currentPoint = circ;
        var idx = circ.getAttribute("data-index");
        var item = items[idx];
        if (!item) return;
        var html = window.NEAStore.escapeHtml(item.label) + ": <strong>" + window.NEAStore.escapeHtml(formatPoint(item.value)) + "</strong>";
        showTooltip(tip, html);
      });
      svgEl.addEventListener("mousemove", function (e) {
        if (!currentPoint) return;
        moveTooltip(tip, e.clientX, e.clientY);
      });
      svgEl.addEventListener("mouseout", function (e) {
        if (!currentPoint) return;
        if (e.relatedTarget && svgEl.contains(e.relatedTarget)) return;
        hideTooltip(tip);
        currentPoint = null;
      });
    }
  }

  window.NEACharts = {
    renderVerticalBarChart: renderVerticalBarChart,
    renderHistogram: renderHistogram,
    renderHorizontalBars: renderHorizontalBars,
    renderTaDaSummary: renderTaDaSummary,
    renderTaDaCategories: renderTaDaCategories,
    renderLineChart: renderLineChart
  };
})(window);
