from django.db.models import Q
from django.utils.dateparse import parse_date
from rest_framework import generics
from rest_framework.exceptions import ValidationError

from apps.accounts.permissions import IsActivePortalUser
from apps.accounts.services import get_active_membership, is_active_admin, scope_queryset
from config.pagination import StandardPageNumberPagination

from .models import ForeignVisit
from .serializers import ForeignVisitSerializer
from .status import business_today


def _positive_id(value, field_name):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ValidationError({field_name: "Enter a valid positive integer."})
    if parsed <= 0:
        raise ValidationError({field_name: "Enter a valid positive integer."})
    return parsed


def scoped_visits(user):
    return scope_queryset(
        ForeignVisit.objects.select_related(
            "employee", "employee__directorate"
        ),
        user,
        "employee__directorate_id",
    )


class ForeignVisitListCreateView(generics.ListCreateAPIView):
    serializer_class = ForeignVisitSerializer
    permission_classes = (IsActivePortalUser,)
    pagination_class = StandardPageNumberPagination

    def get_queryset(self):
        queryset = scoped_visits(self.request.user).order_by("-visit_from", "-pk")
        params = self.request.query_params

        search = params.get("search", "").strip()
        if len(search) > 200:
            raise ValidationError({"search": "Search text cannot exceed 200 characters."})
        if search:
            queryset = queryset.filter(
                Q(employee__employee_id__icontains=search)
                | Q(employee__full_name__icontains=search)
                | Q(employee__designation__icontains=search)
                | Q(country__icontains=search)
                | Q(sending_office__icontains=search)
                | Q(remarks__icontains=search)
            )

        employee_value = params.get("employee")
        if employee_value:
            queryset = queryset.filter(employee_id=_positive_id(employee_value, "employee"))

        employee_eid = params.get("employee_id")
        if employee_eid:
            queryset = queryset.filter(employee__employee_id__iexact=employee_eid.strip())

        country = params.get("country")
        if country:
            queryset = queryset.filter(country__iexact=country.strip())

        sending_office = params.get("sending_office")
        if sending_office:
            queryset = queryset.filter(sending_office__iexact=sending_office.strip())

        today = business_today()
        status_value = params.get("status", "").strip().casefold()
        if status_value:
            if status_value == "upcoming":
                queryset = queryset.filter(visit_from__gt=today)
            elif status_value == "completed":
                queryset = queryset.filter(visit_to__lt=today)
            elif status_value == "ongoing":
                queryset = queryset.filter(visit_from__lte=today, visit_to__gte=today)
            else:
                raise ValidationError(
                    {"status": "Choose Upcoming, Ongoing, or Completed."}
                )

        ta_da = params.get("ta_da", "").strip().casefold()
        if ta_da == "both":
            queryset = queryset.filter(ta_provided=True, da_provided=True)
        elif ta_da == "ta_yes":
            queryset = queryset.filter(ta_provided=True)
        elif ta_da == "da_yes":
            queryset = queryset.filter(da_provided=True)
        elif ta_da == "none":
            queryset = queryset.filter(ta_provided=False, da_provided=False)
        elif ta_da:
            raise ValidationError({"ta_da": "Choose BOTH, TA_YES, DA_YES, or NONE."})

        for param, lookup in (
            ("ta_provided", "ta_provided"),
            ("da_provided", "da_provided"),
        ):
            value = params.get(param)
            if value is not None:
                normalized = value.strip().casefold()
                if normalized not in {"true", "false", "1", "0", "yes", "no"}:
                    raise ValidationError({param: "Enter true or false."})
                queryset = queryset.filter(
                    **{lookup: normalized in {"true", "1", "yes"}}
                )

        for param, lookup in (
            ("visit_from_after", "visit_from__gte"),
            ("visit_from_before", "visit_from__lte"),
        ):
            value = params.get(param)
            if value:
                parsed = parse_date(value)
                if parsed is None:
                    raise ValidationError({param: "Use an ISO date in YYYY-MM-DD format."})
                queryset = queryset.filter(**{lookup: parsed})

        directorate_value = params.get("directorate_id")
        if directorate_value:
            directorate_id = _positive_id(directorate_value, "directorate_id")
            if is_active_admin(self.request.user):
                queryset = queryset.filter(employee__directorate_id=directorate_id)
            else:
                membership = get_active_membership(self.request.user)
                if membership is None or directorate_id != membership.directorate_id:
                    return queryset.none()

        return queryset


class ForeignVisitDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ForeignVisitSerializer
    permission_classes = (IsActivePortalUser,)
    lookup_url_kwarg = "visit_id"

    def get_queryset(self):
        return scoped_visits(self.request.user)
