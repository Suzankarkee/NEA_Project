from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Employee, EmployeeIdentity


class EmployeeSerializer(serializers.ModelSerializer):
    employee_id = serializers.CharField(max_length=20)
    pan_number = serializers.CharField(max_length=10)
    directorate_name = serializers.CharField(
        source="directorate.name",
        read_only=True,
    )
    visit_count = serializers.SerializerMethodField()

    class Meta:
        model = Employee
        fields = [
            "id",
            "employee_id",
            "directorate",
            "directorate_name",
            "pan_number",
            "full_name",
            "designation",
            "department",
            "working_office",
            "email",
            "phone",
            "is_active",
            "visit_count",
        ]
        read_only_fields = ["id", "directorate_name", "visit_count"]

    def get_visit_count(self, obj):
        annotated = getattr(obj, "total_visits", None)
        if annotated is not None:
            return annotated
        return obj.foreign_visits.count()

    @staticmethod
    def _normalize(value):
        return " ".join((value or "").split())

    def validate_employee_id(self, value):
        normalized = self._normalize(value).upper()
        if not normalized:
            raise serializers.ValidationError("Employee ID (EID) is required.")
        duplicates = EmployeeIdentity.objects.filter(
            employee_id__iexact=normalized
        )
        if self.instance is not None and self.instance.identity_id:
            duplicates = duplicates.exclude(pk=self.instance.identity_id)
        if duplicates.exists():
            raise serializers.ValidationError(
                f"An employee with EID '{normalized}' already exists."
            )
        return normalized

    def validate_pan_number(self, value):
        normalized = self._normalize(value)
        if not normalized:
            raise serializers.ValidationError("PAN number is required.")
        duplicates = EmployeeIdentity.objects.filter(
            pan_number__iexact=normalized
        )
        if self.instance is not None and self.instance.identity_id:
            duplicates = duplicates.exclude(pk=self.instance.identity_id)
        if duplicates.exists():
            raise serializers.ValidationError(
                f"An employee with PAN '{normalized}' already exists."
            )
        return normalized

    def validate_full_name(self, value):
        normalized = self._normalize(value)
        if not normalized:
            raise serializers.ValidationError("Full name is required.")
        return normalized

    def validate_designation(self, value):
        normalized = self._normalize(value)
        if not normalized:
            raise serializers.ValidationError("Designation is required.")
        return normalized

    def validate_working_office(self, value):
        normalized = self._normalize(value)
        if not normalized:
            raise serializers.ValidationError("Working office is required.")
        return normalized

    def validate(self, attrs):
        instance = self.instance
        if instance is not None and "directorate" in attrs:
            new_directorate = attrs["directorate"]
            if (
                new_directorate.pk != instance.directorate_id
                and instance.foreign_visits.exists()
            ):
                raise serializers.ValidationError(
                    {
                        "directorate": (
                            "Cannot move an employee with existing foreign visit "
                            "records to another directorate."
                        )
                    }
                )
        return attrs

    @staticmethod
    def _raise_model_validation_error(exc):
        if hasattr(exc, "message_dict"):
            detail = {
                ("non_field_errors" if k == "__all__" else k): v
                for k, v in exc.message_dict.items()
            }
        else:
            detail = {"non_field_errors": exc.messages}
        raise serializers.ValidationError(detail)

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)

    def update(self, instance, validated_data):
        try:
            return super().update(instance, validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)
