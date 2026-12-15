from django.db import models

from apps.employees.models import Employee


class ForeignVisit(models.Model):
    employee = models.ForeignKey(
        Employee,
        on_delete=models.CASCADE,
        related_name="foreign_visits",
        verbose_name="Employee",
    )
    sending_office = models.CharField(max_length=255, verbose_name="Sending Office")
    country = models.CharField(max_length=100, verbose_name="Country")
    ta_provided = models.BooleanField(verbose_name="TA Provided")
    da_provided = models.BooleanField(verbose_name="DA Provided")
    visit_from = models.DateField(verbose_name="Visit From")
    visit_to = models.DateField(verbose_name="Visit To")
    remarks = models.TextField(verbose_name="Remarks")

    def __str__(self):
        return f"{self.employee} - {self.country} ({self.visit_from} to {self.visit_to})"
