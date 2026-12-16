from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import ForeignVisit


class ForeignVisitSerializer(serializers.ModelSerializer):
    DURATION_DATE_FIELDS = (
        "visit_from",
        "visit_to",
        "actual_departure_date",
        "actual_arrival_date",
    )

    class Meta:
        model = ForeignVisit
        fields = [
            "id",
            "employee",
            "directorate",
            "sending_office",
            "country",
            "visit_from",
            "visit_to",
            "actual_departure_date",
            "actual_arrival_date",
            "duration_days",
            "ta_provided",
            "da_provided",
            "dp_rate",
            "per_day_allowance",
            "allowance_currency",
            "remarks",
        ]
        read_only_fields = ["id"]

    @staticmethod
    def _raise_model_validation_error(exc):
        if hasattr(exc, "message_dict"):
            detail = {}
            for field, messages in exc.message_dict.items():
                key = "non_field_errors" if field == "__all__" else field
                detail[key] = messages
        else:
            detail = {"non_field_errors": exc.messages}
        raise serializers.ValidationError(detail)

    def validate(self, attrs):
        instance = self.instance

        def current(field):
            if field in attrs:
                return attrs[field]
            if instance is not None:
                return getattr(instance, field, None)
            return None

        errors = {}

        visit_from = current("visit_from")
        visit_to = current("visit_to")
        if visit_from and visit_to and visit_to < visit_from:
            errors["visit_to"] = [
                "Approved arrival date cannot be earlier than departure date."
            ]

        actual_departure = current("actual_departure_date")
        actual_arrival = current("actual_arrival_date")
        if (
            actual_departure
            and actual_arrival
            and actual_arrival < actual_departure
        ):
            errors["actual_arrival_date"] = [
                "Actual arrival date cannot be earlier than departure date."
            ]

        allowance = current("per_day_allowance")
        if allowance is not None and allowance < 0:
            errors["per_day_allowance"] = [
                "Per day allowance cannot be negative."
            ]

        employee = current("employee")
        directorate = current("directorate")
        if (
            employee is not None
            and directorate is not None
            and employee.directorate_id != directorate.id
        ):
            errors["directorate"] = [
                "Selected directorate must match the employee's directorate."
            ]

        if errors:
            raise serializers.ValidationError(errors)

        return attrs

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)

    def update(self, instance, validated_data):
        dates_changed = any(
            field in validated_data
            and validated_data[field] != getattr(instance, field)
            for field in self.DURATION_DATE_FIELDS
        )
        duration_supplied = "duration_days" in validated_data

        if (
            not duration_supplied
            and dates_changed
            and instance.duration_days is not None
            and instance.duration_days == instance.calculate_duration()
        ):
            # The existing duration matched the auto-calculated value for the
            # old dates, so treat it as auto-generated and let save() recalculate
            # it from the updated dates. A manual value that differed from the
            # auto value is preserved.
            validated_data["duration_days"] = None

        try:
            return super().update(instance, validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)
