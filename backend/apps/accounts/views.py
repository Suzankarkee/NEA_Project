from django.contrib.auth import (
    authenticate,
    get_user_model,
    login,
    logout,
    update_session_auth_hash,
)
from django.middleware.csrf import get_token
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from django.views.decorators.http import require_GET
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DirectorateMembership
from .permissions import IsActiveAdmin, IsActivePortalUser
from .serializers import (
    DirectorateAccountCreateSerializer,
    DirectorateAccountReadSerializer,
    DirectorateAccountUpdateSerializer,
    DirectoratePasswordResetSerializer,
    LoginSerializer,
    PasswordChangeSerializer,
)
from .services import resolve_portal_identity

User = get_user_model()


@require_GET
@ensure_csrf_cookie
def csrf_cookie(request):
    return JsonResponse({"csrfToken": get_token(request)})


@method_decorator(csrf_protect, name="dispatch")
class LoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate(
            request,
            username=serializer.validated_data["username"],
            password=serializer.validated_data["password"],
        )
        identity = resolve_portal_identity(user) if user is not None else None
        if identity is None:
            raise AuthenticationFailed("Invalid username or password.")

        # Django login() rotates the session key and CSRF token after login.
        login(request, user)
        return Response(
            {
                "id": user.pk,
                "username": user.get_username(),
                "csrfToken": get_token(request),
                **identity,
            },
            status=status.HTTP_200_OK,
        )


@method_decorator(csrf_protect, name="dispatch")
class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CurrentUserView(APIView):
    permission_classes = [IsActivePortalUser]

    def get(self, request):
        return Response(
            {
                "id": request.user.pk,
                "username": request.user.get_username(),
                **resolve_portal_identity(request.user),
            }
        )


class PasswordChangeView(APIView):
    permission_classes = [IsActivePortalUser]

    def post(self, request):
        serializer = PasswordChangeSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)

        user = request.user
        if not user.check_password(serializer.validated_data["current_password"]):
            raise ValidationError({"current_password": "Current password is incorrect."})

        user.set_password(serializer.validated_data["new_password"])
        user.save(update_fields=("password",))
        # Keep this session with a fresh key; other sessions fail their
        # password-hash check on their next request.
        update_session_auth_hash(request, user)
        return Response({"detail": "Password changed."})


class DirectorateAccountListCreateView(APIView):
    permission_classes = [IsActiveAdmin]

    def get(self, request):
        users = User.objects.filter(
            directorate_membership__isnull=False,
            is_superuser=False,
        ).select_related("directorate_membership__directorate")
        return Response(DirectorateAccountReadSerializer(users, many=True).data)

    def post(self, request):
        serializer = DirectorateAccountCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            DirectorateAccountReadSerializer(user).data,
            status=status.HTTP_201_CREATED,
        )


class DirectorateAccountDetailView(APIView):
    permission_classes = [IsActiveAdmin]

    def get_object(self, pk):
        return get_object_or_404(
            User.objects.filter(
                directorate_membership__isnull=False,
                is_superuser=False,
            ).select_related("directorate_membership__directorate"),
            pk=pk,
        )

    def get(self, request, pk):
        return Response(DirectorateAccountReadSerializer(self.get_object(pk)).data)

    def patch(self, request, pk):
        user = self.get_object(pk)
        serializer = DirectorateAccountUpdateSerializer(
            user,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(DirectorateAccountReadSerializer(user).data)


class DirectoratePasswordResetView(APIView):
    permission_classes = [IsActiveAdmin]

    def post(self, request, pk):
        membership = get_object_or_404(
            DirectorateMembership.objects.select_related("user"),
            user_id=pk,
            user__is_superuser=False,
        )
        serializer = DirectoratePasswordResetSerializer(
            data=request.data,
            context={"user": membership.user},
        )
        serializer.is_valid(raise_exception=True)
        membership.user.set_password(serializer.validated_data["password"])
        membership.user.save(update_fields=("password",))
        return Response({"detail": "Password reset."})
