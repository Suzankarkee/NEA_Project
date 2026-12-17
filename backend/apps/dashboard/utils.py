from .models import ActivityLog


def log_activity(
    user,
    action,
    model_name="",
    object_id=None,
    description="",
):
    """
    Create an activity log entry for a user action.
    """

    ActivityLog.objects.create(
        user=user,
        action=action,
        model_name=model_name,
        object_id=str(object_id) if object_id is not None else None,
        description=description,
    )