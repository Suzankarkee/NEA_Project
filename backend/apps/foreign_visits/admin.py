from django.contrib import admin

from .models import ForeignVisit


@admin.register(ForeignVisit)
class ForeignVisitAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "employee_eid",
        "employee_name",
        "working_office",
        "directorate",
        "sending_office",
        "country",
        "visit_from",
        "visit_to",
        "duration_days",
        "ta_provided",
        "da_provided",
        "allowance_currency",
        "per_day_allowance",
    )
    list_filter = (
        "ta_provided",
        "da_provided",
        "allowance_currency",
        "directorate",
        "sending_office",
        "country",
    )
    search_fields = (
        "employee__employee_id",
        "employee__full_name",
        "employee__pan_number",
        "sending_office",
        "country",
        "remarks",
    )
    date_hierarchy = "visit_from"
    list_select_related = ("employee", "directorate")
    autocomplete_fields = ("employee", "directorate")
    ordering = ("-visit_from", "-id")

    fieldsets = (
        (
            "Travel Information",
            {
                "fields": (
                    "employee",
                    "directorate",
                    "sending_office",
                    "country",
                    "visit_from",
                    "visit_to",
                    "actual_departure_date",
                    "actual_arrival_date",
                    "duration_days",
                )
            },
        ),
        (
            "Allowance Details",
            {
                "fields": (
                    "ta_provided",
                    "da_provided",
                    "dp_rate",
                    "per_day_allowance",
                    "allowance_currency",
                )
            },
        ),
        ("Remarks", {"fields": ("remarks",)}),
    )

    @admin.display(description="EID", ordering="employee__employee_id")
    def employee_eid(self, obj):
        return obj.employee.employee_id

    @admin.display(description="Employee Name", ordering="employee__full_name")
    def employee_name(self, obj):
        return obj.employee.full_name

    @admin.display(description="Working Office", ordering="employee__working_office")
    def working_office(self, obj):
        return obj.employee.working_office
