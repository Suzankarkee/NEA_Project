from rest_framework import serializers

from apps.accounts.services import scope_queryset
from apps.employees.models import Employee

from .models import ForeignVisit


class ForeignVisitSerializer(serializers.ModelSerializer):
    employee = serializers.PrimaryKeyRelatedField(queryset=Employee.objects.all())
    employeeId = serializers.IntegerField(source="employee_id", read_only=True)
    employee_summary = serializers.SerializerMethodField()
    directorateId = serializers.SerializerMethodField()
    directorate_id = serializers.SerializerMethodField()
    approved_departure_date = serializers.DateField(source="visit_from", read_only=True)
    approved_arrival_date = serializers.DateField(source="visit_to", read_only=True)
    status = serializers.SerializerMethodField()

    class Meta:
        model = ForeignVisit
        fields = (
            "id",
            "employee",
            "employeeId",
            "employee_summary",
            "directorateId",
            "directorate_id",
            "sending_office",
            "country",
            "visit_from",
            "visit_to",
            "approved_departure_date",
            "approved_arrival_date",
            "actual_departure_date",
            "actual_arrival_date",
            "duration_days",
            "ta_provided",
            "da_provided",
            "dp_rate",
            "per_day_allowance",
            "allowance_currency",
            "remarks",
            "status",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "employeeId",
            "employee_summary",
            "directorateId",
            "directorate_id",
            "approved_departure_date",
            "approved_arrival_date",
            "status",
            "created_at",
            "updated_at",
        )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            self.fields["employee"].queryset = scope_queryset(
                Employee.objects.select_related("directorate"),
                request.user,
                "directorate_id",
            )

    def to_internal_value(self, data):
        data = data.copy()
        for forbidden in ("directorate", "directorate_id", "directorateId"):
            if forbidden in data:
                raise serializers.ValidationError(
                    {forbidden: "Directorate is derived from the selected employee and cannot be set."}
                )

        for alias, canonical in (
            ("employeeId", "employee"),
            ("approved_departure_date", "visit_from"),
            ("approved_arrival_date", "visit_to"),
        ):
            if alias not in data:
                continue
            alias_value = data.pop(alias)
            if canonical in data and str(data[canonical]) != str(alias_value):
                raise serializers.ValidationError(
                    {canonical: f"{canonical} and {alias} must match when both are supplied."}
                )
            data.setdefault(canonical, alias_value)

        return super().to_internal_value(data)

    def validate_duration_days(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Duration cannot be negative.")
        return value

    def validate_per_day_allowance(self, value):
        if value is not None and value < 0:
            raise serializers.ValidationError("Per-day allowance cannot be negative.")
        return value

    def validate(self, attrs):
        instance = self.instance
        visit_from = attrs.get("visit_from", getattr(instance, "visit_from", None))
        visit_to = attrs.get("visit_to", getattr(instance, "visit_to", None))
        actual_departure = attrs.get(
            "actual_departure_date", getattr(instance, "actual_departure_date", None)
        )
        actual_arrival = attrs.get(
            "actual_arrival_date", getattr(instance, "actual_arrival_date", None)
        )

        errors = {}
        if visit_from and visit_to and visit_to < visit_from:
            errors["visit_to"] = "Approved arrival cannot precede approved departure."
        if actual_departure and actual_arrival and actual_arrival < actual_departure:
            errors["actual_arrival_date"] = "Actual arrival cannot precede actual departure."
        if errors:
            raise serializers.ValidationError(errors)
        return attrs

    def get_employee_summary(self, obj):
        employee = obj.employee
        return {
            "id": employee.pk,
            "employee_id": employee.employee_id,
            "full_name": employee.full_name,
            "designation": employee.designation,
            "working_office": employee.working_office,
        }

    def get_directorateId(self, obj):
        return obj.employee.directorate_id

    def get_directorate_id(self, obj):
        return obj.employee.directorate_id

    def get_status(self, obj):
        from .status import visit_status

        return visit_status(obj.visit_from, obj.visit_to)
