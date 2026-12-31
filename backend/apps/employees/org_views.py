import re

from django.contrib.auth.models import User
from django.db import transaction
from django.db.models import Count, Q
from django.db.models.deletion import ProtectedError
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity

from .bulk_import import parse_import_source, run_bulk_import

from .models import (
    Branch,
    Department,
    Directorate,
    SubBranch,
    UserProfile,
)
from .permissions import IsAdmin, IsAdminOrDirectorate, get_user_profile


_NEA_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@nea\.org\.np$", re.IGNORECASE)


def _validate_nea_email(email):
    cleaned = str(email or "").strip()
    if not cleaned:
        return "", None
    if not _NEA_EMAIL_RE.match(cleaned):
        return None, "Official email must end with @nea.org.np (e.g. office@nea.org.np)."
    return cleaned.lower(), None


def _is_central_admin(user):
    if user.is_superuser:
        return True
    profile = get_user_profile(user)
    return profile is not None and profile.role == "ADMIN" and profile.directorate_id is None


def _scoped_directorate_id(user):
    if _is_central_admin(user):
        return None
    profile = get_user_profile(user)
    return profile.directorate_id if profile else -1


def _generate_dir_code(name, exclude_id=None):
    words = re.findall(r"[A-Za-z0-9]+", name or "")
    base = "".join(word[0] for word in words).upper()[:6] or "DIR"
    qs = Directorate.objects.all()
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    code = base
    suffix = 2
    while qs.filter(code__iexact=code).exists():
        suffix_text = str(suffix)
        code = base[: max(1, 20 - len(suffix_text))] + suffix_text
        suffix += 1
    return code


def _annotated_count(obj, attr, relation_name):
    if hasattr(obj, attr):
        return getattr(obj, attr)
    return getattr(obj, relation_name).count()


def _relation_count(obj, attr, relation_name, **filters):
    if hasattr(obj, attr):
        return getattr(obj, attr)
    return getattr(obj, relation_name).filter(**filters).count()


def _serialize_directorate(d):
    department_count = getattr(d, "department_count", None)
    if department_count is None:
        department_count = d.departments.count()
    return {
        "id": d.id,
        "name": d.name,
        "code": d.code,
        "email": d.email,
        "username_ref": d.username_ref,
        "sort_order": d.sort_order,
        "is_active": d.is_active,
        "department_count": department_count,
        "employee_count": _annotated_count(d, "employee_count", "employees"),
        "visit_count": _annotated_count(d, "visit_count", "foreign_visits"),
    }


def _serialize_department(dept):
    return {
        "id": dept.id,
        "directorate": dept.directorate_id,
        "directorate_name": dept.directorate.name,
        "name": dept.name,
        "code": dept.code,
        "unit_type": dept.unit_type,
        "email": dept.email,
        "sort_order": dept.sort_order,
        "is_active": dept.is_active,
        "branch_count": _relation_count(dept, "branch_count", "branches"),
        "employee_count": _relation_count(dept, "employee_count", "employees"),
    }


def _serialize_branch(br):
    dept = br.department
    return {
        "id": br.id,
        "department": dept.id,
        "department_name": dept.name,
        "directorate": dept.directorate_id,
        "directorate_name": dept.directorate.name,
        "name": br.name,
        "code": br.code,
        "email": br.email,
        "sort_order": br.sort_order,
        "is_active": br.is_active,
        "sub_branch_count": _relation_count(br, "sub_branch_count", "sub_branches"),
        "employee_count": _relation_count(br, "employee_count", "employees"),
    }


def _serialize_sub_branch(sb):
    br = sb.branch
    dept = br.department
    return {
        "id": sb.id,
        "branch": br.id,
        "branch_name": br.name,
        "department": dept.id,
        "department_name": dept.name,
        "directorate": dept.directorate_id,
        "directorate_name": dept.directorate.name,
        "name": sb.name,
        "code": sb.code,
        "email": sb.email,
        "sort_order": sb.sort_order,
        "is_active": sb.is_active,
        "employee_count": _relation_count(sb, "employee_count", "employees"),
    }


class OrgDirectorateListAPIView(APIView):
    def get_permissions(self):
        if self.request.method == "GET":
            return [IsAdminOrDirectorate()]
        return [IsAdmin()]

    def get(self, request):
        qs = Directorate.objects.annotate(
            department_count=Count("departments", distinct=True),
            employee_count=Count("employees", distinct=True),
            visit_count=Count("foreign_visits", distinct=True),
        )
        # Note: when ?scope=all is passed (e.g. for "Another Office" sending unit dropdown),
        # Directorate users can list all active NEA directorates to pick a sending office.
        if request.query_params.get("scope") != "all":
            dir_id = _scoped_directorate_id(request.user)
            if dir_id is not None:
                qs = qs.filter(id=dir_id)

        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(email__icontains=search)
            )
        if request.query_params.get("active_only") in ("1", "true", "yes"):
            qs = qs.filter(is_active=True)
        return Response(
            [
                _serialize_directorate(d)
                for d in qs.order_by("sort_order", "name")
            ]
        )

    def post(self, request):
        name = str(request.data.get("name", "") or "").strip()
        code = str(request.data.get("code", "") or "").strip().upper()
        email, email_err = _validate_nea_email(request.data.get("email", ""))
        if email_err:
            return Response({"error": email_err}, status=400)
        if not name:
            return Response({"error": "Directorate name is required."}, status=400)
        if Directorate.objects.filter(name__iexact=name).exists():
            return Response({"error": "A directorate with this name already exists."}, status=400)
        if code and Directorate.objects.filter(code__iexact=code).exists():
            return Response({"error": "A directorate with this code already exists."}, status=400)
        final_code = code or _generate_dir_code(name)
        d = Directorate.objects.create(
            name=name,
            code=final_code,
            email=email,
            username_ref=email,
            is_active=bool(request.data.get("is_active", True)),
        )
        log_activity(
            user=request.user,
            action="CREATE_DIRECTORATE",
            model_name="Directorate",
            object_id=d.id,
            description=f"Created directorate {d.name}",
        )
        return Response(_serialize_directorate(d), status=201)


class OrgDirectorateDetailAPIView(APIView):
    permission_classes = [IsAdmin]

    def get(self, request, pk):
        d = Directorate.objects.filter(pk=pk).first()
        if not d:
            return Response({"error": "Directorate not found."}, status=404)
        return Response(_serialize_directorate(d))

    def patch(self, request, pk):
        d = Directorate.objects.filter(pk=pk).first()
        if not d:
            return Response({"error": "Directorate not found."}, status=404)
        if "name" in request.data:
            name = str(request.data.get("name") or "").strip()
            if not name:
                return Response({"error": "Directorate name is required."}, status=400)
            if Directorate.objects.filter(name__iexact=name).exclude(pk=pk).exists():
                return Response({"error": "A directorate with this name already exists."}, status=400)
            d.name = name
        if "code" in request.data:
            code = str(request.data.get("code") or "").strip().upper()
            if code and Directorate.objects.filter(code__iexact=code).exclude(pk=pk).exists():
                return Response({"error": "A directorate with this code already exists."}, status=400)
            if code:
                d.code = code
        if "email" in request.data:
            email, email_err = _validate_nea_email(request.data.get("email"))
            if email_err:
                return Response({"error": email_err}, status=400)
            d.email = email
        if "is_active" in request.data:
            d.is_active = bool(request.data.get("is_active"))
        d.save()
        if "is_active" in request.data:
            User.objects.filter(
                profile__directorate=d,
                profile__role="DIRECTORATE",
            ).update(is_active=d.is_active)
        log_activity(
            user=request.user,
            action="UPDATE_DIRECTORATE",
            model_name="Directorate",
            object_id=d.id,
            description=f"Updated directorate {d.name}",
        )
        return Response(_serialize_directorate(d))

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        d = Directorate.objects.filter(pk=pk).first()
        if not d:
            return Response({"error": "Directorate not found."}, status=404)
        if d.employees.exists() or d.foreign_visits.exists() or d.sent_foreign_visits.exists():
            return Response(
                {"error": "Cannot delete directorate because it has assigned employees or foreign visit records."},
                status=400,
            )
        name = d.name
        try:
            with transaction.atomic():
                user_ids = list(d.users.values_list("user_id", flat=True))
                if user_ids:
                    User.objects.filter(pk__in=user_ids).delete()
                SubBranch.objects.filter(
                    branch__department__directorate=d
                ).delete()
                Branch.objects.filter(department__directorate=d).delete()
                Department.objects.filter(directorate=d).delete()
                d.delete()
        except ProtectedError:
            return Response(
                {"error": "Cannot delete directorate because it has linked employees, users, or visits."},
                status=400,
            )
        log_activity(
            user=request.user,
            action="DELETE_DIRECTORATE",
            model_name="Directorate",
            object_id=pk,
            description=f"Deleted directorate {name}",
        )
        return Response({"message": "Directorate deleted."})


class OrgDepartmentListAPIView(APIView):
    def get_permissions(self):
        return [IsAdminOrDirectorate()]

    def get(self, request):
        qs = (
            Department.objects.select_related("directorate")
            .annotate(
                branch_count=Count("branches", distinct=True),
                employee_count=Count("employees", distinct=True),
            )
        )
        if request.query_params.get("scope") != "all":
            dir_id = _scoped_directorate_id(request.user)
            if dir_id is not None:
                qs = qs.filter(directorate_id=dir_id)

        directorate_param = (request.query_params.get("directorate") or "").strip()
        if directorate_param.isdigit():
            qs = qs.filter(directorate_id=int(directorate_param))
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(email__icontains=search)
                | Q(directorate__name__icontains=search)
            )
        if request.query_params.get("active_only") in ("1", "true", "yes"):
            qs = qs.filter(is_active=True)
        return Response(
            [
                _serialize_department(dept)
                for dept in qs.order_by("directorate__name", "sort_order", "name")
            ]
        )

    def post(self, request):
        scoped_dir_id = _scoped_directorate_id(request.user)
        directorate_id = scoped_dir_id if scoped_dir_id is not None else request.data.get("directorate")
        name = str(request.data.get("name", "") or "").strip()
        if not directorate_id or not str(directorate_id).isdigit():
            return Response({"error": "Directorate is required."}, status=400)
        if not name:
            return Response({"error": "Department name is required."}, status=400)
        directorate = Directorate.objects.filter(pk=int(directorate_id)).first()
        if not directorate:
            return Response({"error": "Directorate not found."}, status=404)
        if Department.objects.filter(
            directorate_id=directorate.id,
            name__iexact=name,
        ).exists():
            return Response({"error": "This department already exists under the selected directorate."}, status=400)
        email, email_err = _validate_nea_email(request.data.get("email", ""))
        if email_err:
            return Response({"error": email_err}, status=400)
        dept = Department.objects.create(
            directorate=directorate,
            name=name,
            code=str(request.data.get("code", "") or "").strip(),
            unit_type=str(request.data.get("unit_type", "DEPARTMENT") or "DEPARTMENT").upper(),
            email=email,
            is_active=bool(request.data.get("is_active", True)),
        )
        log_activity(
            user=request.user,
            action="CREATE_DEPARTMENT",
            model_name="Department",
            object_id=dept.id,
            description=f"Created department {dept.name}",
        )
        return Response(_serialize_department(dept), status=201)


class OrgDepartmentDetailAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def patch(self, request, pk):
        dept = (
            Department.objects.select_related("directorate")
            .filter(pk=pk)
            .first()
        )
        if not dept:
            return Response({"error": "Department not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and dept.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this department."}, status=403)
        if scoped_dir_id is None and "directorate" in request.data and str(request.data.get("directorate")).isdigit():
            new_directorate = Directorate.objects.filter(
                pk=int(request.data.get("directorate"))
            ).first()
            if not new_directorate:
                return Response({"error": "Directorate not found."}, status=404)
            dept.directorate = new_directorate
        if "name" in request.data:
            name = str(request.data.get("name") or "").strip()
            if not name:
                return Response({"error": "Department name is required."}, status=400)
            if Department.objects.filter(
                directorate_id=dept.directorate_id,
                name__iexact=name,
            ).exclude(pk=pk).exists():
                return Response({"error": "This department already exists under the selected directorate."}, status=400)
            dept.name = name
        if "code" in request.data:
            dept.code = str(request.data.get("code") or "").strip()
        if "unit_type" in request.data:
            dept.unit_type = str(request.data.get("unit_type") or "DEPARTMENT").upper()
        if "email" in request.data:
            email, email_err = _validate_nea_email(request.data.get("email"))
            if email_err:
                return Response({"error": email_err}, status=400)
            dept.email = email
        if "is_active" in request.data:
            dept.is_active = bool(request.data.get("is_active"))
        dept.save()
        log_activity(
            user=request.user,
            action="UPDATE_DEPARTMENT",
            model_name="Department",
            object_id=dept.id,
            description=f"Updated department {dept.name}",
        )
        return Response(_serialize_department(dept))

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        dept = Department.objects.filter(pk=pk).first()
        if not dept:
            return Response({"error": "Department not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and dept.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this department."}, status=403)
        if (
            dept.employees.exists()
            or dept.assigned_foreign_visits.exists()
            or dept.sent_foreign_visits.exists()
        ):
            return Response({"error": "Cannot delete department with linked employees or visits."}, status=400)
        name = dept.name
        try:
            with transaction.atomic():
                UserProfile.objects.filter(
                    sub_branch__branch__department=dept
                ).update(sub_branch=None)
                UserProfile.objects.filter(branch__department=dept).update(branch=None)
                UserProfile.objects.filter(department=dept).update(department=None)
                SubBranch.objects.filter(branch__department=dept).delete()
                Branch.objects.filter(department=dept).delete()
                dept.delete()
        except ProtectedError:
            return Response({"error": "Cannot delete department with linked branches, employees, or visits."}, status=400)
        log_activity(
            user=request.user,
            action="DELETE_DEPARTMENT",
            model_name="Department",
            object_id=pk,
            description=f"Deleted department {name}",
        )
        return Response({"message": "Department deleted."})


class OrgBranchListAPIView(APIView):
    def get_permissions(self):
        return [IsAdminOrDirectorate()]

    def get(self, request):
        qs = (
            Branch.objects.select_related("department", "department__directorate")
            .annotate(
                sub_branch_count=Count("sub_branches", distinct=True),
                employee_count=Count("employees", distinct=True),
            )
        )
        if request.query_params.get("scope") != "all":
            dir_id = _scoped_directorate_id(request.user)
            if dir_id is not None:
                qs = qs.filter(department__directorate_id=dir_id)

        directorate_param = (request.query_params.get("directorate") or "").strip()
        if directorate_param.isdigit():
            qs = qs.filter(department__directorate_id=int(directorate_param))
        department_param = (request.query_params.get("department") or "").strip()
        if department_param.isdigit():
            qs = qs.filter(department_id=int(department_param))
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(email__icontains=search)
                | Q(department__name__icontains=search)
            )
        if request.query_params.get("active_only") in ("1", "true", "yes"):
            qs = qs.filter(is_active=True)
        return Response(
            [
                _serialize_branch(br)
                for br in qs.order_by("department__name", "sort_order", "name")
            ]
        )

    def post(self, request):
        department_id = request.data.get("department")
        name = str(request.data.get("name", "") or "").strip()
        if not department_id or not str(department_id).isdigit():
            return Response({"error": "Department is required."}, status=400)
        dept = (
            Department.objects.select_related("directorate")
            .filter(pk=int(department_id))
            .first()
        )
        if not dept:
            return Response({"error": "Department not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and dept.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this department."}, status=403)
        if not name:
            return Response({"error": "Branch / Office name is required."}, status=400)
        if Branch.objects.filter(
            department_id=dept.id,
            name__iexact=name,
        ).exists():
            return Response({"error": "This branch already exists under the selected department."}, status=400)
        email, email_err = _validate_nea_email(request.data.get("email", ""))
        if email_err:
            return Response({"error": email_err}, status=400)
        br = Branch.objects.create(
            department=dept,
            name=name,
            code=str(request.data.get("code", "") or "").strip(),
            email=email,
            is_active=bool(request.data.get("is_active", True)),
        )
        log_activity(
            user=request.user,
            action="CREATE_BRANCH",
            model_name="Branch",
            object_id=br.id,
            description=f"Created branch {br.name}",
        )
        return Response(_serialize_branch(br), status=201)


class OrgBranchDetailAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def patch(self, request, pk):
        br = (
            Branch.objects.select_related("department", "department__directorate")
            .filter(pk=pk)
            .first()
        )
        if not br:
            return Response({"error": "Branch not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and br.department.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this branch."}, status=403)
        if "department" in request.data and str(request.data.get("department")).isdigit():
            new_dept = (
                Department.objects.select_related("directorate")
                .filter(pk=int(request.data.get("department")))
                .first()
            )
            if not new_dept or (scoped_dir_id is not None and new_dept.directorate_id != scoped_dir_id):
                return Response({"error": "Invalid target department."}, status=403)
            br.department = new_dept
        if "name" in request.data:
            name = str(request.data.get("name") or "").strip()
            if not name:
                return Response({"error": "Branch name is required."}, status=400)
            if Branch.objects.filter(
                department_id=br.department_id,
                name__iexact=name,
            ).exclude(pk=pk).exists():
                return Response({"error": "This branch already exists under the selected department."}, status=400)
            br.name = name
        if "code" in request.data:
            br.code = str(request.data.get("code") or "").strip()
        if "email" in request.data:
            email, email_err = _validate_nea_email(request.data.get("email"))
            if email_err:
                return Response({"error": email_err}, status=400)
            br.email = email
        if "is_active" in request.data:
            br.is_active = bool(request.data.get("is_active"))
        br.save()
        br = (
            Branch.objects.select_related("department", "department__directorate")
            .get(pk=br.pk)
        )
        log_activity(
            user=request.user,
            action="UPDATE_BRANCH",
            model_name="Branch",
            object_id=br.id,
            description=f"Updated branch {br.name}",
        )
        return Response(_serialize_branch(br))

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        br = (
            Branch.objects.select_related("department", "department__directorate")
            .filter(pk=pk)
            .first()
        )
        if not br:
            return Response({"error": "Branch not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and br.department.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this branch."}, status=403)
        if (
            br.employees.exists()
            or br.assigned_foreign_visits.exists()
            or br.sent_foreign_visits.exists()
        ):
            return Response({"error": "Cannot delete branch with linked employees or visits."}, status=400)
        name = br.name
        try:
            with transaction.atomic():
                UserProfile.objects.filter(sub_branch__branch=br).update(sub_branch=None)
                UserProfile.objects.filter(branch=br).update(branch=None)
                SubBranch.objects.filter(branch=br).delete()
                br.delete()
        except ProtectedError:
            return Response({"error": "Cannot delete branch with linked sub-branches, employees, or visits."}, status=400)
        log_activity(
            user=request.user,
            action="DELETE_BRANCH",
            model_name="Branch",
            object_id=pk,
            description=f"Deleted branch {name}",
        )
        return Response({"message": "Branch deleted."})


class OrgSubBranchListAPIView(APIView):
    def get_permissions(self):
        return [IsAdminOrDirectorate()]

    def get(self, request):
        qs = (
            SubBranch.objects.select_related(
                "branch",
                "branch__department",
                "branch__department__directorate",
            )
            .annotate(employee_count=Count("employees", distinct=True))
        )
        if request.query_params.get("scope") != "all":
            dir_id = _scoped_directorate_id(request.user)
            if dir_id is not None:
                qs = qs.filter(branch__department__directorate_id=dir_id)

        directorate_param = (request.query_params.get("directorate") or "").strip()
        if directorate_param.isdigit():
            qs = qs.filter(branch__department__directorate_id=int(directorate_param))
        department_param = (request.query_params.get("department") or "").strip()
        if department_param.isdigit():
            qs = qs.filter(branch__department_id=int(department_param))
        branch_param = (request.query_params.get("branch") or "").strip()
        if branch_param.isdigit():
            qs = qs.filter(branch_id=int(branch_param))
        search = (request.query_params.get("search") or "").strip()
        if search:
            qs = qs.filter(
                Q(name__icontains=search)
                | Q(code__icontains=search)
                | Q(email__icontains=search)
                | Q(branch__name__icontains=search)
            )
        if request.query_params.get("active_only") in ("1", "true", "yes"):
            qs = qs.filter(is_active=True)
        return Response(
            [
                _serialize_sub_branch(sb)
                for sb in qs.order_by("branch__name", "sort_order", "name")
            ]
        )

    def post(self, request):
        branch_id = request.data.get("branch")
        name = str(request.data.get("name", "") or "").strip()
        if not branch_id or not str(branch_id).isdigit():
            return Response({"error": "Branch is required."}, status=400)
        br = (
            Branch.objects.select_related("department", "department__directorate")
            .filter(pk=int(branch_id))
            .first()
        )
        if not br:
            return Response({"error": "Branch not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and br.department.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this branch."}, status=403)
        if not name:
            return Response({"error": "Sub Branch name is required."}, status=400)
        if SubBranch.objects.filter(
            branch_id=br.id,
            name__iexact=name,
        ).exists():
            return Response({"error": "This sub branch already exists under the selected branch."}, status=400)
        email, email_err = _validate_nea_email(request.data.get("email", ""))
        if email_err:
            return Response({"error": email_err}, status=400)
        sb = SubBranch.objects.create(
            branch=br,
            name=name,
            code=str(request.data.get("code", "") or "").strip(),
            email=email,
            is_active=bool(request.data.get("is_active", True)),
        )
        log_activity(
            user=request.user,
            action="CREATE_SUB_BRANCH",
            model_name="SubBranch",
            object_id=sb.id,
            description=f"Created sub branch {sb.name}",
        )
        return Response(_serialize_sub_branch(sb), status=201)


class OrgSubBranchDetailAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    def patch(self, request, pk):
        sb = (
            SubBranch.objects.select_related(
                "branch",
                "branch__department",
                "branch__department__directorate",
            )
            .filter(pk=pk)
            .first()
        )
        if not sb:
            return Response({"error": "Sub Branch not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and sb.branch.department.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this sub branch."}, status=403)
        if "branch" in request.data and str(request.data.get("branch")).isdigit():
            new_br = (
                Branch.objects.select_related("department", "department__directorate")
                .filter(pk=int(request.data.get("branch")))
                .first()
            )
            if not new_br or (scoped_dir_id is not None and new_br.department.directorate_id != scoped_dir_id):
                return Response({"error": "Invalid target branch."}, status=403)
            sb.branch = new_br
        if "name" in request.data:
            name = str(request.data.get("name") or "").strip()
            if not name:
                return Response({"error": "Sub Branch name is required."}, status=400)
            if SubBranch.objects.filter(
                branch_id=sb.branch_id,
                name__iexact=name,
            ).exclude(pk=pk).exists():
                return Response({"error": "This sub branch already exists under the selected branch."}, status=400)
            sb.name = name
        if "code" in request.data:
            sb.code = str(request.data.get("code") or "").strip()
        if "email" in request.data:
            email, email_err = _validate_nea_email(request.data.get("email"))
            if email_err:
                return Response({"error": email_err}, status=400)
            sb.email = email
        if "is_active" in request.data:
            sb.is_active = bool(request.data.get("is_active"))
        sb.save()
        sb = (
            SubBranch.objects.select_related(
                "branch",
                "branch__department",
                "branch__department__directorate",
            )
            .get(pk=sb.pk)
        )
        log_activity(
            user=request.user,
            action="UPDATE_SUB_BRANCH",
            model_name="SubBranch",
            object_id=sb.id,
            description=f"Updated sub branch {sb.name}",
        )
        return Response(_serialize_sub_branch(sb))

    def put(self, request, pk):
        return self.patch(request, pk)

    def delete(self, request, pk):
        sb = (
            SubBranch.objects.select_related(
                "branch",
                "branch__department",
                "branch__department__directorate",
            )
            .filter(pk=pk)
            .first()
        )
        if not sb:
            return Response({"error": "Sub Branch not found."}, status=404)
        scoped_dir_id = _scoped_directorate_id(request.user)
        if scoped_dir_id is not None and sb.branch.department.directorate_id != scoped_dir_id:
            return Response({"error": "Permission denied for this sub branch."}, status=403)
        name = sb.name
        try:
            sb.delete()
        except ProtectedError:
            return Response({"error": "Cannot delete sub branch with linked employees or visits."}, status=400)
        log_activity(
            user=request.user,
            action="DELETE_SUB_BRANCH",
            model_name="SubBranch",
            object_id=pk,
            description=f"Deleted sub branch {name}",
        )
        return Response({"message": "Sub Branch deleted."})


def _is_truthy(val):
    if isinstance(val, bool):
        return val
    return str(val or "").strip().lower() in ("1", "true", "yes", "y")


class OrgBulkImportAPIView(APIView):
    """Admin-only transactional bulk import for org hierarchy, employees, users, and visits."""

    permission_classes = [IsAdmin]
    parser_classes = [MultiPartParser, JSONParser]

    def post(self, request):
        dry_run = _is_truthy(request.query_params.get("dry_run")) or _is_truthy(
            request.data.get("dry_run") if hasattr(request.data, "get") else False
        )
        uploaded = request.FILES.get("file")

        try:
            if uploaded is not None:
                parsed = parse_import_source(file_obj=uploaded, file_name=uploaded.name)
            elif isinstance(request.data, dict) and any(
                k in request.data
                for k in (
                    "directorates",
                    "departments",
                    "branches",
                    "sub_branches",
                    "employees",
                    "users",
                    "foreign_visits",
                )
            ):
                parsed = parse_import_source(json_data=request.data)
            else:
                return Response(
                    {
                        "dry_run": dry_run,
                        "created": {},
                        "updated": {},
                        "errors": [
                            {
                                "section": "request",
                                "row": None,
                                "field": "file",
                                "message": "Provide an Excel (.xlsx), CSV (.csv), or JSON (.json) file, or a JSON payload.",
                            }
                        ],
                    },
                    status=400,
                )
        except (ValueError, KeyError, Exception) as exc:
            return Response(
                {
                    "dry_run": dry_run,
                    "created": {},
                    "updated": {},
                    "errors": [
                        {
                            "section": "parse",
                            "row": None,
                            "field": "file",
                            "message": str(exc),
                        }
                    ],
                },
                status=400,
            )

        result = run_bulk_import(parsed, dry_run=dry_run)
        if result["errors"]:
            return Response(result, status=400)

        if not dry_run:
            log_activity(
                user=request.user,
                action="BULK_IMPORT",
                model_name="Organization",
                object_id=0,
                description=(
                    f"Bulk import completed: created={result['created']}, "
                    f"updated={result['updated']}"
                ),
            )
        return Response(result, status=200)


class OrgBulkExportAPIView(APIView):
    """Admin-only full data backup export in bulk-import-compatible JSON format."""

    permission_classes = [IsAdmin]

    def get(self, request):
        from apps.foreign_visits.models import ForeignVisit

        from .models import Employee

        directorates = [
            {
                "name": d.name,
                "code": d.code,
                "email": d.email,
                "username_ref": d.username_ref,
                "sort_order": d.sort_order,
                "is_active": d.is_active,
            }
            for d in Directorate.objects.order_by("sort_order", "name")
        ]

        departments = [
            {
                "directorate": dept.directorate.name,
                "directorate_code": dept.directorate.code,
                "name": dept.name,
                "code": dept.code,
                "unit_type": dept.unit_type,
                "email": dept.email,
                "sort_order": dept.sort_order,
                "is_active": dept.is_active,
            }
            for dept in Department.objects.select_related("directorate").order_by(
                "directorate__name", "sort_order", "name"
            )
        ]

        branches = [
            {
                "directorate": br.department.directorate.name,
                "directorate_code": br.department.directorate.code,
                "department": br.department.name,
                "name": br.name,
                "code": br.code,
                "email": br.email,
                "sort_order": br.sort_order,
                "is_active": br.is_active,
            }
            for br in Branch.objects.select_related("department__directorate").order_by(
                "department__name", "sort_order", "name"
            )
        ]

        sub_branches = [
            {
                "directorate": sb.branch.department.directorate.name,
                "directorate_code": sb.branch.department.directorate.code,
                "department": sb.branch.department.name,
                "branch": sb.branch.name,
                "name": sb.name,
                "code": sb.code,
                "email": sb.email,
                "sort_order": sb.sort_order,
                "is_active": sb.is_active,
            }
            for sb in SubBranch.objects.select_related(
                "branch__department__directorate"
            ).order_by("branch__name", "sort_order", "name")
        ]

        employees = [
            {
                "employee_id": emp.employee_id,
                "pan_number": emp.pan_number,
                "full_name": emp.full_name,
                "designation": emp.designation,
                "directorate": emp.directorate.name,
                "directorate_code": emp.directorate.code,
                "department": emp.assigned_department.name if emp.assigned_department_id else "",
                "department_label": emp.department,
                "branch": emp.assigned_branch.name if emp.assigned_branch_id else "",
                "sub_branch": emp.assigned_sub_branch.name if emp.assigned_sub_branch_id else "",
                "working_office": emp.working_office,
                "email": emp.email,
                "phone": emp.phone,
                "is_active": emp.is_active,
            }
            for emp in Employee.objects.select_related(
                "identity",
                "directorate",
                "assigned_department",
                "assigned_branch",
                "assigned_sub_branch",
            ).order_by("identity_id")
        ]

        users = [
            {
                "username": p.user.username,
                "password_hash": p.user.password,
                "role": p.role,
                "directorate": p.directorate.name if p.directorate_id else "",
                "department": p.department.name if p.department_id else "",
                "branch": p.branch.name if p.branch_id else "",
                "sub_branch": p.sub_branch.name if p.sub_branch_id else "",
                "employee_id": p.employee.employee_id if p.employee_id else "",
                "full_name": p.full_name,
                "designation": p.designation,
                "email": p.email or p.user.email,
                "phone": p.phone,
                "is_active": p.user.is_active,
                "can_manage_employees": p.can_manage_employees,
                "can_manage_visits": p.can_manage_visits,
                "can_export_reports": p.can_export_reports,
                "can_manage_org": p.can_manage_org,
            }
            for p in UserProfile.objects.select_related(
                "user",
                "directorate",
                "department",
                "branch",
                "sub_branch",
                "employee__identity",
            ).order_by("user__username")
        ]

        foreign_visits = [
            {
                "employee_id": v.employee.employee_id,
                "directorate": v.directorate.name,
                "department": v.assigned_department.name if v.assigned_department_id else "",
                "branch": v.assigned_branch.name if v.assigned_branch_id else "",
                "sub_branch": v.assigned_sub_branch.name if v.assigned_sub_branch_id else "",
                "country": v.country,
                "visit_from": v.visit_from.isoformat() if v.visit_from else "",
                "visit_to": v.visit_to.isoformat() if v.visit_to else "",
                "actual_departure_date": v.actual_departure_date.isoformat() if v.actual_departure_date else "",
                "actual_arrival_date": v.actual_arrival_date.isoformat() if v.actual_arrival_date else "",
                "duration_days": v.duration_days,
                "purpose": v.purpose,
                "fiscal_year": v.fiscal_year,
                "ta_provider": v.ta_provider,
                "da_provider": v.da_provider,
                "ta_provided": v.ta_provided,
                "da_provided": v.da_provided,
                "sending_arrangement": v.sending_arrangement,
                "sending_directorate": v.sending_directorate.name if v.sending_directorate_id else "",
                "sending_department": v.sending_department.name if v.sending_department_id else "",
                "sending_branch": v.sending_branch.name if v.sending_branch_id else "",
                "sending_sub_branch": v.sending_sub_branch.name if v.sending_sub_branch_id else "",
                "sending_office": v.sending_office,
                "sending_office_or_agency": v.sending_office_or_agency,
                "working_office_snapshot": v.working_office_snapshot,
                "sponsor_agency_name": v.sponsor_agency_name,
                "visit_category": v.visit_category,
                "policy_reference": v.policy_reference,
                "approving_authority": v.approving_authority,
                "approval_reference": v.approval_reference,
                "dp_rate": v.dp_rate,
                "per_day_allowance": str(v.per_day_allowance) if v.per_day_allowance is not None else None,
                "allowance_currency": v.allowance_currency,
                "remarks": v.remarks,
            }
            for v in ForeignVisit.objects.select_related(
                "employee__identity",
                "directorate",
                "assigned_department",
                "assigned_branch",
                "assigned_sub_branch",
                "sending_directorate",
                "sending_department",
                "sending_branch",
                "sending_sub_branch",
            ).order_by("-visit_from", "-id")
        ]

        payload = {
            "directorates": directorates,
            "departments": departments,
            "branches": branches,
            "sub_branches": sub_branches,
            "employees": employees,
            "users": users,
            "foreign_visits": foreign_visits,
        }
        response = Response(payload, status=200)
        if request.query_params.get("download") in ("1", "true", "yes"):
            response["Content-Disposition"] = 'attachment; filename="nea_full_backup.json"'
        return response
