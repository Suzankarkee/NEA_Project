import re

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.db import transaction
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity

from .models import Branch, Department, Directorate, Employee, SubBranch, UserProfile
from .permissions import IsAdmin, get_user_profile

User = get_user_model()
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.@-]{3,150}$")


def serialize_user_account(user):
    profile = get_user_profile(user)
    role = "ADMIN" if user.is_superuser else (profile.role if profile else "")
    return {
        "id": user.id,
        "username": user.username,
        "is_active": user.is_active,
        "is_superuser": user.is_superuser,
        "role": role,
        "directorate": profile.directorate_id if profile else None,
        "directorate_name": profile.directorate.name if (profile and profile.directorate_id) else "",
        "department": profile.department_id if profile else None,
        "department_name": profile.department.name if (profile and profile.department_id) else "",
        "branch": profile.branch_id if profile else None,
        "branch_name": profile.branch.name if (profile and profile.branch_id) else "",
        "sub_branch": profile.sub_branch_id if profile else None,
        "sub_branch_name": profile.sub_branch.name if (profile and profile.sub_branch_id) else "",
        "full_name": (profile.full_name if profile else "") or user.get_full_name(),
        "designation": profile.designation if profile else "",
        "email": (profile.email if profile else "") or user.email,
        "phone": profile.phone if profile else "",
        "employee": profile.employee_id if profile else None,
        "employee_eid": profile.employee.employee_id if (profile and profile.employee_id) else "",
        "can_manage_employees": profile.can_manage_employees if profile else True,
        "can_manage_visits": profile.can_manage_visits if profile else True,
        "can_export_reports": profile.can_export_reports if profile else True,
        "can_manage_org": profile.can_manage_org if profile else user.is_superuser,
        "date_joined": user.date_joined.isoformat() if user.date_joined else None,
    }


def _resolve_org_ids(data, existing=None):
    def _int_or_none(key):
        if key not in data:
            return getattr(existing, f"{key}_id", None) if existing else None
        val = data.get(key)
        if val in (None, "", "null"):
            return None
        return int(val) if str(val).isdigit() else None

    dir_id = _int_or_none("directorate")
    dept_id = _int_or_none("department")
    branch_id = _int_or_none("branch")
    sub_id = _int_or_none("sub_branch")

    if sub_id:
        sb = SubBranch.objects.select_related("branch__department").filter(pk=sub_id).first()
        if not sb:
            raise ValidationError("Selected Sub Branch does not exist.")
        branch_id = sb.branch_id
        dept_id = sb.branch.department_id
        dir_id = sb.branch.department.directorate_id
    elif branch_id:
        br = Branch.objects.select_related("department").filter(pk=branch_id).first()
        if not br:
            raise ValidationError("Selected Branch does not exist.")
        dept_id = br.department_id
        dir_id = br.department.directorate_id
    elif dept_id:
        dept = Department.objects.filter(pk=dept_id).first()
        if not dept:
            raise ValidationError("Selected Department does not exist.")
        dir_id = dept.directorate_id
    elif dir_id and not Directorate.objects.filter(pk=dir_id).exists():
        raise ValidationError("Selected Directorate does not exist.")

    return dir_id, dept_id, branch_id, sub_id


class UserAccountListAPIView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        users = User.objects.select_related(
            "profile",
            "profile__directorate",
            "profile__department",
            "profile__branch",
            "profile__sub_branch",
            "profile__employee__identity",
        ).order_by("-id")
        return Response([serialize_user_account(u) for u in users])

    def post(self, request):
        data = request.data
        username = str(data.get("username", "") or "").strip()
        password = str(data.get("password", "") or "")
        role = str(data.get("role", "DIRECTORATE") or "DIRECTORATE").strip().upper()
        full_name = str(data.get("full_name", "") or "").strip()
        designation = str(data.get("designation", "") or "").strip()
        email = str(data.get("email", "") or "").strip()
        phone = str(data.get("phone", "") or "").strip()

        if not username or not USERNAME_RE.match(username):
            return Response({"error": "Valid username (3-150 chars) is required."}, status=400)
        if User.objects.filter(username__iexact=username).exists():
            return Response({"error": f"Username '{username}' is already in use."}, status=400)
        if not password:
            return Response({"error": "Password is required."}, status=400)
        try:
            validate_password(password)
        except ValidationError as exc:
            return Response({"errors": list(exc.messages)}, status=400)

        try:
            dir_id, dept_id, branch_id, sub_id = _resolve_org_ids(data)
        except ValidationError as exc:
            return Response({"error": exc.message}, status=400)

        if role == "ADMIN":
            dir_id = dept_id = branch_id = sub_id = None
        elif not dir_id:
            return Response({"error": "A Directorate is required for non-Admin users."}, status=400)

        emp_id = data.get("employee")
        employee = Employee.objects.filter(pk=int(emp_id)).first() if str(emp_id or "").isdigit() else None

        try:
            with transaction.atomic():
                user = User.objects.create_user(
                    username=username,
                    password=password,
                    email=email,
                    first_name=full_name.split(" ")[0] if full_name else "",
                    last_name=" ".join(full_name.split(" ")[1:]) if full_name else "",
                )
                UserProfile.objects.create(
                    user=user,
                    role=role,
                    directorate_id=dir_id,
                    department_id=dept_id,
                    branch_id=branch_id,
                    sub_branch_id=sub_id,
                    full_name=full_name,
                    designation=designation,
                    email=email,
                    phone=phone,
                    employee=employee,
                    can_manage_employees=bool(data.get("can_manage_employees", True)),
                    can_manage_visits=bool(data.get("can_manage_visits", True)),
                    can_export_reports=bool(data.get("can_export_reports", True)),
                    can_manage_org=bool(data.get("can_manage_org", role == "ADMIN")),
                )
        except ValidationError as exc:
            return Response({"error": "; ".join(exc.messages)}, status=400)

        log_activity(
            user=request.user,
            action="CREATE_USER",
            model_name="User",
            object_id=user.id,
            description=f"Created user account {user.username} ({role})",
        )
        return Response(serialize_user_account(user), status=201)


class UserAccountDetailAPIView(APIView):
    permission_classes = [IsAdmin]

    def patch(self, request, pk):
        user = User.objects.select_related("profile").filter(pk=pk).first()
        if not user:
            return Response({"error": "User not found."}, status=404)
        profile = get_user_profile(user)
        data = request.data

        if "username" in data:
            username = str(data.get("username") or "").strip()
            if not username or not USERNAME_RE.match(username):
                return Response({"error": "Valid username is required."}, status=400)
            if User.objects.filter(username__iexact=username).exclude(pk=user.pk).exists():
                return Response({"error": f"Username '{username}' is already in use."}, status=400)
            user.username = username

        if "is_active" in data:
            user.is_active = bool(data.get("is_active"))

        if "email" in data:
            user.email = str(data.get("email") or "").strip()

        if "full_name" in data:
            fn = str(data.get("full_name") or "").strip()
            user.first_name = fn.split(" ")[0] if fn else ""
            user.last_name = " ".join(fn.split(" ")[1:]) if fn else ""

        user.save()

        if profile is not None:
            role = str(data.get("role", profile.role) or profile.role).strip().upper()
            try:
                dir_id, dept_id, branch_id, sub_id = _resolve_org_ids(data, existing=profile)
            except ValidationError as exc:
                return Response({"error": exc.message}, status=400)
            if role == "ADMIN":
                dir_id = dept_id = branch_id = sub_id = None
            elif not dir_id:
                return Response({"error": "Directorate is required for non-Admin users."}, status=400)

            profile.role = role
            profile.directorate_id = dir_id
            profile.department_id = dept_id
            profile.branch_id = branch_id
            profile.sub_branch_id = sub_id
            for field in ("full_name", "designation", "email", "phone"):
                if field in data:
                    setattr(profile, field, str(data.get(field) or "").strip())
            for perm in ("can_manage_employees", "can_manage_visits", "can_export_reports", "can_manage_org"):
                if perm in data:
                    setattr(profile, perm, bool(data.get(perm)))
            if "employee" in data:
                emp_id = data.get("employee")
                profile.employee_id = int(emp_id) if str(emp_id or "").isdigit() else None
            try:
                profile.save()
            except ValidationError as exc:
                return Response({"error": "; ".join(exc.messages)}, status=400)

        log_activity(
            user=request.user,
            action="UPDATE_USER",
            model_name="User",
            object_id=user.id,
            description=f"Updated user account {user.username}",
        )
        return Response(serialize_user_account(user))

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        user = User.objects.filter(pk=pk).first()
        if not user:
            return Response({"error": "User not found."}, status=404)
        if user.pk == request.user.pk:
            return Response({"error": "You cannot delete your own account."}, status=400)
        username = user.username
        user.delete()
        log_activity(
            user=request.user,
            action="DELETE_USER",
            model_name="User",
            object_id=pk,
            description=f"Deleted user account {username}",
        )
        return Response({"message": "User deleted."})


class UserAccountResetPasswordAPIView(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, pk):
        user = User.objects.filter(pk=pk).first()
        if not user:
            return Response({"error": "User not found."}, status=404)
        new_password = str(request.data.get("new_password", "") or "")
        confirm_password = str(request.data.get("confirm_password", "") or "")
        if not new_password or new_password != confirm_password:
            return Response({"error": "Passwords are required and must match."}, status=400)
        try:
            validate_password(new_password, user=user)
        except ValidationError as exc:
            return Response({"errors": list(exc.messages)}, status=400)
        user.set_password(new_password)
        user.save()
        log_activity(
            user=request.user,
            action="RESET_PASSWORD",
            model_name="User",
            object_id=user.id,
            description=f"Reset password for user {user.username}",
        )
        return Response({"message": "Password reset successfully."})
