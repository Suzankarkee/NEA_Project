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
        current_fiscal_year = derive_fiscal_year(today)

        def _avg_duration(days_sum, recorded_count):
            if not recorded_count:
                return None
            return round(float(days_sum) / recorded_count, 1)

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
                recorded_duration_count=Count(
                    "id", filter=Q(duration_days__isnull=False)
                ),
            )
            .order_by("-visit_count", "country")
        )
        # Employees who visited each country (for the "Who Visited" column).
        country_employee_rows = (
            filtered_visits.order_by()
            .values(
                "country",
                "employee_id",
                "employee__employee_id",
                "employee__full_name",
            )
            .annotate(visit_count=Count("id"))
            .order_by("country", "-visit_count", "employee__full_name")
        )
        country_employees_map = {}
        for emp_row in country_employee_rows:
            country_employees_map.setdefault(emp_row["country"], []).append(
                {
                    "id": emp_row["employee_id"],
                    "employee_id": emp_row["employee__employee_id"],
                    "full_name": emp_row["employee__full_name"],
                    "visit_count": emp_row["visit_count"],
                }
            )
        for row in country_distribution:
            row["employees"] = country_employees_map.get(row["country"], [])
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
            row["avg_duration_days"] = _avg_duration(
                row["total_days"], row["recorded_duration_count"]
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
                recorded_duration_count=Count(
                    "id", filter=Q(duration_days__isnull=False)
                ),
            )
            .order_by("-visit_count", "sending_office")
        )
        for row in sending_office_distribution:
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = _avg_duration(
                row["total_days"], row["recorded_duration_count"]
            )

        # Directorate-wise distribution (the sending office is a snapshot of
        # the visit's owning directorate).
        dir_top_countries = {}
        for drow in (
            filtered_visits.order_by()
            .values("directorate_id", "country")
            .annotate(cnt=Count("id"))
            .order_by("directorate_id", "-cnt", "country")
        ):
            did = drow["directorate_id"]
            if did not in dir_top_countries and drow["country"]:
                dir_top_countries[did] = (drow["country"], drow["cnt"])

        directorate_distribution = list(
            filtered_visits.values(
                "directorate_id",
                "directorate__name",
            )
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
                recorded_duration_count=Count(
                    "id", filter=Q(duration_days__isnull=False)
                ),
            )
            .order_by("-visit_count", "directorate__name")
        )
        for row in directorate_distribution:
            top_c = dir_top_countries.get(row["directorate_id"])
            row["most_visited_country"] = top_c[0] if top_c else None
            row["most_visited_country_count"] = top_c[1] if top_c else 0
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = _avg_duration(
                row["total_days"], row["recorded_duration_count"]
            )
            row["visits_per_employee"] = (
                round(row["visit_count"] / row["employee_count"], 1)
                if row["employee_count"]
                else 0
            )

        # Agency-wise visit statistics aligned with ForeignVisitSerializer.get_agency_name
        # (FK Agency -> manual sponsor_agency_name -> sending_office_or_agency for ANOTHER_AGENCY).
        agency_buckets = {}
        for vrow in (
            filtered_visits.order_by()
            .values(
                "agency_id",
                "agency__name",
                "agency__agency_type",
                "agency__country",
                "sponsor_agency_name",
                "sending_arrangement",
                "sending_office_or_agency",
                "employee_id",
                "duration_days",
            )
        ):
            if vrow["agency_id"]:
                resolved_name = (vrow["agency__name"] or "").strip() or "Not specified"
                key = ("fk", vrow["agency_id"])
                agency_type = vrow["agency__agency_type"] or ""
                agency_country = vrow["agency__country"] or ""
            elif (vrow["sponsor_agency_name"] or "").strip():
                resolved_name = vrow["sponsor_agency_name"].strip()
                key = ("manual", resolved_name.lower())
                agency_type = "MANUAL"
                agency_country = ""
            elif (
                (vrow["sending_arrangement"] or "").upper() == "ANOTHER_AGENCY"
                and (vrow["sending_office_or_agency"] or "").strip()
            ):
                resolved_name = vrow["sending_office_or_agency"].strip()
                key = ("manual", resolved_name.lower())
                agency_type = "OTHER_AGENCY"
                agency_country = ""
            else:
                resolved_name = "Not specified"
                key = ("none", "")
                agency_type = ""
                agency_country = ""

            bucket = agency_buckets.get(key)
            if bucket is None:
                bucket = {
                    "agency_id": vrow["agency_id"],
                    "agency_name": resolved_name,
                    "agency_type": agency_type,
                    "agency_country": agency_country,
                    "visit_count": 0,
                    "employees": set(),
                    "total_days": 0,
                    "recorded_duration_count": 0,
                }
                agency_buckets[key] = bucket

            bucket["visit_count"] += 1
            if vrow["employee_id"] is not None:
                bucket["employees"].add(vrow["employee_id"])
            if vrow["duration_days"] is not None:
                bucket["total_days"] += int(vrow["duration_days"])
                bucket["recorded_duration_count"] += 1

        agency_distribution = [
            {
                "agency_id": b["agency_id"],
                "agency_name": b["agency_name"],
                "agency_type": b["agency_type"],
                "agency_country": b["agency_country"],
                "visit_count": b["visit_count"],
                "employee_count": len(b["employees"]),
                "total_days": b["total_days"],
                "recorded_duration_count": b["recorded_duration_count"],
                "share_pct": round(b["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
                "avg_duration_days": _avg_duration(
                    b["total_days"], b["recorded_duration_count"]
                ),
            }
            for b in sorted(
                agency_buckets.values(),
                key=lambda item: (-item["visit_count"], item["agency_name"].lower()),
            )
        ]

        # Fiscal-year-wise comparisons
        fiscal_year_comparison = list(
            filtered_visits.values("fiscal_year")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
                recorded_duration_count=Count(
                    "id", filter=Q(duration_days__isnull=False)
                ),
                unique_countries=Count("country", distinct=True),
            )
            .order_by("fiscal_year")
        )
        previous_fy_visits = None
        previous_fy_is_partial = False
        for row in fiscal_year_comparison:
            is_partial = bool(
                row["fiscal_year"] and row["fiscal_year"] >= current_fiscal_year
            )
            row["is_partial"] = is_partial
            row["prev_is_partial"] = previous_fy_is_partial
            row["share_pct"] = (
                round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0
            )
            row["avg_duration_days"] = _avg_duration(
                row["total_days"], row["recorded_duration_count"]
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
            previous_fy_is_partial = is_partial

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

        # Full employee-wise summary (not truncated) and top-15 frequency chart.
        emp_country_map = {}
        for ecrow in (
            filtered_visits.order_by()
            .values("employee_id", "country")
            .annotate(cnt=Count("id"))
            .order_by("employee_id", "-cnt", "country")
        ):
            if not ecrow["country"]:
                continue
            emp_country_map.setdefault(ecrow["employee_id"], []).append(
                (ecrow["country"], ecrow["cnt"])
            )

        all_emp_rows = list(
            filtered_visits.values(
                "employee_id",
                "employee__employee_id",
                "employee__full_name",
                "employee__designation",
                "employee__working_office",
                "employee__directorate_id",
                "employee__directorate__name",
            )
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
                recorded_duration_count=Count(
                    "id", filter=Q(duration_days__isnull=False)
                ),
                unique_countries=Count("country", distinct=True),
            )
            .order_by("-visit_count", "-total_days", "employee__full_name")
        )
        employee_summary = []
        for row in all_emp_rows:
            c_pairs = emp_country_map.get(row["employee_id"], [])
            countries_sorted = sorted(c for c, _cnt in c_pairs)
            employee_summary.append(
                {
                    "id": row["employee_id"],
                    "employee_id": row["employee__employee_id"],
                    "full_name": row["employee__full_name"],
                    "designation": row["employee__designation"],
                    "directorate_id": row["employee__directorate_id"],
                    "directorate_name": row["employee__directorate__name"] or "",
                    "working_office": row["employee__working_office"],
                    "visit_count": row["visit_count"],
                    "total_days": row["total_days"],
                    "recorded_duration_count": row["recorded_duration_count"],
                    "unique_countries": row["unique_countries"],
                    "countries_visited": countries_sorted,
                    "most_visited_country": c_pairs[0][0] if c_pairs else None,
                    "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                    if total_visits
                    else 0,
                    "avg_duration_days": _avg_duration(
                        row["total_days"], row["recorded_duration_count"]
                    ),
                }
            )
        employee_visit_frequency = employee_summary[:15]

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
                    "is_current_partial": fy_norm >= current_fiscal_year,
                    "is_previous_partial": prev_fy >= current_fiscal_year,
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

        repeat_traveller_pct = (
            round(repeat_travellers / len(per_employee_counts) * 100, 1)
            if per_employee_counts
            else 0
        )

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
                "employee_summary": employee_summary,
                "current_fiscal_year": current_fiscal_year,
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
