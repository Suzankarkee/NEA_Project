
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
        role = None

        if profile:
            role = profile.role

            if profile.directorate_id:
                directorate = {
                    "id": profile.directorate_id,
                    "name": profile.directorate.name,
                    "code": profile.directorate.code,
                }

        return Response({
            "username": request.user.username,
            "is_superuser": request.user.is_superuser,
            "role": role,
            "directorate": directorate,
        })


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