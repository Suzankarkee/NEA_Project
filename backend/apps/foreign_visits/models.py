import re

from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.db.models.functions import Lower
from django.utils import timezone

from apps.employees.models import Directorate, Employee

from .nepali_date import normalize_fiscal_year
from .utils import (
    ALLOWED_TA_DA_PAIRS,
    SENDING_ARRANGEMENT_CHOICES,
    SENDING_ARRANGEMENT_LABELS,
    TA_DA_CATEGORY_LABELS,
    VISIT_TYPE_LABELS,
    canonicalize_country,
    derive_fiscal_year,
    derive_providers_from_legacy,
    derive_ta_da_category,
    derive_visit_type,
    get_sending_arrangement_label,
    is_placeholder_country,
    normalize_whitespace,
)


class Agency(models.Model):
    class AgencyType(models.TextChoices):
        DONOR = "DONOR", "Donor Agency"
        GOVERNMENT = "GOVERNMENT", "Government / Ministry"
        INTERNATIONAL_ORG = "INTERNATIONAL_ORG", "International Organization"
        PRIVATE_VENDOR = "PRIVATE_VENDOR", "Private Company / Vendor"
        UNIVERSITY = "UNIVERSITY", "University / Research Institute"
        CONSULTANT = "CONSULTANT", "Consulting Firm"
        NGO = "NGO", "NGO / INGO"
        OTHER = "OTHER", "Other"

    name = models.CharField(
        max_length=255,
        verbose_name="Agency Name",
    )
    agency_type = models.CharField(
        max_length=30,
        choices=AgencyType.choices,
        default=AgencyType.OTHER,
        verbose_name="Agency Type",
    )
    country = models.CharField(
        max_length=100,
        blank=True,
        default="",
        verbose_name="Country",
    )
    email = models.EmailField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Email",
    )
    phone = models.CharField(
        max_length=50,
        blank=True,
        default="",
        verbose_name="Phone",
    )
    website = models.URLField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Website",
    )
    address = models.TextField(
        blank=True,
        default="",
        verbose_name="Address",
    )
    description = models.TextField(
        blank=True,
        default="",
        verbose_name="Description",
    )
    is_active = models.BooleanField(
        default=True,
        verbose_name="Active",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("name",)
        verbose_name_plural = "Agencies"
        constraints = [
            models.UniqueConstraint(
                Lower("name"),
                name="agency_name_ci_unique",
            ),
        ]
        indexes = [
            models.Index(fields=["agency_type"], name="agency_type_idx"),
            models.Index(fields=["country"], name="agency_country_idx"),
        ]

    def clean(self):
        super().clean()
        self.name = normalize_whitespace(self.name)
        if not self.name:
            raise ValidationError({"name": "Agency name is required."})

        self.country = canonicalize_country(self.country)
        if self.country and is_placeholder_country(self.country):
            raise ValidationError(
                {"country": "Enter the actual agency country, not a placeholder."}
            )

        # Phone must include a country code when provided (e.g. +977 9841000000).
        phone = normalize_whitespace(self.phone or "")
        self.phone = phone
        if phone and not re.match(r"^\+\d{1,3}(?:-\d{1,4})?\s+\d{9,11}$", phone):
            raise ValidationError(
                {
                    "phone": "Phone must include a country code and 9-11 digits, "
                    "e.g. +977 9841000000."
                }
            )

        duplicates = Agency.objects.filter(name__iexact=self.name)
        if self.pk:
            duplicates = duplicates.exclude(pk=self.pk)
        if duplicates.exists():
            raise ValidationError(
                {"name": f"An agency named '{self.name}' already exists."}
            )

    def save(self, *args, **kwargs):
        if not kwargs.get("raw"):
            self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        if self.country:
            return f"{self.name} ({self.country})"
        return self.name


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

    class Provider(models.TextChoices):
        NEA = "NEA", "NEA"
        OTHER_AGENCY = "OTHER_AGENCY", "Agency"
        NONE = "NONE", "None (Self-sponsored)"

    employee = models.ForeignKey(
        Employee,
        on_delete=models.PROTECT,
        related_name="foreign_visits",
        verbose_name="Employee",
    )

    # Centralized agency relationship (optional for legacy records without agency).
    agency = models.ForeignKey(
        Agency,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="foreign_visits",
        verbose_name="Agency",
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

    # Snapshot of the employee's working office at the time of the visit.
    working_office_snapshot = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Working Office",
    )

    # Who arranged/sent the employee on the visit. Kept separate from the
    # employee's working office and from the legacy directorate snapshot.
    sending_arrangement = models.CharField(
        max_length=20,
        choices=SENDING_ARRANGEMENT_CHOICES,
        blank=True,
        default="",
        verbose_name="Sending Arrangement",
    )

    # Free-text agency/sponsor name used when the agency is not listed in the
    # central Agency master. Kept separate from the optional FK link.
    sponsor_agency_name = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Agency / Sponsor (Manual)",
    )

    # Free-text sending office name recorded for this visit. This is
    # deliberately separate from working_office_snapshot and sending_office.
    sending_office_or_agency = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Sending Office",
    )

    # Configurable visit category and policy/approval metadata. No policy
    # rules, eligibility conditions, approval hierarchies, or monetary
    # amounts are inferred; these fields store official references as supplied.
    visit_category = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Foreign Visit Category",
    )

    policy_reference = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Applicable Policy / Regulation Reference",
    )

    approving_authority = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Approving Authority",
    )

    approval_reference = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Approval Reference / Document Number",
    )

    country = models.CharField(
        max_length=100,
        verbose_name="Country",
    )

    purpose = models.TextField(
        blank=True,
        default="",
        verbose_name="Visit Purpose",
    )

    fiscal_year = models.CharField(
        max_length=20,
        blank=True,
        default="",
        verbose_name="Fiscal Year",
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

    # Confirmed TA/DA provider fields (stored separately; NO monetary amounts).
    # Allowed confirmed pairs:
    #   Category 1: ta_provider=NEA,          da_provider=NEA
    #   Category 2: ta_provider=OTHER_AGENCY, da_provider=NEA
    #   Category 3: ta_provider=OTHER_AGENCY, da_provider=OTHER_AGENCY
    ta_provider = models.CharField(
        max_length=20,
        choices=Provider.choices,
        blank=True,
        default="",
        verbose_name="TA Provider",
    )

    da_provider = models.CharField(
        max_length=20,
        choices=Provider.choices,
        blank=True,
        default="",
        verbose_name="DA Provider",
    )

    # Legacy boolean fields retained for backward compatibility with existing
    # API consumers and tests. Synchronized automatically when provider fields
    # are supplied.
    ta_provided = models.BooleanField(
        verbose_name="TA Provided",
    )

    da_provided = models.BooleanField(
        verbose_name="DA Provided",
    )

    # Existing legacy allowance fields preserved for backward compatibility and
    # existing data integrity. Do NOT add new TA/DA monetary amount fields.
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
            models.CheckConstraint(
                condition=(
                    (Q(ta_provider="") & Q(da_provider=""))
                    | (Q(ta_provider="NEA") & Q(da_provider="NEA"))
                    | (Q(ta_provider="OTHER_AGENCY") & Q(da_provider="NEA"))
                    | (
                        Q(ta_provider="OTHER_AGENCY")
                        & Q(da_provider="OTHER_AGENCY")
                    )
                    | (Q(ta_provider="NONE") & Q(da_provider="NEA"))
                    | (Q(ta_provider="NEA") & Q(da_provider="NONE"))
                    | (Q(ta_provider="NONE") & Q(da_provider="NONE"))
                ),
                name="foreignvisit_valid_tada_provider_pair",
            ),
        ]
        indexes = [
            models.Index(fields=["country"], name="foreignvisit_country_idx"),
            models.Index(
                fields=["sending_office"], name="foreignvisit_sending_idx"
            ),
            models.Index(fields=["visit_from"], name="foreignvisit_visit_from_idx"),
            models.Index(fields=["fiscal_year"], name="foreignvisit_fy_idx"),
            models.Index(
                fields=["working_office_snapshot"],
                name="foreignvisit_work_off_idx",
            ),
            models.Index(
                fields=["ta_provider", "da_provider"],
                name="foreignvisit_tada_prov_idx",
            ),
            models.Index(
                fields=["sending_arrangement"],
                name="fv_arrangement_idx",
            ),
            models.Index(
                fields=["sending_office_or_agency"],
                name="fv_sender_idx",
            ),
            models.Index(fields=["visit_category"], name="fv_category_idx"),
            models.Index(fields=["policy_reference"], name="fv_policy_idx"),
        ]

    def clean(self):
        super().clean()
        errors = {}

        self.country = canonicalize_country(self.country)
        if not self.country:
            errors["country"] = "Destination country is required."
        elif is_placeholder_country(self.country):
            errors["country"] = (
                "Enter the actual destination country; "
                "'Other Countries' is not stored as a country."
            )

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

        # Normalize and validate the sending arrangement + actual sender.
        self.sending_arrangement = (self.sending_arrangement or "").strip().upper()
        self.sending_office_or_agency = normalize_whitespace(
            self.sending_office_or_agency
        )
        self.sponsor_agency_name = normalize_whitespace(self.sponsor_agency_name)
        valid_arrangements = {
            value for value, _label in SENDING_ARRANGEMENT_CHOICES
        }
        if (
            self.sending_arrangement
            and self.sending_arrangement not in valid_arrangements
        ):
            errors["sending_arrangement"] = (
                "Invalid sending arrangement. Choose Own Office, Another Office, "
                "or Another Agency."
            )
        if self.sending_arrangement and not self.sending_office_or_agency:
            errors["sending_office_or_agency"] = (
                "Record the sending office name for the "
                "selected sending arrangement."
            )
        if self.sending_office_or_agency and not self.sending_arrangement:
            errors["sending_arrangement"] = (
                "Select a sending arrangement for the recorded sending office."
            )

        # Normalize free-form configurable policy/category metadata.
        self.visit_category = normalize_whitespace(self.visit_category)
        self.policy_reference = normalize_whitespace(self.policy_reference)
        self.approving_authority = normalize_whitespace(self.approving_authority)
        self.approval_reference = normalize_whitespace(self.approval_reference)

        # Normalize/validate Nepali fiscal year format (e.g. '2082/2083' -> '2082/83').
        if self.fiscal_year:
            try:
                self.fiscal_year = normalize_fiscal_year(self.fiscal_year)
            except ValueError as exc:
                errors["fiscal_year"] = str(exc)

        # Enforce the confirmed TA/DA provider categories whenever either
        # provider field is specified.
        if self.ta_provider or self.da_provider:
            if (self.ta_provider, self.da_provider) not in ALLOWED_TA_DA_PAIRS:
                errors["ta_provider"] = (
                    "Invalid TA/DA provider combination. Confirmed categories are: "
                    "Category 1 (TA: NEA, DA: NEA), "
                    "Category 2 (TA: Agency, DA: NEA), "
                    "Category 3 (TA: Agency, DA: Agency), "
                    "Category 4 (TA: Self, DA: NEA), "
                    "Category 5 (TA: NEA, DA: Self), "
                    "Category 6 (TA: Self, DA: Self)."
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

    def calculate_fiscal_year(self):
        """Return derived fiscal year based on actual departure date or visit_from."""
        reference_date = self.actual_departure_date or self.visit_from
        return derive_fiscal_year(reference_date)

    @property
    def ta_da_category(self):
        return derive_ta_da_category(self.ta_provider, self.da_provider)

    @property
    def ta_da_category_label(self):
        return TA_DA_CATEGORY_LABELS.get(self.ta_da_category, "Unclassified / Legacy")

    @property
    def visit_type(self):
        """Derived visit type from the confirmed TA/DA provider pair."""
        return derive_visit_type(self.ta_da_category)

    @property
    def visit_type_label(self):
        return VISIT_TYPE_LABELS.get(self.visit_type, "Unclassified / Legacy")

    @property
    def sending_arrangement_label(self):
        return get_sending_arrangement_label(self.sending_arrangement)

    @property
    def display_purpose(self):
        return self.purpose or self.remarks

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
                sending_name = (
                    Directorate.objects.filter(pk=self.directorate_id)
                    .values_list("name", flat=True)
                    .first()
                )
                if sending_name:
                    self.sending_office = sending_name

            # Keep the working office snapshot populated from the employee profile.
            if not self.working_office_snapshot and self.employee_id:
                work_office = (
                    Employee.objects.filter(pk=self.employee_id)
                    .values_list("working_office", flat=True)
                    .first()
                )
                if work_office:
                    self.working_office_snapshot = work_office

            # Auto-calculate duration when omitted.
            if self.duration_days is None:
                self.duration_days = self.calculate_duration()

            # Auto-calculate fiscal year when omitted.
            if not self.fiscal_year:
                self.fiscal_year = self.calculate_fiscal_year()

            # Synchronize TA/DA providers and legacy booleans safely.
            if self.ta_provider or self.da_provider:
                if (self.ta_provider, self.da_provider) in ALLOWED_TA_DA_PAIRS:
                    self.ta_provided = self.ta_provider == self.Provider.NEA
                    self.da_provided = self.da_provider == self.Provider.NEA
            else:
                derived_ta, derived_da = derive_providers_from_legacy(
                    self.ta_provided,
                    self.da_provided,
                )
                self.ta_provider = derived_ta
                self.da_provider = derived_da

            # Enforce model validation on every normal save (admin, API, shell).
            self.full_clean()

            if kwargs.get("update_fields") is not None:
                kwargs["update_fields"] = set(kwargs["update_fields"]) | {
                    "duration_days",
                    "sending_office",
                    "sending_office_or_agency",
                    "sending_arrangement",
                    "working_office_snapshot",
                    "visit_category",
                    "policy_reference",
                    "approving_authority",
                    "approval_reference",
                    "fiscal_year",
                    "ta_provider",
                    "da_provider",
                    "ta_provided",
                    "da_provided",
                }

        super().save(*args, **kwargs)

    def __str__(self):
        return (
            f"{self.employee} - {self.country} "
            f"({self.visit_from} to {self.visit_to})"
        )
