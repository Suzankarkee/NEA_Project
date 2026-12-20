from django.conf import settings
from django.db import models


class ActivityLog(models.Model):
    ACTION_CHOICES = [
        ("LOGIN", "Login"),
        ("LOGOUT", "Logout"),
        ("CHANGE_PASSWORD", "Change password"),
        ("RESET_PASSWORD", "Reset password"),
        ("CREATE_EMPLOYEE", "Create employee"),
        ("UPDATE_EMPLOYEE", "Update employee"),
        ("DELETE_EMPLOYEE", "Delete employee"),
        ("CREATE_DIRECTORATE", "Create directorate"),
        ("UPDATE_DIRECTORATE", "Update directorate"),
        ("DELETE_DIRECTORATE", "Delete directorate"),
        ("ACTIVATE_DIRECTORATE", "Activate directorate"),
        ("DEACTIVATE_DIRECTORATE", "Deactivate directorate"),
        ("CREATE_VISIT", "Create visit"),
        ("UPDATE_VISIT", "Update visit"),
        ("DELETE_VISIT", "Delete visit"),
        ("CREATE_AGENCY", "Create agency"),
        ("UPDATE_AGENCY", "Update agency"),
        ("DELETE_AGENCY", "Delete agency"),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity_logs",
    )
    action = models.CharField(max_length=30, choices=ACTION_CHOICES)
    model_name = models.CharField(max_length=100, blank=True, default="")
    object_id = models.CharField(max_length=100, null=True, blank=True)
    description = models.TextField(blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-timestamp",)
        indexes = [
            models.Index(fields=["timestamp"], name="activitylog_timestamp_idx"),
            models.Index(fields=["action"], name="activitylog_action_idx"),
        ]

    def __str__(self):
        return f"{self.user} - {self.action} - {self.model_name}"
