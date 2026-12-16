from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from apps.employees.models import Directorate, Employee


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

    # The frontend stores the sending directorate on each visit (directorateId),
    # so the visit keeps its own directorate for scoping and history.
    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="foreign_visits",
        verbose_name="Directorate",
    )

    # Denormalized snapshot of the directorate name at the time of the visit.
    sending_office = models.CharField(
        max_length=255,
        verbose_name="Sending Office",
    )

    country = models.CharField(
        max_length=100,
        verbose_name="Country",
    )

    # Approved travel dates
    visit_from = models.DateField(
        verbose_name="Approved Departure Date",
    )

    visit_to = models.DateField(
        verbose_name="Approved Arrival Date",
    )

    # Actual travel dates (optional)
    actual_departure_date = models.DateField(
        null=True,
        blank=True,
        verbose_name="Actual Departure Date",
    )

    actual_arrival_date = models.DateField(
        null=True,
        blank=True,
        verbose_name="Actual Arrival Date",
    )

    # When provided by the user, this manual value is preserved.
    # When left empty, save() fills it from actual dates first, then approved dates.
    duration_days = models.PositiveIntegerField(
        null=True,
        blank=True,
        verbose_name="Duration (Days)",
    )

    # TA / DA
    ta_provided = models.BooleanField(
        verbose_name="TA Provided",
    )

    da_provided = models.BooleanField(
        verbose_name="DA Provided",
    )

    # Allowance details
    dp_rate = models.CharField(
        max_length=100,
        blank=True,
        default="",
        verbose_name="DP (Daily Per Diem)",
    )

    per_day_allowance = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(0)],
        verbose_name="Per Day Allowance",
    )

    allowance_currency = models.CharField(
        max_length=3,
        choices=AllowanceCurrency.choices,
        default=AllowanceCurrency.USD,
        verbose_name="Allowance Currency",
    )

    remarks = models.TextField(
        verbose_name="Remarks",
    )

    class Meta:
        ordering = ("-visit_from", "-id")
        constraints = [
            models.CheckConstraint(
                condition=Q(visit_to__gte=F("visit_from")),
                name="foreignvisit_visit_to_after_visit_from",
            ),
            models.CheckConstraint(
                condition=(
                    Q(actual_arrival_date__isnull=True)
                    | Q(actual_departure_date__isnull=True)
                    | Q(actual_arrival_date__gte=F("actual_departure_date"))
                ),
                name="foreignvisit_actual_arrival_after_departure",
            ),
            models.CheckConstraint(
                condition=(
                    Q(per_day_allowance__isnull=True)
                    | Q(per_day_allowance__gte=0)
                ),
                name="foreignvisit_per_day_allowance_non_negative",
            ),
        ]
        indexes = [
            models.Index(fields=["country"], name="foreignvisit_country_idx"),
            models.Index(
                fields=["sending_office"], name="foreignvisit_sending_idx"
            ),
            models.Index(fields=["visit_from"], name="foreignvisit_visit_from_idx"),
        ]

    def clean(self):
        super().clean()
        errors = {}

        if self.visit_from and self.visit_to and self.visit_to < self.visit_from:
            errors["visit_to"] = (
                "Approved arrival date cannot be earlier than departure date."
            )

        if (
            self.actual_departure_date
            and self.actual_arrival_date
            and self.actual_arrival_date < self.actual_departure_date
        ):
            errors["actual_arrival_date"] = (
                "Actual arrival date cannot be earlier than departure date."
            )

        if self.per_day_allowance is not None and self.per_day_allowance < 0:
            errors["per_day_allowance"] = (
                "Per day allowance cannot be negative."
            )

        if self.employee_id and self.directorate_id:
            employee_directorate_id = (
                Employee.objects.filter(pk=self.employee_id)
                .values_list("directorate_id", flat=True)
                .first()
            )
            if (
                employee_directorate_id is not None
                and employee_directorate_id != self.directorate_id
            ):
                errors["directorate"] = (
                    "Selected directorate must match the employee's directorate."
                )

        if errors:
            raise ValidationError(errors)

    def calculate_duration(self):
        """Return actual duration first, then approved duration.

        Mirrors frontend store.js: actual dates take priority over approved
        dates, and the difference is arrival minus departure (not inclusive).
        """
        if self.actual_departure_date and self.actual_arrival_date:
            return (self.actual_arrival_date - self.actual_departure_date).days

        if self.visit_from and self.visit_to:
            return (self.visit_to - self.visit_from).days

        return None

    @property
    def status(self):
        """Frontend-compatible status: Upcoming / Ongoing / Completed."""
        today = timezone.localdate()
        if self.visit_from > today:
            return "Upcoming"
        if self.visit_to < today:
            return "Completed"
        return "Ongoing"

    def save(self, *args, **kwargs):
        if not kwargs.get("raw"):
            # Keep the directorate snapshot in sync when the caller omits it.
            if not self.sending_office and self.directorate_id:
                sending_name = Directorate.objects.filter(
                    pk=self.directorate_id
                ).values_list("name", flat=True).first()
                if sending_name:
                    self.sending_office = sending_name

            # A manual duration is preserved; otherwise auto-calculate it.
            if self.duration_days is None:
                self.duration_days = self.calculate_duration()

            # Enforce model validation on every normal save (admin, API, shell).
            self.full_clean()

            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = set(kwargs["update_fields"]) | {
                    "duration_days",
                    "sending_office",
                }

        super().save(*args, **kwargs)

    def __str__(self):
        return (
            f"{self.employee} - {self.country} "
            f"({self.visit_from} to {self.visit_to})"
        )
