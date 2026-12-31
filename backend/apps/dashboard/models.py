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
        ("CREATE_DEPARTMENT", "Create department"),
        ("UPDATE_DEPARTMENT", "Update department"),
        ("DELETE_DEPARTMENT", "Delete department"),
        ("CREATE_BRANCH", "Create branch"),
        ("UPDATE_BRANCH", "Update branch"),
        ("DELETE_BRANCH", "Delete branch"),
        ("CREATE_SUB_BRANCH", "Create sub branch"),
        ("UPDATE_SUB_BRANCH", "Update sub branch"),
        ("DELETE_SUB_BRANCH", "Delete sub branch"),
        ("CREATE_USER", "Create user"),
        ("UPDATE_USER", "Update user"),
        ("DELETE_USER", "Delete user"),
        ("UPDATE_PROFILE", "Update profile"),
        ("CREATE_ASSIGNMENT", "Create employee assignment"),
        ("IMPORT_ORG_STRUCTURE", "Import organization structure"),
        ("BULK_IMPORT", "Bulk import data"),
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
        verbose_name = "System Activity Log"
        verbose_name_plural = "System Activity Logs"
        indexes = [
            models.Index(fields=["timestamp"], name="activitylog_timestamp_idx"),
            models.Index(fields=["action"], name="activitylog_action_idx"),
        ]

    def __str__(self):
        return f"{self.user} - {self.action} - {self.model_name}"
