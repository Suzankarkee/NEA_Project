from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.db.models.deletion import ProtectedError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity
from apps.employees.permissions import IsAdmin, IsAdminOrDirectorate, get_user_profile

from .models import Agency, ForeignVisit
from .serializers import AgencySerializer, ForeignVisitSerializer
from .utils import (
    canonicalize_country,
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


def _get_scoped_visits_for_agency(user, agency):
    """Return ForeignVisit queryset for an agency scoped to the caller's role."""
    profile = get_user_profile(user)
    base = ForeignVisit.objects.filter(agency=agency).select_related(
        "employee",
        "directorate",
        "agency",
    )
    if user.is_superuser or (
        profile and profile.role == "ADMIN" and profile.directorate_id is None
    ):
        return base
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        return base.filter(
            directorate_id=profile.directorate_id,
            employee__directorate_id=profile.directorate_id,
        )
    return ForeignVisit.objects.none()


def _get_annotated_agency_queryset(user):
    profile = get_user_profile(user)
    if user.is_superuser or (
        profile and profile.role == "ADMIN" and profile.directorate_id is None
    ):
        return Agency.objects.annotate(
            total_visits=Count("foreign_visits", distinct=True),
            total_employees=Count("foreign_visits__employee", distinct=True),
        )
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        visit_filter = Q(
            foreign_visits__directorate_id=profile.directorate_id,
            foreign_visits__employee__directorate_id=profile.directorate_id,
        )
        return Agency.objects.annotate(
            total_visits=Count("foreign_visits", filter=visit_filter, distinct=True),
            total_employees=Count(
                "foreign_visits__employee",
                filter=visit_filter,
                distinct=True,
            ),
        )
    return Agency.objects.none()


class AgencyListAPIView(APIView):
    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAdminOrDirectorate()]
        return [IsAdminOrDirectorate()]

    def get(self, request):
        qs = _get_annotated_agency_queryset(request.user)

        search = (
            request.query_params.get("search")
            or request.query_params.get("q")
            or ""
        ).strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(country__icontains=search)
                | Q(agency_type__icontains=search)
                | Q(phone__icontains=search)
                | Q(website__icontains=search)
                | Q(description__icontains=search)
            )

        agency_type = (request.query_params.get("agency_type") or "").strip()
        if agency_type and agency_type.upper() != "ALL":
            qs = qs.filter(agency_type__iexact=agency_type)

        country = (request.query_params.get("country") or "").strip()
        if country and country.upper() != "ALL":
            qs = qs.filter(country__icontains=canonicalize_country(country))

        is_active = request.query_params.get("is_active")
        if is_active is not None and is_active.strip() != "":
            lowered = is_active.strip().lower()
            if lowered in ("true", "1", "yes"):
                qs = qs.filter(is_active=True)
            elif lowered in ("false", "0", "no"):
                qs = qs.filter(is_active=False)

        order_map = {
            "id": "id",
            "-id": "-id",
            "name": "name",
            "-name": "-name",
            "country": "country",
            "-country": "-country",
            "website": "website",
            "-website": "-website",
            "agency_type": "agency_type",
            "-agency_type": "-agency_type",
            "visit_count": "total_visits",
            "-visit_count": "-total_visits",
            "employee_count": "total_employees",
            "-employee_count": "-total_employees",
            "created_at": "created_at",
            "-created_at": "-created_at",
            "updated_at": "updated_at",
            "-updated_at": "-updated_at",
        }
        ordering = (
            request.query_params.get("ordering")
            or request.query_params.get("sort")
            or ""
        ).strip()
        order_field = order_map.get(ordering)
        if order_field:
            qs = qs.order_by(order_field, "name")
        else:
            qs = qs.order_by("-created_at", "-id")
        items, envelope = paginate_queryset(request, qs)
        serializer = AgencySerializer(items, many=True)

        if envelope is not None:
            envelope["results"] = serializer.data
            return Response(envelope)

        response = Response(serializer.data)
        response["X-Total-Count"] = str(qs.count())
        return response

    def post(self, request):
        serializer = AgencySerializer(data=request.data)
        if serializer.is_valid():
            agency = serializer.save()
            log_activity(
                user=request.user,
                action="CREATE_AGENCY",
                model_name="Agency",
                object_id=agency.id,
                description=f"Created agency '{agency.name}'",
            )
            return Response(serializer.data, status=201)
        return Response(serializer.errors, status=400)


class AgencyDetailAPIView(APIView):
    def get_permissions(self):
        if self.request.method in ("PUT", "PATCH", "DELETE"):
            return [IsAdmin()]
        return [IsAdminOrDirectorate()]

    def get(self, request, pk):
        agency = _get_annotated_agency_queryset(request.user).filter(pk=pk).first()
        if agency is None:
            return Response({"error": "Agency not found"}, status=404)
        return Response(AgencySerializer(agency).data)

    def put(self, request, pk):
        agency = Agency.objects.filter(pk=pk).first()
        if agency is None:
            return Response({"error": "Agency not found"}, status=404)
        serializer = AgencySerializer(agency, data=request.data)
        if serializer.is_valid():
            agency = serializer.save()
            log_activity(
                user=request.user,
                action="UPDATE_AGENCY",
                model_name="Agency",
                object_id=agency.id,
                description=f"Updated agency '{agency.name}'",
            )
            return Response(serializer.data)
        return Response(serializer.errors, status=400)

    def patch(self, request, pk):
        agency = Agency.objects.filter(pk=pk).first()
        if agency is None:
            return Response({"error": "Agency not found"}, status=404)
        serializer = AgencySerializer(agency, data=request.data, partial=True)
        if serializer.is_valid():
            agency = serializer.save()
            log_activity(
                user=request.user,
                action="UPDATE_AGENCY",
                model_name="Agency",
                object_id=agency.id,
                description=f"Updated agency '{agency.name}'",
            )
            return Response(serializer.data)
        return Response(serializer.errors, status=400)

    def delete(self, request, pk):
        agency = Agency.objects.filter(pk=pk).first()
        if agency is None:
            return Response({"error": "Agency not found"}, status=404)
        try:
            agency_id = agency.id
            agency_name = agency.name
            agency.delete()
            log_activity(
                user=request.user,
                action="DELETE_AGENCY",
                model_name="Agency",
                object_id=agency_id,
                description=f"Deleted agency '{agency_name}'",
            )
        except ProtectedError:
            return Response(
                {
                    "error": (
                        "Cannot delete agency because it has associated "
                        "foreign visit records."
                    )
                },
                status=409,
            )
        return Response(status=204)


class AgencyAnalyticsAPIView(APIView):
    """Historical analytics for a selected agency, calculated from DB records."""

    permission_classes = [IsAdminOrDirectorate]

    def get(self, request, pk):
        # Use the role-scoped, annotated queryset so the embedded agency
        # profile exposes only counts the caller is allowed to see.
        agency = (
            _get_annotated_agency_queryset(request.user)
            .filter(pk=pk)
            .first()
        )
        if agency is None:
            return Response({"error": "Agency not found"}, status=404)

        visits = _get_scoped_visits_for_agency(request.user, agency)
        if request.query_params:
            from .views import apply_foreign_visit_filters

            visits = apply_foreign_visit_filters(visits, request.query_params)

        agg = visits.aggregate(
            total_visits=Count("id"),
            total_days=Coalesce(Sum("duration_days"), 0),
            unique_employees=Count("employee_id", distinct=True),
            unique_countries=Count("country", distinct=True),
        )

        # Employees associated with this agency
        employees_data = list(
            visits.values(
                "employee_id",
                "employee__employee_id",
                "employee__full_name",
                "employee__designation",
                "employee__working_office",
                "employee__department",
            )
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "employee__full_name")
        )
        employees = [
            {
                "id": row["employee_id"],
                "employee_id": row["employee__employee_id"],
                "full_name": row["employee__full_name"],
                "designation": row["employee__designation"],
                "working_office": row["employee__working_office"],
                "department": row["employee__department"],
                "visit_count": row["visit_count"],
                "total_days": row["total_days"],
            }
            for row in employees_data
        ]

        # Fiscal year breakdown
        fiscal_years = list(
            visits.values("fiscal_year")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("fiscal_year")
        )

        # Destination country distribution
        countries = list(
            visits.values("country")
            .annotate(
                visit_count=Count("id"),
                total_days=Coalesce(Sum("duration_days"), 0),
            )
            .order_by("-visit_count", "country")
        )

        # TA/DA sponsorship history (Categories 1, 2, 3 + separate providers)
        ta_da_distribution = get_ta_da_distribution(visits)

        ta_providers = list(
            visits.values("ta_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )
        da_providers = list(
            visits.values("da_provider")
            .annotate(count=Count("id"))
            .order_by("-count")
        )

        ordered_visits = visits.order_by("-visit_from", "-id")
        visit_records = ForeignVisitSerializer(ordered_visits, many=True).data

        return Response(
            {
                "agency": AgencySerializer(agency).data,
                "summary": {
                    "total_visits": agg["total_visits"],
                    "total_days": agg["total_days"],
                    "unique_employees": agg["unique_employees"],
                    "unique_countries": agg["unique_countries"],
                },
                "employees": employees,
                "fiscal_year_stats": fiscal_years,
                "country_stats": countries,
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
                        "label": (
                            "NEA"
                            if row["ta_provider"] == "NEA"
                            else (
                                "Agency"
                                if row["ta_provider"] == "OTHER_AGENCY"
                                else "Not specified"
                            )
                        ),
                        "count": row["count"],
                    }
                    for row in ta_providers
                ],
                "da_provider_distribution": [
                    {
                        "provider": row["da_provider"] or "UNSPECIFIED",
                        "label": (
                            "NEA"
                            if row["da_provider"] == "NEA"
                            else (
                                "Agency"
                                if row["da_provider"] == "OTHER_AGENCY"
                                else "Not specified"
                            )
                        ),
                        "count": row["count"],
                    }
                    for row in da_providers
                ],
                "visits": visit_records,
            }
        )
