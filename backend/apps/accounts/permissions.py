from rest_framework.permissions import BasePermission

from .services import get_active_membership, is_active_admin


class IsActiveAdmin(BasePermission):
    """Grant Admin access only to active Django superusers."""

    message = "Administrator access is required."

    def has_permission(self, request, view):
        return is_active_admin(request.user)


class IsActivePortalUser(BasePermission):
    """Grant access only to an active Admin or Directorate account."""

    message = "An active Admin or Directorate account is required."

    def has_permission(self, request, view):
        user = request.user
        return is_active_admin(user) or get_active_membership(user) is not None
