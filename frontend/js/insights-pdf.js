// Lazy-loaded Executive PDF Report Generator for Insights (insights.html).
(function (window) {
  "use strict";

  function generate(ctx) {
    var Store = ctx.Store;
    var lastFiltered = ctx.lastFiltered;
    var lastAnalytics = ctx.lastAnalytics;
    var user = ctx.user;
    var pdfBtn = ctx.pdfBtn;
    var employeeHidden = ctx.employeeHidden;
    var dirSelect = ctx.dirSelect;
    var fiscalYearSelect = ctx.fiscalYearSelect;
    var getCurrentFiscalYear = ctx.getCurrentFiscalYear;
    var getActiveReportFilters = ctx.getActiveReportFilters;
    var buildMonthly = ctx.buildMonthly;
    var buildAnnual = ctx.buildAnnual;
    var buildFiscalMonthFallback = ctx.buildFiscalMonthFallback;
    var buildDurationBucketsFallback = ctx.buildDurationBucketsFallback;
    var formatProviderWithAgency = ctx.formatProviderWithAgency;
    var providerLabel = ctx.providerLabel;
    var arrangementLabel = ctx.arrangementLabel;
    var resolveDirectorateName = ctx.resolveDirectorateName || function (v) {
      if (!v) return "";
      if (v.sending_office && String(v.sending_office).trim()) {
        return String(v.sending_office).trim();
      }
      if (user && user.role !== "ADMIN" && user.directorateName) {
        return String(user.directorateName);
      }
      return "";
    };
    var resolveSponsorName = ctx.resolveSponsorName || function (v) {
      if (!v) return "";
      var agency = String(v.agency_name || "").trim();
      if (agency) return agency;
      var manual = String(v.sponsor_agency_name || "").trim();
      if (manual) return manual;
      if (String(v.sending_arrangement || "").toUpperCase() === "ANOTHER_AGENCY") {
        var soa = String(v.sending_office_or_agency || "").trim();
        if (soa) return soa;
      }
      return "";
    };

    // =========================================================================
    // Executive PDF Report Generator (A4 Landscape, jsPDF)
    // Order: Header & KPIs -> Executive Insights -> Tabular Data (Complete
    // Foreign Visit Records) -> Dashboard Graphs & Visual Analysis.
    // Uses discrete page packing so rows and chart cards never get sliced.
    // =========================================================================
    function pdfNiceTicks(maxVal, targetSteps) {
      var steps = targetSteps || 4;
      var safeMax = Math.max(1, Math.ceil(Number(maxVal) || 0));
      var step;
      if (safeMax <= steps) {
        step = 1;
        steps = safeMax;
      } else {
        step = Math.ceil(safeMax / steps);
        safeMax = step * steps;
      }
      var ticks = [];
      for (var i = 0; i <= steps; i++) ticks.push(i * step);
      return { max: safeMax, ticks: ticks };
    }

    function pdfLoadEmblemDataUrl() {
      return new Promise(function (resolve) {
        var settled = false;
        var timer = window.setTimeout(function () {
          if (!settled) {
            settled = true;
            resolve("");
          }
        }, 1500);
        var img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          try {
            var size = 128;
            var c = document.createElement("canvas");
            c.width = size;
            c.height = size;
            var ctx = c.getContext("2d");
            var ratio = Math.min(size / img.naturalWidth, size / img.naturalHeight);
            var dw = img.naturalWidth * ratio;
            var dh = img.naturalHeight * ratio;
            ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
            resolve(c.toDataURL("image/png"));
          } catch (e) {
            resolve("");
          }
        };
        img.onerror = function () {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          resolve("");
        };
        img.src = "assets/nea-emblem.png";
      });
    }

    function pdfBuildTaDaFallback(visits) {
      var counts = {
        CAT_1: 0, CAT_2: 0, CAT_3: 0, CAT_4: 0, CAT_5: 0, CAT_6: 0, UNCLASSIFIED: 0
      };
      (visits || []).forEach(function (v) {
        var cat = v.ta_da_category;
        if (!cat || cat === "UNCLASSIFIED") {
          if (v.ta_provider === "NEA" && v.da_provider === "NEA") cat = "CAT_1";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "NEA") cat = "CAT_2";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "OTHER_AGENCY") cat = "CAT_3";
          else if (v.ta_provider === "NONE" && v.da_provider === "NEA") cat = "CAT_4";
          else if (v.ta_provider === "NEA" && v.da_provider === "NONE") cat = "CAT_5";
          else if (v.ta_provider === "NONE" && v.da_provider === "NONE") cat = "CAT_6";
          else cat = "UNCLASSIFIED";
        }
        counts[cat] = (counts[cat] || 0) + 1;
      });
      return [
        { category: "CAT_1", label: "Category 1 (TA: NEA, DA: NEA)", count: counts.CAT_1 },
        { category: "CAT_2", label: "Category 2 (TA: Agency, DA: NEA)", count: counts.CAT_2 },
        { category: "CAT_3", label: "Category 3 (TA: Agency, DA: Agency)", count: counts.CAT_3 },
        { category: "CAT_4", label: "Category 4 (TA: Self, DA: NEA)", count: counts.CAT_4 },
        { category: "CAT_5", label: "Category 5 (TA: NEA, DA: Self)", count: counts.CAT_5 },
        { category: "CAT_6", label: "Category 6 (TA: Self, DA: Self)", count: counts.CAT_6 },
        { category: "UNCLASSIFIED", label: "Unclassified / Legacy", count: counts.UNCLASSIFIED }
      ];
    }

    function pdfFormatDays(val) {
      if (val === null || val === undefined || val === "" || isNaN(Number(val))) return "N/A";
      return Number(val) + " d";
    }

    function pdfFormatAvgDays(val) {
      if (val === null || val === undefined || val === "" || isNaN(Number(val))) return "N/A";
      return Number(val).toFixed(1) + " d";
    }

    function pdfSafeText(val) {
      var s = val === null || val === undefined ? "" : String(val).trim();
      return s ? s : "N/A";
    }

    function pdfSanitizeFilenamePart(val) {
      return String(val || "report")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "report";
    }

    function pdfComputeDataset(visits, currentFy) {
      var totalVisits = visits.length;
      var durations = [];
      var totalDays = 0;
      var completedCnt = 0;
      var ongoingCnt = 0;
      var upcomingCnt = 0;
      var empMap = {};
      var countryMap = {};
      var fyMap = {};
      var dirMap = {};
      var taDaMap = {};
      var taProvMap = {};
      var daProvMap = {};
      var visitTypeMap = {};
      var agencyMap = {};
      var monthlyMap = {};
      var bsMonthCounts = {};
      var NDL = window.NepaliDateLib;
      var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };

      visits.forEach(function (v) {
        var hasDur = v.duration_days !== null && v.duration_days !== undefined && v.duration_days !== "" && !isNaN(Number(v.duration_days));
        var dur = hasDur ? Number(v.duration_days) : null;
        if (hasDur) {
          durations.push(dur);
          totalDays += dur;
        }

        var st = v.status || Store.getVisitStatus(v);
        if (st === "Completed") completedCnt += 1;
        else if (st === "Ongoing") ongoingCnt += 1;
        else if (st === "Upcoming") upcomingCnt += 1;

        var empKey = v.employeeId != null ? String(v.employeeId) : (v.employee_eid || v.employee_name || "unknown");
        var dirName = resolveDirectorateName(v);
        if (!empMap[empKey]) {
          empMap[empKey] = {
            key: empKey,
            eid: String(v.employee_eid || "").trim(),
            name: String(v.employee_name || "").trim(),
            designation: String(v.employee_designation || "").trim(),
            directorate: dirName,
            office: String(v.working_office || "").trim(),
            totalVisits: 0,
            totalDays: 0,
            recordedDurCount: 0,
            countries: {},
            countryDays: {}
          };
        }
        var emp = empMap[empKey];
        if (!emp.directorate && dirName) emp.directorate = dirName;
        if (!emp.designation && v.employee_designation) emp.designation = String(v.employee_designation).trim();
        emp.totalVisits += 1;
        if (hasDur) {
          emp.totalDays += dur;
          emp.recordedDurCount += 1;
        }

        var country = String(v.country || "").trim();
        if (country) {
          emp.countries[country] = (emp.countries[country] || 0) + 1;
          emp.countryDays[country] = (emp.countryDays[country] || 0) + (hasDur ? dur : 0);

          if (!countryMap[country]) {
            countryMap[country] = {
              country: country,
              visit_count: 0,
              total_days: 0,
              recordedDurCount: 0,
              empSet: {}
            };
          }
          countryMap[country].visit_count += 1;
          if (hasDur) {
            countryMap[country].total_days += dur;
            countryMap[country].recordedDurCount += 1;
          }
          countryMap[country].empSet[empKey] = true;
        }

        var fy = String(v.fiscal_year || "").trim();
        var fyKey = fy || "N/A";
        if (!fyMap[fyKey]) {
          fyMap[fyKey] = {
            fiscal_year: fyKey,
            visit_count: 0,
            total_days: 0,
            recordedDurCount: 0,
            empSet: {},
            countrySet: {},
            is_partial: Boolean(currentFy && fy && fy >= currentFy)
          };
        }
        fyMap[fyKey].visit_count += 1;
        if (hasDur) {
          fyMap[fyKey].total_days += dur;
          fyMap[fyKey].recordedDurCount += 1;
        }
        fyMap[fyKey].empSet[empKey] = true;
        if (country) fyMap[fyKey].countrySet[country] = true;

        var dKey = dirName || "N/A";
        if (!dirMap[dKey]) {
          dirMap[dKey] = {
            directorate: dKey,
            visit_count: 0,
            total_days: 0,
            recordedDurCount: 0,
            empSet: {},
            countryCounts: {}
          };
        }
        dirMap[dKey].visit_count += 1;
        if (hasDur) {
          dirMap[dKey].total_days += dur;
          dirMap[dKey].recordedDurCount += 1;
        }
        dirMap[dKey].empSet[empKey] = true;
        if (country) dirMap[dKey].countryCounts[country] = (dirMap[dKey].countryCounts[country] || 0) + 1;

        var taCat = v.ta_da_category || "UNCLASSIFIED";
        if (taCat === "UNCLASSIFIED") {
          if (v.ta_provider === "NEA" && v.da_provider === "NEA") taCat = "CAT_1";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "NEA") taCat = "CAT_2";
          else if (v.ta_provider === "OTHER_AGENCY" && v.da_provider === "OTHER_AGENCY") taCat = "CAT_3";
          else if (v.ta_provider === "NONE" && v.da_provider === "NEA") taCat = "CAT_4";
          else if (v.ta_provider === "NEA" && v.da_provider === "NONE") taCat = "CAT_5";
          else if (v.ta_provider === "NONE" && v.da_provider === "NONE") taCat = "CAT_6";
        }
        taDaMap[taCat] = (taDaMap[taCat] || 0) + 1;

        var taLbl = formatProviderWithAgency(v.ta_provider, v.ta_provider_label, v);
        if (taLbl && taLbl !== "Not specified") taProvMap[taLbl] = (taProvMap[taLbl] || 0) + 1;
        var daLbl = formatProviderWithAgency(v.da_provider, v.da_provider_label, v);
        if (daLbl && daLbl !== "Not specified") daProvMap[daLbl] = (daProvMap[daLbl] || 0) + 1;

        var vtLbl = String(v.visit_type_label || "").trim();
        if (vtLbl && vtLbl !== "Unclassified / Legacy") {
          visitTypeMap[vtLbl] = (visitTypeMap[vtLbl] || 0) + 1;
        }

        var sponsor = resolveSponsorName(v);
        if (sponsor) {
          agencyMap[sponsor] = (agencyMap[sponsor] || 0) + 1;
        }

        var ym = String(v.visit_from || "").slice(0, 7);
        if (ym.length === 7) monthlyMap[ym] = (monthlyMap[ym] || 0) + 1;

        if (NDL && NDL.adToBsInfo && v.visit_from) {
          var info = NDL.adToBsInfo(v.visit_from);
          if (info && info.month) bsMonthCounts[info.month] = (bsMonthCounts[info.month] || 0) + 1;
        }
      });

      durations.sort(function (a, b) { return a - b; });
      var avgDuration = durations.length ? Math.round((totalDays / durations.length) * 10) / 10 : null;
      var medianDuration = null;
      if (durations.length) {
        var mid = Math.floor(durations.length / 2);
        medianDuration = durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
      }
      var maxDuration = durations.length ? durations[durations.length - 1] : null;

      var empList = Object.keys(empMap).map(function (k) {
        var e = empMap[k];
        var cNames = Object.keys(e.countries).sort();
        var topC = null;
        var topCount = 0;
        var ties = [];
        cNames.forEach(function (c) {
          if (e.countries[c] > topCount) {
            topCount = e.countries[c];
            ties = [c];
          } else if (e.countries[c] === topCount) {
            ties.push(c);
          }
        });
        if (ties.length === 1) topC = ties[0] + " (" + topCount + ")";
        else if (ties.length > 1) topC = ties.slice(0, 3).join(", ") + " (" + topCount + " each)";
        return {
          key: e.key,
          eid: e.eid,
          name: e.name,
          designation: e.designation,
          directorate: e.directorate,
          office: e.office,
          totalVisits: e.totalVisits,
          totalDays: e.totalDays,
          recordedDurCount: e.recordedDurCount,
          avgDuration: e.recordedDurCount ? Math.round((e.totalDays / e.recordedDurCount) * 10) / 10 : null,
          countriesVisited: cNames,
          countryCount: cNames.length,
          countryMap: e.countries,
          countryDays: e.countryDays,
          mostVisitedCountry: topC,
          sharePct: totalVisits ? (e.totalVisits / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.totalVisits - a.totalVisits || b.totalDays - a.totalDays || a.name.localeCompare(b.name);
      });

      var repeatCount = empList.filter(function (e) { return e.totalVisits > 1; }).length;
      var repeatPct = empList.length ? (repeatCount / empList.length) * 100 : 0;

      var countryList = Object.keys(countryMap).map(function (k) {
        var c = countryMap[k];
        return {
          country: c.country,
          visit_count: c.visit_count,
          employee_count: Object.keys(c.empSet).length,
          total_days: c.total_days,
          recordedDurCount: c.recordedDurCount,
          avg_duration_days: c.recordedDurCount ? Math.round((c.total_days / c.recordedDurCount) * 10) / 10 : null,
          share_pct: totalVisits ? (c.visit_count / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.visit_count - a.visit_count || b.total_days - a.total_days || a.country.localeCompare(b.country);
      });

      var fyAsc = Object.keys(fyMap).filter(function (k) { return k !== "N/A"; }).sort();
      if (fyMap["N/A"]) fyAsc.push("N/A");
      var prevFyVisits = null;
      var prevFyPartial = false;
      var fyListAsc = fyAsc.map(function (k) {
        var f = fyMap[k];
        var growth = prevFyVisits ? ((f.visit_count - prevFyVisits) / prevFyVisits) * 100 : null;
        var out = {
          fiscal_year: f.fiscal_year,
          visit_count: f.visit_count,
          employee_count: Object.keys(f.empSet).length,
          unique_countries: Object.keys(f.countrySet).length,
          total_days: f.total_days,
          recordedDurCount: f.recordedDurCount,
          avg_duration_days: f.recordedDurCount ? Math.round((f.total_days / f.recordedDurCount) * 10) / 10 : null,
          share_pct: totalVisits ? (f.visit_count / totalVisits) * 100 : 0,
          growth_pct: growth,
          is_partial: f.is_partial,
          prev_is_partial: prevFyPartial
        };
        if (k !== "N/A") {
          prevFyVisits = f.visit_count;
          prevFyPartial = f.is_partial;
        }
        return out;
      });

      var dirList = Object.keys(dirMap).map(function (k) {
        var d = dirMap[k];
        var empCount = Object.keys(d.empSet).length;
        var topC = "N/A";
        var topCnt = 0;
        Object.keys(d.countryCounts).sort().forEach(function (c) {
          if (d.countryCounts[c] > topCnt) {
            topCnt = d.countryCounts[c];
            topC = c;
          }
        });
        return {
          directorate: d.directorate,
          visit_count: d.visit_count,
          employee_count: empCount,
          total_days: d.total_days,
          recordedDurCount: d.recordedDurCount,
          avg_duration_days: d.recordedDurCount ? Math.round((d.total_days / d.recordedDurCount) * 10) / 10 : null,
          visits_per_employee: empCount ? Math.round((d.visit_count / empCount) * 10) / 10 : 0,
          most_visited_country: topC,
          share_pct: totalVisits ? (d.visit_count / totalVisits) * 100 : 0
        };
      }).sort(function (a, b) {
        return b.visit_count - a.visit_count || b.total_days - a.total_days || a.directorate.localeCompare(b.directorate);
      });

      var taDaLabels = {
        CAT_1: "Category 1 (TA: NEA, DA: NEA)",
        CAT_2: "Category 2 (TA: Agency, DA: NEA)",
        CAT_3: "Category 3 (TA: Agency, DA: Agency)",
        CAT_4: "Category 4 (TA: Self, DA: NEA)",
        CAT_5: "Category 5 (TA: NEA, DA: Self)",
        CAT_6: "Category 6 (TA: Self, DA: Self)",
        UNCLASSIFIED: "Unclassified / Legacy"
      };
      var taDaDist = ["CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6", "UNCLASSIFIED"]
        .filter(function (k) { return (taDaMap[k] || 0) > 0; })
        .map(function (k) {
          return {
            category: k,
            label: taDaLabels[k],
            count: taDaMap[k],
            share_pct: totalVisits ? (taDaMap[k] / totalVisits) * 100 : 0
          };
        });

      function mapToSortedItems(obj, limit) {
        var arr = Object.keys(obj).map(function (k) {
          return { label: k, value: obj[k] };
        }).sort(function (a, b) { return b.value - a.value || a.label.localeCompare(b.label); });
        return limit ? arr.slice(0, limit) : arr;
      }

      var monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      var monthlyItems = Object.keys(monthlyMap).sort().map(function (ym) {
        var p = ym.split("-");
        return { label: (monthNames[parseInt(p[1], 10) - 1] || p[1]) + " '" + p[0].slice(2), value: monthlyMap[ym] };
      });

      var fyOrder = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
      var fiscalMonthItems = fyOrder.map(function (m) {
        return { label: bsMonthShort[m], value: bsMonthCounts[m] || 0 };
      });

      var durBuckets = [
        { label: "1-7 days", low: 1, high: 7 },
        { label: "8-14 days", low: 8, high: 14 },
        { label: "15-30 days", low: 15, high: 30 },
        { label: "31-60 days", low: 31, high: 60 },
        { label: "61+ days", low: 61, high: null }
      ].map(function (def) {
        var cnt = durations.filter(function (d) {
          return def.high === null ? d >= def.low : d >= def.low && d <= def.high;
        }).length;
        return { label: def.label, value: cnt };
      });

      return {
        totalVisits: totalVisits,
        recordedDurCount: durations.length,
        totalDays: totalDays,
        avgDuration: avgDuration,
        medianDuration: medianDuration,
        maxDuration: maxDuration,
        completedCnt: completedCnt,
        ongoingCnt: ongoingCnt,
        upcomingCnt: upcomingCnt,
        repeatCount: repeatCount,
        repeatPct: repeatPct,
        employees: empList,
        countries: countryList,
        fiscalYearsAsc: fyListAsc,
        fiscalYearsDesc: fyListAsc.slice().reverse(),
        directorates: dirList,
        taDaDist: taDaDist,
        taProviders: mapToSortedItems(taProvMap, 8),
        daProviders: mapToSortedItems(daProvMap, 8),
        visitTypes: mapToSortedItems(visitTypeMap, 8),
        agencies: mapToSortedItems(agencyMap, 8),
        monthlyItems: monthlyItems,
        fiscalMonthItems: fiscalMonthItems,
        durationBuckets: durBuckets,
        hasPartialFy: fyListAsc.some(function (f) { return f.is_partial; })
      };
    }

    function pdfBuildInsightItems(ds, scope) {
      var out = [];
      function add(tag, color, title, text) {
        out.push({ tag: tag, color: color, title: title, text: text });
      }
      if (!ds.totalVisits) return out;

      if (ds.countries.length) {
        var topC = ds.countries[0];
        add(
          "DEST",
          "#059669",
          "Most Visited Destination",
          topC.country + " leads with " + topC.visit_count + " visit" + (topC.visit_count === 1 ? "" : "s") +
            (ds.countries.length > 1 ? " (" + topC.share_pct.toFixed(1) + "% share)" : "") +
            " and " + topC.total_days + " recorded day" + (topC.total_days === 1 ? "" : "s") + "."
        );
      }

      if (scope === "ADMIN" && ds.directorates.length >= 2) {
        var topD = ds.directorates[0];
        add(
          "DIR",
          "#7c3aed",
          "Highest-Volume Directorate",
          topD.directorate + " accounts for " + topD.visit_count + " visits (" +
            topD.share_pct.toFixed(1) + "%) across " + topD.employee_count + " traveller" +
            (topD.employee_count === 1 ? "" : "s") + "."
        );
      }

      if (ds.fiscalYearsAsc.length >= 2 && ds.employees.length >= 2) {
        var validFys = ds.fiscalYearsAsc.filter(function (f) { return f.fiscal_year !== "N/A"; });
        if (validFys.length >= 2) {
          var latest = validFys[validFys.length - 1];
          var prev = validFys[validFys.length - 2];
          if (latest.growth_pct !== null) {
            add(
              "FY",
              "#1d4ed8",
              "Fiscal-Year Comparison",
              "FY " + latest.fiscal_year + (latest.is_partial ? " (partial)" : "") +
                " has " + latest.visit_count + " visits, " +
                (latest.growth_pct >= 0 ? "up " : "down ") + Math.abs(latest.growth_pct).toFixed(1) +
                "% vs FY " + prev.fiscal_year + " (" + prev.visit_count + ")" +
                (latest.is_partial ? " — ongoing year is incomplete." : ".")
            );
          }
        }
      }

      if (ds.avgDuration !== null) {
        add(
          "DAYS",
          "#d97706",
          "Trip Duration Profile",
          "Average trip length is " + ds.avgDuration.toFixed(1) + " days (median " +
            (ds.medianDuration !== null ? ds.medianDuration + " d" : "N/A") +
            ", longest " + (ds.maxDuration !== null ? ds.maxDuration + " d" : "N/A") + ")."
        );
      }

      if (ds.employees.length >= 2) {
        var topEmp = ds.employees[0];
        if (topEmp.totalVisits >= 2) {
          add(
            "STAFF",
            "#0f3d73",
            "Most Frequent Traveller",
            (topEmp.eid ? topEmp.eid + " — " : "") + (topEmp.name || "N/A") +
              " made " + topEmp.totalVisits + " visits across " + topEmp.countryCount +
              " countr" + (topEmp.countryCount === 1 ? "y" : "ies") + "."
          );
        }
      }

      if (ds.upcomingCnt + ds.ongoingCnt > 0) {
        add(
          "UPCM",
          "#0d9488",
          "Upcoming & Ongoing Visits",
          ds.upcomingCnt + " upcoming and " + ds.ongoingCnt + " ongoing visit" +
            (ds.upcomingCnt + ds.ongoingCnt === 1 ? "" : "s") + " in the selected scope."
        );
      }

      if (ds.totalVisits >= 3) {
        var peakM = null;
        ds.fiscalMonthItems.forEach(function (m) {
          if (!peakM || m.value > peakM.value) peakM = m;
        });
        if (peakM && peakM.value > 0) {
          add(
            "PEAK",
            "#0d9488",
            "Busiest Fiscal Month",
            peakM.label + " recorded " + peakM.value + " visits (" +
              ((peakM.value / ds.totalVisits) * 100).toFixed(1) + "%)."
          );
        }
      }

      if (ds.agencies.length && ds.totalVisits >= 3) {
        var topAg = ds.agencies[0];
        add(
          "SPON",
          "#b45309",
          "Top Sponsor Agency",
          topAg.label + " supported " + topAg.value + " visits (" +
            ((topAg.value / ds.totalVisits) * 100).toFixed(1) + "%)."
        );
      }

      return out.slice(0, 8);
    }

    var jsPdfLoadPromise = null;
    function ensureJsPdfLoaded() {
      if (window.jspdf && window.jspdf.jsPDF) {
        return Promise.resolve();
      }
      if (jsPdfLoadPromise) return jsPdfLoadPromise;
      jsPdfLoadPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "vendor/jspdf.umd.min.js";
        script.async = true;
        script.onload = function () {
          if (window.jspdf && window.jspdf.jsPDF) {
            resolve();
          } else {
            reject(new Error("PDF library failed to initialize."));
          }
        };
        script.onerror = function () {
          jsPdfLoadPromise = null;
          reject(new Error("PDF library failed to load."));
        };
        document.head.appendChild(script);
      });
      return jsPdfLoadPromise;
    }

    async function generateStructuredPdfReport() {
      var visits = lastFiltered.slice().sort(function (a, b) {
        return String(a.visit_from || "").localeCompare(String(b.visit_from || ""));
      });
      if (!visits.length) {
        window.NEAUI.showToast("No records to export.", "error");
        return;
      }
      var originalLabel = pdfBtn.textContent;
      pdfBtn.disabled = true;
      pdfBtn.textContent = "Generating PDF...";
      try {
        await ensureJsPdfLoaded();
        var doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        var W = 297, H = 210, M = 8, CONTENT_W = W - M * 2, TOP_CONT = 14, BOTTOM_LIMIT = H - 12;
        var y = 8;
        var generated = new Date().toLocaleString();
        var currentFy = getCurrentFiscalYear();
        var ds = pdfComputeDataset(visits, currentFy);
        var analytics = lastAnalytics || {};

        var hasEmployee = Boolean(employeeHidden && employeeHidden.value && employeeHidden.value !== "ALL");
        var hasDir = Boolean(user.role === "ADMIN" && dirSelect && dirSelect.value !== "ALL");
        var scope = hasEmployee || (ds.employees.length === 1 && !hasDir)
          ? "EMPLOYEE"
          : (user.role !== "ADMIN" || hasDir || ds.directorates.length === 1 ? "DIRECTORATE" : "ADMIN");

        var scopeLabel = scope === "EMPLOYEE"
          ? "Individual Employee"
          : (scope === "DIRECTORATE" ? "Directorate" : "Organization-Wide (Admin)");
        var selectedFy = fiscalYearSelect && fiscalYearSelect.value !== "ALL"
          ? "FY " + fiscalYearSelect.value
          : "All Fiscal Years";
        var filters = getActiveReportFilters();
        var filterText = filters.length
          ? filters.map(function (f) { return f.label + ": " + f.value; }).join("  |  ")
          : (user.role === "ADMIN" ? "All organization records" : (user.directorateName || "Directorate records"));
        var useBsDates = Boolean(document.getElementById("repFilterCalBs") && document.getElementById("repFilterCalBs").classList.contains("active"));
        var emblem = await pdfLoadEmblemDataUrl();

        // NEA Brand Palette
        var NAVY = [15, 61, 115];
        var BLUE = [29, 78, 216];
        var TEAL = [13, 148, 136];
        var EMERALD = [5, 150, 105];
        var AMBER = [217, 119, 6];
        var PURPLE = [124, 58, 237];
        var PALE = [238, 244, 252];
        var BORDER = [213, 224, 237];
        var SLATE = [51, 65, 85];
        var MUTED = [100, 116, 139];
        var DARK = [15, 23, 42];

        function safeVal(v) {
          if (v === null || v === undefined) return "Not Recorded";
          var s = String(v).trim();
          return s ? s : "Not Recorded";
        }

        function drawText(value, x, top, maxW, size, style, color, align) {
          doc.setFont("helvetica", style || "normal");
          doc.setFontSize(size || 7);
          doc.setTextColor.apply(doc, color || SLATE);
          var txt = safeVal(value);
          var lines = doc.splitTextToSize(txt, Math.max(4, maxW));
          doc.text(lines, x, top, align ? { align: align } : undefined);
          return lines.length * (size || 7) * 0.41;
        }

        function newPage() {
          doc.addPage();
          y = TOP_CONT;
        }

        function ensure(height) {
          if (y + height > BOTTOM_LIMIT) {
            newPage();
            return true;
          }
          return false;
        }

        function drawSectionHeading(title, note) {
          ensure(10);
          doc.setFillColor.apply(doc, PALE);
          doc.roundedRect(M, y, CONTENT_W, 7, 1, 1, "F");
          doc.setFillColor.apply(doc, NAVY);
          doc.rect(M, y, 1.8, 7, "F");
          drawText(title, M + 3.5, y + 4.8, 165, 9, "bold", NAVY);
          if (note) {
            drawText(note, W - M - 2, y + 4.7, 108, 6.3, "normal", MUTED, "right");
          }
          y += 9;
        }

        function drawSubHeading(title, note, x, width, top) {
          var tx = x !== undefined ? x : M;
          var tw = width !== undefined ? width : CONTENT_W;
          var ty = top !== undefined ? top : y;
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.35);
          doc.line(tx, ty + 5, tx + tw, ty + 5);
          drawText(title, tx, ty + 3.6, tw * 0.65, 7.6, "bold", NAVY);
          if (note) {
            drawText(note, tx + tw, ty + 3.6, tw * 0.35, 6, "normal", MUTED, "right");
          }
          if (top === undefined) y += 6.5;
          return ty + 6.5;
        }

        function drawTable(headers, rows, widths, opts) {
          var o = opts || {};
          var fs = o.fontSize || 5.6;
          var lineH = fs * 0.42 + 0.65;
          var startX = o.x !== undefined ? o.x : M;
          var totalW = widths.reduce(function (acc, w) { return acc + w; }, 0);
          var startY = o.y !== undefined ? o.y : y;
          var aligns = o.aligns || [];

          function drawHeader(hy) {
            doc.setFillColor.apply(doc, NAVY);
            doc.rect(startX, hy, totalW, 6.2, "F");
            var cx = startX;
            headers.forEach(function (h, i) {
              var al = aligns[i] || "left";
              var tx = al === "center" ? cx + widths[i] / 2 : (al === "right" ? cx + widths[i] - 1.2 : cx + 1.2);
              drawText(h, tx, hy + 4.1, widths[i] - 2.4, fs, "bold", [255, 255, 255], al === "left" ? undefined : al);
              cx += widths[i];
            });
            return hy + 6.2;
          }

          if (o.y === undefined && startY + 12 > BOTTOM_LIMIT) {
            newPage();
            startY = y;
          }
          startY = drawHeader(startY);

          rows.forEach(function (row, rowIdx) {
            var cells = row.map(function (cell, i) {
              var txt = cell === null || cell === undefined || cell === "" ? "Not Recorded" : String(cell);
              return doc.splitTextToSize(txt, Math.max(3, widths[i] - 2.2));
            });
            var maxLines = Math.max.apply(null, cells.map(function (l) { return Math.max(1, l.length); }));
            var rh = maxLines * lineH + 1.8;
            if (o.y === undefined && startY + rh > BOTTOM_LIMIT) {
              newPage();
              startY = y;
              if (o.repeatTitle) {
                startY = drawSubHeading(o.repeatTitle + " (continued)", o.repeatNote || "", startX, totalW, startY);
              }
              startY = drawHeader(startY);
            }
            if (rowIdx % 2 === 1) {
              doc.setFillColor(248, 250, 252);
              doc.rect(startX, startY, totalW, rh, "F");
            }
            var cx = startX;
            cells.forEach(function (lines, i) {
              var al = aligns[i] || "left";
              var tx = al === "center" ? cx + widths[i] / 2 : (al === "right" ? cx + widths[i] - 1.2 : cx + 1.2);
              doc.setFont("helvetica", o.boldCols && o.boldCols[i] ? "bold" : "normal");
              doc.setFontSize(fs);
              doc.setTextColor.apply(doc, SLATE);
              doc.text(lines, tx, startY + lineH + 0.2, al === "left" ? undefined : { align: al });
              doc.setDrawColor.apply(doc, BORDER);
              doc.setLineWidth(0.18);
              doc.line(cx, startY, cx, startY + rh);
              cx += widths[i];
            });
            doc.line(startX + totalW, startY, startX + totalW, startY + rh);
            doc.line(startX, startY + rh, startX + totalW, startY + rh);
            startY += rh;
          });

          if (o.y === undefined) {
            y = startY + (o.gapAfter !== undefined ? o.gapAfter : 3.5);
          }
          return startY;
        }

        // Accurate TA/DA formatter: separates TA & DA, never invents monetary amounts,
        // never labels categories as proof of payment.
        function formatTaDaArrangement(v, key) {
          var code = String(v[key + "_provider"] || "").toUpperCase();
          var boolVal = v[key + "_provided"];
          var agency = String(v.agency_name || v.sponsor_agency_name || "").trim();
          var catSuffix = "";
          if (key === "ta" && v.ta_da_category && v.ta_da_category !== "UNCLASSIFIED") {
            catSuffix = "\n(" + String(v.ta_da_category).replace("CAT_", "Cat. ") + ")";
          }
          if (code === "NEA") return "Provided (NEA)" + catSuffix;
          if (code === "OTHER_AGENCY") {
            return (agency ? "Provided (" + agency + ")" : "Provided (Another Agency)") + catSuffix;
          }
          if (code === "NONE") return "Not Provided (Self)" + catSuffix;
          if (boolVal === true) return "Provided (Legacy)" + catSuffix;
          if (boolVal === false) return "Not Provided (Legacy)" + catSuffix;
          return "Not Recorded";
        }

        // Business Rule: Own Office -> derive Directorate/Department from employee relationship.
        function formatSendingArrangement(v) {
          var arr = String(v.sending_arrangement || "").toUpperCase();
          var dirName = resolveDirectorateName(v) || v.employee_department || v.working_office || "";
          if (arr === "OWN_OFFICE") {
            return "Own Office" + (dirName ? "\n(NEA – " + dirName + ")" : "");
          }
          if (arr === "ANOTHER_OFFICE") {
            return "Another Office" + (v.sending_office_or_agency ? "\n(" + v.sending_office_or_agency + ")" : "");
          }
          if (arr === "ANOTHER_AGENCY") {
            return "Another Agency" + (v.sending_office_or_agency ? "\n(" + v.sending_office_or_agency + ")" : "");
          }
          return v.sending_office_or_agency ? String(v.sending_office_or_agency) : "Not Recorded";
        }

        // Business Rule: Own Office -> "NEA – <Directorate>"; Another Agency -> actual recorded agency;
        // never guess sponsor from unrelated fields.
        function formatSponsorAgency(v) {
          var explicit = String(v.agency_name || v.sponsor_agency_name || "").trim();
          if (explicit) return explicit;
          if (String(v.sending_arrangement || "").toUpperCase() === "OWN_OFFICE") {
            var dirName = resolveDirectorateName(v) || v.employee_department || "";
            return dirName ? "NEA – " + dirName : "NEA – Own Office";
          }
          return "Not Recorded";
        }

        function formatVisitDate(v, which) {
          var approved = which === "from"
            ? (useBsDates ? (v.visit_from_bs || v.visit_from) : v.visit_from)
            : (useBsDates ? (v.visit_to_bs || v.visit_to) : v.visit_to);
          var actual = which === "from"
            ? (useBsDates ? (v.actual_departure_date_bs || v.actual_departure_date) : v.actual_departure_date)
            : (useBsDates ? (v.actual_arrival_date_bs || v.actual_arrival_date) : v.actual_arrival_date);
          var base = safeVal(approved);
          if (actual) {
            return base + "\nActual: " + actual;
          }
          return base;
        }

        // Vector Chart Renderers (matching Dashboard chart types)
        function drawChartFrame(title, subtitle, x, top, w, h) {
          doc.setFillColor(255, 255, 255);
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.3);
          doc.roundedRect(x, top, w, h, 1.5, 1.5, "FD");
          drawText(title, x + 3, top + 4.5, w - 6, 7.2, "bold", NAVY);
          if (subtitle) {
            drawText(subtitle, x + 3, top + 8.2, w - 6, 5.4, "normal", MUTED);
          }
          doc.setDrawColor(226, 232, 240);
          doc.line(x + 2.5, top + 9.8, x + w - 2.5, top + 9.8);
          return { cx: x + 3, cy: top + 11.5, cw: w - 6, ch: h - 13.5 };
        }

        function drawHorizontalBarChart(title, subtitle, items, x, top, w, h, color) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).filter(function (d) { return Number(d.value || 0) > 0; }).slice(0, 6);
          if (!list.length) {
            drawText("No data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var maxVal = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var totalVal = list.reduce(function (acc, d) { return acc + Number(d.value || 0); }, 0);
          var rowH = Math.min(6.4, box.ch / Math.max(1, list.length));
          var labelW = box.cw * 0.36;
          var valW = 14;
          var barMaxW = box.cw - labelW - valW - 2;
          list.forEach(function (d, idx) {
            var ry = box.cy + idx * rowH;
            var lbl = String(d.label || "N/A");
            if (lbl.length > 26) lbl = lbl.slice(0, 24) + "...";
            drawText(lbl, box.cx, ry + 3.2, labelW - 1.5, 5.4, "normal", SLATE);
            doc.setFillColor(238, 242, 247);
            doc.roundedRect(box.cx + labelW, ry + 0.7, barMaxW, 3.1, 0.8, 0.8, "F");
            var fillW = Math.max(1.5, (Number(d.value || 0) / maxVal) * barMaxW);
            doc.setFillColor.apply(doc, color);
            doc.roundedRect(box.cx + labelW, ry + 0.7, fillW, 3.1, 0.8, 0.8, "F");
            var pct = totalVal > 0 ? Math.round((Number(d.value || 0) / totalVal) * 100) : 0;
            drawText(d.value + " (" + pct + "%)", box.cx + box.cw, ry + 3.2, valW, 5.2, "bold", NAVY, "right");
          });
        }

        function drawVerticalBarChart(title, subtitle, items, x, top, w, h, color, isHistogram) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(0, 10);
          if (!list.length || !list.some(function (d) { return Number(d.value || 0) > 0; })) {
            drawText("No data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 8, padB = 7.5, padT = 3.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var step = plotW / list.length;
          var barW = isHistogram ? Math.max(3, step - 0.8) : Math.min(11, Math.max(3.5, step * 0.56));
          list.forEach(function (d, idx) {
            var val = Number(d.value || 0);
            var bh = val > 0 ? Math.max(0.8, (val / maxVal) * plotH) : 0;
            var bx = plotX + idx * step + (step - barW) / 2;
            var by = plotY + plotH - bh;
            if (bh > 0) {
              doc.setFillColor.apply(doc, color);
              doc.rect(bx, by, barW, bh, "F");
            }
            if (val > 0) {
              drawText(String(val), bx + barW / 2, by - 1, step, 5, "bold", NAVY, "center");
            }
            var lbl = String(d.label || "");
            if (lbl.length > 9) lbl = lbl.slice(0, 8) + "..";
            drawText(lbl, bx + barW / 2, plotY + plotH + 4.2, step + 2, 4.9, "normal", SLATE, "center");
          });
        }

        function drawLineChart(title, subtitle, items, x, top, w, h, color) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(-12);
          if (!list.length || !list.some(function (d) { return Number(d.value || 0) > 0; })) {
            drawText("No trend data available for this selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 8, padR = 3, padB = 7.5, padT = 3.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - padR, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); })) || 1;
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var n = list.length;
          var stepX = n > 1 ? plotW / (n - 1) : 0;
          var pts = list.map(function (d, i) {
            var px = n === 1 ? plotX + plotW / 2 : plotX + i * stepX;
            var val = Number(d.value || 0);
            var py = plotY + plotH - (val / maxVal) * plotH;
            return { x: px, y: py, val: val, label: String(d.label || "") };
          });

          if (pts.length > 1) {
            doc.setDrawColor.apply(doc, color);
            doc.setLineWidth(0.65);
            for (var i = 0; i < pts.length - 1; i++) {
              doc.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
            }
          }

          var lblStep = n > 9 ? Math.ceil(n / 7) : 1;
          pts.forEach(function (p, idx) {
            doc.setFillColor.apply(doc, color);
            doc.circle(p.x, p.y, 0.9, "F");
            if (p.val > 0 && (idx % lblStep === 0 || idx === n - 1 || p.val === rawMax)) {
              drawText(String(p.val), p.x, p.y - 1.5, 10, 4.9, "bold", NAVY, "center");
            }
            if (idx % lblStep === 0 || idx === n - 1) {
              var lbl = p.label.length > 7 ? p.label.slice(0, 6) : p.label;
              drawText(lbl, p.x, plotY + plotH + 4.2, 14, 4.8, "normal", SLATE, "center");
            }
          });
        }

        function drawStackedTaDaChart(title, subtitle, dist, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (dist || []).filter(function (d) { return Number(d.count || 0) > 0; });
          var total = list.reduce(function (acc, d) { return acc + Number(d.count || 0); }, 0);
          if (!total) {
            drawText("No TA/DA category records in selection.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var palette = {
            CAT_1: NAVY, CAT_2: BLUE, CAT_3: EMERALD,
            CAT_4: AMBER, CAT_5: PURPLE, CAT_6: TEAL, UNCLASSIFIED: [148, 163, 184]
          };
          var bx = box.cx;
          var barY = box.cy + 1.5;
          list.forEach(function (d) {
            var segW = (Number(d.count) / total) * box.cw;
            doc.setFillColor.apply(doc, palette[d.category] || MUTED);
            doc.rect(bx, barY, segW, 4.2, "F");
            bx += segW;
          });
          var ly = barY + 8.2;
          var rowStep = Math.min(5.2, (box.ch - 9) / Math.max(1, list.length));
          list.slice(0, 6).forEach(function (d, idx) {
            var iy = ly + idx * rowStep;
            doc.setFillColor.apply(doc, palette[d.category] || MUTED);
            doc.rect(box.cx, iy - 2.1, 2.3, 2.3, "F");
            var pct = ((Number(d.count) / total) * 100).toFixed(1);
            drawText(d.label, box.cx + 3.6, iy, box.cw - 24, 5.2, "normal", SLATE);
            drawText(d.count + " (" + pct + "%)", box.cx + box.cw, iy, 20, 5.2, "bold", NAVY, "right");
          });
        }

        function drawDoughnutChart(title, subtitle, items, x, top, w, h, palette) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).filter(function (d) { return Number(d.value || 0) > 0; });
          var total = list.reduce(function (acc, d) { return acc + Number(d.value || 0); }, 0);
          if (!total) {
            drawText("Insufficient data for this chart.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var colors = palette || [NAVY, EMERALD, AMBER, BLUE, PURPLE, TEAL, MUTED];
          var outerR = Math.min(box.ch * 0.44, box.cw * 0.22, 15.5);
          var innerR = outerR * 0.54;
          var cx = box.cx + outerR + 2;
          var cy = box.cy + box.ch * 0.5;
          var startAngle = -Math.PI / 2;

          list.forEach(function (d, idx) {
            var sliceAngle = (Number(d.value) / total) * Math.PI * 2;
            var col = colors[idx % colors.length];
            doc.setFillColor.apply(doc, col);
            var steps = Math.max(4, Math.ceil((sliceAngle / (Math.PI * 2)) * 48));
            var stepAngle = sliceAngle / steps;
            for (var s = 0; s < steps; s++) {
              var a1 = startAngle + s * stepAngle;
              var a2 = startAngle + (s + 1) * stepAngle;
              doc.triangle(
                cx, cy,
                cx + Math.cos(a1) * outerR, cy + Math.sin(a1) * outerR,
                cx + Math.cos(a2) * outerR, cy + Math.sin(a2) * outerR,
                "F"
              );
            }
            startAngle += sliceAngle;
          });

          doc.setFillColor(255, 255, 255);
          doc.circle(cx, cy, innerR, "F");
          drawText(String(total), cx, cy + 1.4, innerR * 1.8, 7.5, "bold", NAVY, "center");

          var legX = cx + outerR + 5;
          var legW = box.cx + box.cw - legX;
          var rowStep = Math.min(5.6, (box.ch - 2) / Math.max(1, list.length));
          var legY = box.cy + Math.max(2, (box.ch - list.length * rowStep) / 2) + 2;
          list.slice(0, 6).forEach(function (d, idx) {
            var iy = legY + idx * rowStep;
            var col = colors[idx % colors.length];
            doc.setFillColor.apply(doc, col);
            doc.rect(legX, iy - 2.1, 2.3, 2.3, "F");
            var lbl = String(d.label || "N/A");
            if (lbl.length > 22) lbl = lbl.slice(0, 20) + "..";
            var valStr = total >= 3
              ? d.value + " (" + ((Number(d.value) / total) * 100).toFixed(0) + "%)"
              : String(d.value);
            drawText(lbl, legX + 3.4, iy, legW - 17, 5.1, "normal", SLATE);
            drawText(valStr, box.cx + box.cw, iy, 16, 5.1, "bold", NAVY, "right");
          });
        }

        function drawGroupedBarChart(title, subtitle, categories, seriesA, seriesB, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var hasData = (seriesA.values || []).some(function (v) { return v > 0; }) ||
                        (seriesB.values || []).some(function (v) { return v > 0; });
          if (!categories.length || !hasData) {
            drawText("Insufficient data for this chart.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          doc.setFillColor.apply(doc, seriesA.color);
          doc.rect(box.cx + box.cw - 28, box.cy - 0.3, 2.4, 2.4, "F");
          drawText(seriesA.label, box.cx + box.cw - 24.5, box.cy + 1.8, 10, 5, "bold", SLATE);
          doc.setFillColor.apply(doc, seriesB.color);
          doc.rect(box.cx + box.cw - 13, box.cy - 0.3, 2.4, 2.4, "F");
          drawText(seriesB.label, box.cx + box.cw - 9.5, box.cy + 1.8, 10, 5, "bold", SLATE);

          var padL = 8, padT = 5.5, padB = 7.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, (seriesA.values || []).concat(seriesB.values || []).concat([1]));
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(String(tv), plotX - 1.5, gy + 1.2, padL - 2, 5, "normal", MUTED, "right");
          });

          var groupW = plotW / categories.length;
          var barW = Math.min(7.5, Math.max(2.5, groupW * 0.32));
          categories.forEach(function (cat, idx) {
            var gx = plotX + idx * groupW + groupW / 2;
            var va = Number((seriesA.values || [])[idx] || 0);
            var vb = Number((seriesB.values || [])[idx] || 0);
            var ha = va > 0 ? Math.max(0.8, (va / maxVal) * plotH) : 0;
            var hb = vb > 0 ? Math.max(0.8, (vb / maxVal) * plotH) : 0;
            if (ha > 0) {
              doc.setFillColor.apply(doc, seriesA.color);
              doc.rect(gx - barW - 0.5, plotY + plotH - ha, barW, ha, "F");
              drawText(String(va), gx - barW / 2 - 0.5, plotY + plotH - ha - 1, barW + 2, 4.8, "bold", NAVY, "center");
            }
            if (hb > 0) {
              doc.setFillColor.apply(doc, seriesB.color);
              doc.rect(gx + 0.5, plotY + plotH - hb, barW, hb, "F");
              drawText(String(vb), gx + barW / 2 + 0.5, plotY + plotH - hb - 1, barW + 2, 4.8, "bold", EMERALD, "center");
            }
            drawText(cat, gx, plotY + plotH + 4.2, groupW, 4.9, "normal", SLATE, "center");
          });
        }

        function drawTripDurationChart(title, subtitle, items, avgVal, x, top, w, h) {
          var box = drawChartFrame(title, subtitle, x, top, w, h);
          var list = (items || []).slice(0, 12);
          if (!list.length) {
            drawText("No recorded trip durations available.", box.cx, box.cy + 10, box.cw, 6, "italic", MUTED);
            return;
          }
          var padL = 9, padT = 4, padB = 7.5;
          var plotX = box.cx + padL, plotY = box.cy + padT;
          var plotW = box.cw - padL - 2, plotH = box.ch - padT - padB;
          var rawMax = Math.max.apply(null, list.map(function (d) { return Number(d.value || 0); }).concat([1]));
          var tickInfo = pdfNiceTicks(rawMax, 3);
          var maxVal = tickInfo.max;

          tickInfo.ticks.forEach(function (tv) {
            var gy = plotY + plotH - (plotH * tv) / maxVal;
            doc.setDrawColor(tv === 0 ? 180 : 226, tv === 0 ? 195 : 232, tv === 0 ? 210 : 240);
            doc.setLineWidth(0.2);
            doc.line(plotX, gy, plotX + plotW, gy);
            drawText(tv + "d", plotX - 1.5, gy + 1.2, padL - 2, 4.9, "normal", MUTED, "right");
          });

          var step = plotW / list.length;
          var barW = Math.min(10, Math.max(3, step * 0.56));
          list.forEach(function (d, idx) {
            var val = Number(d.value || 0);
            var bh = val > 0 ? Math.max(0.8, (val / maxVal) * plotH) : 0;
            var bx = plotX + idx * step + (step - barW) / 2;
            var by = plotY + plotH - bh;
            if (bh > 0) {
              doc.setFillColor.apply(doc, d.isLongest ? AMBER : TEAL);
              doc.rect(bx, by, barW, bh, "F");
              drawText(val + "d", bx + barW / 2, by - 1, step, 4.8, "bold", NAVY, "center");
            }
            var lbl = String(d.label || "");
            if (lbl.length > 8) lbl = lbl.slice(0, 7);
            drawText(lbl, bx + barW / 2, plotY + plotH + 4.2, step + 2, 4.7, "normal", SLATE, "center");
          });

          if (avgVal !== null && avgVal > 0 && avgVal <= maxVal) {
            var ay = plotY + plotH - (avgVal / maxVal) * plotH;
            doc.setDrawColor.apply(doc, NAVY);
            doc.setLineWidth(0.35);
            for (var dx = plotX; dx < plotX + plotW; dx += 3) {
              doc.line(dx, ay, Math.min(dx + 1.6, plotX + plotW), ay);
            }
          }
        }

        // =====================================================================
        // PAGE 1: OFFICIAL NEA HEADER, REPORT INFO, KPI CARDS & VISIT RECORDS
        // =====================================================================
        if (typeof doc.setProperties === "function") {
          doc.setProperties({
            title: "NEA Foreign Visit Audit & Insights Report",
            subject: "Foreign Visit Audit & Insights (" + scopeLabel + ")",
            author: "Nepal Electricity Authority",
            creator: "NEA Foreign Visit Management System"
          });
        }

        doc.setFillColor.apply(doc, NAVY);
        doc.rect(0, 0, W, 27, "F");
        doc.setFillColor(217, 119, 6);
        doc.rect(0, 27, W, 0.9, "F");

        if (emblem) {
          doc.setFillColor(255, 255, 255);
          doc.circle(M + 9.5, 13.5, 9.5, "F");
          doc.addImage(emblem, "PNG", M + 1.2, 5.2, 16.6, 16.6);
        }
        var titleX = emblem ? M + 22 : M;
        drawText("NEPAL ELECTRICITY AUTHORITY", titleX, 10.5, 155, 13, "bold", [255, 255, 255]);
        drawText("Foreign Visit Audit & Insights Report", titleX, 17, 155, 9.2, "bold", [219, 234, 254]);
        drawText("Official Administrative & Audit Record", titleX, 22.2, 155, 6.5, "normal", [191, 219, 254]);

        drawText("Scope: " + scopeLabel, W - M, 9.5, 86, 7.2, "bold", [255, 255, 255], "right");
        drawText("Fiscal Year: " + selectedFy, W - M, 14.5, 86, 6.4, "normal", [219, 234, 254], "right");
        drawText("Generated: " + generated, W - M, 19.2, 86, 6.1, "normal", [219, 234, 254], "right");
        drawText("Authorized Records: " + visits.length, W - M, 23.8, 86, 6.4, "bold", [255, 255, 255], "right");

        y = 30.2;
        var contextParts = ["Report Scope: " + scopeLabel];
        if (scope === "EMPLOYEE" && ds.employees[0]) {
          contextParts.push("Employee: " + safeVal(ds.employees[0].name) + " (" + safeVal(ds.employees[0].eid) + ")");
          contextParts.push("Directorate: " + safeVal(ds.employees[0].directorate));
        } else if (scope === "DIRECTORATE") {
          var dirMetaName = (ds.directorates[0] && ds.directorates[0].directorate) || user.directorateName || "Not Recorded";
          contextParts.push("Directorate: " + dirMetaName);
        }
        contextParts.push("Fiscal Year: " + selectedFy);
        contextParts.push("Calendar: " + (useBsDates ? "BS (Nepali)" : "AD (Gregorian)"));
        contextParts.push("Filters: " + filterText);

        doc.setFillColor(248, 250, 252);
        doc.setDrawColor.apply(doc, BORDER);
        var filterLines = doc.splitTextToSize(contextParts.join("   |   "), CONTENT_W - 6);
        var filterBoxH = Math.max(6.5, filterLines.length * 3.1 + 2.8);
        doc.roundedRect(M, y, CONTENT_W, filterBoxH, 1, 1, "FD");
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.1);
        doc.setTextColor.apply(doc, SLATE);
        doc.text(filterLines, M + 3, y + 4.0);
        y += filterBoxH + 2.8;

        // Executive Summary KPI Cards (4 compact cards)
        var kpiItems = [
          {
            label: "Total Foreign Visits",
            value: String(ds.totalVisits),
            sub: scope === "EMPLOYEE" ? (ds.completedCnt + " completed") : (ds.employees.length + " employee(s) travelled"),
            accent: NAVY
          },
          {
            label: "Total Foreign Visit Days",
            value: ds.recordedDurCount ? ds.totalDays + " d" : "Not Recorded",
            sub: "Avg: " + pdfFormatAvgDays(ds.avgDuration) + (ds.maxDuration !== null ? " | Max: " + ds.maxDuration + " d" : ""),
            accent: TEAL
          },
          {
            label: "Unique Destination Countries",
            value: String(ds.countries.length),
            sub: ds.countries[0] ? "Top: " + ds.countries[0].country + " (" + ds.countries[0].visit_count + ")" : "No destinations",
            accent: EMERALD
          },
          {
            label: "Upcoming Visits",
            value: String(ds.upcomingCnt),
            sub: ds.ongoingCnt + " ongoing | " + ds.completedCnt + " completed",
            accent: AMBER
          }
        ];
        var kpiGap = 4;
        var kpiW = (CONTENT_W - kpiGap * 3) / 4;
        var kpiH = 14.5;
        kpiItems.forEach(function (k, idx) {
          var kx = M + idx * (kpiW + kpiGap);
          doc.setFillColor(248, 251, 255);
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.25);
          doc.roundedRect(kx, y, kpiW, kpiH, 1.2, 1.2, "FD");
          doc.setFillColor.apply(doc, k.accent);
          doc.rect(kx, y, kpiW, 1.1, "F");
          drawText(k.label.toUpperCase(), kx + 2.5, y + 4.0, kpiW - 5, 5.1, "bold", MUTED);
          drawText(k.value, kx + 2.5, y + 9.2, kpiW - 5, 9.8, "bold", DARK);
          drawText(k.sub, kx + 2.5, y + 12.8, kpiW - 5, 5.1, "normal", SLATE);
        });
        y += kpiH + 3.2;

        // =====================================================================
        // SECTION 1: EXECUTIVE INSIGHTS
        // =====================================================================
        if (y > BOTTOM_LIMIT - 35) {
          newPage();
        } else {
          y += 2;
        }
        drawSectionHeading(
          "1. Executive Insights",
          "Reused from Insights Dashboard • Scoped to " + scopeLabel
        );
        var domInsightNodes = document.querySelectorAll("#repInsightList .insight-item");
        var insightPairs = Array.prototype.map.call(domInsightNodes, function (node) {
          var strongEl = node.querySelector("strong");
          var title = strongEl ? strongEl.textContent.trim() : "Insight";
          var divEl = node.querySelector("div");
          var fullText = divEl ? divEl.textContent.replace(/\s+/g, " ").trim() : node.textContent.replace(/\s+/g, " ").trim();
          var body = title && fullText.indexOf(title) === 0 ? fullText.slice(title.length).trim() : fullText;
          return { title: title, text: body };
        }).filter(function (it) { return it.text; });

        if (!insightPairs.length) {
          insightPairs = pdfBuildInsightItems(ds, scope).map(function (it) {
            return { title: it.title, text: it.text };
          });
        }
        if (scope === "EMPLOYEE") {
          insightPairs = insightPairs.filter(function (it) {
            return !/Directorate with highest|Most frequent traveller|Repeat travellers|Fiscal-year comparison/i.test(it.title + " " + it.text);
          });
        } else if (scope === "DIRECTORATE") {
          insightPairs = insightPairs.filter(function (it) {
            return !/Directorate with highest/i.test(it.title + " " + it.text);
          });
        }

        if (insightPairs.length) {
          var cardW = (CONTENT_W - 6) / 2;
          for (var ii = 0; ii < insightPairs.length; ii += 2) {
            var pair = [insightPairs[ii], insightPairs[ii + 1]];
            var metrics = pair.map(function (item) {
              if (!item) return { h: 0 };
              var tLines = doc.splitTextToSize(item.title, cardW - 8);
              var bLines = doc.splitTextToSize(item.text, cardW - 8);
              var tH = tLines.length * 3.0;
              var bH = bLines.length * 2.65;
              return { tLines: tLines, bLines: bLines, tH: tH, h: Math.max(13, 3.6 + tH + 1.2 + bH + 2.2) };
            });
            var rowCardH = Math.max(metrics[0].h, metrics[1].h);
            ensure(rowCardH + 2.5);
            pair.forEach(function (item, ci) {
              if (!item) return;
              var m = metrics[ci];
              var cx = M + ci * (cardW + 6);
              doc.setFillColor(248, 251, 255);
              doc.setDrawColor.apply(doc, BORDER);
              doc.setLineWidth(0.25);
              doc.roundedRect(cx, y, cardW, rowCardH, 1, 1, "FD");
              doc.setFillColor.apply(doc, NAVY);
              doc.rect(cx, y, 1.4, rowCardH, "F");
              doc.setFont("helvetica", "bold");
              doc.setFontSize(6.6);
              doc.setTextColor.apply(doc, NAVY);
              doc.text(m.tLines, cx + 3.5, y + 4.3);
              doc.setFont("helvetica", "normal");
              doc.setFontSize(5.9);
              doc.setTextColor.apply(doc, SLATE);
              doc.text(m.bLines, cx + 3.5, y + 4.3 + m.tH + 1.1);
            });
            y += rowCardH + 2.5;
          }
        } else {
          drawText("Insufficient data to generate reliable executive insights for the current filtered selection.", M, y + 3, CONTENT_W, 6.5, "italic", MUTED);
          y += 8;
        }

        // =====================================================================
        // SECTION 2: COMPLETE FOREIGN VISIT RECORDS (TABULAR DATA)
        // =====================================================================
        if (y > BOTTOM_LIMIT - 30) {
          newPage();
        } else {
          y += 2;
        }
        drawSectionHeading(
          "2. Complete Foreign Visit Records",
          visits.length + " authorized record" + (visits.length === 1 ? "" : "s") + " • Chronological order"
        );
        var auditHeaders = [
          "S.N.", "Employee", "Employee ID", "Directorate", "Destination",
          "Departure", "Return", "Duration", "Purpose",
          "TA Arrangement", "DA Arrangement", "Sending Arrangement", "Sponsor/Agency", "Status"
        ];
        var auditWidths = [7, 26, 14, 22, 16, 18, 18, 11, 34, 24, 24, 28, 24, 15];
        var auditAligns = ["center", "left", "center", "left", "left", "center", "center", "center", "left", "left", "left", "left", "left", "center"];
        var auditRows = visits.map(function (v, idx) {
          var empName = safeVal(v.employee_name);
          var desig = String(v.employee_designation || "").trim();
          var empCell = desig ? empName + "\n(" + desig + ")" : empName;
          return [
            idx + 1,
            empCell,
            safeVal(v.employee_eid),
            safeVal(resolveDirectorateName(v)),
            safeVal(v.country),
            formatVisitDate(v, "from"),
            formatVisitDate(v, "to"),
            pdfFormatDays(v.duration_days),
            safeVal(v.display_purpose || v.purpose),
            formatTaDaArrangement(v, "ta"),
            formatTaDaArrangement(v, "da"),
            formatSendingArrangement(v),
            formatSponsorAgency(v),
            safeVal(v.status || Store.getVisitStatus(v))
          ];
        });
        drawTable(auditHeaders, auditRows, auditWidths, {
          fontSize: 5.3,
          aligns: auditAligns,
          repeatTitle: "2. Complete Foreign Visit Records",
          repeatNote: "All matching authorized records",
          gapAfter: 2
        });
        drawText(
          "Note: TA/DA arrangements reflect recorded categories/providers only, not payment confirmation or monetary expenditure.",
          M, y + 1.5, CONTENT_W, 5.5, "italic", MUTED
        );
        y += 4;

        var sendingCounts = visits.reduce(function (acc, v) {
          var k = formatSendingArrangement(v).replace(/\n/g, " ");
          acc[k] = (acc[k] || 0) + 1;
          return acc;
        }, {});

        // =====================================================================
        // SECTION 3: DASHBOARD GRAPHS & VISUAL ANALYSIS (insights.html charts only)
        // =====================================================================
        if (y > BOTTOM_LIMIT - 55) {
          newPage();
        } else {
          y += 2;
        }
        drawSectionHeading(
          "3. Dashboard Graphs & Visual Analysis",
          "Reused from Insights Dashboard charts • Reflects active filters"
        );

        var bsMonthShort = { 1: "Bai", 2: "Jes", 3: "Asa", 4: "Shr", 5: "Bhd", 6: "Asw", 7: "Kar", 8: "Man", 9: "Pou", 10: "Mag", 11: "Fal", 12: "Cha" };
        var countryChartItems = (analytics.country_distribution && analytics.country_distribution.length)
          ? analytics.country_distribution.slice(0, 10).map(function (r) { return { label: r.country || "Not Recorded", value: r.visit_count }; })
          : ds.countries.map(function (c) { return { label: c.country, value: c.visit_count }; });
        var dirChartItems = (analytics.directorate_distribution && analytics.directorate_distribution.length)
          ? analytics.directorate_distribution.map(function (r) { return { label: r.directorate__name || "Not Recorded", value: r.visit_count }; })
          : ds.directorates.map(function (d) { return { label: d.directorate, value: d.visit_count }; });
        var fyChartItems = (analytics.fiscal_year_comparison && analytics.fiscal_year_comparison.length)
          ? analytics.fiscal_year_comparison.map(function (r) { return { label: "FY " + (r.fiscal_year || "N/A"), value: r.visit_count }; })
          : ds.fiscalYearsAsc.map(function (f) { return { label: "FY " + f.fiscal_year + (f.is_partial ? "*" : ""), value: f.visit_count }; });
        var fiscalMonthChartItems = (analytics.fiscal_month_trends && analytics.fiscal_month_trends.length)
          ? analytics.fiscal_month_trends.map(function (r) { return { label: bsMonthShort[r.bs_month] || r.label, value: r.visit_count }; })
          : ds.fiscalMonthItems;
        var monthlyChartItems = (analytics.monthly_trends && analytics.monthly_trends.length)
          ? analytics.monthly_trends.map(function (r) { return { label: r.label || r.month || "", value: r.visit_count }; })
          : ds.monthlyItems;
        var durationChartItems = (analytics.duration_buckets && analytics.duration_buckets.length)
          ? analytics.duration_buckets.map(function (r) { return { label: r.label, value: r.count }; })
          : ds.durationBuckets;
        var taDaChartItems = (analytics.ta_da_distribution && analytics.ta_da_distribution.length)
          ? analytics.ta_da_distribution
          : ds.taDaDist;
        var statusChartItems = [
          { label: "Completed", value: ds.completedCnt },
          { label: "Ongoing", value: ds.ongoingCnt },
          { label: "Upcoming", value: ds.upcomingCnt }
        ].filter(function (s) { return s.value > 0; });
        var empFreqChartItems = (analytics.employee_visit_frequency && analytics.employee_visit_frequency.length)
          ? analytics.employee_visit_frequency.slice(0, 8).map(function (r) { return { label: (r.employee_id ? r.employee_id + " – " : "") + (r.full_name || "N/A"), value: r.visit_count }; })
          : ds.employees.slice(0, 8).map(function (e) { return { label: (e.eid ? e.eid + " – " : "") + e.name, value: e.totalVisits }; });
        var sendingArrItems = (analytics.sending_arrangement_distribution && analytics.sending_arrangement_distribution.length)
          ? analytics.sending_arrangement_distribution.filter(function (r) { return Number(r.visit_count) > 0; }).map(function (r) { return { label: r.label || r.arrangement, value: r.visit_count }; })
          : Object.keys(sendingCounts).map(function (k) { return { label: k, value: sendingCounts[k] }; }).sort(function (a, b) { return b.value - a.value; });

        var charts = [
          {
            type: "hbar", title: "Country-wise Analysis", subtitle: "Top destinations by visit volume",
            items: countryChartItems, color: EMERALD, visible: countryChartItems.length > 0
          },
          {
            type: "hbar", title: "Directorate-wise Comparison", subtitle: "Visits by owning directorate",
            items: dirChartItems, color: PURPLE, visible: scope === "ADMIN" && dirChartItems.length >= 2
          },
          {
            type: "vbar", title: "Fiscal-Year Visit Comparison", subtitle: "Visits per Nepali fiscal year",
            items: fyChartItems, color: NAVY, visible: fyChartItems.length > 0
          },
          {
            type: "line", title: "Nepali Fiscal-Month Seasonality", subtitle: "Shrawan -> Asar fiscal order",
            items: fiscalMonthChartItems, color: TEAL, visible: fiscalMonthChartItems.some(function (d) { return Number(d.value || 0) > 0; })
          },
          {
            type: "line", title: "Monthly Visit Trends", subtitle: "Gregorian departure month trend",
            items: monthlyChartItems, color: NAVY, visible: monthlyChartItems.length >= 2
          },
          {
            type: "hist", title: "Duration Distribution", subtitle: "Trip-length buckets (recorded days)",
            items: durationChartItems, color: AMBER, visible: durationChartItems.some(function (d) { return Number(d.value || 0) > 0; })
          },
          {
            type: "tada", title: "TA / DA Category Distribution", subtitle: "Recorded TA/DA provider categories",
            items: taDaChartItems, visible: taDaChartItems.some(function (d) { return Number(d.count || 0) > 0; })
          },
          {
            type: "vbar", title: "Visit Status Breakdown", subtitle: "Completed, ongoing, and upcoming",
            items: statusChartItems, color: SLATE, visible: statusChartItems.length > 0
          },
          {
            type: "hbar", title: "Sending Arrangement Breakdown", subtitle: "Own Office vs Another Office / Agency",
            items: sendingArrItems, color: PURPLE, visible: sendingArrItems.length > 0
          },
          {
            type: "hbar", title: "Employee Visit Frequency", subtitle: "Travellers ranked by visit count",
            items: empFreqChartItems, color: BLUE, visible: scope !== "EMPLOYEE" && empFreqChartItems.length >= 2
          }
        ].filter(function (c) { return c.visible; });

        if (!charts.length) {
          drawText("Insufficient data to generate visual charts for the current filtered selection.", M, y + 4, CONTENT_W, 6.5, "italic", MUTED);
          y += 10;
        }

        var chartCols = charts.length > 6 ? 3 : 2;
        var chartGap = chartCols === 3 ? 4 : 6;
        var chartW = (CONTENT_W - chartGap * (chartCols - 1)) / chartCols;
        var chartH = charts.length <= 4 ? 50 : (charts.length <= 6 ? 45 : (charts.length <= 9 ? 43 : 38));
        charts.forEach(function (c, idx) {
          var col = idx % chartCols;
          if (col === 0) {
            ensure(chartH + 3);
          }
          var cx = M + col * (chartW + chartGap);
          if (c.type === "hbar") drawHorizontalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color);
          else if (c.type === "vbar") drawVerticalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color, false);
          else if (c.type === "hist") drawVerticalBarChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color, true);
          else if (c.type === "line") drawLineChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH, c.color);
          else if (c.type === "tada") drawStackedTaDaChart(c.title, c.subtitle, c.items, cx, y, chartW, chartH);
          if (col === chartCols - 1 || idx === charts.length - 1) {
            y += chartH + 3;
          }
        });

        var totalPages = doc.getNumberOfPages();
        if (totalPages > 3) {
          ensure(7);
          drawText(
            "Page limit notice: Report expanded to " + totalPages + " pages to preserve all " + visits.length + " complete foreign visit records legibly without shrinking text.",
            M, y + 2, CONTENT_W, 5.8, "italic", AMBER
          );
        }

        // Consistent Running Header (Pages 2+) & Footer (All Pages)
        for (var p = 1; p <= totalPages; p++) {
          doc.setPage(p);
          if (p > 1) {
            drawText("Nepal Electricity Authority — Foreign Visit Audit & Insights Report", M, 7.5, 175, 7.5, "bold", NAVY);
            drawText(scopeLabel + "  |  " + selectedFy, W - M, 7.5, 95, 6.5, "normal", MUTED, "right");
            doc.setDrawColor.apply(doc, BORDER);
            doc.setLineWidth(0.25);
            doc.line(M, 9.8, W - M, 9.8);
          }
          doc.setDrawColor.apply(doc, BORDER);
          doc.setLineWidth(0.25);
          doc.line(M, H - 9.5, W - M, H - 9.5);
          drawText("NEPAL ELECTRICITY AUTHORITY | Foreign Visit Audit & Insights Report", M, H - 5.2, 125, 5.6, "bold", NAVY);
          drawText("Generated: " + generated + "  |  Scope: " + scopeLabel, W / 2 + 12, H - 5.2, 105, 5.6, "normal", MUTED, "center");
          drawText("Page " + p + " of " + totalPages, W - M, H - 5.2, 35, 5.8, "bold", NAVY, "right");
        }

        var fnamePrefix = scope === "EMPLOYEE" && ds.employees[0]
          ? "nea-employee-audit-" + pdfSanitizeFilenamePart(ds.employees[0].eid || ds.employees[0].name)
          : (scope === "DIRECTORATE" ? "nea-directorate-audit" : "nea-org-audit");
        doc.save(fnamePrefix + "-" + Store.todayIso() + ".pdf");
        window.NEAUI.showToast(
          "Audit & Insights PDF downloaded (" + totalPages + " page" + (totalPages === 1 ? "" : "s") +
          (totalPages > 3 ? "; expanded to preserve all complete records" : "") + ").",
          "success"
        );
      } catch (error) {
        console.error("Unable to generate PDF:", error);
        window.NEAUI.showToast(error.message || "Unable to generate PDF report.", "error");
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.textContent = originalLabel;
      }
    }


    return generateStructuredPdfReport();
  }

  window.NEAInsightsPdf = { generate: generate };
})(window);
