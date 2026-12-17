
from django.db.models.deletion import ProtectedError

from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity

from .models import Employee
from .permissions import get_user_profile
from .serializers import EmployeeSerializer


def get_employee_queryset(user):
    profile = get_user_profile(user)

    # Superusers and Admins can access all employees.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return Employee.objects.all()

    # Directorate users can access only their own employees.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        return Employee.objects.filter(
            directorate_id=profile.directorate_id
        )

    return Employee.objects.none()


class EmployeeListAPIView(APIView):

    def get(self, request):
        employees = get_employee_queryset(request.user)
        serializer = EmployeeSerializer(employees, many=True)
        return Response(serializer.data)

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
