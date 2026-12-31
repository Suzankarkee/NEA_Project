"""Shared domain helpers for ForeignVisit, filtering, pagination, and BI."""

import math
import re
import unicodedata

from django.conf import settings
from django.db.models import Case, CharField, Count, Q, Sum, Value, When
from django.db.models.functions import Coalesce

# Confirmed TA/DA provider combinations (separate fields, NO monetary amounts).
# "NONE" means the employee is self-sponsored for that allowance.
ALLOWED_TA_DA_PAIRS = {
    ("NEA", "NEA"): "CAT_1",
    ("OTHER_AGENCY", "NEA"): "CAT_2",
    ("OTHER_AGENCY", "OTHER_AGENCY"): "CAT_3",
    ("NONE", "NEA"): "CAT_4",
    ("NEA", "NONE"): "CAT_5",
    ("NONE", "NONE"): "CAT_6",
}

TA_DA_CATEGORY_LABELS = {
    "CAT_1": "Category 1 (TA: NEA, DA: NEA)",
    "CAT_2": "Category 2 (TA: Agency, DA: NEA)",
    "CAT_3": "Category 3 (TA: Agency, DA: Agency)",
    "CAT_4": "Category 4 (TA: Self / DA: NEA)",
    "CAT_5": "Category 5 (TA: NEA / DA: Self)",
    "CAT_6": "Category 6 (TA: Self / DA: Self)",
    "UNCLASSIFIED": "Unclassified / Legacy",
}

TA_DA_PROVIDER_LABELS = {
    "NEA": "NEA",
    "OTHER_AGENCY": "Agency",
    "NONE": "None (Self-sponsored)",
    "": "Not specified",
}

TA_DA_CATEGORY_CHOICES = [
    ("CAT_1", TA_DA_CATEGORY_LABELS["CAT_1"]),
    ("CAT_2", TA_DA_CATEGORY_LABELS["CAT_2"]),
    ("CAT_3", TA_DA_CATEGORY_LABELS["CAT_3"]),
    ("CAT_4", TA_DA_CATEGORY_LABELS["CAT_4"]),
    ("CAT_5", TA_DA_CATEGORY_LABELS["CAT_5"]),
    ("CAT_6", TA_DA_CATEGORY_LABELS["CAT_6"]),
    ("UNCLASSIFIED", TA_DA_CATEGORY_LABELS["UNCLASSIFIED"]),
]

# Confirmed visit types derived from the confirmed TA/DA provider pairs.
VISIT_TYPE_BY_CATEGORY = {
    "CAT_1": "TYPE_1",
    "CAT_2": "TYPE_2",
    "CAT_3": "TYPE_3",
    "CAT_4": "TYPE_4",
    "CAT_5": "TYPE_5",
    "CAT_6": "TYPE_6",
    "UNCLASSIFIED": "UNCLASSIFIED",
}

CATEGORY_BY_VISIT_TYPE = {
    visit_type: category for category, visit_type in VISIT_TYPE_BY_CATEGORY.items()
}

VISIT_TYPE_LABELS = {
    "TYPE_1": "Type 1 (TA: NEA / DA: NEA)",
    "TYPE_2": "Type 2 (TA: Agency / DA: NEA)",
    "TYPE_3": "Type 3 (TA: Agency / DA: Agency)",
    "TYPE_4": "Type 4 (TA: Self / DA: NEA)",
    "TYPE_5": "Type 5 (TA: NEA / DA: Self)",
    "TYPE_6": "Type 6 (TA: Self / DA: Self)",
    "UNCLASSIFIED": "Unclassified / Legacy",
}

VISIT_TYPE_TA_DA_PAIRS = {
    "TYPE_1": {"ta_provider": "NEA", "da_provider": "NEA"},
    "TYPE_2": {"ta_provider": "OTHER_AGENCY", "da_provider": "NEA"},
    "TYPE_3": {"ta_provider": "OTHER_AGENCY", "da_provider": "OTHER_AGENCY"},
    "TYPE_4": {"ta_provider": "NONE", "da_provider": "NEA"},
    "TYPE_5": {"ta_provider": "NEA", "da_provider": "NONE"},
    "TYPE_6": {"ta_provider": "NONE", "da_provider": "NONE"},
}

# Sending arrangements describe who sent the employee on the visit. The
# actual sender is stored separately from the employee's working office and
# from the legacy sending_office/directorate snapshot.
SENDING_ARRANGEMENT_LABELS = {
    "OWN_DEPARTMENT": "Own Department",
    "OWN_OFFICE": "Own Department",
    "ANOTHER_OFFICE": "Another Office",
    "AGENCY": "Agency",
    "ANOTHER_AGENCY": "Agency",
    "": "Not recorded / Legacy",
}

SENDING_ARRANGEMENT_CHOICES = [
    ("OWN_DEPARTMENT", "Own Department"),
    ("ANOTHER_OFFICE", "Another Office"),
    ("AGENCY", "Agency"),
]

SENDING_ARRANGEMENT_ALIASES = {
    "OWN_OFFICE": "OWN_DEPARTMENT",
    "OWN_DEPARTMENT": "OWN_DEPARTMENT",
    "OWN_DEPT": "OWN_DEPARTMENT",
    "ANOTHER_OFFICE": "ANOTHER_OFFICE",
    "OTHER_OFFICE": "ANOTHER_OFFICE",
    "ANOTHER_AGENCY": "AGENCY",
    "OTHER_AGENCY": "AGENCY",
    "AGENCY": "AGENCY",
}


def normalize_sending_arrangement(value: str) -> str:
    cleaned = re.sub(r"[\s\-]+", "_", normalize_whitespace(str(value or ""))).upper()
    return SENDING_ARRANGEMENT_ALIASES.get(cleaned, cleaned)

POLICY_OPTION_SETTINGS = {
    "visit_categories": "FOREIGN_VISIT_CATEGORIES",
    "policy_references": "FOREIGN_VISIT_POLICY_REFERENCES",
    "approving_authorities": "FOREIGN_VISIT_APPROVING_AUTHORITIES",
    "approval_references": "FOREIGN_VISIT_APPROVAL_REFERENCES",
}


def get_sending_arrangement_label(value: str) -> str:
    return SENDING_ARRANGEMENT_LABELS.get((value or "").strip().upper(), "Not recorded / Legacy")


def derive_visit_type(category: str) -> str:
    return VISIT_TYPE_BY_CATEGORY.get((category or "").strip().upper(), "UNCLASSIFIED")


def derive_visit_type_from_providers(ta_provider: str, da_provider: str) -> str:
    return derive_visit_type(derive_ta_da_category(ta_provider, da_provider))


def normalize_visit_category_filter(value: str) -> str:
    """Map either a CAT_* or TYPE_* filter value to its CAT_* category key."""
    key = (value or "").strip().upper()
    return CATEGORY_BY_VISIT_TYPE.get(key, key)


def get_configurable_options(setting_name: str, extra_values=None) -> list[str]:
    """Merge configured option values with values already present in the DB.

    Settings may be a list or a comma-separated string. Nothing is invented by
    default; administrators supply official categories/policy references via
    settings/env or by recording them on visits.
    """
    configured = getattr(settings, setting_name, []) or []
    if isinstance(configured, str):
        configured = configured.split(",")

    seen = {}
    for raw in list(configured) + list(extra_values or []):
        cleaned = normalize_whitespace(str(raw or ""))
        if not cleaned:
            continue
        seen.setdefault(cleaned.casefold(), cleaned)
    return sorted(seen.values(), key=lambda value: value.casefold())


def get_policy_options(extra_values_by_key=None) -> dict:
    extras = extra_values_by_key or {}
    return {
        key: get_configurable_options(setting_name, extras.get(key))
        for key, setting_name in POLICY_OPTION_SETTINGS.items()
    }


def normalize_whitespace(value: str) -> str:
    """Trim leading/trailing whitespace and collapse internal runs of spaces."""
    return re.sub(r"\s+", " ", (value or "").strip())


def resolve_sponsor_agency_name(
    sponsor_agency_name: str = "",
    sending_arrangement: str = "",
    sending_office_or_agency: str = "",
) -> str:
    """Resolve the displayed sponsor/agency name from manual visit fields.

    Manual ``sponsor_agency_name`` takes priority. Visits recorded with the
    Agency sending arrangement fall back to the recorded sender name.
    """
    sponsor = normalize_whitespace(sponsor_agency_name or "")
    if sponsor:
        return sponsor
    if (sending_arrangement or "").strip().upper() in ("AGENCY", "ANOTHER_AGENCY"):
        return normalize_whitespace(sending_office_or_agency or "")
    return ""


def count_sponsor_agencies(queryset) -> int:
    """Count distinct non-empty sponsor/agency names in a visit queryset."""
    names = set()
    for sponsor, arrangement, sender in queryset.order_by().values_list(
        "sponsor_agency_name",
        "sending_arrangement",
        "sending_office_or_agency",
    ):
        name = resolve_sponsor_agency_name(sponsor, arrangement, sender)
        if name:
            names.add(name.casefold())
    return len(names)


def get_sponsor_agency_options(queryset) -> list[str]:
    """Return sorted unique manual sponsor/agency names present in visits."""
    seen = {}
    for sponsor, arrangement, sender in queryset.order_by().values_list(
        "sponsor_agency_name",
        "sending_arrangement",
        "sending_office_or_agency",
    ):
        name = resolve_sponsor_agency_name(sponsor, arrangement, sender)
        if name:
            seen.setdefault(name.casefold(), name)
    return sorted(seen.values(), key=lambda value: value.casefold())


def derive_ta_da_category(ta_provider: str, da_provider: str) -> str:
    """Return CAT_1 / CAT_2 / CAT_3 for confirmed provider pairs, else UNCLASSIFIED."""
    return ALLOWED_TA_DA_PAIRS.get((ta_provider or "", da_provider or ""), "UNCLASSIFIED")


def derive_providers_from_legacy(ta_provided, da_provided) -> tuple[str, str]:
    """Map unambiguous legacy booleans to confirmed provider pairs.

    (True, True)   -> Category 1: TA=NEA, DA=NEA
    (False, True)  -> Category 2: TA=Agency, DA=NEA
    (False, False) -> Category 3: TA=Agency, DA=Agency
    (True, False)  -> ("", "")  (does not match a confirmed category; left unclassified)
    """
    if ta_provided is True and da_provided is True:
        return ("NEA", "NEA")
    if ta_provided is False and da_provided is True:
        return ("OTHER_AGENCY", "NEA")
    if ta_provided is False and da_provided is False:
        return ("OTHER_AGENCY", "OTHER_AGENCY")
    return ("", "")


def build_ta_da_category_case():
    """SQL CASE expression computing ta_da_category directly in PostgreSQL/SQLite."""
    return Case(
        When(ta_provider="NEA", da_provider="NEA", then=Value("CAT_1")),
        When(ta_provider="OTHER_AGENCY", da_provider="NEA", then=Value("CAT_2")),
        When(ta_provider="OTHER_AGENCY", da_provider="OTHER_AGENCY", then=Value("CAT_3")),
        When(ta_provider="NONE", da_provider="NEA", then=Value("CAT_4")),
        When(ta_provider="NEA", da_provider="NONE", then=Value("CAT_5")),
        When(ta_provider="NONE", da_provider="NONE", then=Value("CAT_6")),
        default=Value("UNCLASSIFIED"),
        output_field=CharField(),
    )


def get_ta_da_distribution(queryset) -> list[dict]:
    """Return TA/DA category counts for a ForeignVisit queryset.

    ``order_by()`` is essential: stale/default ordering on an annotated
    ``values()`` query leaks into GROUP BY and splits category counts.
    """
    rows = (
        queryset.order_by()
        .annotate(category=build_ta_da_category_case())
        .values("category")
        .annotate(visit_count=Count("id"))
    )
    counts = {row["category"]: row["visit_count"] for row in rows}
    return [
        {
            "category": key,
            "label": TA_DA_CATEGORY_LABELS[key],
            "count": counts.get(key, 0),
        }
        for key in ("CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6", "UNCLASSIFIED")
        if counts.get(key, 0) > 0 or key in ("CAT_1", "CAT_2", "CAT_3")
    ]


def build_ta_da_category_q(category_key: str) -> Q | None:
    """Return a Django Q filter matching the requested TA/DA category.

    Accepts both existing CAT_* keys and the derived TYPE_* visit type keys.
    """
    key = normalize_visit_category_filter(category_key)
    if key == "CAT_1":
        return Q(ta_provider="NEA", da_provider="NEA")
    if key == "CAT_2":
        return Q(ta_provider="OTHER_AGENCY", da_provider="NEA")
    if key == "CAT_3":
        return Q(ta_provider="OTHER_AGENCY", da_provider="OTHER_AGENCY")
    if key == "CAT_4":
        return Q(ta_provider="NONE", da_provider="NEA")
    if key == "CAT_5":
        return Q(ta_provider="NEA", da_provider="NONE")
    if key == "CAT_6":
        return Q(ta_provider="NONE", da_provider="NONE")
    if key == "UNCLASSIFIED":
        return ~(
            Q(ta_provider="NEA", da_provider="NEA")
            | Q(ta_provider="OTHER_AGENCY", da_provider="NEA")
            | Q(ta_provider="OTHER_AGENCY", da_provider="OTHER_AGENCY")
            | Q(ta_provider="NONE", da_provider="NEA")
            | Q(ta_provider="NEA", da_provider="NONE")
            | Q(ta_provider="NONE", da_provider="NONE")
        )
    return None


def get_sending_arrangement_distribution(queryset) -> list[dict]:
    """Return counts by sending arrangement for a ForeignVisit queryset."""
    rows = (
        queryset.order_by()
        .values("sending_arrangement")
        .annotate(
            visit_count=Count("id"),
            employee_count=Count("employee_id", distinct=True),
            total_days=Coalesce(Sum("duration_days"), 0),
        )
    )
    by_key = {}
    for row in rows:
        raw_key = (row["sending_arrangement"] or "").upper()
        key = normalize_sending_arrangement(raw_key) if raw_key else ""
        bucket = by_key.setdefault(
            key, {"visit_count": 0, "employee_count": 0, "total_days": 0}
        )
        bucket["visit_count"] += row["visit_count"]
        bucket["employee_count"] += row["employee_count"]
        bucket["total_days"] += row["total_days"]

    result = []
    for key, label in SENDING_ARRANGEMENT_CHOICES:
        row = by_key.get(key, {})
        result.append(
            {
                "arrangement": key,
                "label": label,
                "visit_count": row.get("visit_count", 0),
                "employee_count": row.get("employee_count", 0),
                "total_days": row.get("total_days", 0),
            }
        )
    legacy = by_key.get("")
    if legacy and legacy.get("visit_count", 0) > 0:
        result.append(
            {
                "arrangement": "UNSPECIFIED",
                "label": SENDING_ARRANGEMENT_LABELS[""],
                "visit_count": legacy["visit_count"],
                "employee_count": legacy["employee_count"],
                "total_days": legacy["total_days"],
            }
        )
    return result


def _distribution_by_text_field(
    queryset, field_name, output_key, empty_label="Not recorded / Legacy"
) -> list[dict]:
    rows = (
        queryset.order_by()
        .values(field_name)
        .annotate(
            visit_count=Count("id"),
            employee_count=Count("employee_id", distinct=True),
            total_days=Coalesce(Sum("duration_days"), 0),
        )
        .order_by("-visit_count", field_name)
    )
    return [
        {
            output_key: row[field_name] or empty_label,
            "value": row[field_name] or "",
            "visit_count": row["visit_count"],
            "employee_count": row["employee_count"],
            "total_days": row["total_days"],
        }
        for row in rows
    ]


def get_sending_office_or_agency_distribution(queryset) -> list[dict]:
    return _distribution_by_text_field(
        queryset,
        "sending_office_or_agency",
        "sending_office_or_agency",
        empty_label="Not specified",
    )


def get_visit_category_distribution(queryset) -> list[dict]:
    return _distribution_by_text_field(queryset, "visit_category", "visit_category")


def get_policy_reference_distribution(queryset) -> list[dict]:
    return _distribution_by_text_field(queryset, "policy_reference", "policy_reference")


def get_approving_authority_distribution(queryset) -> list[dict]:
    return _distribution_by_text_field(
        queryset, "approving_authority", "approving_authority"
    )


def get_approval_reference_distribution(queryset) -> list[dict]:
    return _distribution_by_text_field(
        queryset, "approval_reference", "approval_reference"
    )


def get_visit_type_distribution(queryset) -> list[dict]:
    """Return derived visit-type counts based on confirmed TA/DA providers."""
    counts = {
        row["category"]: row["count"] for row in get_ta_da_distribution(queryset)
    }
    result = []
    for category in ("CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6"):
        visit_type = VISIT_TYPE_BY_CATEGORY[category]
        result.append(
            {
                "visit_type": visit_type,
                "category": category,
                "label": VISIT_TYPE_LABELS[visit_type],
                "count": counts.get(category, 0),
            }
        )
    if counts.get("UNCLASSIFIED", 0) > 0:
        result.append(
            {
                "visit_type": "UNCLASSIFIED",
                "category": "UNCLASSIFIED",
                "label": VISIT_TYPE_LABELS["UNCLASSIFIED"],
                "count": counts["UNCLASSIFIED"],
            }
        )
    return result


def get_policy_db_values(queryset) -> dict:
    """Collect distinct existing policy/category text values for option lists."""
    return {
        "visit_categories": [
            value
            for value in queryset.order_by()
            .values_list("visit_category", flat=True)
            .distinct()
            if value
        ],
        "policy_references": [
            value
            for value in queryset.order_by()
            .values_list("policy_reference", flat=True)
            .distinct()
            if value
        ],
        "approving_authorities": [
            value
            for value in queryset.order_by()
            .values_list("approving_authority", flat=True)
            .distinct()
            if value
        ],
        "approval_references": [
            value
            for value in queryset.order_by()
            .values_list("approval_reference", flat=True)
            .distinct()
            if value
        ],
    }


def derive_fiscal_year(travel_date) -> str:
    """Derive Nepali Fiscal Year string (e.g. '2083/84') from a Gregorian date.

    Uses the exact Bikram Sambat conversion table ported from
    ``SandipGhimire/Nepali-Date-Library`` (1976-2100 BS), since 1 Shrawan
    (Nepali fiscal year start) shifts between July 15-17 depending on the year.
    Falls back to the configured month/day approximation only for dates outside
    the 1976-2100 BS range.
    """
    if travel_date is None:
        return ""

    try:
        from .nepali_date import derive_fiscal_year as _nd_derive_fiscal_year

        return _nd_derive_fiscal_year(travel_date)
    except ValueError:
        # Out-of-range dates fall back to configured Gregorian approximation.
        from datetime import date as _date

        parsed = (
            travel_date
            if isinstance(travel_date, _date)
            else _date.fromisoformat(str(travel_date)[:10])
        )
        start_month = getattr(settings, "FISCAL_YEAR_START_MONTH", 7)
        start_day = getattr(settings, "FISCAL_YEAR_START_DAY", 16)
        if (parsed.month, parsed.day) >= (start_month, start_day):
            bs_start = parsed.year + 57
        else:
            bs_start = parsed.year + 56
        bs_end_short = (bs_start + 1) % 100
        return f"{bs_start}/{bs_end_short:02d}"


DEFAULT_DURATION_THRESHOLDS = [
    {"key": "LT_5", "days": 5, "label": "Less than 5 days"},
    {"key": "LT_7", "days": 7, "label": "Less than 7 days"},
]

PLACEHOLDER_COUNTRIES = {
    "other",
    "others",
    "other country",
    "other countries",
}

# Canonical country names used for dropdown options and duplicate prevention.
# The list intentionally uses readable names already used by NEA reporting
# (for example South Korea), while aliases below map common abbreviations/case
# variants to one canonical spelling.
KNOWN_COUNTRIES = sorted(
    {
        name.strip()
        for name in """
Afghanistan
Albania
Algeria
Andorra
Angola
Antigua and Barbuda
Argentina
Armenia
Australia
Austria
Azerbaijan
Bahamas
Bahrain
Bangladesh
Barbados
Belarus
Belgium
Belize
Benin
Bhutan
Bolivia
Bosnia and Herzegovina
Botswana
Brazil
Brunei
Bulgaria
Burkina Faso
Burundi
Cabo Verde
Cambodia
Cameroon
Canada
Central African Republic
Chad
Chile
China
Colombia
Comoros
Congo
Costa Rica
Cote d'Ivoire
Croatia
Cuba
Cyprus
Czechia
Democratic Republic of the Congo
Denmark
Djibouti
Dominica
Dominican Republic
Ecuador
Egypt
El Salvador
Equatorial Guinea
Eritrea
Estonia
Eswatini
Ethiopia
Fiji
Finland
France
Gabon
Gambia
Georgia
Germany
Ghana
Greece
Grenada
Guatemala
Guinea
Guinea-Bissau
Guyana
Haiti
Honduras
Hong Kong
Hungary
Iceland
India
Indonesia
Iran
Iraq
Ireland
Israel
Italy
Jamaica
Japan
Jordan
Kazakhstan
Kenya
Kiribati
Kosovo
Kuwait
Kyrgyzstan
Laos
Latvia
Lebanon
Lesotho
Liberia
Libya
Liechtenstein
Lithuania
Luxembourg
Madagascar
Malawi
Malaysia
Maldives
Mali
Malta
Marshall Islands
Mauritania
Mauritius
Mexico
Micronesia
Moldova
Monaco
Mongolia
Montenegro
Morocco
Mozambique
Myanmar
Namibia
Nauru
Nepal
Netherlands
New Zealand
Nicaragua
Niger
Nigeria
North Korea
North Macedonia
Norway
Oman
Pakistan
Palau
Palestine
Panama
Papua New Guinea
Paraguay
Peru
Philippines
Poland
Portugal
Qatar
Romania
Russia
Rwanda
Saint Kitts and Nevis
Saint Lucia
Saint Vincent and the Grenadines
Samoa
San Marino
Sao Tome and Principe
Saudi Arabia
Senegal
Serbia
Seychelles
Sierra Leone
Singapore
Slovakia
Slovenia
Solomon Islands
Somalia
South Africa
South Korea
South Sudan
Spain
Sri Lanka
Sudan
Suriname
Sweden
Switzerland
Syria
Taiwan
Tajikistan
Tanzania
Thailand
Timor-Leste
Togo
Tonga
Trinidad and Tobago
Tunisia
Turkey
Turkmenistan
Tuvalu
Uganda
Ukraine
United Arab Emirates
United Kingdom
United States
Uruguay
Uzbekistan
Vanuatu
Vatican City
Venezuela
Vietnam
Yemen
Zambia
Zimbabwe
""".splitlines()
        if name.strip()
    }
)

# Territories and dependencies are included alongside sovereign states so the
# country selector truly offers every ISO 3166-1 entry (plus commonly used
# non-ISO entries already present above such as Kosovo, Palestine, Taiwan).
KNOWN_COUNTRIES = sorted(
    set(KNOWN_COUNTRIES)
    | {
        "Åland Islands",
        "American Samoa",
        "Anguilla",
        "Antarctica",
        "Aruba",
        "Bermuda",
        "Bonaire, Sint Eustatius and Saba",
        "Bouvet Island",
        "British Indian Ocean Territory",
        "British Virgin Islands",
        "Cayman Islands",
        "Christmas Island",
        "Cocos (Keeling) Islands",
        "Cook Islands",
        "Curaçao",
        "Falkland Islands",
        "Faroe Islands",
        "French Guiana",
        "French Polynesia",
        "French Southern Territories",
        "Gibraltar",
        "Greenland",
        "Guadeloupe",
        "Guam",
        "Guernsey",
        "Heard Island and McDonald Islands",
        "Isle of Man",
        "Jersey",
        "Macao",
        "Martinique",
        "Mayotte",
        "Montserrat",
        "New Caledonia",
        "Niue",
        "Norfolk Island",
        "Northern Mariana Islands",
        "Pitcairn Islands",
        "Puerto Rico",
        "Réunion",
        "Saint Barthélemy",
        "Saint Helena, Ascension and Tristan da Cunha",
        "Saint Martin (French part)",
        "Saint Pierre and Miquelon",
        "Sint Maarten (Dutch part)",
        "South Georgia and the South Sandwich Islands",
        "Svalbard and Jan Mayen",
        "Tokelau",
        "Turks and Caicos Islands",
        "U.S. Virgin Islands",
        "United States Minor Outlying Islands",
        "Wallis and Futuna",
        "Western Sahara",
    }
)

COUNTRY_ALIASES = {
    "u.s.a.": "United States",
    "u.s.a": "United States",
    "usa": "United States",
    "us": "United States",
    "united states of america": "United States",
    "u.s.": "United States",
    "u.s": "United States",
    "uk": "United Kingdom",
    "u.k.": "United Kingdom",
    "u.k": "United Kingdom",
    "great britain": "United Kingdom",
    "britain": "United Kingdom",
    "england": "United Kingdom",
    "uae": "United Arab Emirates",
    "u.a.e.": "United Arab Emirates",
    "south korea": "South Korea",
    "republic of korea": "South Korea",
    "korea, south": "South Korea",
    "north korea": "North Korea",
    "dprk": "North Korea",
    "russia": "Russia",
    "russian federation": "Russia",
    "czech republic": "Czechia",
    "ivory coast": "Cote d'Ivoire",
    "cote d ivoire": "Cote d'Ivoire",
    "cape verde": "Cabo Verde",
    "swaziland": "Eswatini",
    "burma": "Myanmar",
    "east timor": "Timor-Leste",
    "macedonia": "North Macedonia",
    "holland": "Netherlands",
    "turkiye": "Turkey",
    "vatican": "Vatican City",
    "holy see": "Vatican City",
    "viet nam": "Vietnam",
    "lao pdr": "Laos",
    "lao": "Laos",
    "bolivia (plurinational state of)": "Bolivia",
    "tanzania, united republic of": "Tanzania",
    "moldova, republic of": "Moldova",
    "syrian arab republic": "Syria",
    "iran, islamic republic of": "Iran",
    "brunei darussalam": "Brunei",
    "hong kong sar": "Hong Kong",
    "macau": "Macao",
    "macao sar": "Macao",
    "republic of the congo": "Congo",
    "congo brazzaville": "Congo",
    "dr congo": "Democratic Republic of the Congo",
    "congo kinshasa": "Democratic Republic of the Congo",
    "drc": "Democratic Republic of the Congo",
    "republic of moldova": "Moldova",
    "federated states of micronesia": "Micronesia",
    "palestinian territories": "Palestine",
    "west bank": "Palestine",
    "gaza": "Palestine",
    "us virgin islands": "U.S. Virgin Islands",
    "u.s. virgin islands": "U.S. Virgin Islands",
    "virgin islands (u.s.)": "U.S. Virgin Islands",
    "virgin islands (u.k.)": "British Virgin Islands",
    "bonaire": "Bonaire, Sint Eustatius and Saba",
    "st kitts and nevis": "Saint Kitts and Nevis",
    "st lucia": "Saint Lucia",
    "st vincent and the grenadines": "Saint Vincent and the Grenadines",
    "st helena": "Saint Helena, Ascension and Tristan da Cunha",
    "st martin": "Saint Martin (French part)",
    "st barthelemy": "Saint Barthélemy",
    "st pierre and miquelon": "Saint Pierre and Miquelon",
}


def _country_key(value: str) -> str:
    """Case- and accent-insensitive lookup key for country names."""
    cleaned = normalize_whitespace(value)
    normalized = unicodedata.normalize("NFKD", cleaned)
    stripped = "".join(ch for ch in normalized if not unicodedata.combining(ch))
    return stripped.casefold()


_COUNTRY_LOOKUP = {_country_key(name): name for name in KNOWN_COUNTRIES}
_COUNTRY_LOOKUP.update(
    {_country_key(alias): canonical for alias, canonical in COUNTRY_ALIASES.items()}
)


def canonicalize_country(value: str) -> str:
    """Return one canonical spelling for a country, preserving unknown names.

    - trims/collapses whitespace
    - maps common aliases (USA, UK, South Korea, etc.) to canonical names
    - matches known country names case- and accent-insensitively
      (e.g. 'japan' -> 'Japan', 'curacao' -> 'Curaçao')
    - leaves genuinely unknown values as cleaned text without inventing data
    """
    cleaned = normalize_whitespace(value)
    if not cleaned:
        return ""
    return _COUNTRY_LOOKUP.get(_country_key(cleaned), cleaned)


def is_placeholder_country(value: str) -> bool:
    return normalize_whitespace(value).casefold() in PLACEHOLDER_COUNTRIES


def normalize_ta_da_provider(value) -> str:
    """Map user-facing/case variants of a TA/DA provider to its stored code.

    Accepts codes such as NEA, OTHER_AGENCY and NONE in any case, as well as
    labels like \"Agency\" or \"None (Self-sponsored)\". Unknown values are
    returned cleaned so normal serializer/model validation can reject them.
    """
    cleaned = normalize_whitespace(str(value or ""))
    if not cleaned:
        return ""
    token = re.sub(r"[^a-z0-9]+", " ", cleaned.casefold()).strip()
    aliases = {
        "nea": "NEA",
        "other agency": "OTHER_AGENCY",
        "otheragency": "OTHER_AGENCY",
        "agency": "OTHER_AGENCY",
        "none": "NONE",
        "self": "NONE",
        "self sponsored": "NONE",
        "selfsponsored": "NONE",
        "none self sponsored": "NONE",
        "none selfsponsored": "NONE",
    }
    return aliases.get(token, cleaned)


def get_country_options(extra_countries=None) -> list[str]:
    """Return sorted, case-insensitively deduplicated actual country names."""
    seen = {}
    for name in KNOWN_COUNTRIES:
        seen.setdefault(name.casefold(), name)
    for raw in extra_countries or []:
        canonical = canonicalize_country(raw)
        if not canonical or is_placeholder_country(canonical):
            continue
        seen.setdefault(canonical.casefold(), canonical)
    # Keep India first (primary option), then alphabetical.
    names = sorted(seen.values())
    names.sort(key=lambda name: (name != "India", name.casefold()))
    return names


def get_duration_thresholds() -> list[dict]:
    """Return configured duration threshold conditions (never invented buckets)."""
    configured = getattr(
        settings,
        "VISIT_DURATION_THRESHOLDS",
        DEFAULT_DURATION_THRESHOLDS,
    )
    thresholds = []
    seen_keys = set()
    for item in configured or []:
        key = str(item.get("key") or "").strip().upper()
        days = item.get("days")
        if not key or key in seen_keys or not isinstance(days, int) or days <= 0:
            continue
        label = str(item.get("label") or f"Less than {days} days").strip()
        thresholds.append({"key": key, "days": days, "label": label})
        seen_keys.add(key)
    return thresholds or list(DEFAULT_DURATION_THRESHOLDS)


def build_duration_threshold_q(threshold_key: str) -> Q | None:
    """Return Q for a configured 'less than N days' threshold condition."""
    key = (threshold_key or "").strip().upper()
    if not key:
        return None
    for threshold in get_duration_thresholds():
        if threshold["key"] == key:
            return Q(
                duration_days__isnull=False,
                duration_days__lt=threshold["days"],
            )
    return None


def build_duration_lt_q(days) -> Q | None:
    """Return Q for a positive numeric 'duration less than N days' filter."""
    try:
        parsed = int(days)
    except (TypeError, ValueError):
        return None
    if parsed <= 0:
        return None
    return Q(duration_days__isnull=False, duration_days__lt=parsed)


def is_pagination_requested(request) -> bool:
    """Return True if the caller explicitly asked for paginated output."""
    params = request.query_params
    return (
        "page" in params
        or "page_size" in params
        or str(params.get("paginate", "")).strip().lower() in ("1", "true", "yes")
    )


def paginate_queryset(request, queryset):
    """Apply opt-in pagination while preserving legacy flat-list contracts.

    Returns (items_list, envelope_dict_or_None).
    When envelope_dict is None, the caller should return Response(serialized_data)
    with header X-Total-Count.
    """
    if not is_pagination_requested(request):
        return queryset, None

    default_size = getattr(settings, "DEFAULT_PAGINATION_PAGE_SIZE", 20)
    max_size = getattr(settings, "MAX_PAGINATION_PAGE_SIZE", 200)

    try:
        page = int(request.query_params.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    if page < 1:
        page = 1

    try:
        page_size = int(request.query_params.get("page_size", default_size))
    except (TypeError, ValueError):
        page_size = default_size
    if page_size < 1:
        page_size = default_size
    if page_size > max_size:
        page_size = max_size

    total = queryset.count()
    total_pages = max(1, math.ceil(total / page_size)) if total > 0 else 1
    if page > total_pages:
        page = total_pages

    offset = (page - 1) * page_size
    items = list(queryset[offset : offset + page_size])

    def _page_url(target_page):
        query = request.GET.copy()
        query["page"] = str(target_page)
        query["page_size"] = str(page_size)
        return request.build_absolute_uri(f"{request.path}?{query.urlencode()}")

    envelope = {
        "count": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
        "next": _page_url(page + 1) if page < total_pages else None,
        "previous": _page_url(page - 1) if page > 1 else None,
    }
    return items, envelope


def build_visit_metadata(visits_qs, fiscal_years_reverse=True):
    """Build shared options/metadata payload from a single visit query."""
    from django.utils import timezone
    from .nepali_date import ad_to_bs_str, derive_fiscal_year, get_fiscal_year_bounds

    raw_countries = []
    sending_office_or_agency_set = set()
    sponsor_seen = {}
    policy_extras = {
        "visit_categories": set(),
        "policy_references": set(),
        "approving_authorities": set(),
        "approval_references": set(),
    }
    fiscal_years_set = set()
    sending_offices_set = set()
    working_office_snapshots = set()

    for (
        country,
        sending_office_or_agency,
        sponsor_agency_name,
        sending_arrangement,
        visit_category,
        policy_reference,
        approving_authority,
        approval_reference,
        fiscal_year,
        sending_office,
        working_office_snapshot,
    ) in visits_qs.order_by().values_list(
        "country",
        "sending_office_or_agency",
        "sponsor_agency_name",
        "sending_arrangement",
        "visit_category",
        "policy_reference",
        "approving_authority",
        "approval_reference",
        "fiscal_year",
        "sending_office",
        "working_office_snapshot",
    ):
        if country:
            raw_countries.append(country)
        if sending_office_or_agency:
            sending_office_or_agency_set.add(sending_office_or_agency)
        resolved_sponsor = resolve_sponsor_agency_name(
            sponsor_agency_name, sending_arrangement, sending_office_or_agency
        )
        if resolved_sponsor:
            sponsor_seen.setdefault(resolved_sponsor.casefold(), resolved_sponsor)
        if visit_category:
            policy_extras["visit_categories"].add(visit_category)
        if policy_reference:
            policy_extras["policy_references"].add(policy_reference)
        if approving_authority:
            policy_extras["approving_authorities"].add(approving_authority)
        if approval_reference:
            policy_extras["approval_references"].add(approval_reference)
        if fiscal_year:
            fiscal_years_set.add(fiscal_year)
        if sending_office:
            sending_offices_set.add(sending_office)
        if working_office_snapshot:
            working_office_snapshots.add(working_office_snapshot)

    visited_countries = sorted({canonicalize_country(c) for c in raw_countries if c})
    sending_office_or_agency_options = sorted(sending_office_or_agency_set)
    policy_options = get_policy_options(policy_extras)
    sponsor_agency_names = sorted(sponsor_seen.values(), key=lambda v: v.casefold())
    today = timezone.localdate()
    current_fy = derive_fiscal_year(today)

    return {
        "duration_thresholds": get_duration_thresholds(),
        "ta_da_categories": [
            {
                "key": cat_key,
                "label": TA_DA_CATEGORY_LABELS[cat_key],
                "visit_type": VISIT_TYPE_BY_CATEGORY[cat_key],
                "ta_provider": VISIT_TYPE_TA_DA_PAIRS[VISIT_TYPE_BY_CATEGORY[cat_key]]["ta_provider"],
                "da_provider": VISIT_TYPE_TA_DA_PAIRS[VISIT_TYPE_BY_CATEGORY[cat_key]]["da_provider"],
            }
            for cat_key in ("CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6")
        ],
        "visit_types": [
            {
                "key": visit_type_key,
                "value": visit_type_key,
                "category": category_key,
                "label": VISIT_TYPE_LABELS[visit_type_key],
                "ta_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key]["ta_provider"],
                "da_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key]["da_provider"],
            }
            for category_key, visit_type_key in VISIT_TYPE_BY_CATEGORY.items()
            if visit_type_key != "UNCLASSIFIED"
        ],
        "sending_arrangements": [
            {"key": value, "value": value, "label": label}
            for value, label in SENDING_ARRANGEMENT_CHOICES
        ],
        "sending_office_or_agency": sending_office_or_agency_options,
        "sending_office_or_agency_options": sending_office_or_agency_options,
        "policy_options": policy_options,
        "visit_categories": policy_options["visit_categories"],
        "policy_references": policy_options["policy_references"],
        "approving_authorities": policy_options["approving_authorities"],
        "approval_references": policy_options["approval_references"],
        "visited_countries": visited_countries,
        "sponsor_agency_names": sponsor_agency_names,
        "today_ad": today.isoformat(),
        "today_bs": ad_to_bs_str(today),
        "current_fiscal_year": current_fy,
        "current_fiscal_year_info": get_fiscal_year_bounds(current_fy),
        "providers": [
            {"value": "NEA", "label": "NEA"},
            {"value": "OTHER_AGENCY", "label": "Agency"},
            {"value": "NONE", "label": "None (Self-sponsored)"},
        ],
        "fiscal_years": sorted(fiscal_years_set, reverse=fiscal_years_reverse),
        "sending_offices": sorted(sending_offices_set),
        "_raw_countries": raw_countries,
        "_working_office_snapshots": working_office_snapshots,
    }
