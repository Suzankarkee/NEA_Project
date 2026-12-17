from rest_framework import serializers

from .models import ActivityLog


class ActivityLogSerializer(serializers.ModelSerializer):
    username = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = [
            "id",
            "user",
            "username",
            "role",
            "action",
            "model_name",
            "object_id",
            "description",
            "timestamp",
        ]
        read_only_fields = fields

    def get_username(self, obj):
        return obj.user.username if obj.user else None

    def get_role(self, obj):
        if not obj.user:
            return "SYSTEM"

        if obj.user.is_superuser:
            return "ADMIN"

        try:
            return obj.user.profile.role
        except Exception:
            return "USER"
