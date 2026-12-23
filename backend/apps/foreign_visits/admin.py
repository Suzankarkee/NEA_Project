from django.contrib import admin

from .models import ForeignVisit


@admin.register(ForeignVisit)
class ForeignVisitAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "employee_eid",
        "employee_eid_pan",
        "employee_name",
        "working_office",
        "directorate",
        "sending_office",
        "sending_arrangement",
        "sending_office_or_agency",
        "sponsor_agency_name",
        "country",
        "fiscal_year",
        "visit_from",
        "visit_to",
        "duration_days",
        "ta_provider",
        "da_provider",
    )
    list_filter = (
        "fiscal_year",
        "ta_provider",
        "da_provider",
        "sending_arrangement",
        "directorate",
        "sending_office",
        "visit_category",
        "policy_reference",
        "country",
        "sponsor_agency_name",
    )
    search_fields = (
        "employee__identity__employee_id",
        "employee__full_name",
        "employee__identity__pan_number",
        "sponsor_agency_name",
        "sending_office",
        "sending_office_or_agency",
        "working_office_snapshot",
        "visit_category",
        "policy_reference",
        "approving_authority",
        "approval_reference",
        "country",
        "purpose",
        "remarks",
        "fiscal_year",
    )
    date_hierarchy = "visit_from"
    list_select_related = ("employee", "employee__identity", "directorate")
    autocomplete_fields = ("employee", "directorate")
    readonly_fields = ("employee_eid_pan",)
    ordering = ("-visit_from", "-id")

    fieldsets = (
        (
            "Travel Information",
            {
                "fields": (
                    "employee",
                    "employee_eid_pan",
                    "directorate",
                    "sending_office",
                    "working_office_snapshot",
                    "sending_arrangement",
                    "sending_office_or_agency",
                    "sponsor_agency_name",
                    "country",
                    "purpose",
                    "fiscal_year",
                    "visit_from",
                    "visit_to",
                    "actual_departure_date",
                    "actual_arrival_date",
                    "duration_days",
                )
            },
        ),
        (
            "Visit Category & Policy / Approval Details",
            {
                "fields": (
                    "visit_category",
                    "policy_reference",
                    "approving_authority",
                    "approval_reference",
                    "nomination_letter",
                    "departure_approval_letter",
                )
            },
        ),
        (
            "TA / DA Provider Classification",
            {
                "fields": (
                    "ta_provider",
                    "da_provider",
                    "ta_provided",
                    "da_provided",
                )
            },
        ),
        (
            "Legacy Allowance Fields",
            {
                "classes": ("collapse",),
                "fields": (
                    "dp_rate",
                    "per_day_allowance",
                    "allowance_currency",
                ),
            },
        ),
        ("Remarks", {"fields": ("remarks",)}),
    )

    @admin.display(description="EID", ordering="employee__identity__employee_id")
    def employee_eid(self, obj):
        return obj.employee.employee_id

    @admin.display(
        description="EID / PAN No",
        ordering="employee__identity__employee_id",
    )
    def employee_eid_pan(self, obj):
        return f"{obj.employee.employee_id} / {obj.employee.pan_number}"

    @admin.display(description="Employee Name", ordering="employee__full_name")
    def employee_name(self, obj):
        return obj.employee.full_name

    @admin.display(
        description="Working Office",
        ordering="working_office_snapshot",
    )
    def working_office(self, obj):
        return obj.working_office_snapshot or obj.employee.working_office
