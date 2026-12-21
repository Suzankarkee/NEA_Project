"""Exact Bikram Sambat (BS) <-> Gregorian (AD) conversion and Nepali fiscal year helpers.

Reference: https://github.com/SandipGhimire/Nepali-Date-Library
Supported range: 1976-01-01 BS to 2100-12-31 BS (1919-04-13 AD to 2044-04-12 AD).
Epoch anchor: 1976-01-01 BS == 1919-04-13 AD.

This module has zero external dependencies and uses the exact same month-length
table as ``frontend/js/nepali-date.js`` so backend and frontend always agree.
"""

from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

MIN_BS_YEAR = 1976
MAX_BS_YEAR = 2100

EPOCH_AD = date(1919, 4, 13)  # 1976-01-01 BS
NEPAL_TZ = timezone(timedelta(hours=5, minutes=45))

# Exact BS month lengths (Baishakh..Chaitra) for years 1976..2100 BS.
# Source: SandipGhimire/Nepali-Date-Library (Python & NodeJS constants).
BS_MONTH_DAYS: dict[int, tuple[int, ...]] = {
    1976: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    1977: (30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31),
    1978: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1979: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    1980: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    1981: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    1982: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1983: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    1984: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    1985: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    1986: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1987: (31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    1988: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    1989: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    1990: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1991: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    1992: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    1993: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    1994: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1995: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    1996: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    1997: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1998: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    1999: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2000: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2001: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2002: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2003: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2004: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2005: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2006: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2007: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2008: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31),
    2009: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2010: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2011: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2012: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2013: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2014: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2015: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2016: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2017: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2018: (31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2019: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2020: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2021: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2022: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2023: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2024: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2025: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2026: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2027: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2028: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2029: (31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30),
    2030: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2031: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2032: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2033: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2034: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2035: (30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31),
    2036: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2037: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2038: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2039: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2040: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2041: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2042: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2043: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2044: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2045: (31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2046: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2047: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2048: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2049: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2050: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2051: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2052: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2053: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2054: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2055: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2056: (31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30),
    2057: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2058: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2059: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2060: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2061: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2062: (30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31),
    2063: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2064: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2065: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2066: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31),
    2067: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2068: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2069: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2070: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2071: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2072: (31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2073: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2074: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2075: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2076: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2077: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2078: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2079: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2080: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2081: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2082: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2083: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2084: (31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30),
    2085: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2086: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2087: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2088: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2089: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2090: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2091: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2092: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2093: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31),
    2094: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2095: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2096: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2097: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2098: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2099: (31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2100: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
}

# Precomputed cumulative day offsets from EPOCH_AD for O(log N) lookup.
_YEARS = list(range(MIN_BS_YEAR, MAX_BS_YEAR + 1))
_YEAR_TOTAL_DAYS: dict[int, int] = {}
_DAYS_BEFORE_YEAR: dict[int, int] = {}
_DAYS_TILL_END_OF_YEAR: list[int] = []

_running_total = 0
for _y in _YEARS:
    _DAYS_BEFORE_YEAR[_y] = _running_total
    _total = sum(BS_MONTH_DAYS[_y])
    _YEAR_TOTAL_DAYS[_y] = _total
    _running_total += _total
    _DAYS_TILL_END_OF_YEAR.append(_running_total)

MAX_DAYS_OFFSET = _running_total - 1
MAX_AD_DATE = EPOCH_AD + timedelta(days=MAX_DAYS_OFFSET)

MONTH_NAMES_EN = (
    "Baisakh",
    "Jestha",
    "Asar",
    "Shrawan",
    "Bhadra",
    "Aswin",
    "Kartik",
    "Mangsir",
    "Poush",
    "Magh",
    "Falgun",
    "Chaitra",
)

MONTH_NAMES_NP = (
    "बैशाख",
    "जेठ",
    "असार",
    "श्रावण",
    "भाद्र",
    "आश्विन",
    "कार्तिक",
    "मंसिर",
    "पौष",
    "माघ",
    "फाल्गुण",
    "चैत्र",
)

_FISCAL_YEAR_RE = re.compile(r"^\s*(\d{4})\s*(?:[/\-]\s*(\d{2}|\d{4}))?\s*$")


def get_nepal_today() -> date:
    """Return today's date in Nepal Standard Time (UTC+05:45)."""
    return datetime.now(NEPAL_TZ).date()


def days_in_bs_month(year: int, month: int) -> int:
    """Return number of days in the given BS year and 1-indexed month (1..12)."""
    if year not in BS_MONTH_DAYS:
        raise ValueError(
            f"BS year {year} out of supported range ({MIN_BS_YEAR}-{MAX_BS_YEAR})."
        )
    if not 1 <= month <= 12:
        raise ValueError(f"BS month must be between 1 and 12, got {month}.")
    return BS_MONTH_DAYS[year][month - 1]


def is_valid_bs_date(year: int, month: int, day: int) -> bool:
    """Return True if (year, month, day) is a valid BS date in range."""
    if year not in BS_MONTH_DAYS or not 1 <= month <= 12:
        return False
    return 1 <= day <= BS_MONTH_DAYS[year][month - 1]


def _coerce_ad_date(value: date | datetime | str) -> date:
    if isinstance(value, datetime):
        if value.tzinfo is not None:
            return value.astimezone(NEPAL_TZ).date()
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        text = value.strip()
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", text):
            raise ValueError(f"Invalid AD date format '{value}'. Expected YYYY-MM-DD.")
        return date.fromisoformat(text)
    raise TypeError(f"Unsupported date value: {value!r}")


def ad_to_bs(ad_value: date | datetime | str) -> tuple[int, int, int]:
    """Convert Gregorian (AD) date to (bs_year, bs_month, bs_day) with 1-indexed month."""
    ad_dt = _coerce_ad_date(ad_value)
    days_count = (ad_dt - EPOCH_AD).days
    if days_count < 0 or days_count > MAX_DAYS_OFFSET:
        raise ValueError(
            f"AD date {ad_dt.isoformat()} is out of supported range "
            f"({EPOCH_AD.isoformat()} to {MAX_AD_DATE.isoformat()})."
        )

    idx = days_count // 366
    while idx < len(_YEARS) and days_count >= _DAYS_TILL_END_OF_YEAR[idx]:
        idx += 1

    bs_year = _YEARS[idx]
    remaining = days_count - _DAYS_BEFORE_YEAR[bs_year]
    month_days = BS_MONTH_DAYS[bs_year]

    month_idx = 0
    while remaining >= month_days[month_idx]:
        remaining -= month_days[month_idx]
        month_idx += 1

    return (bs_year, month_idx + 1, remaining + 1)


def ad_to_bs_str(ad_value: date | datetime | str | None) -> str:
    """Convert AD date to 'YYYY-MM-DD' BS string, or '' if None/out of range."""
    if ad_value is None or ad_value == "":
        return ""
    try:
        bs_year, bs_month, bs_day = ad_to_bs(ad_value)
        return f"{bs_year:04d}-{bs_month:02d}-{bs_day:02d}"
    except (TypeError, ValueError):
        return ""


def bs_to_ad(year: int, month: int, day: int) -> date:
    """Convert BS (year, 1-indexed month, day) to Gregorian ``datetime.date``."""
    if not is_valid_bs_date(year, month, day):
        raise ValueError(
            f"Invalid BS date {year:04d}-{month:02d}-{day:02d} "
            f"(supported {MIN_BS_YEAR}-{MAX_BS_YEAR})."
        )
    month_days = BS_MONTH_DAYS[year]
    offset = _DAYS_BEFORE_YEAR[year] + sum(month_days[: month - 1]) + (day - 1)
    return EPOCH_AD + timedelta(days=offset)


def bs_to_ad_date(bs_str: str) -> date:
    """Parse 'YYYY-MM-DD' (or '/' / '.' separator) BS date string and return AD date."""
    if not isinstance(bs_str, str):
        raise TypeError("BS date string expected.")
    parts = re.split(r"[-/.]", bs_str.strip())
    if len(parts) != 3:
        raise ValueError(f"Invalid BS date format '{bs_str}'. Expected YYYY-MM-DD.")
    try:
        year, month, day = (int(p) for p in parts)
    except ValueError as exc:
        raise ValueError(f"Invalid BS date '{bs_str}'.") from exc
    return bs_to_ad(year, month, day)


def format_fiscal_year(start_bs_year: int) -> str:
    """Format BS starting year (e.g. 2083) as Nepali fiscal year '2083/84'."""
    end_short = (start_bs_year + 1) % 100
    return f"{start_bs_year}/{end_short:02d}"


def derive_fiscal_year_from_bs(bs_year: int, bs_month: int) -> str:
    """Return Nepali fiscal year 'YYYY/YY' from a BS year and 1-indexed month.

    Nepali fiscal year starts on 1 Shrawan (BS month 4) and ends on the last day
    of Asar (BS month 3) of the next BS year.
    """
    if not 1 <= bs_month <= 12:
        raise ValueError(f"BS month must be between 1 and 12, got {bs_month}.")
    start_year = bs_year if bs_month >= 4 else bs_year - 1
    return format_fiscal_year(start_year)


def derive_fiscal_year(ad_value: date | datetime | str | None) -> str:
    """Derive Nepali fiscal year string (e.g. '2083/84') from a Gregorian date."""
    if ad_value is None or ad_value == "":
        return ""
    bs_year, bs_month, _bs_day = ad_to_bs(ad_value)
    return derive_fiscal_year_from_bs(bs_year, bs_month)


def parse_fiscal_year(value: str | int, *, require_supported_range: bool = True) -> int:
    """Parse fiscal year string (e.g. '2082/83', '2082/2083', '2082-83', '2082') to start BS year."""
    if isinstance(value, int):
        start_year = value
        end_part = None
    else:
        text = str(value or "").strip()
        match = _FISCAL_YEAR_RE.match(text)
        if not match:
            raise ValueError(
                f"Invalid fiscal year '{value}'. Expected format like '2082/83'."
            )
        start_year = int(match.group(1))
        end_part = match.group(2)

    if require_supported_range and (start_year < MIN_BS_YEAR or start_year >= MAX_BS_YEAR):
        raise ValueError(
            f"Fiscal year start {start_year} out of supported range "
            f"({MIN_BS_YEAR}-{MAX_BS_YEAR - 1})."
        )

    if end_part is not None:
        expected_end_full = start_year + 1
        expected_end_short = expected_end_full % 100
        parsed_end = int(end_part)
        if len(end_part) == 2 and parsed_end != expected_end_short:
            raise ValueError(
                f"Invalid fiscal year '{value}'. Expected '{format_fiscal_year(start_year)}'."
            )
        if len(end_part) == 4 and parsed_end != expected_end_full:
            raise ValueError(
                f"Invalid fiscal year '{value}'. Expected '{format_fiscal_year(start_year)}'."
            )

    return start_year


def normalize_fiscal_year(value: str) -> str:
    """Normalize valid fiscal year text to canonical 'YYYY/YY' (e.g. '2082/2083' -> '2082/83').

    Validates format and consecutive years without rejecting far-future/past fallback
    fiscal years generated outside the 1976-2100 BS lookup table.
    """
    text = (value or "").strip()
    if not text:
        return ""
    return format_fiscal_year(parse_fiscal_year(text, require_supported_range=False))


def get_fiscal_quarter_from_bs_month(bs_month: int) -> int:
    """Return fiscal quarter (1..4) for 1-indexed BS month (Shrawan=4 -> Q1)."""
    if 4 <= bs_month <= 6:
        return 1
    if 7 <= bs_month <= 9:
        return 2
    if 10 <= bs_month <= 12:
        return 3
    if 1 <= bs_month <= 3:
        return 4
    raise ValueError(f"BS month must be between 1 and 12, got {bs_month}.")


def get_fiscal_quarter(ad_value: date | datetime | str) -> int:
    """Return Nepali fiscal quarter (1..4) for a Gregorian date."""
    _bs_year, bs_month, _bs_day = ad_to_bs(ad_value)
    return get_fiscal_quarter_from_bs_month(bs_month)


def get_fiscal_quarter_bounds(quarter: int, fiscal_year: str | int | None = None) -> dict:
    """Return exact BS and AD start/end dates for a Nepali fiscal quarter (1..4)."""
    if not isinstance(quarter, int) or not 1 <= quarter <= 4:
        raise ValueError("Quarter must be an integer between 1 and 4.")
    if fiscal_year is None:
        start_bs_year = parse_fiscal_year(derive_fiscal_year(get_nepal_today()))
    else:
        start_bs_year = parse_fiscal_year(fiscal_year)

    if quarter == 1:
        q_start_year, q_start_month, q_end_year, q_end_month = start_bs_year, 4, start_bs_year, 6
    elif quarter == 2:
        q_start_year, q_start_month, q_end_year, q_end_month = start_bs_year, 7, start_bs_year, 9
    elif quarter == 3:
        q_start_year, q_start_month, q_end_year, q_end_month = start_bs_year, 10, start_bs_year, 12
    else:
        q_start_year, q_start_month, q_end_year, q_end_month = start_bs_year + 1, 1, start_bs_year + 1, 3

    end_day = days_in_bs_month(q_end_year, q_end_month)
    start_ad = bs_to_ad(q_start_year, q_start_month, 1)
    end_ad = bs_to_ad(q_end_year, q_end_month, end_day)

    return {
        "quarter": f"Q{quarter}",
        "quarter_number": quarter,
        "fiscal_year": format_fiscal_year(start_bs_year),
        "start_bs": f"{q_start_year:04d}-{q_start_month:02d}-01",
        "end_bs": f"{q_end_year:04d}-{q_end_month:02d}-{end_day:02d}",
        "start_ad": start_ad.isoformat(),
        "end_ad": end_ad.isoformat(),
        "start_month_name": MONTH_NAMES_EN[q_start_month - 1],
        "end_month_name": MONTH_NAMES_EN[q_end_month - 1],
    }


def get_fiscal_year_bounds(fiscal_year: str | int | None = None) -> dict:
    """Return exact start/end dates (BS & AD) and all 4 quarters for a Nepali fiscal year."""
    if fiscal_year is None:
        start_bs_year = parse_fiscal_year(derive_fiscal_year(get_nepal_today()))
    else:
        start_bs_year = parse_fiscal_year(fiscal_year)

    end_bs_year = start_bs_year + 1
    asar_end_day = days_in_bs_month(end_bs_year, 3)
    start_ad = bs_to_ad(start_bs_year, 4, 1)
    end_ad = bs_to_ad(end_bs_year, 3, asar_end_day)
    fy_label = format_fiscal_year(start_bs_year)

    return {
        "fiscal_year": fy_label,
        "start_year_bs": start_bs_year,
        "end_year_bs": end_bs_year,
        "start_bs": f"{start_bs_year:04d}-04-01",
        "end_bs": f"{end_bs_year:04d}-03-{asar_end_day:02d}",
        "start_ad": start_ad.isoformat(),
        "end_ad": end_ad.isoformat(),
        "total_days": (end_ad - start_ad).days + 1,
        "quarters": {
            f"Q{q}": get_fiscal_quarter_bounds(q, start_bs_year) for q in range(1, 5)
        },
    }
