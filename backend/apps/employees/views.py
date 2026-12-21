from django.db.models import Count, Q, Sum
from django.db.models.deletion import ProtectedError
from django.db.models.functions import Coalesce
from rest_framework.response import Response
from rest_framework.views import APIView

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
)

from .models import Employee
from .permissions import IsAdminOrDirectorate, get_user_profile
from .serializers import EmployeeSerializer

ALLOWED_EMPLOYEE_ORDERINGS = {
    "employee_id": "employee_id",
    "-employee_id": "-employee_id",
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
    base = Employee.objects.select_related("directorate")

    # Superusers and Admins can access all employees.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return base.annotate(total_visits=Count("foreign_visits", distinct=True))

    # Directorate users can access only their own employees.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        scoped_visit_filter = Q(
            foreign_visits__directorate_id=profile.directorate_id,
            foreign_visits__employee__directorate_id=profile.directorate_id,
        )
        return base.filter(directorate_id=profile.directorate_id).annotate(
            total_visits=Count(
                "foreign_visits",
                filter=scoped_visit_filter,
                distinct=True,
            )
        )

    return Employee.objects.none()


def apply_employee_filters(qs, params):
    search = (params.get("search") or params.get("q") or "").strip()
    if search:
        qs = qs.filter(
            Q(employee_id__icontains=search)
            | Q(full_name__icontains=search)
            | Q(pan_number__icontains=search)
            | Q(designation__icontains=search)
            | Q(department__icontains=search)
            | Q(working_office__icontains=search)
            | Q(directorate__name__icontains=search)
            | Q(directorate__code__icontains=search)
        )

    employee_id = (params.get("employee_id") or "").strip()
    if employee_id:
        qs = qs.filter(employee_id__icontains=employee_id)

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
        return qs.order_by(order_field, "employee_id")
    return qs.order_by("employee_id")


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
        response["X-Total-Count"] = str(employees.count())
        return response

    def post(self, request):
        profile = get_user_profile(request.user)
        data = request.data.copy()

        # Directorate users can create employees only
        # inside their own directorate.
        if not request.user.is_superuser:
            if profile and profile.role == "DIRECTORATE":
                if not profile.directorate.is_active:
                    return Response(
                        {"error": "Directorate is inactive"},
                        status=403,
                    )

                data["directorate"] = profile.directorate_id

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
            if profile and profile.role == "DIRECTORATE":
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
            if profile and profile.role == "DIRECTORATE":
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

        agg = visits.aggregate(
            total_visits=Count("id"),
            total_days=Coalesce(Sum("duration_days"), 0),
            unique_countries=Count("country", distinct=True),
        )

        # Fiscal-year-wise visit statistics
        fiscal_year_stats = list(
            visits.values("fiscal_year")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("fiscal_year")
        )

        # Country-wise visit statistics
        country_stats = list(
            visits.values("country")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "-total_days", "country")
        )

        most_visited_country = None
        if country_stats:
            top = country_stats[0]
            most_visited_country = {
                "country": top["country"],
                "visit_count": top["visit_count"],
                "total_days": top["total_days"],
            }

        # Previous sending offices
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

        # Agency-wise visit history
        agency_rows = list(
            visits.values(
                "agency_id",
                "agency__name",
                "agency__agency_type",
                "agency__country",
            )
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "agency__name")
        )
        agency_stats = [
            {
                "agency_id": row["agency_id"],
                "agency_name": row["agency__name"] or "Not specified",
                "agency_type": row["agency__agency_type"] or "",
                "agency_country": row["agency__country"] or "",
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
            }
            for row in agency_rows
        ]

        # TA/DA provider & category distribution
        ta_da_distribution = get_ta_da_distribution(visits)

        ta_rows = list(
            visits.values("ta_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        da_rows = list(
            visits.values("da_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )

        def _provider_label(code):
            if code == "NEA":
                return "NEA"
            if code == "OTHER_AGENCY":
                return "Agency"
            if code == "NONE":
                return "None (Self-sponsored)"
            return "Not specified"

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
                },
                "fiscal_year_stats": fiscal_year_stats,
                "country_stats": country_stats,
                "sending_offices": sending_offices,
                "previous_sending_offices": sending_offices,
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
                "ta_provider_distribution": [
                    {
                        "provider": row["ta_provider"] or "UNSPECIFIED",
                        "label": _provider_label(row["ta_provider"]),
                        "count": row["count"],
                    }
                    for row in ta_rows
                ],
                "da_provider_distribution": [
                    {
                        "provider": row["da_provider"] or "UNSPECIFIED",
                        "label": _provider_label(row["da_provider"]),
                        "count": row["count"],
                    }
                    for row in da_rows
                ],
                "visit_history": visit_history,
            }
        )
