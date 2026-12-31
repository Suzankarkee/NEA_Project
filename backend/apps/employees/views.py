from django.db.models import Count, Q, Sum
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Coalesce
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
    pct_change,
)
from apps.dashboard.utils import log_activity
from apps.foreign_visits.serializers import ForeignVisitSerializer
from apps.foreign_visits.utils import (
    get_approval_reference_distribution,
    get_approving_authority_distribution,
    get_policy_reference_distribution,
    get_sending_arrangement_distribution,
    get_sending_office_or_agency_distribution,
    get_ta_da_distribution,
    get_visit_category_distribution,
    get_visit_type_distribution,
    paginate_queryset,
    resolve_sponsor_agency_name,
)
from apps.foreign_visits.nepali_date import (
    format_fiscal_year,
    normalize_fiscal_year,
    parse_fiscal_year,
)

from .models import Employee
from .permissions import (
    IsAdminOrDirectorate,
    get_org_unit_scope_filters,
    get_user_profile,
    is_central_admin,
)
from .serializers import EmployeeSerializer

ALLOWED_EMPLOYEE_ORDERINGS = {
    "id": "id",
    "-id": "-id",
    "employee_id": "identity_id",
    "-employee_id": "-identity_id",
    "full_name": "full_name",
    "-full_name": "-full_name",
    "designation": "designation",
    "-designation": "-designation",
    "working_office": "working_office",
    "-working_office": "-working_office",
    "directorate": "directorate__name",
    "-directorate": "-directorate__name",
    "visit_count": "total_visits",
    "-visit_count": "-total_visits",
    "total_visits": "total_visits",
    "-total_visits": "-total_visits",
}


def get_employee_queryset(user):
    profile = get_user_profile(user)
    base = Employee.objects.select_related(
        "directorate",
        "assigned_department",
        "assigned_branch",
        "assigned_sub_branch",
        "identity",
    )

    # Superusers and Admins can access all employees.
    if is_central_admin(user):
        return base.annotate(total_visits=Count("foreign_visits", distinct=True))

    # Scoped organizational users can access employees within their assigned org unit
    # OR employees who were sent on a foreign visit by their org unit ("Another Office").
    if (
        profile
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        scoped_filter, _ = get_org_unit_scope_filters(profile, prefix="")
        visit_assigned_filter, visit_sending_filter = get_org_unit_scope_filters(
            profile, prefix="foreign_visits__"
        )
        scoped_visit_filter = visit_assigned_filter | visit_sending_filter

        return (
            base.filter(scoped_filter | visit_sending_filter)
            .distinct()
            .annotate(
                total_visits=Count(
                    "foreign_visits",
                    filter=scoped_visit_filter,
                    distinct=True,
                )
            )
        )

    return Employee.objects.none()


def apply_employee_filters(qs, params):
    search = (params.get("search") or params.get("q") or "").strip()
    if search:
        qs = qs.filter(
            Q(identity__employee_id__icontains=search)
            | Q(full_name__icontains=search)
            | Q(identity__pan_number__icontains=search)
            | Q(designation__icontains=search)
            | Q(department__icontains=search)
            | Q(working_office__icontains=search)
            | Q(directorate__name__icontains=search)
            | Q(directorate__code__icontains=search)
        )

    employee_id = (params.get("employee_id") or "").strip()
    if employee_id:
        qs = qs.filter(identity__employee_id__icontains=employee_id)

    full_name = (params.get("full_name") or "").strip()
    if full_name:
        qs = qs.filter(full_name__icontains=full_name)

    designation = (params.get("designation") or "").strip()
    if designation and designation.upper() != "ALL":
        qs = qs.filter(designation__iexact=designation)

    department = (params.get("department") or "").strip()
    if department and department.upper() != "ALL":
        qs = qs.filter(department__icontains=department)

    working_office = (params.get("working_office") or "").strip()
    if working_office and working_office.upper() != "ALL":
        qs = qs.filter(working_office__icontains=working_office)

    directorate = (params.get("directorate") or "").strip()
    if directorate and directorate.upper() != "ALL" and directorate.isdigit():
        qs = qs.filter(directorate_id=int(directorate))

    assigned_department = (params.get("assigned_department") or "").strip()
    if assigned_department and assigned_department.upper() != "ALL" and assigned_department.isdigit():
        qs = qs.filter(assigned_department_id=int(assigned_department))

    assigned_branch = (params.get("assigned_branch") or "").strip()
    if assigned_branch and assigned_branch.upper() != "ALL" and assigned_branch.isdigit():
        qs = qs.filter(assigned_branch_id=int(assigned_branch))

    assigned_sub_branch = (params.get("assigned_sub_branch") or "").strip()
    if assigned_sub_branch and assigned_sub_branch.upper() != "ALL" and assigned_sub_branch.isdigit():
        qs = qs.filter(assigned_sub_branch_id=int(assigned_sub_branch))

    country = (params.get("country") or "").strip()
    if country and country.upper() != "ALL":
        qs = qs.filter(foreign_visits__country__iexact=country).distinct()

    fiscal_year = (params.get("fiscal_year") or "").strip()
    if fiscal_year and fiscal_year.upper() != "ALL":
        from apps.foreign_visits.nepali_date import get_fiscal_year_bounds

        try:
            bounds = get_fiscal_year_bounds(fiscal_year)
            qs = qs.filter(
                foreign_visits__visit_from__gte=bounds["start_ad"],
                foreign_visits__visit_from__lte=bounds["end_ad"],
            ).distinct()
        except ValueError:
            pass

    is_active = params.get("is_active")
    if is_active is not None and is_active.strip() != "":
        lowered = is_active.strip().lower()
        if lowered in ("true", "1", "yes"):
            qs = qs.filter(is_active=True)
        elif lowered in ("false", "0", "no"):
            qs = qs.filter(is_active=False)

    ordering = (params.get("ordering") or params.get("sort") or "").strip()
    order_field = ALLOWED_EMPLOYEE_ORDERINGS.get(ordering)
    if order_field:
        return qs.order_by(order_field, "identity_id")
    return qs.order_by("identity_id")


class EmployeeListAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):
        employees = apply_employee_filters(
            get_employee_queryset(request.user),
            request.query_params,
        )
        items, envelope = paginate_queryset(request, employees)
        serializer = EmployeeSerializer(items, many=True)

        if envelope is not None:
            envelope["results"] = serializer.data
            return Response(envelope)

        response = Response(serializer.data)
        response["X-Total-Count"] = str(len(serializer.data))
        return response

    def post(self, request):
        profile = get_user_profile(request.user)
        data = request.data.copy()

        # Directorate users can create employees only
        # inside their own directorate.
        if not request.user.is_superuser:
            if profile and profile.role != "ADMIN" and profile.directorate_id is not None:
                if not profile.directorate.is_active:
                    return Response(
                        {"error": "Directorate is inactive"},
                        status=403,
                    )

                data["directorate"] = profile.directorate_id
                if profile.role in ("DEPARTMENT", "BRANCH", "SUB_BRANCH") and profile.department_id:
                    data["assigned_department"] = profile.department_id
                if profile.role in ("BRANCH", "SUB_BRANCH") and profile.branch_id:
                    data["assigned_branch"] = profile.branch_id
                if profile.role == "SUB_BRANCH" and profile.sub_branch_id:
                    data["assigned_sub_branch"] = profile.sub_branch_id

            elif not (
                profile
                and profile.role == "ADMIN"
                and profile.directorate_id is None
            ):
                return Response(
                    {"error": "Invalid user profile"},
                    status=403,
                )

        serializer = EmployeeSerializer(data=data)

        if serializer.is_valid():
            employee = serializer.save()

            log_activity(
                user=request.user,
                action="CREATE_EMPLOYEE",
                model_name="Employee",
                object_id=employee.id,
                description=f"Created employee {employee.employee_id}",
            )

            return Response(serializer.data, status=201)

        return Response(serializer.errors, status=400)


class EmployeeDetailAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def get(self, request, pk):
        employee = get_employee_queryset(request.user).filter(
            pk=pk
        ).first()

        if employee is None:
            return Response(
                {"error": "Employee not found"},
                status=404,
            )

        serializer = EmployeeSerializer(employee)
        return Response(serializer.data)

    def put(self, request, pk):
        employee = get_employee_queryset(request.user).filter(
            pk=pk
        ).first()

        if employee is None:
            return Response(
                {"error": "Employee not found"},
                status=404,
            )

        data = request.data.copy()
        profile = get_user_profile(request.user)

        if not request.user.is_superuser:
            if profile and profile.role != "ADMIN" and profile.directorate_id is not None:
                data["directorate"] = profile.directorate_id

        serializer = EmployeeSerializer(employee, data=data)

        if serializer.is_valid():
            employee = serializer.save()

            log_activity(
                user=request.user,
                action="UPDATE_EMPLOYEE",
                model_name="Employee",
                object_id=employee.id,
                description=f"Updated employee {employee.employee_id}",
            )

            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    def patch(self, request, pk):
        employee = get_employee_queryset(request.user).filter(
            pk=pk
        ).first()

        if employee is None:
            return Response(
                {"error": "Employee not found"},
                status=404,
            )

        data = request.data.copy()
        profile = get_user_profile(request.user)

        if not request.user.is_superuser:
            if profile and profile.role != "ADMIN" and profile.directorate_id is not None:
                data["directorate"] = profile.directorate_id

        serializer = EmployeeSerializer(
            employee,
            data=data,
            partial=True,
        )

        if serializer.is_valid():
            employee = serializer.save()

            log_activity(
                user=request.user,
                action="UPDATE_EMPLOYEE",
                model_name="Employee",
                object_id=employee.id,
                description=f"Updated employee {employee.employee_id}",
            )

            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    def delete(self, request, pk):
        employee = get_employee_queryset(request.user).filter(
            pk=pk
        ).first()

        if employee is None:
            return Response(
                {"error": "Employee not found"},
                status=404,
            )

        try:
            employee_id = employee.id
            employee_code = employee.employee_id

            employee.delete()

            log_activity(
                user=request.user,
                action="DELETE_EMPLOYEE",
                model_name="Employee",
                object_id=employee_id,
                description=f"Deleted employee {employee_code}",
            )

        except ProtectedError:
            return Response(
                {
                    "error": (
                        "Cannot delete employee because they have associated "
                        "foreign visit records."
                    )
                },
                status=409,
            )

        return Response(status=204)


class EmployeeAnalyticsAPIView(APIView):
    """Employee-wise Business Intelligence derived strictly from DB records."""

    permission_classes = [IsAdminOrDirectorate]

    def get(self, request, pk):
        employee = get_employee_queryset(request.user).filter(pk=pk).first()
        if employee is None:
            return Response({"error": "Employee not found"}, status=404)

        # Reuse the role-scoped visit queryset (own directorate only for
        # DIRECTORATE users) for history and aggregations.
        from apps.foreign_visits.views import get_foreign_visit_queryset

        visits = get_foreign_visit_queryset(request.user).filter(employee=employee)

        if request.query_params:
            from apps.foreign_visits.views import apply_foreign_visit_filters

            visits = apply_foreign_visit_filters(visits, request.query_params)

        today = timezone.localdate()

        agg = visits.aggregate(
            total_visits=Count("id"),
            total_days=Coalesce(Sum("duration_days"), 0),
            unique_countries=Count("country", distinct=True),
            upcoming_visits=Count("id", filter=Q(visit_from__gt=today)),
            ongoing_visits=Count(
                "id",
                filter=Q(visit_from__lte=today, visit_to__gte=today),
            ),
            completed_visits=Count("id", filter=Q(visit_to__lt=today)),
        )

        total_visits = agg["total_visits"]
        total_days = agg["total_days"]

        # Duration statistics (average, median, max) and buckets.
        (
            avg_duration_days,
            median_duration_days,
            max_duration_days,
            duration_buckets,
        ) = compute_duration_stats_and_buckets(visits, total_visits)

        # Duration threshold distribution ("less than N days").
        duration_distribution = compute_duration_thresholds(visits)

        # Repeat vs first-time travellers (for a single employee this is just
        # whether they have more than one visit).
        repeat_travellers = 1 if total_visits > 1 else 0
        one_time_travellers = 1 if total_visits == 1 else 0

        # Fiscal-year-wise visit statistics.
        fiscal_year_stats = compute_fiscal_year_comparison(
            visits, total_visits, include_org_fields=False
        )

        # Country-wise visit statistics.
        country_stats = list(
            visits.values("country")
            .annotate(
                visit_count=Count("id"),
                employee_count=Count("id", distinct=True),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "-total_days", "country")
        )
        for row in country_stats:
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

        most_visited_country = None
        if country_stats:
            top = country_stats[0]
            most_visited_country = {
                "country": top["country"],
                "visit_count": top["visit_count"],
                "total_days": top["total_days"],
            }

        # Nepali fiscal-month and fiscal-quarter seasonality (exact BS calendar).
        fiscal_month_trends, quarterly_distribution = compute_bs_seasonality(
            visits, total_visits
        )

        # Monthly trends (Gregorian).
        monthly_trends = compute_monthly_trends(visits)

        # Previous sending offices.
        sending_office_rows = list(
            visits.values("sending_office", "directorate_id", "directorate__name")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "sending_office")
        )
        sending_offices = [
            {
                "sending_office": row["sending_office"],
                "directorate_id": row["directorate_id"],
                "directorate_name": row["directorate__name"] or "",
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
            }
            for row in sending_office_rows
        ]

        # Department-wise visits (assigned department snapshot per visit).
        department_distribution = [
            {
                "id": row["assigned_department_id"],
                "name": row["assigned_department__name"] or "Unassigned / Legacy",
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
                "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
            }
            for row in visits.order_by()
            .values("assigned_department_id", "assigned_department__name")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "assigned_department__name")
        ]

        # Working office-wise visits.
        working_office_rows = list(
            visits.values("working_office_snapshot")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "working_office_snapshot")
        )
        working_office_distribution = [
            {
                "working_office": row["working_office_snapshot"] or "Not specified",
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
                "share_pct": round(row["visit_count"] / total_visits * 100, 1)
                if total_visits
                else 0,
            }
            for row in working_office_rows
        ]

        # Agency-wise visit history derived from manual sponsor fields.
        agency_stats = compute_agency_distribution(
            visits, total_visits, include_employee_metrics=False
        )

        # TA/DA provider & category distribution.
        ta_da_distribution = get_ta_da_distribution(visits)
        ta_provider_distribution, da_provider_distribution = (
            compute_provider_distributions(visits, total_visits, include_share=False)
        )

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
                prev_visits = (
                    get_foreign_visit_queryset(request.user)
                    .filter(employee=employee)
                    .filter(fiscal_year=prev_fy)
                )
                prev_agg = prev_visits.aggregate(
                    total_visits=Count("id"),
                    total_days=Coalesce(Sum("duration_days"), 0),
                    unique_countries=Count("country", distinct=True),
                )
                comparison = {
                    "current_fiscal_year": fy_norm,
                    "previous_fiscal_year": prev_fy,
                    "has_previous_data": prev_agg["total_visits"] > 0,
                    "previous": {
                        "total_visits": prev_agg["total_visits"],
                        "total_days": prev_agg["total_days"],
                        "unique_countries": prev_agg["unique_countries"],
                    },
                    "deltas": {
                        "total_visits_pct": pct_change(
                            total_visits, prev_agg["total_visits"]
                        ),
                        "total_days_pct": pct_change(
                            total_days, prev_agg["total_days"]
                        ),
                        "unique_countries_pct": pct_change(
                            agg["unique_countries"],
                            prev_agg["unique_countries"],
                        ),
                    },
                }
            except (TypeError, ValueError):
                comparison = None

        visit_history = ForeignVisitSerializer(
            visits.order_by("-visit_from", "-id"),
            many=True,
        ).data

        return Response(
            {
                "employee": EmployeeSerializer(employee).data,
                "summary": {
                    "total_visits": agg["total_visits"],
                    "total_days_abroad": agg["total_days"],
                    "unique_countries_visited": agg["unique_countries"],
                    "most_visited_country": most_visited_country,
                    "avg_duration_days": avg_duration_days,
                    "median_duration_days": median_duration_days,
                    "max_duration_days": max_duration_days,
                    "upcoming_visits": agg["upcoming_visits"],
                    "ongoing_visits": agg["ongoing_visits"],
                    "completed_visits": agg["completed_visits"],
                    "repeat_travellers": repeat_travellers,
                    "one_time_travellers": one_time_travellers,
                },
                "comparison": comparison,
                "fiscal_year_stats": fiscal_year_stats,
                "monthly_trends": monthly_trends,
                "fiscal_month_trends": fiscal_month_trends,
                "quarterly_distribution": quarterly_distribution,
                "country_stats": country_stats,
                "duration_buckets": duration_buckets,
                "duration_distribution": duration_distribution,
                "sending_offices": sending_offices,
                "previous_sending_offices": sending_offices,
                "department_distribution": department_distribution,
                "working_office_distribution": working_office_distribution,
                "agency_stats": agency_stats,
                "ta_da_distribution": ta_da_distribution,
                "visit_type_distribution": get_visit_type_distribution(visits),
                "sending_arrangement_distribution": get_sending_arrangement_distribution(
                    visits
                ),
                "sending_office_or_agency_distribution": get_sending_office_or_agency_distribution(
                    visits
                ),
                "visit_category_distribution": get_visit_category_distribution(
                    visits
                ),
                "policy_reference_distribution": get_policy_reference_distribution(
                    visits
                ),
                "approving_authority_distribution": get_approving_authority_distribution(
                    visits
                ),
                "approval_reference_distribution": get_approval_reference_distribution(
                    visits
                ),
                "ta_provider_distribution": ta_provider_distribution,
                "da_provider_distribution": da_provider_distribution,
                "visit_history": visit_history,
            }
        )
