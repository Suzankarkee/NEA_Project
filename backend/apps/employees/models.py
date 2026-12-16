
from django.db import models


class Employee(models.Model):
    directorate = models.ForeignKey(
        "directorates.Directorate",
        on_delete=models.PROTECT,
        related_name="employees",
        null=True,
        blank=True,
        verbose_name="Directorate",
    )

    employee_id = models.CharField(
        max_length=20,
        unique=True,
        verbose_name="Employee ID (EID)",
    )

    pan_number = models.CharField(
        max_length=10,
        verbose_name="PAN Number",
    )

    full_name = models.CharField(
        max_length=255,
        verbose_name="Full Name",
    )

    designation = models.CharField(
        max_length=100,
        verbose_name="Designation",
    )

    working_office = models.CharField(
        max_length=255,
        verbose_name="Working Office",
    )

    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Created At")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Updated At")

    def __str__(self):
        return f"{self.employee_id} - {self.full_name}"
