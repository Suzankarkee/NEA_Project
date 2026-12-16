from django.core.exceptions import ObjectDoesNotExist


def is_active_admin(user):
    """Staff status alone never grants FVMS Admin access."""
    return bool(
        user
        and user.is_authenticated
        and user.is_active
        and user.is_superuser
    )


def get_active_membership(user):
    if not user or not user.is_authenticated or not user.is_active:
        return None

    try:
        membership = user.directorate_membership
    except ObjectDoesNotExist:
        return None

    if not membership.is_active or not membership.directorate.is_active:
        return None
    return membership


def resolve_portal_identity(user):
    if is_active_admin(user):
        return {"role": "ADMIN", "directorate": None}

    membership = get_active_membership(user)
    if membership is None:
        return None

    directorate = membership.directorate
    return {
        "role": "DIRECTORATE",
        "directorate": {
            "id": directorate.pk,
            "name": directorate.name,
            "code": directorate.code,
        },
    }


def scope_queryset(queryset, user, directorate_lookup):
    """Scope a domain queryset for later APIs using a Directorate FK path.

    Use ``directorate_id`` for Employee and
    ``employee__directorate_id`` for ForeignVisit.
    """
    if is_active_admin(user):
        return queryset

    membership = get_active_membership(user)
    if membership is None:
        return queryset.none()

    return queryset.filter(**{directorate_lookup: membership.directorate_id})
