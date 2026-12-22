# Data migration to safely populate derived fields on existing ForeignVisit records
# without deleting or altering any historical demo data.

from django.db import migrations


def _derive_fy(travel_date):
    if travel_date is None:
        return ""
    try:
        # Real Bikram Sambat conversion via bikram-sambat (already a project dep).
        from bikram_sambat.bs_date import ad_to_bs

        bs_year, bs_month, _bs_day = ad_to_bs(travel_date)
        # Nepali fiscal year starts on 1 Shrawan (BS month 4).
        if bs_month >= 4:
            bs_start = bs_year
        else:
            bs_start = bs_year - 1
        return f"{bs_start}/{(bs_start + 1) % 100:02d}"
    except Exception:
        # Fallback: fixed July 16 approximation.
        if (travel_date.month, travel_date.day) >= (7, 16):
            bs_start = travel_date.year + 57
        else:
            bs_start = travel_date.year + 56
        return f"{bs_start}/{(bs_start + 1) % 100:02d}"


def _derive_providers(ta_provided, da_provided):
    if ta_provided is True and da_provided is True:
        return ("NEA", "NEA")
    if ta_provided is False and da_provided is True:
        return ("OTHER_AGENCY", "NEA")
    if ta_provided is False and da_provided is False:
        return ("OTHER_AGENCY", "OTHER_AGENCY")
    # Legacy (True, False) does not match any of the 3 confirmed categories;
    # keep blank so administrators can classify explicitly without fake data.
    return ("", "")


def backfill_visits(apps, schema_editor):
    ForeignVisit = apps.get_model("foreign_visits", "ForeignVisit")
    visits = ForeignVisit.objects.select_related("employee").iterator()
    to_update = []
    for visit in visits:
        changed = False
        if not visit.working_office_snapshot and visit.employee_id:
            visit.working_office_snapshot = visit.employee.working_office or ""
            changed = True
        if not visit.fiscal_year:
            ref_date = visit.actual_departure_date or visit.visit_from
            visit.fiscal_year = _derive_fy(ref_date)
            changed = True
        if not visit.ta_provider and not visit.da_provider:
            ta_prov, da_prov = _derive_providers(
                visit.ta_provided,
                visit.da_provided,
            )
            if ta_prov or da_prov:
                visit.ta_provider = ta_prov
                visit.da_provider = da_prov
                changed = True
        if changed:
            to_update.append(visit)

    if to_update:
        ForeignVisit.objects.bulk_update(
            to_update,
            ["working_office_snapshot", "fiscal_year", "ta_provider", "da_provider"],
        )


def reverse_backfill(apps, schema_editor):
    # Safe no-op: keep data intact if rolling back only the data migration.
    pass


class Migration(migrations.Migration):
    dependencies = [
        (
            "foreign_visits",
            "0004_foreignvisit_da_provider_foreignvisit_fiscal_year_and_more",
        ),
    ]

    operations = [
        migrations.RunPython(backfill_visits, reverse_backfill),
    ]
