from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from django.db.models import Case, CharField, Count, Q, Sum, Value, When
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.employees.models import Directorate, Employee
from apps.employees.permissions import IsAdminOrDirectorate, get_user_profile
from apps.foreign_visits.models import Agency, ForeignVisit
from apps.foreign_visits.nepali_date import (
    MONTH_NAMES_EN,
    MONTH_NAMES_NP,
    ad_to_bs,
    ad_to_bs_str,
    format_fiscal_year,
    get_fiscal_quarter_from_bs_month,
    get_fiscal_year_bounds,
    normalize_fiscal_year,
    parse_fiscal_year,
)
from apps.foreign_visits.utils import (
    SENDING_ARRANGEMENT_CHOICES,
    TA_DA_CATEGORY_LABELS,
    VISIT_TYPE_BY_CATEGORY,
    VISIT_TYPE_LABELS,
    VISIT_TYPE_TA_DA_PAIRS,
    canonicalize_country,
    derive_fiscal_year,
    get_approval_reference_distribution,
    get_approving_authority_distribution,
    get_duration_thresholds,
    get_policy_db_values,
    get_policy_options,
    get_policy_reference_distribution,
    get_sending_arrangement_distribution,
    get_sending_office_or_agency_distribution,
    get_ta_da_distribution,
    get_visit_category_distribution,
    get_visit_type_distribution,
)
from apps.foreign_visits.views import apply_foreign_visit_filters

from .models import ActivityLog
from .serializers import ActivityLogSerializer


def get_dashboard_querysets(user):
    """
    Return data restricted according to the authenticated user's role.
    """

    profile = get_user_profile(user)

    # Superusers and central Admin users can access organization-wide data.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return (
            Employee.objects.all(),
            Directorate.objects.all(),
            ForeignVisit.objects.select_related(
                "employee",
                "directorate",
                "agency",
            ),
        )

    # Directorate users can access only their own directorate's data.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        directorate_id = profile.directorate_id

        return (
            Employee.objects.filter(directorate_id=directorate_id),
            Directorate.objects.filter(id=directorate_id),
            ForeignVisit.objects.select_related(
                "employee",
                "directorate",
                "agency",
            ).filter(
                directorate_id=directorate_id,
                employee__directorate_id=directorate_id,
            ),
        )

    # Invalid profiles receive no organizational data.
    return (
        Employee.objects.none(),
        Directorate.objects.none(),
        ForeignVisit.objects.none(),
    )


def _pct_change(current, previous):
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


def _money(value):
    """Round a Decimal/float to 2 decimal places for JSON output."""
    amount = Decimal(str(value or 0)).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_UP
    )
    return float(amount)


def _visit_allowance_days(row):
    """Eligible travel days matching ForeignVisit.calculate_duration()."""
    if row.get("duration_days") is not None:
        return int(row["duration_days"])
    actual_departure = row.get("actual_departure_date")
    actual_arrival = row.get("actual_arrival_date")
    if actual_departure and actual_arrival:
        return (actual_arrival - actual_departure).days
    visit_from = row.get("visit_from")
    visit_to = row.get("visit_to")
    if visit_from and visit_to:
        return (visit_to - visit_from).days
    return None


def build_expense_analytics(visits, total_visits):
    """Build allowance/expense BI metrics from recorded per-day allowance.

    Only the legacy ``per_day_allowance`` field is available for monetary
    analysis, so expense is estimated as:
        per_day_allowance * eligible travel days
    Amounts are never summed across currencies. Charts use the primary
    currency (the one with the most funded visits); every currency is still
    returned in ``summary.by_currency``.

    NEA-funded allowance means visits where ``da_provider == "NEA"`` (the
    daily allowance is NEA's responsibility). Airfare or other expenses are
    not recorded in the current schema.
    """
    rows = list(
        visits.order_by()
        .values(
            "id",
            "per_day_allowance",
            "allowance_currency",
            "duration_days",
            "actual_departure_date",
            "actual_arrival_date",
            "visit_from",
            "visit_to",
            "ta_provider",
            "da_provider",
            "fiscal_year",
            "country",
            "directorate_id",
            "directorate__name",
            "sending_office",
            "employee__employee_id",
            "employee__full_name",
        )
    )

    payer_labels = {
        "nea": "NEA",
        "other": "Agency",
        "self": "Self-sponsored",
        "unclassified": "Unclassified / Legacy",
    }

    currency_stats = {}
    expense_records = []
    total_recorded_visits = 0

    for row in rows:
        currency = (row["allowance_currency"] or "USD").upper()
        stat = currency_stats.setdefault(
            currency,
            {
                "currency": currency,
                "visits_seen": 0,
                "recorded_visits": 0,
                "funded_visits": 0,
                "funded_days": 0,
                "nea_visits": 0,
                "total_allowance": Decimal("0"),
                "nea_allowance": Decimal("0"),
                "other_agency_allowance": Decimal("0"),
                "self_allowance": Decimal("0"),
                "unclassified_allowance": Decimal("0"),
            },
        )
        stat["visits_seen"] += 1

        days = _visit_allowance_days(row)
        rate = row["per_day_allowance"]
        if rate is None or days is None:
            continue

        stat["recorded_visits"] += 1
        total_recorded_visits += 1
        amount = Decimal(rate) * Decimal(days)
        if amount <= 0:
            continue

        da_provider = (row["da_provider"] or "").upper()
        if da_provider == "NEA":
            payer = "nea"
        elif da_provider == "OTHER_AGENCY":
            payer = "other"
        elif da_provider == "NONE":
            payer = "self"
        else:
            payer = "unclassified"

        stat["funded_visits"] += 1
        stat["funded_days"] += days
        stat["total_allowance"] += amount
        if payer == "nea":
            stat["nea_visits"] += 1
            stat["nea_allowance"] += amount
        elif payer == "other":
            stat["other_agency_allowance"] += amount
        elif payer == "self":
            stat["self_allowance"] += amount
        else:
            stat["unclassified_allowance"] += amount

        expense_records.append(
            {
                "id": row["id"],
                "amount": amount,
                "currency": currency,
                "payer": payer,
                "payer_label": payer_labels[payer],
                "days": days,
                "country": row["country"] or "Not specified",
                "fiscal_year": row["fiscal_year"] or "Unknown",
                "visit_from": row["visit_from"],
                "directorate_id": row["directorate_id"],
                "directorate_name": row["directorate__name"]
                or row["sending_office"]
                or "Not specified",
                "employee_id": row["employee__employee_id"] or "",
                "employee_name": row["employee__full_name"] or "Unknown",
            }
        )

    currency_rows = sorted(
        currency_stats.values(),
        key=lambda item: (
            -item["funded_visits"],
            -item["recorded_visits"],
            -item["visits_seen"],
            item["currency"],
        ),
    )
    primary_currency = currency_rows[0]["currency"] if currency_rows else "USD"
    primary = currency_stats.get(primary_currency) or {
        "currency": primary_currency,
        "recorded_visits": 0,
        "funded_visits": 0,
        "funded_days": 0,
        "nea_visits": 0,
        "total_allowance": Decimal("0"),
        "nea_allowance": Decimal("0"),
        "other_agency_allowance": Decimal("0"),
        "self_allowance": Decimal("0"),
        "unclassified_allowance": Decimal("0"),
    }

    total_funded_visits_all_currencies = sum(
        item["funded_visits"] for item in currency_rows
    )

    by_currency = []
    for item in currency_rows:
        funded = item["funded_visits"]
        funded_days = item["funded_days"]
        total_amount = item["total_allowance"]
        by_currency.append(
            {
                "currency": item["currency"],
                "recorded_visits": item["recorded_visits"],
                "funded_visits": funded,
                "funded_days": funded_days,
                "nea_visits": item["nea_visits"],
                "total_allowance": _money(total_amount),
                "nea_allowance": _money(item["nea_allowance"]),
                "other_agency_allowance": _money(
                    item["other_agency_allowance"]
                ),
                "self_allowance": _money(item["self_allowance"]),
                "unclassified_allowance": _money(
                    item["unclassified_allowance"]
                ),
                "avg_per_visit": _money(total_amount / funded)
                if funded
                else 0.0,
                "avg_per_day": _money(total_amount / funded_days)
                if funded_days
                else 0.0,
                "funded_visits_share_pct": round(
                    funded / total_funded_visits_all_currencies * 100, 1
                )
                if total_funded_visits_all_currencies
                else 0,
            }
        )

    primary_total = primary["total_allowance"]
    primary_nea = primary["nea_allowance"]
    primary_records = [
        record
        for record in expense_records
        if record["currency"] == primary_currency
    ]

    def group_amounts(records, key_fn):
        grouped = {}
        for record in records:
            key = key_fn(record) or "Not specified"
            bucket = grouped.setdefault(
                key,
                {
                    "total": Decimal("0"),
                    "nea": Decimal("0"),
                    "funded_visits": 0,
                    "funded_days": 0,
                },
            )
            bucket["total"] += record["amount"]
            bucket["funded_visits"] += 1
            bucket["funded_days"] += record["days"]
            if record["payer"] == "nea":
                bucket["nea"] += record["amount"]
        result = []
        for key, bucket in grouped.items():
            result.append(
                {
                    "key": key,
                    "total_allowance": _money(bucket["total"]),
                    "nea_allowance": _money(bucket["nea"]),
                    "funded_visits": bucket["funded_visits"],
                    "funded_days": bucket["funded_days"],
                    "avg_per_visit": _money(
                        bucket["total"] / bucket["funded_visits"]
                    )
                    if bucket["funded_visits"]
                    else 0.0,
                    "share_pct": round(
                        float(bucket["total"]) / float(primary_total) * 100,
                        1,
                    )
                    if primary_total
                    else 0,
                    "nea_share_pct": round(
                        float(bucket["nea"]) / float(bucket["total"]) * 100,
                        1,
                    )
                    if bucket["total"]
                    else 0,
                }
            )
        return result

    # Fiscal-year breakdown (primary currency).
    fy_grouped = group_amounts(
        primary_records, lambda record: record["fiscal_year"]
    )
    fy_rows = {
        row["key"]: {
            "fiscal_year": row["key"],
            "currency": primary_currency,
            "total_allowance": row["total_allowance"],
            "nea_allowance": row["nea_allowance"],
            "funded_visits": row["funded_visits"],
            "funded_days": row["funded_days"],
            "avg_per_visit": row["avg_per_visit"],
            "share_pct": row["share_pct"],
            "growth_pct": None,
        }
        for row in fy_grouped
    }
    expense_by_fiscal_year = sorted(
        fy_rows.values(), key=lambda item: item["fiscal_year"]
    )
    previous_amount = None
    for item in expense_by_fiscal_year:
        if previous_amount is not None:
            item["growth_pct"] = _pct_change(
                item["total_allowance"], previous_amount
            )
        previous_amount = item["total_allowance"]

    # Monthly trend (Gregorian month of departure, primary currency).
    monthly_grouped = {}
    for record in primary_records:
        visit_from = record["visit_from"]
        if not visit_from:
            continue
        month_key = visit_from.strftime("%Y-%m")
        bucket = monthly_grouped.setdefault(
            month_key,
            {"total": Decimal("0"), "nea": Decimal("0"), "visits": 0},
        )
        bucket["total"] += record["amount"]
        bucket["visits"] += 1
        if record["payer"] == "nea":
            bucket["nea"] += record["amount"]
    expense_monthly_trends = [
        {
            "month": month_key,
            "label": datetime.strptime(month_key, "%Y-%m").strftime("%b '%y"),
            "currency": primary_currency,
            "total_allowance": _money(bucket["total"]),
            "nea_allowance": _money(bucket["nea"]),
            "funded_visits": bucket["visits"],
        }
        for month_key, bucket in sorted(monthly_grouped.items())
    ]

    # Country and directorate breakdowns (primary currency).
    country_grouped = group_amounts(
        primary_records, lambda record: record["country"]
    )
    expense_by_country = sorted(
        [
            {
                "country": row["key"],
                "currency": primary_currency,
                "total_allowance": row["total_allowance"],
                "nea_allowance": row["nea_allowance"],
                "funded_visits": row["funded_visits"],
                "funded_days": row["funded_days"],
                "avg_per_visit": row["avg_per_visit"],
                "share_pct": row["share_pct"],
                "nea_share_pct": row["nea_share_pct"],
            }
            for row in country_grouped
        ],
        key=lambda item: (-item["total_allowance"], item["country"]),
    )

    directorate_grouped = group_amounts(
        primary_records, lambda record: record["directorate_name"]
    )
    expense_by_directorate = sorted(
        [
            {
                "directorate_id": next(
                    (
                        record["directorate_id"]
                        for record in primary_records
                        if record["directorate_name"] == row["key"]
                    ),
                    None,
                ),
                "directorate__name": row["key"],
                "currency": primary_currency,
                "total_allowance": row["total_allowance"],
                "nea_allowance": row["nea_allowance"],
                "funded_visits": row["funded_visits"],
                "funded_days": row["funded_days"],
                "avg_per_visit": row["avg_per_visit"],
                "share_pct": row["share_pct"],
                "nea_share_pct": row["nea_share_pct"],
            }
            for row in directorate_grouped
        ],
        key=lambda item: (-item["total_allowance"], item["directorate__name"]),
    )

    expense_top_visits = [
        {
            "id": record["id"],
            "employee_id": record["employee_id"],
            "full_name": record["employee_name"],
            "country": record["country"],
            "fiscal_year": record["fiscal_year"],
            "visit_from": record["visit_from"].isoformat()
            if record["visit_from"]
            else "",
            "duration_days": record["days"],
            "currency": primary_currency,
            "total_allowance": _money(record["amount"]),
            "nea_allowance": _money(record["amount"])
            if record["payer"] == "nea"
            else 0.0,
            "payer": record["payer"],
            "payer_label": record["payer_label"],
        }
        for record in sorted(
            primary_records, key=lambda item: -item["amount"]
        )[:10]
    ]

    return {
        "summary": {
            "primary_currency": primary_currency,
            "currency_count": len(currency_rows),
            "allowance_recorded_visits": total_recorded_visits,
            "allowance_coverage_pct": round(
                total_recorded_visits / total_visits * 100, 1
            )
            if total_visits
            else 0,
            "funded_visits": primary["funded_visits"],
            "funded_days": primary["funded_days"],
            "nea_visits": primary["nea_visits"],
            "total_allowance": _money(primary_total),
            "nea_allowance": _money(primary_nea),
            "other_agency_allowance": _money(
                primary["other_agency_allowance"]
            ),
            "self_allowance": _money(primary["self_allowance"]),
            "unclassified_allowance": _money(
                primary["unclassified_allowance"]
            ),
            "nea_share_pct": round(
                float(primary_nea) / float(primary_total) * 100, 1
            )
            if primary_total
            else 0,
            "avg_allowance_per_funded_visit": _money(
                primary_total / primary["funded_visits"]
            )
            if primary["funded_visits"]
            else 0.0,
            "avg_allowance_per_day": _money(
                primary_total / primary["funded_days"]
            )
            if primary["funded_days"]
            else 0.0,
            "by_currency": by_currency,
        },
        "monthly_trends": expense_monthly_trends,
        "by_fiscal_year": expense_by_fiscal_year,
        "by_country": expense_by_country,
        "by_directorate": expense_by_directorate,
        "top_visits": expense_top_visits,
    }


class DashboardAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):

        today = timezone.localdate()

        employees, directorates, visits = get_dashboard_querysets(
            request.user
        )

        total_employees = employees.count()
        total_directorates = directorates.count()

        agg = visits.aggregate(
            total_visits=Count("id"),
            employees_travelled=Count("employee_id", distinct=True),
            total_days=Coalesce(Sum("duration_days"), 0),
            unique_countries=Count("country", distinct=True),
            agencies_engaged=Count(
                "agency_id",
                filter=Q(agency_id__isnull=False),
                distinct=True,
            ),
            upcoming_visits=Count("id", filter=Q(visit_from__gt=today)),
            ongoing_visits=Count(
                "id",
                filter=Q(visit_from__lte=today, visit_to__gte=today),
            ),
            completed_visits=Count("id", filter=Q(visit_to__lt=today)),
        )

        return Response({
            "total_employees": total_employees,
            "total_directorates": total_directorates,
            "total_foreign_visits": agg["total_visits"],
            "upcoming_visits": agg["upcoming_visits"],
            "ongoing_visits": agg["ongoing_visits"],
            "completed_visits": agg["completed_visits"],
            # Additive BI summary metrics
            "total_employees_travelled": agg["employees_travelled"],
            "total_days_abroad": agg["total_days"],
            "unique_countries_visited": agg["unique_countries"],
            "total_agencies_engaged": agg["agencies_engaged"],
            "current_fiscal_year": derive_fiscal_year(today),
        })


class OrganizationAnalyticsAPIView(APIView):
    """Organization-wide (or Directorate-scoped) BI analytics from DB records."""

    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):
        today = timezone.localdate()
        employees, directorates, visits = get_dashboard_querysets(request.user)
        filtered_visits = apply_foreign_visit_filters(visits, request.query_params)

        # Summary KPIs
        agg = filtered_visits.aggregate(
            total_visits=Count("id"),
            employees_travelled=Count("employee_id", distinct=True),
            total_days=Coalesce(Sum("duration_days"), 0),
            unique_countries=Count("country", distinct=True),
            agencies_engaged=Count(
                "agency_id",
                filter=Q(agency_id__isnull=False),
                distinct=True,
            ),
            upcoming_visits=Count("id", filter=Q(visit_from__gt=today)),
            ongoing_visits=Count(
                "id",
                filter=Q(visit_from__lte=today, visit_to__gte=today),
            ),
            completed_visits=Count("id", filter=Q(visit_to__lt=today)),
        )

        total_visits = agg["total_visits"]
        employees_travelled = agg["employees_travelled"]
        total_days = agg["total_days"]

        # Duration statistics (average, median, max) over recorded durations.
        duration_values = [
            int(value)
            for value in filtered_visits.order_by()
            .exclude(duration_days__isnull=True)
            .values_list("duration_days", flat=True)
        ]
        avg_duration_days = (
            round(sum(duration_values) / len(duration_values), 1)
            if duration_values
            else 0
        )
        if duration_values:
            sorted_durations = sorted(duration_values)
            mid = len(sorted_durations) // 2
            if len(sorted_durations) % 2 == 0:
                median_duration_days = (
                    sorted_durations[mid - 1] + sorted_durations[mid]
                ) / 2
            else:
                median_duration_days = sorted_durations[mid]
        else:
            median_duration_days = 0
        max_duration_days = max(duration_values) if duration_values else 0

        # Proper duration buckets for distribution BI (separate from the
        # configurable cumulative "less than N days" thresholds below).
        bucket_defs = [
            ("1-7", 1, 7),
            ("8-14", 8, 14),
            ("15-30", 15, 30),
            ("31-60", 31, 60),
            ("61+", 61, None),
        ]
        duration_buckets = []
        for key, low, high in bucket_defs:
            if high is None:
                bucket_count = sum(1 for d in duration_values if d >= low)
            else:
                bucket_count = sum(
                    1 for d in duration_values if low <= d <= high
                )
            duration_buckets.append(
                {
                    "key": key,
                    "label": key + " days",
                    "count": bucket_count,
                    "share_pct": round(bucket_count / total_visits * 100, 1)
                    if total_visits
                    else 0,
                }
            )

        # Repeat vs first-time travellers.
        per_employee_counts = [
            row["visit_count"]
            for row in filtered_visits.order_by()
            .values("employee_id")
            .annotate(visit_count=Count("id"))
        ]
        repeat_travellers = sum(1 for count in per_employee_counts if count > 1)
        one_time_travellers = sum(1 for count in per_employee_counts if count == 1)

        # Nepali fiscal-month and fiscal-quarter seasonality (exact BS calendar).
        bs_month_counts = [0] * 12
        quarter_counts = [0] * 4
        for visit_date in (
            filtered_visits.order_by()
            .exclude(visit_from__isnull=True)
            .values_list("visit_from", flat=True)
        ):
            try:
                _bs_year, bs_month, _bs_day = ad_to_bs(visit_date)
                bs_month_counts[bs_month - 1] += 1
                quarter_counts[
                    get_fiscal_quarter_from_bs_month(bs_month) - 1
                ] += 1
            except (TypeError, ValueError):
                continue

        # Fiscal months in Nepali FY order: Shrawan (4) -> Asar (3).
        fiscal_month_order = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3]
        fiscal_month_trends = []
        for fiscal_idx, bs_month in enumerate(fiscal_month_order, start=1):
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

        quarterly_distribution = []
        for idx in range(4):
            count = quarter_counts[idx]
            quarterly_distribution.append(
                {
                    "quarter": f"Q{idx + 1}",
                    "label": f"Q{idx + 1}",
                    "visit_count": count,
                    "share_pct": round(count / total_visits * 100, 1)
                    if total_visits
                    else 0,
                }
            )

        # Country-wise distribution
        country_distribution = list(
            filtered_visits.values("country")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "country")
        )
        for row in country_distribution:
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["days_share_pct"] = (
                round(float(row["total_days"]) / float(total_days) * 100, 1)
                if total_days
                else 0
            )
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / row["visit_count"], 1)
                if row["visit_count"]
                else 0
            )

        # Working office-wise visit distribution (snapshot with employee fallback)
        working_office_distribution = list(
            filtered_visits.annotate(
                resolved_office=Case(
                    When(
                        working_office_snapshot="",
                        then="employee__working_office",
                    ),
                    default="working_office_snapshot",
                    output_field=CharField(),
                )
            )
            .values("resolved_office")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "resolved_office")
        )
        working_office_stats = [
            {
                "working_office": row["resolved_office"] or "Not specified",
                "visit_count": row["visit_count"],
                "employee_count": row["employee_count"],
                "total_days": row["total_days"],
                "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
            }
            for row in working_office_distribution
        ]

        # Sending office / directorate statistics
        sending_office_distribution = list(
            filtered_visits.values(
                "sending_office",
                "directorate_id",
                "directorate__name",
            )
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "sending_office")
        )
        for row in sending_office_distribution:
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / row["visit_count"], 1)
                if row["visit_count"]
                else 0
            )

        # Directorate-wise distribution (the sending office is a snapshot of
        # the visit's owning directorate).
        directorate_distribution = list(
            filtered_visits.values(
                "directorate_id",
                "directorate__name",
            )
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "directorate__name")
        )
        for row in directorate_distribution:
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / row["visit_count"], 1)
                if row["visit_count"]
                else 0
            )
            row["visits_per_employee"] = (
                round(row["visit_count"] / row["employee_count"], 1)
                if row["employee_count"]
                else 0
            )

        # Agency-wise visit statistics
        agency_rows = list(
            filtered_visits.values(
                "agency_id",
                "agency__name",
                "agency__agency_type",
                "agency__country",
            )
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "agency__name")
        )
        agency_distribution = [
            {
                "agency_id": row["agency_id"],
                "agency_name": row["agency__name"] or "Not specified",
                "agency_type": row["agency__agency_type"] or "",
                "agency_country": row["agency__country"] or "",
                "visit_count": row["visit_count"],
                "employee_count": row["employee_count"],
                "total_days": row["total_days"],
                "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
                "avg_duration_days": round(
                    float(row["total_days"]) / row["visit_count"], 1
                )
                if row["visit_count"]
                else 0,
            }
            for row in agency_rows
        ]

        # Fiscal-year-wise comparisons
        fiscal_year_comparison = list(
            filtered_visits.values("fiscal_year")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
                unique_countries=Count("country", distinct=True),
            )
            .order_by("fiscal_year")
        )
        previous_fy_visits = None
        for row in fiscal_year_comparison:
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = (
                round(float(row["total_days"]) / row["visit_count"], 1)
                if row["visit_count"]
                else 0
            )
            if previous_fy_visits:
                row["growth_pct"] = round(
                    (row["visit_count"] - previous_fy_visits)
                    / previous_fy_visits
                    * 100,
                    1,
                )
            else:
                row["growth_pct"] = None
            previous_fy_visits = row["visit_count"]

        # Monthly trends
        monthly_rows = list(
            filtered_visits.annotate(month=TruncMonth("visit_from"))
            .values("month")
            .annotate(visit_count=Count("id"))
            .order_by("month")
        )
        monthly_trends = [
            {
                "month": row["month"].strftime("%Y-%m") if row["month"] else "",
                "label": row["month"].strftime("%b '%y") if row["month"] else "",
                "visit_count": row["visit_count"],
            }
            for row in monthly_rows
        ]

        # TA/DA Category distribution (Categories 1, 2, 3 + Unclassified if any)
        ta_da_distribution = get_ta_da_distribution(filtered_visits)

        def _provider_label(code):
            if code == "NEA":
                return "NEA"
            if code == "OTHER_AGENCY":
                return "Agency"
            if code == "NONE":
                return "None (Self-sponsored)"
            return "Not specified"

        ta_provider_rows = list(
            filtered_visits.values("ta_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        da_provider_rows = list(
            filtered_visits.values("da_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        ta_provider_distribution = [
            {
                "provider": row["ta_provider"] or "UNSPECIFIED",
                "label": _provider_label(row["ta_provider"]),
                "count": row["count"],
                "share_pct": round(row["count"] / total_visits * 100, 1)
                if total_visits
                else 0,
            }
            for row in ta_provider_rows
        ]
        da_provider_distribution = [
            {
                "provider": row["da_provider"] or "UNSPECIFIED",
                "label": _provider_label(row["da_provider"]),
                "count": row["count"],
                "share_pct": round(row["count"] / total_visits * 100, 1)
                if total_visits
                else 0,
            }
            for row in da_provider_rows
        ]

        # TA/DA confirmed categories and duration threshold conditions
        duration_thresholds = get_duration_thresholds()
        duration_distribution = []
        for threshold in duration_thresholds:
            duration_distribution.append(
                {
                    "key": threshold["key"],
                    "label": threshold["label"],
                    "days": threshold["days"],
                    "count": filtered_visits.filter(
                        duration_days__isnull=False,
                        duration_days__lt=threshold["days"],
                    ).count(),
                }
            )

        # Employee visit frequency (top 15)
        freq_rows = list(
            filtered_visits.values(
                "employee_id",
                "employee__employee_id",
                "employee__full_name",
                "employee__designation",
                "employee__working_office",
            )
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
                unique_countries=Count("country", distinct=True),
            )
            .order_by("-visit_count", "-total_days", "employee__full_name")[:15]
        )
        employee_visit_frequency = [
            {
                "id": row["employee_id"],
                "employee_id": row["employee__employee_id"],
                "full_name": row["employee__full_name"],
                "designation": row["employee__designation"],
                "working_office": row["employee__working_office"],
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
                "unique_countries": row["unique_countries"],
                "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
                "avg_duration_days": round(
                    float(row["total_days"]) / row["visit_count"], 1
                )
                if row["visit_count"]
                else 0,
            }
            for row in freq_rows
        ]

        # Previous-fiscal-year comparison when a single FY is selected.
        comparison = None
        fy_param = (request.query_params.get("fiscal_year") or "").strip()
        if fy_param and fy_param.upper() != "ALL":
            try:
                fy_norm = normalize_fiscal_year(fy_param)
                start_year = parse_fiscal_year(fy_norm)
                prev_fy = format_fiscal_year(start_year - 1)
                prev_params = request.query_params.copy()
                prev_params["fiscal_year"] = prev_fy
                prev_visits = apply_foreign_visit_filters(visits, prev_params)
                prev_agg = prev_visits.aggregate(
                    total_visits=Count("id"),
                    employees_travelled=Count("employee_id", distinct=True),
                    total_days=Coalesce(Sum("duration_days"), 0),
                    unique_countries=Count("country", distinct=True),
                )
                comparison = {
                    "current_fiscal_year": fy_norm,
                    "previous_fiscal_year": prev_fy,
                    "has_previous_data": prev_agg["total_visits"] > 0,
                    "previous": {
                        "total_visits": prev_agg["total_visits"],
                        "employees_travelled": prev_agg["employees_travelled"],
                        "total_days": prev_agg["total_days"],
                        "unique_countries": prev_agg["unique_countries"],
                    },
                    "deltas": {
                        "total_visits_pct": _pct_change(
                            total_visits, prev_agg["total_visits"]
                        ),
                        "employees_travelled_pct": _pct_change(
                            employees_travelled,
                            prev_agg["employees_travelled"],
                        ),
                        "total_days_pct": _pct_change(
                            total_days, prev_agg["total_days"]
                        ),
                        "unique_countries_pct": _pct_change(
                            agg["unique_countries"],
                            prev_agg["unique_countries"],
                        ),
                    },
                }
            except (TypeError, ValueError):
                comparison = None

        # Data quality / completeness checks for BI trust and follow-up.
        quality_defs = [
            (
                "fiscal_year",
                "Fiscal Year recorded",
                filtered_visits.filter(fiscal_year="").count(),
            ),
            (
                "duration_days",
                "Duration recorded",
                filtered_visits.filter(duration_days__isnull=True).count(),
            ),
            (
                "ta_da",
                "TA / DA providers recorded",
                filtered_visits.filter(
                    Q(ta_provider="") | Q(da_provider="")
                ).count(),
            ),
            (
                "agency",
                "Agency / sponsor recorded",
                filtered_visits.filter(
                    Q(agency__isnull=True) & Q(sponsor_agency_name="")
                ).count(),
            ),
            (
                "purpose",
                "Purpose recorded",
                filtered_visits.filter(purpose="").count(),
            ),
            (
                "sending_arrangement",
                "Sending arrangement recorded",
                filtered_visits.filter(sending_arrangement="").count(),
            ),
            (
                "actual_dates",
                "Actual travel dates recorded",
                filtered_visits.filter(
                    Q(actual_departure_date__isnull=True)
                    | Q(actual_arrival_date__isnull=True)
                ).count(),
            ),
            (
                "approval_reference",
                "Approval reference recorded",
                filtered_visits.filter(approval_reference="").count(),
            ),
            (
                "allowance",
                "Per-day allowance & duration recorded",
                filtered_visits.filter(
                    Q(per_day_allowance__isnull=True)
                    | Q(duration_days__isnull=True)
                ).count(),
            ),
        ]
        data_quality_checks = []
        for key, label, missing in quality_defs:
            present = max(total_visits - missing, 0)
            data_quality_checks.append(
                {
                    "key": key,
                    "label": label,
                    "present": present,
                    "missing": missing,
                    "completeness_pct": round(
                        present / total_visits * 100, 1
                    )
                    if total_visits
                    else 100.0,
                }
            )
        overall_completeness_pct = (
            round(
                sum(
                    item["completeness_pct"]
                    for item in data_quality_checks
                )
                / len(data_quality_checks),
                1,
            )
            if data_quality_checks
            else 100.0
        )

        repeat_traveller_pct = (
            round(repeat_travellers / len(per_employee_counts) * 100, 1)
            if per_employee_counts
            else 0
        )

        expense = build_expense_analytics(filtered_visits, total_visits)

        return Response(
            {
                "summary": {
                    "total_employees": employees.count(),
                    "total_directorates": directorates.count(),
                    "total_foreign_visits": agg["total_visits"],
                    "total_employees_travelled": agg["employees_travelled"],
                    "total_days_abroad": agg["total_days"],
                    "unique_countries_visited": agg["unique_countries"],
                    "total_agencies_engaged": agg["agencies_engaged"],
                    "upcoming_visits": agg["upcoming_visits"],
                    "ongoing_visits": agg["ongoing_visits"],
                    "completed_visits": agg["completed_visits"],
                    # Extended BI metrics
                    "avg_duration_days": avg_duration_days,
                    "median_duration_days": median_duration_days,
                    "max_duration_days": max_duration_days,
                    "repeat_travellers": repeat_travellers,
                    "one_time_travellers": one_time_travellers,
                    "repeat_traveller_pct": repeat_traveller_pct,
                    "avg_visits_per_traveller": round(
                        total_visits / employees_travelled, 1
                    )
                    if employees_travelled
                    else 0,
                    "avg_days_per_traveller": round(
                        float(total_days) / employees_travelled, 1
                    )
                    if employees_travelled
                    else 0,
                    "countries_per_traveller": round(
                        agg["unique_countries"] / employees_travelled, 1
                    )
                    if employees_travelled
                    else 0,
                },
                "comparison": comparison,
                "country_distribution": country_distribution,
                "working_office_distribution": working_office_stats,
                "sending_office_distribution": sending_office_distribution,
                "directorate_distribution": directorate_distribution,
                "agency_distribution": agency_distribution,
                "fiscal_year_comparison": fiscal_year_comparison,
                "fiscal_month_trends": fiscal_month_trends,
                "quarterly_distribution": quarterly_distribution,
                "duration_buckets": duration_buckets,
                "expense": expense,
                "data_quality": {
                    "overall_completeness_pct": overall_completeness_pct,
                    "checks": data_quality_checks,
                },
                "monthly_trends": monthly_trends,
                "ta_da_distribution": ta_da_distribution,
                "ta_provider_distribution": ta_provider_distribution,
                "da_provider_distribution": da_provider_distribution,
                "visit_type_distribution": get_visit_type_distribution(
                    filtered_visits
                ),
                "sending_arrangement_distribution": get_sending_arrangement_distribution(
                    filtered_visits
                ),
                "sending_office_or_agency_distribution": get_sending_office_or_agency_distribution(
                    filtered_visits
                ),
                "visit_category_distribution": get_visit_category_distribution(
                    filtered_visits
                ),
                "policy_reference_distribution": get_policy_reference_distribution(
                    filtered_visits
                ),
                "approving_authority_distribution": get_approving_authority_distribution(
                    filtered_visits
                ),
                "approval_reference_distribution": get_approval_reference_distribution(
                    filtered_visits
                ),
                "duration_distribution": duration_distribution,
                "employee_visit_frequency": employee_visit_frequency,
            }
        )


class DashboardMetadataAPIView(APIView):
    """Return real DB filter values and backend-configured categories."""

    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):
        employees, directorates, visits = get_dashboard_querysets(request.user)
        metadata_visits = visits.order_by()

        working_offices = set(
            o
            for o in employees.order_by()
            .values_list("working_office", flat=True)
            .distinct()
            if o
        )
        working_offices.update(
            o
            for o in metadata_visits.values_list(
                "working_office_snapshot", flat=True
            ).distinct()
            if o
        )

        raw_countries = [
            c
            for c in metadata_visits.values_list("country", flat=True).distinct()
            if c
        ]
        canonical_countries = sorted(
            {canonicalize_country(country) for country in raw_countries if country}
        )

        working_offices = sorted(working_offices)
        visited_countries = sorted(
            {canonicalize_country(country) for country in raw_countries if country}
        )
        sending_office_or_agency_options = sorted(
            {
                value
                for value in metadata_visits.values_list(
                    "sending_office_or_agency", flat=True
                ).distinct()
                if value
            }
        )
        policy_options = get_policy_options(
            get_policy_db_values(metadata_visits)
        )

        return Response(
            {
                "directorates": list(
                    directorates.values("id", "name", "code").order_by("name")
                ),
                "agencies": list(
                    Agency.objects.values("id", "name", "agency_type", "country").order_by("name")
                ),
                "countries": canonical_countries,
                "visited_countries": visited_countries,
                "fiscal_years": sorted(
                    {
                        fy
                        for fy in metadata_visits.values_list(
                            "fiscal_year", flat=True
                        ).distinct()
                        if fy
                    },
                    reverse=True,
                ),
                "working_offices": working_offices,
                "sending_offices": sorted(
                    {
                        o
                        for o in metadata_visits.values_list(
                            "sending_office", flat=True
                        ).distinct()
                        if o
                    }
                ),
                "ta_da_categories": [
                    {
                        "key": "CAT_1",
                        "label": TA_DA_CATEGORY_LABELS["CAT_1"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_1"],
                        "ta_provider": "NEA",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_2",
                        "label": TA_DA_CATEGORY_LABELS["CAT_2"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_2"],
                        "ta_provider": "OTHER_AGENCY",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_3",
                        "label": TA_DA_CATEGORY_LABELS["CAT_3"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_3"],
                        "ta_provider": "OTHER_AGENCY",
                        "da_provider": "OTHER_AGENCY",
                    },
                    {
                        "key": "CAT_4",
                        "label": TA_DA_CATEGORY_LABELS["CAT_4"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_4"],
                        "ta_provider": "NONE",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_5",
                        "label": TA_DA_CATEGORY_LABELS["CAT_5"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_5"],
                        "ta_provider": "NEA",
                        "da_provider": "NONE",
                    },
                    {
                        "key": "CAT_6",
                        "label": TA_DA_CATEGORY_LABELS["CAT_6"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_6"],
                        "ta_provider": "NONE",
                        "da_provider": "NONE",
                    },
                ],
                "visit_types": [
                    {
                        "key": visit_type_key,
                        "value": visit_type_key,
                        "category": category_key,
                        "label": VISIT_TYPE_LABELS[visit_type_key],
                        "ta_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key][
                            "ta_provider"
                        ],
                        "da_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key][
                            "da_provider"
                        ],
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
                "providers": [
                    {"value": "NEA", "label": "NEA"},
                    {"value": "OTHER_AGENCY", "label": "Agency"},
                    {"value": "NONE", "label": "None (Self-sponsored)"},
                ],
                "duration_thresholds": get_duration_thresholds(),
                "today_ad": timezone.localdate().isoformat(),
                "today_bs": ad_to_bs_str(timezone.localdate()),
                "current_fiscal_year": derive_fiscal_year(timezone.localdate()),
                "current_fiscal_year_info": get_fiscal_year_bounds(
                    derive_fiscal_year(timezone.localdate())
                ),
                "agency_types": [
                    {"value": val, "label": label}
                    for val, label in Agency.AgencyType.choices
                ],
            }
        )


class DirectorateStatisticsAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):

        employees, directorates, visits = get_dashboard_querysets(
            request.user
        )

        statistics = directorates.annotate(
            total_employees=Count("employees", distinct=True),
            total_visits=Count("foreign_visits", distinct=True)
        ).values(
            "id",
            "name",
            "code",
            "total_employees",
            "total_visits"
        )

        return Response(list(statistics))


class RecentActivityAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):

        profile = get_user_profile(request.user)

        # Admin and superusers can see all activities.
        if request.user.is_superuser or (
            profile
            and profile.role == "ADMIN"
            and profile.directorate_id is None
        ):
            activities = ActivityLog.objects.all()

        # Directorate users see activities by users in their directorate.
        elif (
            profile
            and profile.role == "DIRECTORATE"
            and profile.directorate_id is not None
            and profile.directorate.is_active
        ):
            activities = ActivityLog.objects.filter(
                user__profile__directorate_id=profile.directorate_id
            )

        else:
            activities = ActivityLog.objects.none()

        try:
            limit = int(request.query_params.get("limit", 10))
        except (TypeError, ValueError):
            limit = 10

        if limit < 1:
            limit = 10
        if limit > 1000:
            limit = 1000

        activities = activities.select_related(
            "user",
            "user__profile",
        ).order_by("-timestamp")[:limit]

        serializer = ActivityLogSerializer(
            activities,
            many=True
        )

        return Response(serializer.data)
