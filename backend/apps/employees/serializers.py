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
    assigned_department_name = serializers.CharField(
        source="assigned_department.name",
        read_only=True,
        default="",
    )
    assigned_branch_name = serializers.CharField(
        source="assigned_branch.name",
        read_only=True,
        default="",
    )
    assigned_sub_branch_name = serializers.CharField(
        source="assigned_sub_branch.name",
        read_only=True,
        default="",
    )
    assignment_level = serializers.SerializerMethodField()
    assigned_unit_path = serializers.SerializerMethodField()
    working_office = serializers.CharField(required=False, allow_blank=True, default="")
    visit_count = serializers.SerializerMethodField()

    class Meta:
        model = Employee
        fields = [
            "id",
            "employee_id",
            "directorate",
            "directorate_name",
            "assigned_department",
            "assigned_department_name",
            "assigned_branch",
            "assigned_branch_name",
            "assigned_sub_branch",
            "assigned_sub_branch_name",
            "assignment_level",
            "assigned_unit_path",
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
        read_only_fields = [
            "id",
            "directorate_name",
            "assigned_department_name",
            "assigned_branch_name",
            "assigned_sub_branch_name",
            "assignment_level",
            "assigned_unit_path",
            "visit_count",
        ]

    def get_assignment_level(self, obj):
        if obj.assigned_sub_branch_id:
            return "SUB_BRANCH"
        if obj.assigned_branch_id:
            return "BRANCH"
        if obj.assigned_department_id:
            return "DEPARTMENT"
        return "DIRECTORATE"

    def get_assigned_unit_path(self, obj):
        parts = []
        if obj.directorate_id:
            parts.append(obj.directorate.name)
        if obj.assigned_department_id:
            parts.append(obj.assigned_department.name)
        elif obj.department:
            parts.append(obj.department)
        if obj.assigned_branch_id:
            parts.append(obj.assigned_branch.name)
        if obj.assigned_sub_branch_id:
            parts.append(obj.assigned_sub_branch.name)
        if not parts and obj.working_office:
            parts.append(obj.working_office)
        return " → ".join(parts)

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
        return self._normalize(value)

    def validate(self, attrs):
        sub_branch = attrs.get("assigned_sub_branch", getattr(self.instance, "assigned_sub_branch", None))
        branch = attrs.get("assigned_branch", getattr(self.instance, "assigned_branch", None))
        dept = attrs.get("assigned_department", getattr(self.instance, "assigned_department", None))
        directorate = attrs.get("directorate", getattr(self.instance, "directorate", None))

        if sub_branch is not None:
            if branch is None:
                attrs["assigned_branch"] = sub_branch.branch
                branch = sub_branch.branch
            elif sub_branch.branch_id != branch.id:
                raise serializers.ValidationError({"assigned_sub_branch": "Sub Branch does not belong to the selected Branch."})
        if branch is not None:
            if dept is None:
                attrs["assigned_department"] = branch.department
                dept = branch.department
            elif branch.department_id != dept.id:
                raise serializers.ValidationError({"assigned_branch": "Branch does not belong to the selected Department."})
        if dept is not None and directorate is not None and dept.directorate_id != directorate.id:
            raise serializers.ValidationError({"assigned_department": "Department does not belong to the selected Directorate."})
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
