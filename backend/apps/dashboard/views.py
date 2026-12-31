from django.db.models import Case, CharField, Count, Q, Sum, When
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.analytics import (
    compute_agency_distribution,
    compute_bs_seasonality,
    compute_duration_stats_and_buckets,
    compute_duration_thresholds,
    compute_fiscal_year_comparison,
    compute_monthly_trends,
    compute_provider_distributions,
    pct_change as _pct_change,
)
from apps.employees.models import Directorate, Employee
from apps.employees.permissions import (
    IsAdminOrDirectorate,
    get_org_unit_scope_filters,
    get_user_profile,
    is_central_admin,
)
from apps.foreign_visits.models import ForeignVisit
from apps.foreign_visits.nepali_date import (
    ad_to_bs_str,
    format_fiscal_year,
    get_fiscal_year_bounds,
    normalize_fiscal_year,
    parse_fiscal_year,
)
from django.db.models.functions import Coalesce
from apps.foreign_visits.utils import (
    SENDING_ARRANGEMENT_CHOICES,
    TA_DA_CATEGORY_LABELS,
    VISIT_TYPE_BY_CATEGORY,
    VISIT_TYPE_LABELS,
    VISIT_TYPE_TA_DA_PAIRS,
    canonicalize_country,
    count_sponsor_agencies,
    derive_fiscal_year,
    get_approval_reference_distribution,
    get_approving_authority_distribution,
    get_duration_thresholds,
    get_policy_db_values,
    get_policy_options,
    get_policy_reference_distribution,
    get_sending_arrangement_distribution,
    get_sending_office_or_agency_distribution,
    get_sponsor_agency_options,
    get_ta_da_distribution,
    get_visit_category_distribution,
    get_visit_type_distribution,
    resolve_sponsor_agency_name,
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
    if is_central_admin(user):
        return (
            Employee.objects.all(),
            Directorate.objects.all(),
            ForeignVisit.objects.select_related(
                "employee",
                "directorate",
            ),
        )

    # Scoped organizational users can access their own org unit's data
    # plus visits where their org unit is the sending office ("Another Office").
    if (
        profile
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        directorate_id = profile.directorate_id
        emp_filter, _ = get_org_unit_scope_filters(profile, prefix="")
        _, emp_sending_filter = get_org_unit_scope_filters(
            profile, prefix="foreign_visits__"
        )
        visit_assigned_filter, visit_sending_filter = get_org_unit_scope_filters(
            profile, prefix=""
        )

        emp_qs = Employee.objects.filter(emp_filter | emp_sending_filter).distinct()
        visit_qs = (
            ForeignVisit.objects.select_related(
                "employee",
                "directorate",
                "assigned_department",
                "assigned_branch",
                "assigned_sub_branch",
                "sending_directorate",
            )
            .filter(visit_assigned_filter | visit_sending_filter)
            .distinct()
        )

        return (
            emp_qs,
            Directorate.objects.filter(id=directorate_id),
            visit_qs,
        )

    # Invalid profiles receive no organizational data.
    return (
        Employee.objects.none(),
        Directorate.objects.none(),
        ForeignVisit.objects.none(),
    )


# Shared pct_change imported as _pct_change from apps.dashboard.analytics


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
            upcoming_visits=Count("id", filter=Q(visit_from__gt=today)),
            ongoing_visits=Count(
                "id",
                filter=Q(visit_from__lte=today, visit_to__gte=today),
            ),
            completed_visits=Count("id", filter=Q(visit_to__lt=today)),
        )
        agencies_engaged = count_sponsor_agencies(visits)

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
            "total_agencies_engaged": agencies_engaged,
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
            upcoming_visits=Count("id", filter=Q(visit_from__gt=today)),
            ongoing_visits=Count(
                "id",
                filter=Q(visit_from__lte=today, visit_to__gte=today),
            ),
            completed_visits=Count("id", filter=Q(visit_to__lt=today)),
        )
        agencies_engaged = count_sponsor_agencies(filtered_visits)

        total_visits = agg["total_visits"]
        employees_travelled = agg["employees_travelled"]
        total_days = agg["total_days"]
        current_fiscal_year = derive_fiscal_year(today)

        def _avg_duration(days_sum, recorded_count):
            if not recorded_count:
                return None
            return round(float(days_sum) / recorded_count, 1)

        # Duration statistics (average, median, max) over recorded durations.
        (
            avg_duration_days,
            median_duration_days,
            max_duration_days,
            duration_buckets,
        ) = compute_duration_stats_and_buckets(filtered_visits, total_visits)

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
        fiscal_month_trends, quarterly_distribution = compute_bs_seasonality(
            filtered_visits, total_visits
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
                "employee__identity__employee_id",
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
                    "employee_id": emp_row["employee__identity__employee_id"],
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

        # Agency-wise visit statistics derived from manual sponsor fields.
        agency_distribution = compute_agency_distribution(
            filtered_visits, total_visits, include_employee_metrics=True
        )

        # Fiscal-year-wise comparisons
        fiscal_year_comparison = compute_fiscal_year_comparison(
            filtered_visits,
            total_visits,
            current_fiscal_year=current_fiscal_year,
            include_org_fields=True,
        )

        # Monthly trends
        monthly_trends = compute_monthly_trends(filtered_visits)

        # TA/DA Category distribution (Categories 1, 2, 3 + Unclassified if any)
        ta_da_distribution = get_ta_da_distribution(filtered_visits)

        ta_provider_distribution, da_provider_distribution = (
            compute_provider_distributions(
                filtered_visits, total_visits, include_share=True
            )
        )

        # TA/DA confirmed categories and duration threshold conditions
        duration_distribution = compute_duration_thresholds(filtered_visits)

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
                "employee__identity__employee_id",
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
                    "employee_id": row["employee__identity__employee_id"],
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

        department_distribution = [
            {
                "id": r["assigned_department_id"],
                "name": r["assigned_department__name"] or "Unassigned / Legacy",
                "visit_count": r["visit_count"],
                "employee_count": r["employee_count"],
                "total_days": r["total_days"],
            }
            for r in filtered_visits.order_by()
            .values("assigned_department_id", "assigned_department__name")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "assigned_department__name")
        ]

        branch_distribution = [
            {
                "id": r["assigned_branch_id"],
                "name": r["assigned_branch__name"] or "Unassigned / Legacy",
                "visit_count": r["visit_count"],
                "employee_count": r["employee_count"],
                "total_days": r["total_days"],
            }
            for r in filtered_visits.order_by()
            .values("assigned_branch_id", "assigned_branch__name")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "assigned_branch__name")
        ]

        sub_branch_distribution = [
            {
                "id": r["assigned_sub_branch_id"],
                "name": r["assigned_sub_branch__name"] or "Unassigned / Legacy",
                "visit_count": r["visit_count"],
                "employee_count": r["employee_count"],
                "total_days": r["total_days"],
            }
            for r in filtered_visits.order_by()
            .values("assigned_sub_branch_id", "assigned_sub_branch__name")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("employee_id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "assigned_sub_branch__name")
        ]

        return Response(
            {
                "summary": {
                    "total_employees": employees.count(),
                    "total_directorates": directorates.count(),
                    "total_foreign_visits": agg["total_visits"],
                    "total_employees_travelled": agg["employees_travelled"],
                    "total_days_abroad": agg["total_days"],
                    "unique_countries_visited": agg["unique_countries"],
                    "total_agencies_engaged": agencies_engaged,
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
                "department_distribution": department_distribution,
                "branch_distribution": branch_distribution,
                "sub_branch_distribution": sub_branch_distribution,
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
        from apps.foreign_visits.utils import build_visit_metadata

        employees, directorates, visits = get_dashboard_querysets(request.user)
        payload = build_visit_metadata(visits)
        payload.pop("_raw_countries", None)
        working_offices = set(payload.pop("_working_office_snapshots", set()))
        working_offices.update(
            o
            for o in employees.order_by()
            .values_list("working_office", flat=True)
            .distinct()
            if o
        )
        payload["directorates"] = list(
            directorates.values("id", "name", "code").order_by("name")
        )
        payload["countries"] = payload["visited_countries"]
        payload["working_offices"] = sorted(working_offices)
        return Response(payload)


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

        # Scoped organizational users see activities by users in their directorate.
        elif (
            profile
            and profile.role != "ADMIN"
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
