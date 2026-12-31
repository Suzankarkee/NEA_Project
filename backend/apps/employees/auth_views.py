
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.views.decorators.csrf import ensure_csrf_cookie

from rest_framework.views import APIView
from rest_framework.response import Response

from apps.employees.permissions import get_user_profile
from apps.dashboard.utils import log_activity


@ensure_csrf_cookie
def csrf_cookie(request):
    """Ensure the browser receives a CSRF cookie for session-auth requests."""
    return JsonResponse({"detail": "CSRF cookie set."})


class LoginAPIView(APIView):

    authentication_classes = []
    permission_classes = []

    def post(self, request):

        username = request.data.get("username")
        password = request.data.get("password")

        if not username or not password:
            return Response(
                {"error": "Username and password are required."},
                status=400
            )

        user = authenticate(
            request,
            username=username,
            password=password
        )

        if user is None:
            return Response(
                {"error": "Invalid username or password."},
                status=401
            )

        login(request, user)

        log_activity(
            user=user,
            action="LOGIN",
            model_name="User",
            object_id=user.id,
            description=f"User {user.username} logged in",
        )

        return Response({
            "message": "Login successful.",
            "username": user.username
        })


class MeAPIView(APIView):

    def get(self, request):

        profile = get_user_profile(request.user)

        directorate = None
        department = None
        branch = None
        sub_branch = None
        role = "ADMIN" if request.user.is_superuser else None

        if profile:
            role = profile.role

            if profile.directorate_id:
                directorate = {
                    "id": profile.directorate_id,
                    "name": profile.directorate.name,
                    "code": profile.directorate.code,
                }
            if profile.department_id:
                department = {
                    "id": profile.department_id,
                    "name": profile.department.name,
                    "code": profile.department.code,
                }
            if profile.branch_id:
                branch = {
                    "id": profile.branch_id,
                    "name": profile.branch.name,
                    "code": profile.branch.code,
                }
            if profile.sub_branch_id:
                sub_branch = {
                    "id": profile.sub_branch_id,
                    "name": profile.sub_branch.name,
                    "code": profile.sub_branch.code,
                }

        return Response({
            "id": request.user.id,
            "username": request.user.username,
            "is_superuser": request.user.is_superuser,
            "role": role,
            "directorate": directorate,
            "department": department,
            "branch": branch,
            "sub_branch": sub_branch,
            "full_name": (profile.full_name if profile else "") or request.user.get_full_name(),
            "designation": profile.designation if profile else "",
            "email": (profile.email if profile else "") or request.user.email,
            "phone": profile.phone if profile else "",
            "employee_id": profile.employee_id if profile else None,
            "permissions": {
                "can_manage_employees": profile.can_manage_employees if profile else True,
                "can_manage_visits": profile.can_manage_visits if profile else True,
                "can_export_reports": profile.can_export_reports if profile else True,
                "can_manage_org": profile.can_manage_org if profile else request.user.is_superuser,
            },
        })


class ProfileAPIView(APIView):
    """Allow authenticated users to view and update their own personnel info."""

    def get(self, request):
        return MeAPIView().get(request)

    def patch(self, request):
        profile = get_user_profile(request.user)
        full_name = str(request.data.get("full_name", "") or "").strip()
        designation = str(request.data.get("designation", "") or "").strip()
        email = str(request.data.get("email", "") or "").strip()
        phone = str(request.data.get("phone", "") or "").strip()

        if "full_name" in request.data:
            request.user.first_name = full_name.split(" ")[0] if full_name else ""
            request.user.last_name = " ".join(full_name.split(" ")[1:]) if full_name else ""
        if "email" in request.data:
            request.user.email = email
        request.user.save()

        if profile is not None:
            if "full_name" in request.data:
                profile.full_name = full_name
            if "designation" in request.data:
                profile.designation = designation
            if "email" in request.data:
                profile.email = email
            if "phone" in request.data:
                profile.phone = phone
            profile.save()

        log_activity(
            user=request.user,
            action="UPDATE_PROFILE",
            model_name="UserProfile",
            object_id=request.user.id,
            description=f"User {request.user.username} updated their personnel profile",
        )
        return MeAPIView().get(request)

    def put(self, request):
        return self.patch(request)


class LogoutAPIView(APIView):

    def post(self, request):

        user = request.user

        log_activity(
            user=user,
            action="LOGOUT",
            model_name="User",
            object_id=user.id,
            description=f"User {user.username} logged out",
        )

        logout(request)

        return Response({
            "message": "Logout successful."
        })


class ChangePasswordAPIView(APIView):

    def post(self, request):

        old_password = request.data.get("old_password")
        new_password = request.data.get("new_password")
        confirm_password = request.data.get("confirm_password")

        if not old_password or not new_password or not confirm_password:
            return Response(
                {"error": "All password fields are required."},
                status=400
            )

        if not request.user.check_password(old_password):
            return Response(
                {"error": "Current password is incorrect."},
                status=400
            )

        if new_password != confirm_password:
            return Response(
                {"error": "New passwords do not match."},
                status=400
            )

        try:
            validate_password(new_password, user=request.user)

        except ValidationError as errors:
            return Response(
                {"errors": errors.messages},
                status=400
            )

        request.user.set_password(new_password)
        request.user.save()
        log_activity(
    user=request.user,
    action="CHANGE_PASSWORD",
    model_name="User",
    object_id=request.user.id,
    description=f"User {request.user.username} changed their password",
)
        update_session_auth_hash(request, request.user)

        return Response({
            "message": "Password changed successfully."
        })