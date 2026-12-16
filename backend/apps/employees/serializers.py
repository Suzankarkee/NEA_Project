from rest_framework import serializers

from apps.accounts.services import get_active_membership, is_active_admin
from apps.directorates.models import Directorate

from .models import Employee


class EmployeeSerializer(serializers.ModelSerializer):
    directorate_id = serializers.PrimaryKeyRelatedField(
        source="directorate",
        queryset=Directorate.objects.filter(is_active=True),
        required=False,
        allow_null=True,
    )
    directorateId = serializers.SerializerMethodField()
    directorate_name = serializers.SerializerMethodField()

    class Meta:
        model = Employee
        fields = (
            "id",
            "employee_id",
            "pan_number",
            "full_name",
            "designation",
            "working_office",
            "directorate_id",
            "directorateId",
            "directorate_name",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "directorateId", "directorate_name", "created_at", "updated_at")

    def to_internal_value(self, data):
        data = data.copy()
        if "directorateId" in data:
            alias_value = data.pop("directorateId")
            if "directorate_id" in data and str(data["directorate_id"]) != str(alias_value):
                raise serializers.ValidationError(
                    {"directorate_id": "directorate_id and directorateId must match."}
                )
            data.setdefault("directorate_id", alias_value)
        return super().to_internal_value(data)

    def validate(self, attrs):
        user = self.context["request"].user
        if is_active_admin(user):
            return attrs

        membership = get_active_membership(user)
        # The view permission rejects users without an active membership; this
        # guard also keeps serializer use safe outside that view.
        if membership is None:
            raise serializers.ValidationError("An active Directorate membership is required.")

        submitted_directorate = attrs.get("directorate")
        if submitted_directorate is not None and submitted_directorate.pk != membership.directorate_id:
            raise serializers.ValidationError(
                {"directorate_id": "You can only assign employees to your own Directorate."}
            )
        if "directorate" in attrs and submitted_directorate is None:
            raise serializers.ValidationError(
                {"directorate_id": "Directorate users cannot remove an employee's Directorate."}
            )

        # Always derive the assignment from the signed-in membership, including
        # when the client omits a Directorate or submits its own ID.
        attrs["directorate"] = membership.directorate
        return attrs

    def get_directorateId(self, obj):
        return obj.directorate_id

    def get_directorate_name(self, obj):
        return obj.directorate.name if obj.directorate_id else None
