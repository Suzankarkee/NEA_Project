// Lightweight, zero-dependency SVG chart renderers so analytics work 100% offline.

(function (window) {
  "use strict";

  function emptyMessage(container, msg) {
    container.innerHTML =
      '<div class="empty-state"><strong>No analytics data</strong>' +
      window.NEAStore.escapeHtml(msg || "No records match the current scope or filter.") +
      "</div>";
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

    var step = plotW / items.length;
    var barW = Math.min(36, Math.max(14, step * 0.58));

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
      svg.push('<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="4" fill="' + color + '" />');
      svg.push('<text x="' + (bx + barW / 2).toFixed(1) + '" y="' + (by - 5).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="bold" fill="#0f3d73">' + window.NEAStore.escapeHtml(formatValue(item.value)) + "</text>");
      svg.push('<text x="' + (bx + barW / 2).toFixed(1) + '" y="' + (height - 14) + '" text-anchor="middle" font-size="10.5" fill="#475569">' + window.NEAStore.escapeHtml(item.label) + "</text>");
    }

    svg.push("</svg>");
    container.innerHTML = svg.join("");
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
        var pct = Math.max(6, Math.round((item.value / maxVal) * 100));
        var marginStyle = idx === items.length - 1 ? ' style="margin-bottom:0;"' : "";
        return (
          '<div class="bar-row"' + marginStyle + ">" +
          '<div class="bar-text"><span>' + window.NEAStore.escapeHtml(item.label) + "</span><strong>" + window.NEAStore.escapeHtml(formatValue(item.value)) + "</strong></div>" +
          '<div class="bar-bg"><div class="bar-fill" style="width:' + pct + "%;background:" + color + ';"></div></div>' +
          "</div>"
        );
      })
      .join("");

    container.innerHTML = html;
  }

  // Grouped comparison bars for TA vs DA analytics
  function renderTaDaSummary(container, visits) {
    if (!container) return;
    if (!visits || visits.length === 0) {
      emptyMessage(container);
      return;
    }

    var total = visits.length;
    var both = 0;
    var taOnly = 0;
    var daOnly = 0;
    var neither = 0;

    for (var i = 0; i < visits.length; i++) {
      var v = visits[i];
      if (v.ta_provided && v.da_provided) both++;
      else if (v.ta_provided) taOnly++;
      else if (v.da_provided) daOnly++;
      else neither++;
    }

    var segments = [
      { label: "Both TA & DA by NEA", value: both, color: "#0f3d73" },
      { label: "TA Only by NEA", value: taOnly, color: "#2563eb" },
      { label: "DA Only by NEA", value: daOnly, color: "#059669" },
      { label: "Self / Host Funded (No TA/DA)", value: neither, color: "#94a3b8" }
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

  window.NEACharts = {
    renderVerticalBarChart: renderVerticalBarChart,
    renderHorizontalBars: renderHorizontalBars,
    renderTaDaSummary: renderTaDaSummary
  };
})(window);
