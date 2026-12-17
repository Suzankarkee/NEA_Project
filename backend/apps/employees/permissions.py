from django.core.exceptions import ObjectDoesNotExist
from rest_framework.permissions import BasePermission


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
    Allow access only to valid DIRECTORATE users.
    """

    def has_permission(self, request, view):

        profile = get_user_profile(request.user)

        return (
            profile is not None
            and profile.role == "DIRECTORATE"
            and profile.directorate_id is not None
            and profile.directorate.is_active
        )


class IsAdminOrDirectorate(BasePermission):
    """
    Allow access to either valid ADMIN or DIRECTORATE users.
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

        if profile.role == "DIRECTORATE":
            return (
                profile.directorate_id is not None
                and profile.directorate.is_active
            )

        return False