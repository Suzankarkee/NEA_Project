from django.contrib import admin

from .models import Directorate, Employee, UserProfile


@admin.register(Directorate)
class DirectorateAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "code", "is_active")
    list_filter = ("is_active",)
    search_fields = ("name", "code")
    ordering = ("name",)


@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "employee_id",
        "pan_number",
        "full_name",
        "designation",
        "department",
        "working_office",
        "directorate",
        "is_active",
    )
    list_filter = ("directorate", "designation", "department", "is_active")
    search_fields = (
        "employee_id",
        "pan_number",
        "full_name",
        "designation",
        "department",
        "working_office",
        "email",
    )
    list_select_related = ("directorate",)
    ordering = ("employee_id",)


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "role", "directorate")
    list_filter = ("role", "directorate")
    search_fields = (
        "user__username",
        "user__first_name",
        "user__last_name",
        "user__email",
    )
    list_select_related = ("user", "directorate")
    autocomplete_fields = ("user", "directorate")
