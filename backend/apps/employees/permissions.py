from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from rest_framework.permissions import BasePermission


def is_central_admin(user):
    """Return True if ``user`` is a superuser or an unscoped ADMIN profile."""
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    profile = get_user_profile(user)
    return (
        profile is not None
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    )


def get_org_unit_scope_filters(profile, prefix=""):
    """Return (assigned_Q, sending_Q) for a scoped UserProfile.

    ``prefix`` is e.g. ``""`` on ForeignVisit or ``"foreign_visits__"`` on Employee.
    """
    assigned = Q(**{f"{prefix}directorate_id": profile.directorate_id})
    sending = Q(**{f"{prefix}sending_directorate_id": profile.directorate_id})
    if profile.sub_branch_id:
        assigned &= Q(**{f"{prefix}assigned_sub_branch_id": profile.sub_branch_id})
        sending &= Q(**{f"{prefix}sending_sub_branch_id": profile.sub_branch_id})
    elif profile.branch_id:
        assigned &= Q(**{f"{prefix}assigned_branch_id": profile.branch_id})
        sending &= Q(**{f"{prefix}sending_branch_id": profile.branch_id})
    elif profile.department_id:
        assigned &= Q(**{f"{prefix}assigned_department_id": profile.department_id})
        sending &= Q(**{f"{prefix}sending_department_id": profile.department_id})
    return assigned, sending


def get_user_profile(user):
    """
    Safely retrieve the UserProfile of an authenticated user.
    """

    if not user or not user.is_authenticated:
        return None

    try:
        return user.profile
    except ObjectDoesNotExist:
        return None


class IsAdmin(BasePermission):
    """
    Allow access only to central ADMIN users.
    """

    def has_permission(self, request, view):

        if not request.user or not request.user.is_authenticated:
            return False

        if request.user.is_superuser:
            return True

        profile = get_user_profile(request.user)

        return (
            profile is not None
            and profile.role == "ADMIN"
            and profile.directorate_id is None
        )


class IsDirectorate(BasePermission):
    """
    Allow access only to valid scoped portal users (DIRECTORATE / DEPARTMENT / BRANCH / SUB_BRANCH).
    """

    def has_permission(self, request, view):

        profile = get_user_profile(request.user)

        return (
            profile is not None
            and profile.role != "ADMIN"
            and profile.directorate_id is not None
            and profile.directorate.is_active
        )


class IsAdminOrDirectorate(BasePermission):
    """
    Allow access to either valid ADMIN or scoped organizational portal users.
    """

    def has_permission(self, request, view):

        if not request.user or not request.user.is_authenticated:
            return False

        if request.user.is_superuser:
            return True

        profile = get_user_profile(request.user)

        if profile is None:
            return False

        if profile.role == "ADMIN":
            return profile.directorate_id is None

        return (
            profile.directorate_id is not None
            and profile.directorate.is_active
        )