from django.contrib import admin

from .models import ActivityLog


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "timestamp",
        "user",
        "action",
        "model_name",
        "object_id",
        "description",
    )
    list_filter = ("action", "model_name")
    search_fields = ("user__username", "description", "object_id", "model_name")
    date_hierarchy = "timestamp"
    list_select_related = ("user",)
    ordering = ("-timestamp",)
    readonly_fields = (
        "user",
        "action",
        "model_name",
        "object_id",
        "description",
        "timestamp",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
