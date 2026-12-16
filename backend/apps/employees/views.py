from django.db.models import Q
from django.db.models.deletion import ProtectedError
from rest_framework import generics
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from apps.accounts.permissions import IsActivePortalUser
from apps.accounts.services import get_active_membership, is_active_admin, scope_queryset
from config.pagination import StandardPageNumberPagination

from .models import Employee
from .serializers import EmployeeSerializer


def _positive_id(value, field_name):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise ValidationError({field_name: "Enter a valid positive integer."})
    if parsed <= 0:
        raise ValidationError({field_name: "Enter a valid positive integer."})
    return parsed


def scoped_employees(user):
    return scope_queryset(
        Employee.objects.select_related("directorate"), user, "directorate_id"
    )


class EmployeeHasVisits(APIException):
    status_code = 409
    default_detail = "This employee has foreign visit history and cannot be deleted."
    default_code = "employee_has_foreign_visits"


class EmployeeListCreateView(generics.ListCreateAPIView):
    serializer_class = EmployeeSerializer
    permission_classes = (IsActivePortalUser,)
    pagination_class = StandardPageNumberPagination

    def get_queryset(self):
        queryset = scoped_employees(self.request.user).order_by("employee_id", "pk")
        params = self.request.query_params

        search = params.get("search", "").strip()
        if len(search) > 200:
            raise ValidationError({"search": "Search text cannot exceed 200 characters."})
        if search:
            queryset = queryset.filter(
                Q(employee_id__icontains=search)
                | Q(pan_number__icontains=search)
                | Q(full_name__icontains=search)
            )

        for param, field in (
            ("designation", "designation"),
            ("working_office", "working_office"),
        ):
            value = params.get(param)
            if value:
                queryset = queryset.filter(**{f"{field}__iexact": value.strip()})

        directorate_value = params.get("directorate_id")
        if directorate_value:
            directorate_id = _positive_id(directorate_value, "directorate_id")
            if is_active_admin(self.request.user):
                queryset = queryset.filter(directorate_id=directorate_id)
            else:
                membership = get_active_membership(self.request.user)
                if membership is None or directorate_id != membership.directorate_id:
                    return queryset.none()

        return queryset


class EmployeeDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = EmployeeSerializer
    permission_classes = (IsActivePortalUser,)
    lookup_url_kwarg = "employee_id"

    def get_queryset(self):
        return scoped_employees(self.request.user)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            self.perform_destroy(instance)
        except ProtectedError as exc:
            raise EmployeeHasVisits() from exc
        return Response(status=204)
