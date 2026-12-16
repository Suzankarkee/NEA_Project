from rest_framework import serializers

from .models import ActivityLog


class ActivityLogSerializer(serializers.ModelSerializer):
    username = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = [
            "id",
            "user",
            "username",
            "action",
            "model_name",
            "object_id",
            "description",
            "timestamp",
        ]
        read_only_fields = fields

    def get_username(self, obj):
        return obj.user.username if obj.user else None
