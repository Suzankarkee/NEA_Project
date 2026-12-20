// Exact Bikram Sambat (BS) <-> Gregorian (AD) conversion and Nepali Fiscal Year library.
// Reference: https://github.com/SandipGhimire/Nepali-Date-Library
// Supported range: 1976-01-01 BS to 2100-12-31 BS (1919-04-13 AD to 2044-04-12 AD).
// Epoch anchor: 1976-01-01 BS == 1919-04-13 AD.
// Zero external dependencies; matches backend/apps/foreign_visits/nepali_date.py exactly.

(function (window) {
  "use strict";

  var MIN_YEAR = 1976;
  var MAX_YEAR = 2100;
  var EPOCH_AD_MS = Date.UTC(1919, 3, 13); // 1919-04-13 UTC == 1976-01-01 BS
  var MS_PER_DAY = 86400000;
  var NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000; // UTC+05:45

  var MONTH_EN = [
    "Baisakh", "Jestha", "Asar", "Shrawan", "Bhadra", "Aswin",
    "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"
  ];
  var MONTH_SHORT_EN = [
    "Bai", "Jes", "Asa", "Shr", "Bhd", "Asw",
    "Kar", "Man", "Pou", "Mag", "Fal", "Cha"
  ];
  var MONTH_NP = [
    "बैशाख", "जेठ", "असार", "श्रावण", "भाद्र", "आश्विन",
    "कार्तिक", "मंसिर", "पौष", "माघ", "फाल्गुण", "चैत्र"
  ];
  var WEEK_EN = [
    "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"
  ];
  var WEEK_SHORT_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var WEEK_SHORT_NP = ["आइत", "सोम", "मंगल", "बुध", "बिहि", "शुक्र", "शनि"];
  var DIGITS_NP = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];

  // Exact BS month lengths (Baisakh..Chaitra) for 1976..2100 BS.
  // Identical to backend/apps/foreign_visits/nepali_date.py and SandipGhimire/Nepali-Date-Library.
  var BS_MONTH_DAYS = {
    1976: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    1977: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
    1978: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1979: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    1980: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    1981: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    1982: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1983: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    1984: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    1985: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    1986: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1987: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    1988: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    1989: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    1990: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1991: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    1992: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    1993: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    1994: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1995: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    1996: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    1997: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1998: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    1999: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
    2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
    2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
    2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
    2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2062: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
    2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
    2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
    2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
    2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
    2085: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2086: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2087: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2088: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
    2090: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2091: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2092: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2093: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
    2094: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2095: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2096: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
    2097: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
    2098: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
    2099: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
    2100: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31]
  };

  // Precompute cumulative day offsets from epoch for fast O(1)/O(log N) conversions.
  var DAYS_BEFORE_YEAR = {};
  var DAYS_TILL_END = [];
  var running = 0;
  for (var yr = MIN_YEAR; yr <= MAX_YEAR; yr++) {
    DAYS_BEFORE_YEAR[yr] = running;
    var row = BS_MONTH_DAYS[yr];
    var total = 0;
    for (var m = 0; m < 12; m++) total += row[m];
    running += total;
    DAYS_TILL_END.push(running);
  }
  var MAX_DAYS_OFFSET = running - 1;

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function toNepaliDigits(val) {
    return String(val).replace(/\d/g, function (d) {
      return DIGITS_NP[Number(d)];
    });
  }

  function daysInMonth(bsYear, bsMonth) {
    var row = BS_MONTH_DAYS[bsYear];
    if (!row || bsMonth < 1 || bsMonth > 12) return 0;
    return row[bsMonth - 1];
  }

  function isValidBsDate(bsYear, bsMonth, bsDay) {
    var maxDay = daysInMonth(bsYear, bsMonth);
    return maxDay > 0 && bsDay >= 1 && bsDay <= maxDay;
  }

  function parseDateParts(str) {
    if (!str || typeof str !== "string") return null;
    var match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(str.trim());
    if (!match) return null;
    return {
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3])
    };
  }

  function isValidAdDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    var dt = new Date(Date.UTC(year, month - 1, day));
    return (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    );
  }

  function adToBsInfo(adIso) {
    var parts = parseDateParts(adIso);
    if (!parts || !isValidAdDate(parts.year, parts.month, parts.day)) return null;
    var targetMs = Date.UTC(parts.year, parts.month - 1, parts.day);
    var daysCount = Math.round((targetMs - EPOCH_AD_MS) / MS_PER_DAY);
    if (daysCount < 0 || daysCount > MAX_DAYS_OFFSET) return null;

    var idx = Math.floor(daysCount / 366);
    var totalYears = MAX_YEAR - MIN_YEAR + 1;
    while (idx < totalYears && daysCount >= DAYS_TILL_END[idx]) {
      idx++;
    }
    if (idx >= totalYears) return null;

    var bsYear = MIN_YEAR + idx;
    var remaining = daysCount - DAYS_BEFORE_YEAR[bsYear];
    var row = BS_MONTH_DAYS[bsYear];
    var mIdx = 0;
    while (remaining >= row[mIdx]) {
      remaining -= row[mIdx];
      mIdx++;
    }
    var bsMonth = mIdx + 1;
    var bsDay = remaining + 1;
    var weekDay = new Date(targetMs).getUTCDay();

    return {
      year: bsYear,
      month: bsMonth,
      day: bsDay,
      weekDay: weekDay,
      monthName: MONTH_EN[mIdx],
      monthNameNp: MONTH_NP[mIdx],
      monthShort: MONTH_SHORT_EN[mIdx],
      weekDayName: WEEK_EN[weekDay],
      formatted: bsYear + "-" + pad2(bsMonth) + "-" + pad2(bsDay)
    };
  }

  function ADtoBS(adIso) {
    var info = adToBsInfo(adIso);
    return info ? info.formatted : null;
  }

  function bsToAdInfo(bsStr) {
    var parts = parseDateParts(bsStr);
    if (!parts || !isValidBsDate(parts.year, parts.month, parts.day)) return null;
    var row = BS_MONTH_DAYS[parts.year];
    var offset = DAYS_BEFORE_YEAR[parts.year];
    for (var m = 0; m < parts.month - 1; m++) offset += row[m];
    offset += parts.day - 1;

    var dt = new Date(EPOCH_AD_MS + offset * MS_PER_DAY);
    var y = dt.getUTCFullYear();
    var mo = dt.getUTCMonth() + 1;
    var d = dt.getUTCDate();
    return {
      year: y,
      month: mo,
      day: d,
      weekDay: dt.getUTCDay(),
      formatted: y + "-" + pad2(mo) + "-" + pad2(d)
    };
  }

  function BStoAD(bsStr) {
    var info = bsToAdInfo(bsStr);
    return info ? info.formatted : null;
  }

  function bsYmdToAd(bsYear, bsMonth, bsDay) {
    if (!isValidBsDate(bsYear, bsMonth, bsDay)) return null;
    return bsToAdInfo(bsYear + "-" + pad2(bsMonth) + "-" + pad2(bsDay));
  }

  function todayAd() {
    var nepalNow = new Date(Date.now() + NEPAL_OFFSET_MS);
    return (
      nepalNow.getUTCFullYear() +
      "-" +
      pad2(nepalNow.getUTCMonth() + 1) +
      "-" +
      pad2(nepalNow.getUTCDate())
    );
  }

  function todayBs() {
    return adToBsInfo(todayAd());
  }

  function formatFiscalYear(startBsYear) {
    var endShort = pad2((startBsYear + 1) % 100);
    return startBsYear + "/" + endShort;
  }

  function deriveFiscalYearFromBs(bsYear, bsMonth) {
    if (bsMonth < 1 || bsMonth > 12) return "";
    var startYear = bsMonth >= 4 ? bsYear : bsYear - 1;
    return formatFiscalYear(startYear);
  }

  function deriveFiscalYear(adIso) {
    var info = adToBsInfo(adIso);
    if (!info) return "";
    return deriveFiscalYearFromBs(info.year, info.month);
  }

  function parseFiscalYear(value, requireSupportedRange) {
    var enforceRange = requireSupportedRange !== false;
    if (typeof value === "number" && Number.isInteger(value)) {
      if (enforceRange && (value < MIN_YEAR || value >= MAX_YEAR)) return null;
      return value;
    }
    var match = /^\s*(\d{4})\s*(?:[/\-]\s*(\d{2}|\d{4}))?\s*$/.exec(String(value || ""));
    if (!match) return null;
    var startYear = Number(match[1]);
    if (enforceRange && (startYear < MIN_YEAR || startYear >= MAX_YEAR)) return null;
    if (match[2] !== undefined) {
      var expectedFull = startYear + 1;
      var expectedShort = expectedFull % 100;
      var parsedEnd = Number(match[2]);
      if (match[2].length === 2 && parsedEnd !== expectedShort) return null;
      if (match[2].length === 4 && parsedEnd !== expectedFull) return null;
    }
    return startYear;
  }

  function normalizeFiscalYear(value) {
    var start = parseFiscalYear(value, false);
    return start === null ? "" : formatFiscalYear(start);
  }

  function getFiscalQuarterFromBsMonth(bsMonth) {
    if (bsMonth >= 4 && bsMonth <= 6) return 1;
    if (bsMonth >= 7 && bsMonth <= 9) return 2;
    if (bsMonth >= 10 && bsMonth <= 12) return 3;
    if (bsMonth >= 1 && bsMonth <= 3) return 4;
    return 0;
  }

  function getFiscalQuarter(adIso) {
    var info = adToBsInfo(adIso);
    return info ? getFiscalQuarterFromBsMonth(info.month) : 0;
  }

  function getFiscalQuarterBounds(quarter, fiscalYear) {
    if (quarter < 1 || quarter > 4) return null;
    var startBsYear = fiscalYear ? parseFiscalYear(fiscalYear) : parseFiscalYear(deriveFiscalYear(todayAd()));
    if (startBsYear === null) return null;

    var qsy, qsm, qey, qem;
    if (quarter === 1) { qsy = startBsYear; qsm = 4; qey = startBsYear; qem = 6; }
    else if (quarter === 2) { qsy = startBsYear; qsm = 7; qey = startBsYear; qem = 9; }
    else if (quarter === 3) { qsy = startBsYear; qsm = 10; qey = startBsYear; qem = 12; }
    else { qsy = startBsYear + 1; qsm = 1; qey = startBsYear + 1; qem = 3; }

    var endDay = daysInMonth(qey, qem);
    var startAd = bsYmdToAd(qsy, qsm, 1);
    var endAd = bsYmdToAd(qey, qem, endDay);
    if (!startAd || !endAd) return null;

    return {
      quarter: "Q" + quarter,
      quarterNumber: quarter,
      fiscalYear: formatFiscalYear(startBsYear),
      startBs: qsy + "-" + pad2(qsm) + "-01",
      endBs: qey + "-" + pad2(qem) + "-" + pad2(endDay),
      startAd: startAd.formatted,
      endAd: endAd.formatted,
      startMonthName: MONTH_EN[qsm - 1],
      endMonthName: MONTH_EN[qem - 1]
    };
  }

  function getFiscalYearBounds(fiscalYear) {
    var startBsYear = fiscalYear ? parseFiscalYear(fiscalYear) : parseFiscalYear(deriveFiscalYear(todayAd()));
    if (startBsYear === null) return null;
    var endBsYear = startBsYear + 1;
    var asarEnd = daysInMonth(endBsYear, 3);
    var startAd = bsYmdToAd(startBsYear, 4, 1);
    var endAd = bsYmdToAd(endBsYear, 3, asarEnd);
    if (!startAd || !endAd) return null;

    var startMs = Date.UTC(startAd.year, startAd.month - 1, startAd.day);
    var endMs = Date.UTC(endAd.year, endAd.month - 1, endAd.day);

    return {
      fiscalYear: formatFiscalYear(startBsYear),
      startYearBs: startBsYear,
      endYearBs: endBsYear,
      startBs: startBsYear + "-04-01",
      endBs: endBsYear + "-03-" + pad2(asarEnd),
      startAd: startAd.formatted,
      endAd: endAd.formatted,
      totalDays: Math.round((endMs - startMs) / MS_PER_DAY) + 1,
      quarters: {
        Q1: getFiscalQuarterBounds(1, startBsYear),
        Q2: getFiscalQuarterBounds(2, startBsYear),
        Q3: getFiscalQuarterBounds(3, startBsYear),
        Q4: getFiscalQuarterBounds(4, startBsYear)
      }
    };
  }

  // Generate a 6-week (up to 42-cell) calendar grid for a BS year/month (1-indexed).
  function getCalendarDays(bsYear, bsMonth) {
    if (!isValidBsDate(bsYear, bsMonth, 1)) return null;
    var firstAd = bsYmdToAd(bsYear, bsMonth, 1);
    var firstWeekDay = firstAd.weekDay; // 0=Sunday .. 6=Saturday
    var curDays = daysInMonth(bsYear, bsMonth);

    var prevMonth = bsMonth - 1;
    var prevYear = bsYear;
    if (prevMonth < 1) { prevMonth = 12; prevYear--; }

    var nextMonth = bsMonth + 1;
    var nextYear = bsYear;
    if (nextMonth > 12) { nextMonth = 1; nextYear++; }

    var prevDays = [];
    if (prevYear >= MIN_YEAR && firstWeekDay > 0) {
      var prevTotal = daysInMonth(prevYear, prevMonth);
      for (var p = prevTotal - firstWeekDay + 1; p <= prevTotal; p++) {
        prevDays.push({ year: prevYear, month: prevMonth, day: p });
      }
    }

    var cells = [];
    for (var i = 0; i < prevDays.length; i++) {
      var pd = prevDays[i];
      var pad = bsYmdToAd(pd.year, pd.month, pd.day);
      cells.push({
        year: pd.year,
        month: pd.month,
        day: pd.day,
        inCurrentMonth: false,
        ad: pad ? pad.formatted : "",
        adDay: pad ? pad.day : "",
        weekDay: pad ? pad.weekDay : i % 7
      });
    }

    for (var d = 1; d <= curDays; d++) {
      var ad = bsYmdToAd(bsYear, bsMonth, d);
      cells.push({
        year: bsYear,
        month: bsMonth,
        day: d,
        inCurrentMonth: true,
        ad: ad ? ad.formatted : "",
        adDay: ad ? ad.day : "",
        weekDay: ad ? ad.weekDay : (firstWeekDay + d - 1) % 7
      });
    }

    var targetLen = cells.length <= 35 ? 35 : 42;
    var nextDay = 1;
    while (cells.length < targetLen && nextYear <= MAX_YEAR) {
      var nad = bsYmdToAd(nextYear, nextMonth, nextDay);
      cells.push({
        year: nextYear,
        month: nextMonth,
        day: nextDay,
        inCurrentMonth: false,
        ad: nad ? nad.formatted : "",
        adDay: nad ? nad.day : "",
        weekDay: nad ? nad.weekDay : cells.length % 7
      });
      nextDay++;
    }

    return {
      year: bsYear,
      month: bsMonth,
      monthName: MONTH_EN[bsMonth - 1],
      monthNameNp: MONTH_NP[bsMonth - 1],
      firstWeekDay: firstWeekDay,
      daysInMonth: curDays,
      cells: cells
    };
  }

  window.NepaliDateLib = {
    MIN_YEAR: MIN_YEAR,
    MAX_YEAR: MAX_YEAR,
    MONTH_EN: MONTH_EN,
    MONTH_SHORT_EN: MONTH_SHORT_EN,
    MONTH_NP: MONTH_NP,
    WEEK_EN: WEEK_EN,
    WEEK_SHORT_EN: WEEK_SHORT_EN,
    WEEK_SHORT_NP: WEEK_SHORT_NP,
    pad2: pad2,
    toNepaliDigits: toNepaliDigits,
    daysInMonth: daysInMonth,
    isValidBsDate: isValidBsDate,
    isValidAdDate: isValidAdDate,
    parseDateParts: parseDateParts,
    adToBsInfo: adToBsInfo,
    ADtoBS: ADtoBS,
    bsToAdInfo: bsToAdInfo,
    BStoAD: BStoAD,
    bsYmdToAd: bsYmdToAd,
    todayAd: todayAd,
    todayBs: todayBs,
    formatFiscalYear: formatFiscalYear,
    deriveFiscalYearFromBs: deriveFiscalYearFromBs,
    deriveFiscalYear: deriveFiscalYear,
    parseFiscalYear: parseFiscalYear,
    normalizeFiscalYear: normalizeFiscalYear,
    getFiscalQuarterFromBsMonth: getFiscalQuarterFromBsMonth,
    getFiscalQuarter: getFiscalQuarter,
    getFiscalQuarterBounds: getFiscalQuarterBounds,
    getFiscalYearBounds: getFiscalYearBounds,
    getCalendarDays: getCalendarDays
  };
})(window);
