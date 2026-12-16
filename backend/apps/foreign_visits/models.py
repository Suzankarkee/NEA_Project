from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q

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
        on_delete=models.PROTECT,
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

    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Created At")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="Updated At")

    class Meta:
        ordering = ("-visit_from", "-id")
        constraints = [
            models.CheckConstraint(
                condition=Q(visit_to__gte=F("visit_from")),
                name="foreignvisit_approved_dates_ordered",
            ),
            models.CheckConstraint(
                condition=(
                    Q(actual_departure_date__isnull=True)
                    | Q(actual_arrival_date__isnull=True)
                    | Q(actual_arrival_date__gte=F("actual_departure_date"))
                ),
                name="foreignvisit_actual_dates_ordered",
            ),
            models.CheckConstraint(
                condition=(
                    Q(per_day_allowance__isnull=True)
                    | Q(per_day_allowance__gte=0)
                ),
                name="foreignvisit_per_day_allowance_nonnegative",
            ),
        ]

    def clean(self):
        super().clean()
        errors = {}

        if self.visit_from and self.visit_to and self.visit_to < self.visit_from:
            errors["visit_to"] = "Approved arrival date cannot precede approved departure date."

        if (
            self.actual_departure_date
            and self.actual_arrival_date
            and self.actual_arrival_date < self.actual_departure_date
        ):
            errors["actual_arrival_date"] = (
                "Actual arrival date cannot precede actual departure date."
            )

        if self.duration_days is not None and self.duration_days < 0:
            errors["duration_days"] = "Duration cannot be negative."

        if self.per_day_allowance is not None and self.per_day_allowance < 0:
            errors["per_day_allowance"] = "Per-day allowance cannot be negative."

        for field in ("sending_office", "country", "remarks"):
            value = getattr(self, field)
            if value is not None and not value.strip():
                errors[field] = "This field is required."

        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.employee} - {self.country} ({self.visit_from} to {self.visit_to})"
