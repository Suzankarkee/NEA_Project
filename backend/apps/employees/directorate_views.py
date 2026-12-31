import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models.deletion import ProtectedError
from django.db.models import Count, Prefetch

from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity

from .models import Directorate, UserProfile
from .permissions import IsAdmin


User = get_user_model()

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.@+-]{3,150}$")


def _get_account_profile(directorate):
    prefetched = getattr(directorate, "directorate_profiles", None)
    if prefetched is not None:
        return prefetched[0] if prefetched else None
    return (
        directorate.users.select_related("user")
        .filter(role="DIRECTORATE")
        .order_by("id")
        .first()
    )


def _serialize_directorate(directorate, employee_count=None, visit_count=None):
    profile = _get_account_profile(directorate)
    user = profile.user if profile else None

    if employee_count is None:
        employee_count = getattr(directorate, "total_employees", None)
        if employee_count is None:
            employee_count = directorate.employees.count()

    if visit_count is None:
        visit_count = getattr(directorate, "total_visits", None)
        if visit_count is None:
            visit_count = directorate.foreign_visits.count()

    return {
        "id": directorate.id,
        "name": directorate.name,
        "code": directorate.code,
        "username": user.username if user else "",
        "is_active": bool(
            directorate.is_active and (user.is_active if user else True)
        ),
        "created_at": user.date_joined.isoformat() if user else None,
        "employee_count": employee_count,
        "visit_count": visit_count,
    }


def _generate_code(name, exclude_id=None):
    words = re.findall(r"[A-Za-z0-9]+", name or "")
    base = "".join(word[0] for word in words).upper()[:6] or "DIR"
    queryset = Directorate.objects.all()
    if exclude_id is not None:
        queryset = queryset.exclude(pk=exclude_id)

    code = base
    suffix = 2
    while queryset.filter(code__iexact=code).exists():
        suffix_text = str(suffix)
        code = base[: max(1, 20 - len(suffix_text))] + suffix_text
        suffix += 1
    return code


def _validate_password_list(password):
    try:
        validate_password(password)
    except ValidationError as exc:
        return list(exc.messages)
    return []


def _parse_boolean(value):
    if isinstance(value, bool):
        return value
    if isinstance(value, int) and value in (0, 1):
        return bool(value)
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in ("true", "1"):
            return True
        if lowered in ("false", "0"):
            return False
    raise ValueError("Invalid boolean value.")


def _validate_common_fields(data, directorate=None):
    errors = []
    name = str(data.get("name", getattr(directorate, "name", "")) or "").strip()
    code = str(data.get("code", getattr(directorate, "code", "")) or "").strip()

    profile = _get_account_profile(directorate) if directorate else None
    existing_user = profile.user if profile else None

    if "username" in data:
        username_value = data.get("username")
    elif existing_user is not None:
        username_value = existing_user.username
    else:
        username_value = ""
    username = str(username_value or "").strip()

    if not name:
        errors.append("Directorate name is required.")
    elif len(name) > 255:
        errors.append("Directorate name must be 255 characters or fewer.")

    if len(code) > 20:
        errors.append("Directorate code must be 20 characters or fewer.")

    if name:
        duplicate_names = Directorate.objects.filter(name__iexact=name)
        if directorate is not None:
            duplicate_names = duplicate_names.exclude(pk=directorate.pk)
        if duplicate_names.exists():
            errors.append("A directorate with this name already exists.")

    if code:
        duplicate_codes = Directorate.objects.filter(code__iexact=code)
        if directorate is not None:
            duplicate_codes = duplicate_codes.exclude(pk=directorate.pk)
        if duplicate_codes.exists():
            errors.append("A directorate with this code already exists.")

    if not username:
        errors.append("Directorate username is required.")
    elif not USERNAME_RE.match(username):
        errors.append(
            "Username must be 3-150 characters using letters, numbers, _, ., @, +, or -."
        )
    else:
        duplicate_users = User.objects.filter(username__iexact=username)
        if existing_user is not None:
            duplicate_users = duplicate_users.exclude(pk=existing_user.pk)
        if duplicate_users.exists():
            errors.append(f"Username '{username}' is already in use.")

    return name, code, username, profile, errors


class DirectorateAccountListAPIView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        directorates = Directorate.objects.annotate(
            total_employees=Count("employees", distinct=True),
            total_visits=Count("foreign_visits", distinct=True),
        ).prefetch_related(
            Prefetch(
                "users",
                queryset=UserProfile.objects.select_related("user")
                .filter(role="DIRECTORATE")
                .order_by("id"),
                to_attr="directorate_profiles",
            )
        ).order_by("-id")

        data = [
            _serialize_directorate(
                directorate,
                employee_count=directorate.total_employees,
                visit_count=directorate.total_visits,
            )
            for directorate in directorates
        ]
        return Response(data)

    def post(self, request):
        name, code, username, _profile, errors = _validate_common_fields(
            request.data
        )

        password = str(request.data.get("password", "") or "")
        if not password:
            errors.append("Temporary password is required.")
        else:
            errors.extend(_validate_password_list(password))

        if errors:
            return Response({"errors": errors}, status=400)

        final_code = code.upper() if code else _generate_code(name)

        try:
            with transaction.atomic():
                directorate = Directorate.objects.create(
                    name=name,
                    code=final_code,
                    email=username,
                    username_ref=username,
                    is_active=True,
                )
                user = User.objects.create_user(
                    username=username,
                    email=username if "@" in username else "",
                    password=password,
                )
                profile = UserProfile(
                    user=user,
                    role="DIRECTORATE",
                    directorate=directorate,
                )
                profile.save()

                log_activity(
                    user=request.user,
                    action="CREATE_DIRECTORATE",
                    model_name="Directorate",
                    object_id=directorate.id,
                    description=(
                        f"Created Directorate account '@{username}' "
                        f"for {directorate.name}."
                    ),
                )
        except ValidationError as exc:
            messages = getattr(exc, "messages", None) or [str(exc)]
            return Response({"errors": messages}, status=400)

        return Response(_serialize_directorate(directorate), status=201)


class DirectorateAccountDetailAPIView(APIView):
    permission_classes = [IsAdmin]

    def get_directorate(self, pk):
        return (
            Directorate.objects.annotate(
                total_employees=Count("employees", distinct=True),
                total_visits=Count("foreign_visits", distinct=True),
            )
            .filter(pk=pk)
            .first()
        )

    def get(self, request, pk):
        directorate = self.get_directorate(pk)
        if directorate is None:
            return Response(
                {"error": "Directorate not found"},
                status=404,
            )
        return Response(
            _serialize_directorate(
                directorate,
                employee_count=directorate.total_employees,
                visit_count=directorate.total_visits,
            )
        )

    def put(self, request, pk):
        return self._update(request, pk)

    def patch(self, request, pk):
        return self._update(request, pk)

    def _update(self, request, pk):
        directorate = Directorate.objects.filter(pk=pk).first()
        if directorate is None:
            return Response(
                {"error": "Directorate not found"},
                status=404,
            )

        data = request.data
        profile = _get_account_profile(directorate)
        existing_user = profile.user if profile else None

        update_identity = any(
            key in data for key in ("name", "code", "username")
        )
        name, code, username, profile, errors = _validate_common_fields(
            data,
            directorate=directorate,
        ) if update_identity else (
            directorate.name,
            directorate.code,
            existing_user.username if existing_user else "",
            profile,
            [],
        )

        if "is_active" in data:
            try:
                requested_active = _parse_boolean(data.get("is_active"))
            except ValueError:
                errors.append("Invalid active status value.")
                requested_active = directorate.is_active
        else:
            requested_active = None

        if errors:
            return Response({"errors": errors}, status=400)

        old_name = directorate.name

        try:
            with transaction.atomic():
                if update_identity:
                    final_code = (
                        code.upper()
                        if code
                        else _generate_code(name, exclude_id=directorate.pk)
                    )
                    directorate.name = name
                    directorate.code = final_code
                    if name != old_name:
                        directorate.foreign_visits.update(
                            sending_office=name
                        )

                if requested_active is not None:
                    directorate.is_active = requested_active
                    if existing_user is not None:
                        existing_user.is_active = requested_active
                        existing_user.save(update_fields=["is_active"])

                if update_identity:
                    directorate.email = username
                    directorate.username_ref = username
                directorate.save()

                if update_identity and existing_user is not None:
                    existing_user.username = username
                    if "@" in username:
                        existing_user.email = username
                        existing_user.save(update_fields=["username", "email"])
                    else:
                        existing_user.save(update_fields=["username"])

                if update_identity and requested_active is not None:
                    action = "UPDATE_DIRECTORATE"
                    status_text = (
                        "activated" if requested_active else "deactivated"
                    )
                    description = (
                        f"Updated Directorate '{directorate.name}' and "
                        f"{status_text} its account."
                    )
                elif update_identity:
                    action = "UPDATE_DIRECTORATE"
                    description = f"Updated Directorate '{directorate.name}'"
                elif requested_active is not None:
                    action = (
                        "ACTIVATE_DIRECTORATE"
                        if requested_active
                        else "DEACTIVATE_DIRECTORATE"
                    )
                    description = (
                        ("Activated" if requested_active else "Deactivated")
                        + f" Directorate account for '{directorate.name}'."
                    )
                else:
                    action = "UPDATE_DIRECTORATE"
                    description = f"Updated Directorate '{directorate.name}'"

                log_activity(
                    user=request.user,
                    action=action,
                    model_name="Directorate",
                    object_id=directorate.id,
                    description=description,
                )
        except ValidationError as exc:
            messages = getattr(exc, "messages", None) or [str(exc)]
            return Response({"errors": messages}, status=400)

        return Response(_serialize_directorate(directorate))

    def delete(self, request, pk):
        directorate = Directorate.objects.filter(pk=pk).first()
        if directorate is None:
            return Response(
                {"error": "Directorate not found"},
                status=404,
            )

        if (
            directorate.employees.exists()
            or directorate.foreign_visits.exists()
        ):
            return Response(
                {
                    "error": (
                        "Cannot delete this directorate because it has "
                        "assigned employees or foreign visit records."
                    )
                },
                status=409,
            )

        try:
            with transaction.atomic():
                directorate_id = directorate.id
                directorate_name = directorate.name
                users = list(
                    directorate.users.values_list("user_id", flat=True)
                )

                if users:
                    User.objects.filter(pk__in=users).delete()

                from .models import Branch, Department, SubBranch

                SubBranch.objects.filter(branch__department__directorate=directorate).delete()
                Branch.objects.filter(department__directorate=directorate).delete()
                Department.objects.filter(directorate=directorate).delete()
                directorate.delete()

                log_activity(
                    user=request.user,
                    action="DELETE_DIRECTORATE",
                    model_name="Directorate",
                    object_id=directorate_id,
                    description=(
                        f"Deleted Directorate account '{directorate_name}'."
                    ),
                )
        except ProtectedError:
            return Response(
                {
                    "error": (
                        "Cannot delete this directorate because it has "
                        "assigned employees, foreign visit records, or "
                        "user profiles."
                    )
                },
                status=409,
            )

        return Response(status=204)


class DirectoratePasswordResetAPIView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, pk):
        directorate = Directorate.objects.filter(pk=pk).first()
        if directorate is None:
            return Response(
                {"error": "Directorate not found"},
                status=404,
            )

        profile = _get_account_profile(directorate)
        if profile is None:
            return Response(
                {"error": "No user account is linked to this directorate."},
                status=404,
            )

        new_password = str(request.data.get("new_password", "") or "")
        confirm_password = str(
            request.data.get("confirm_password", new_password) or ""
        )
        errors = []

        if not new_password:
            errors.append("New password is required.")
        if new_password != confirm_password:
            errors.append("New password and confirmation do not match.")
        if new_password:
            errors.extend(_validate_password_list(new_password))

        if errors:
            return Response({"errors": errors}, status=400)

        user = profile.user
        user.set_password(new_password)
        user.save(update_fields=["password"])

        log_activity(
            user=request.user,
            action="RESET_PASSWORD",
            model_name="Directorate",
            object_id=directorate.id,
            description=(
                f"Admin reset password for Directorate "
                f"'{directorate.name}' (@{user.username})."
            ),
        )

        return Response({"message": "Password reset successfully."})
