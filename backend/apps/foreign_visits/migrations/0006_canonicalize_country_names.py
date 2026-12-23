# Safely canonicalize existing country spellings without deleting records.
# This prevents duplicate country values such as "UK"/"United Kingdom",
# "USA"/"United States", or case/whitespace variants such as "japan"/"Japan"
# from splitting BI counts and filters.

from django.db import migrations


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
}

KNOWN_COUNTRIES = """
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
Macao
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

KNOWN_COUNTRY_LOOKUP = {
    name.strip().casefold(): name.strip()
    for name in KNOWN_COUNTRIES
    if name.strip()
}
KNOWN_COUNTRY_LOOKUP.update(COUNTRY_ALIASES)


def _canonicalize(value):
    cleaned = " ".join((value or "").split())
    if not cleaned:
        return ""
    return KNOWN_COUNTRY_LOOKUP.get(cleaned.casefold(), cleaned)


def normalize_country_names(apps, schema_editor):
    ForeignVisit = apps.get_model("foreign_visits", "ForeignVisit")

    visits_to_update = []
    for visit in ForeignVisit.objects.only("id", "country").iterator():
        canonical = _canonicalize(visit.country)
        if canonical != visit.country:
            visit.country = canonical
            visits_to_update.append(visit)
    if visits_to_update:
        ForeignVisit.objects.bulk_update(visits_to_update, ["country"])

    # The Agency master was removed in a later migration; keep this historical
    # data migration safe if it is re-run against the current app registry.
    try:
        Agency = apps.get_model("foreign_visits", "Agency")
    except LookupError:
        Agency = None
    if Agency is None:
        return

    agencies_to_update = []
    for agency in Agency.objects.only("id", "country").iterator():
        canonical = _canonicalize(agency.country)
        if canonical != agency.country:
            agency.country = canonical
            agencies_to_update.append(agency)
    if agencies_to_update:
        Agency.objects.bulk_update(agencies_to_update, ["country"])


def reverse_noop(apps, schema_editor):
    # Keep canonical values on rollback. No data is deleted.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("foreign_visits", "0005_backfill_foreignvisit_fields"),
    ]

    operations = [
        migrations.RunPython(normalize_country_names, reverse_noop),
    ]
