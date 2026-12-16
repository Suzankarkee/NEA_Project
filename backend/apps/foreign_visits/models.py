from django.db import models

from apps.employees.models import Employee


class ForeignVisit(models.Model):
    class AllowanceCurrency(models.TextChoices):
        USD = "USD", "USD ($)"
        NPR = "NPR", "NPR (Rs.)"
        EUR = "EUR", "EUR (€)"
        GBP = "GBP", "GBP (£)"
        INR = "INR", "INR (₹)"
        JPY = "JPY", "JPY (¥)"
        SGD = "SGD", "SGD (S$)"
        CNY = "CNY", "CNY (¥)"

    employee = models.ForeignKey(
        Employee,
        on_delete=models.CASCADE,
        related_name="foreign_visits",
        verbose_name="Employee",
    )
    sending_office = models.CharField(max_length=255, verbose_name="Sending Office")
    country = models.CharField(max_length=100, verbose_name="Country")

    # Approved travel dates (frontend: approved_departure_date / approved_arrival_date)
    visit_from = models.DateField(verbose_name="Approved Departure Date")
    visit_to = models.DateField(verbose_name="Approved Arrival Date")

    # Actual travel dates (optional)
    actual_departure_date = models.DateField(
        null=True, blank=True, verbose_name="Actual Departure Date"
    )
    actual_arrival_date = models.DateField(
        null=True, blank=True, verbose_name="Actual Arrival Date"
    )

    duration_days = models.PositiveIntegerField(
        null=True, blank=True, verbose_name="Duration (Days)"
    )

    ta_provided = models.BooleanField(verbose_name="TA Provided")
    da_provided = models.BooleanField(verbose_name="DA Provided")

    dp_rate = models.CharField(
        max_length=100, blank=True, default="", verbose_name="DP (Daily Per Diem)"
    )
    per_day_allowance = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        verbose_name="Per Day Allowance",
    )
    allowance_currency = models.CharField(
        max_length=3,
        choices=AllowanceCurrency.choices,
        default=AllowanceCurrency.USD,
        verbose_name="Allowance Currency",
    )

    remarks = models.TextField(verbose_name="Remarks")

    class Meta:
        ordering = ("-visit_from", "-id")

    def __str__(self):
        return f"{self.employee} - {self.country} ({self.visit_from} to {self.visit_to})"
