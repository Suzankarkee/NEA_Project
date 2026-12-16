
from django.contrib import admin

from .models import Employee


@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "employee_id",
        "full_name",
        "designation",
        "working_office",
        "directorate",
    )

    search_fields = (
        "employee_id",
        "pan_number",
        "full_name",
        "designation",
        "working_office",
        "directorate__name",
    )

    list_filter = (
        "directorate",
    )

    ordering = ("employee_id",)

    autocomplete_fields = ("directorate",)
