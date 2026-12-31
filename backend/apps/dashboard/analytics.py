"""Shared BI analytics helpers for dashboard and employee analytics views."""

from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce, TruncMonth

from apps.foreign_visits.nepali_date import (
    MONTH_NAMES_EN,
    MONTH_NAMES_NP,
    ad_to_bs,
    get_fiscal_quarter_from_bs_month,
)
from apps.foreign_visits.utils import get_duration_thresholds, resolve_sponsor_agency_name


DURATION_BUCKET_DEFS = [
    ("1-7", 1, 7),
    ("8-14", 8, 14),
    ("15-30", 15, 30),
    ("31-60", 31, 60),
    ("61+", 61, None),
]

FISCAL_MONTH_ORDER = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]


def pct_change(current, previous):
    """Return percentage change from ``previous`` to ``current`` (or None)."""
    try:
        current_dec = Decimal(str(current or 0))
        previous_dec = Decimal(str(previous or 0))
    except (TypeError, ValueError):
        return None
    if previous_dec == 0:
        return None
    change = (current_dec - previous_dec) / previous_dec * Decimal("100")
    return float(change.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))


def provider_label(code):
    """Human-readable label for a TA/DA provider code."""
    if code == "NEA":
        return "NEA"
    if code == "OTHER_AGENCY":
        return "Agency"
    if code == "NONE":
        return "None (Self-sponsored)"
    return "Not specified"


def compute_duration_stats_and_buckets(visits_qs, total_visits):
    """Return (avg_days, median_days, max_days, duration_buckets) for a queryset."""
    duration_values = sorted(
        int(value)
        for value in visits_qs.order_by()
        .exclude(duration_days__isnull=True)
        .values_list("duration_days", flat=True)
    )
    if duration_values:
        count = len(duration_values)
        avg_duration_days = round(sum(duration_values) / count, 1)
        mid = count // 2
        if count % 2 == 0:
            median_duration_days = (
                duration_values[mid - 1] + duration_values[mid]
            ) / 2
        else:
            median_duration_days = duration_values[mid]
        max_duration_days = duration_values[-1]
    else:
        avg_duration_days = 0
        median_duration_days = 0
        max_duration_days = 0

    duration_buckets = []
    for key, low, high in DURATION_BUCKET_DEFS:
        if high is None:
            bucket_count = sum(1 for d in duration_values if d >= low)
        else:
            bucket_count = sum(1 for d in duration_values if low <= d <= high)
        duration_buckets.append(
            {
                "key": key,
                "label": f"{key} days",
                "count": bucket_count,
                "share_pct": round(bucket_count / total_visits * 100, 1)
                if total_visits
                else 0,
            }
        )

    return avg_duration_days, median_duration_days, max_duration_days, duration_buckets


def compute_duration_thresholds(visits_qs):
    """Compute all configured duration thresholds in a single aggregate query."""
    duration_thresholds = get_duration_thresholds()
    if not duration_thresholds:
        return []

    agg_kwargs = {
        f"t_{idx}": Count(
            "id",
            filter=Q(
                duration_days__isnull=False,
                duration_days__lt=threshold["days"],
            ),
        )
        for idx, threshold in enumerate(duration_thresholds)
    }
    counts = visits_qs.aggregate(**agg_kwargs)
    return [
        {
            "key": threshold["key"],
            "label": threshold["label"],
            "days": threshold["days"],
            "count": counts.get(f"t_{idx}", 0) or 0,
        }
        for idx, threshold in enumerate(duration_thresholds)
    ]


def compute_bs_seasonality(visits_qs, total_visits):
    """Return (fiscal_month_trends, quarterly_distribution) using BS calendar."""
    bs_month_counts = [0] * 12
    quarter_counts = [0] * 4
    for visit_date in (
        visits_qs.order_by()
        .exclude(visit_from__isnull=True)
        .values_list("visit_from", flat=True)
    ):
        try:
            _bs_year, bs_month, _bs_day = ad_to_bs(visit_date)
            bs_month_counts[bs_month - 1] += 1
            quarter_counts[get_fiscal_quarter_from_bs_month(bs_month) - 1] += 1
        except (TypeError, ValueError):
            continue

    fiscal_month_trends = []
    for fiscal_idx, bs_month in enumerate(FISCAL_MONTH_ORDER, start=1):
        count = bs_month_counts[bs_month - 1]
        fiscal_month_trends.append(
            {
                "fiscal_month": fiscal_idx,
                "bs_month": bs_month,
                "label": MONTH_NAMES_EN[bs_month - 1],
                "label_np": MONTH_NAMES_NP[bs_month - 1],
                "visit_count": count,
                "share_pct": round(count / total_visits * 100, 1)
                if total_visits
                else 0,
            }
        )

    quarterly_distribution = [
        {
            "quarter": f"Q{idx + 1}",
            "label": f"Q{idx + 1}",
            "visit_count": quarter_counts[idx],
            "share_pct": round(quarter_counts[idx] / total_visits * 100, 1)
            if total_visits
            else 0,
        }
        for idx in range(4)
    ]
    return fiscal_month_trends, quarterly_distribution


def compute_monthly_trends(visits_qs):
    """Return Gregorian monthly visit counts."""
    monthly_rows = list(
        visits_qs.annotate(month=TruncMonth("visit_from"))
        .values("month")
        .annotate(visit_count=Count("id"))
        .order_by("month")
    )
    return [
        {
            "month": row["month"].strftime("%Y-%m") if row["month"] else "",
            "label": row["month"].strftime("%b '%y") if row["month"] else "",
            "visit_count": row["visit_count"],
        }
        for row in monthly_rows
    ]


def compute_provider_distributions(visits_qs, total_visits, include_share=True):
    """Return (ta_provider_distribution, da_provider_distribution)."""
    results = []
    for field in ("ta_provider", "da_provider"):
        rows = list(
            visits_qs.values(field).annotate(count=Count("id")).order_by("-count")
        )
        dist = []
        for row in rows:
            entry = {
                "provider": row[field] or "UNSPECIFIED",
                "label": provider_label(row[field]),
                "count": row["count"],
            }
            if include_share:
                entry["share_pct"] = (
                    round(row["count"] / total_visits * 100, 1)
                    if total_visits
                    else 0
                )
            dist.append(entry)
        results.append(dist)
    return results[0], results[1]


def compute_agency_distribution(visits_qs, total_visits, include_employee_metrics=False):
    """Aggregate sponsor/agency visit statistics from manual sponsor fields."""
    agency_buckets = {}
    value_fields = [
        "sponsor_agency_name",
        "sending_arrangement",
        "sending_office_or_agency",
        "duration_days",
    ]
    if include_employee_metrics:
        value_fields.append("employee_id")

    for row in visits_qs.order_by().values(*value_fields):
        resolved = resolve_sponsor_agency_name(
            row["sponsor_agency_name"],
            row["sending_arrangement"],
            row["sending_office_or_agency"],
        )
        if resolved:
            resolved_name = resolved
            key = ("named", resolved.casefold())
        else:
            resolved_name = "Not specified"
            key = ("none", "")

        bucket = agency_buckets.get(key)
        if bucket is None:
            bucket = {
                "agency_name": resolved_name,
                "visit_count": 0,
                "total_days": 0,
                "recorded_duration_count": 0,
                "employees": set(),
            }
            agency_buckets[key] = bucket

        bucket["visit_count"] += 1
        if include_employee_metrics and row.get("employee_id") is not None:
            bucket["employees"].add(row["employee_id"])
        if row["duration_days"] is not None:
            bucket["total_days"] += int(row["duration_days"])
            bucket["recorded_duration_count"] += 1

    results = []
    for b in sorted(
        agency_buckets.values(),
        key=lambda item: (-item["visit_count"], item["agency_name"].lower()),
    ):
        share_pct = round(b["visit_count"] / total_visits * 100, 1) if total_visits else 0
        if include_employee_metrics:
            avg_dur = (
                round(float(b["total_days"]) / b["recorded_duration_count"], 1)
                if b["recorded_duration_count"]
                else None
            )
            results.append(
                {
                    "agency_name": b["agency_name"],
                    "visit_count": b["visit_count"],
                    "employee_count": len(b["employees"]),
                    "total_days": b["total_days"],
                    "recorded_duration_count": b["recorded_duration_count"],
                    "share_pct": share_pct,
                    "avg_duration_days": avg_dur,
                }
            )
        else:
            avg_dur = (
                round(float(b["total_days"]) / b["visit_count"], 1)
                if b["visit_count"]
                else 0
            )
            results.append(
                {
                    "agency_name": b["agency_name"],
                    "visit_count": b["visit_count"],
                    "total_days": b["total_days"],
                    "share_pct": share_pct,
                    "avg_duration_days": avg_dur,
                }
            )
    return results


def compute_fiscal_year_comparison(
    visits_qs, total_visits, current_fiscal_year=None, include_org_fields=False
):
    """Compute fiscal-year-wise visit statistics and sequential growth_pct."""
    annotations = {
        "visit_count": Count("id"),
        "total_days": Coalesce(Sum("duration_days"), 0),
        "unique_countries": Count("country", distinct=True),
    }
    if include_org_fields:
        annotations["employee_count"] = Count("employee_id", distinct=True)
        annotations["recorded_duration_count"] = Count(
            "id", filter=Q(duration_days__isnull=False)
        )

    rows = list(
        visits_qs.values("fiscal_year")
        .annotate(**annotations)
        .order_by("fiscal_year")
    )
    previous_fy_visits = None
    previous_fy_is_partial = False
    for row in rows:
        row["share_pct"] = (
            round(row["visit_count"] / total_visits * 100, 1)
            if total_visits
            else 0
        )
        if include_org_fields:
            is_partial = bool(
                current_fiscal_year
                and row["fiscal_year"]
                and row["fiscal_year"] >= current_fiscal_year
            )
            row["is_partial"] = is_partial
            row["prev_is_partial"] = previous_fy_is_partial
            rec_cnt = row["recorded_duration_count"]
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / rec_cnt, 1) if rec_cnt else None
            )
            previous_fy_is_partial = is_partial
        else:
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / row["visit_count"], 1)
                if row["visit_count"]
                else 0
            )
        if previous_fy_visits:
            row["growth_pct"] = round(
                (row["visit_count"] - previous_fy_visits) / previous_fy_visits * 100,
                1,
            )
        else:
            row["growth_pct"] = None
        previous_fy_visits = row["visit_count"]
    return rows
