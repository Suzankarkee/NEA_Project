from rest_framework import serializers

from .models import Employee


class EmployeeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Employee
        fields = [
            "id",
            "employee_id",
            "directorate",
            "pan_number",
            "full_name",
            "designation",
            "working_office",
        ]
        read_only_fields = ["id"]
