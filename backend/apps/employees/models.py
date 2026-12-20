from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.db.models.functions import Lower


class Directorate(models.Model):
    name = models.CharField(max_length=255, unique=True)
    code = models.CharField(max_length=20, unique=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class Employee(models.Model):
    employee_id = models.CharField(
        max_length=20,
        unique=True,
        verbose_name="Employee ID (EID)",
    )
    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="employees",
        verbose_name="Directorate",
    )
    pan_number = models.CharField(max_length=10, verbose_name="PAN Number")
    full_name = models.CharField(max_length=255, verbose_name="Full Name")
    designation = models.CharField(max_length=100, verbose_name="Designation")
    department = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Department",
    )
    working_office = models.CharField(max_length=255, verbose_name="Working Office")
    email = models.EmailField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Email",
    )
    phone = models.CharField(
        max_length=30,
        blank=True,
        default="",
        verbose_name="Phone",
    )
    is_active = models.BooleanField(default=True, verbose_name="Active")

    class Meta:
        ordering = ("employee_id",)
        constraints = [
            models.UniqueConstraint(
                Lower("employee_id"),
                name="employee_employee_id_ci_unique",
            ),
            models.UniqueConstraint(
                Lower("pan_number"),
                name="employee_pan_ci_unique",
            ),
        ]
        indexes = [
            models.Index(fields=["full_name"], name="employee_full_name_idx"),
            models.Index(fields=["working_office"], name="employee_working_office_idx"),
            models.Index(fields=["department"], name="employee_department_idx"),
        ]

    def clean(self):
        super().clean()
        self.employee_id = (self.employee_id or "").strip().upper()
        self.pan_number = (self.pan_number or "").strip()
        if not self.employee_id:
            raise ValidationError({"employee_id": "Employee ID (EID) is required."})
        if not self.pan_number:
            raise ValidationError({"pan_number": "PAN number is required."})

        errors = {}
        eid_dupes = Employee.objects.filter(employee_id__iexact=self.employee_id)
        if self.pk:
            eid_dupes = eid_dupes.exclude(pk=self.pk)
        if eid_dupes.exists():
            errors["employee_id"] = (
                f"An employee with EID '{self.employee_id}' already exists."
            )

        pan_dupes = Employee.objects.filter(pan_number__iexact=self.pan_number)
        if self.pk:
            pan_dupes = pan_dupes.exclude(pk=self.pk)
        if pan_dupes.exists():
            errors["pan_number"] = (
                f"An employee with PAN '{self.pan_number}' already exists."
            )
        if errors:
            raise ValidationError(errors)

    def __str__(self):
        return f"{self.employee_id} - {self.full_name}"


class UserProfile(models.Model):
    ROLE_CHOICES = [
        ("ADMIN", "Admin"),
        ("DIRECTORATE", "Directorate"),
    ]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="profile",
    )
    role = models.CharField(max_length=20, choices=ROLE_CHOICES)
    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="users",
        null=True,
        blank=True,
    )

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(role="ADMIN", directorate__isnull=True)
                    | Q(role="DIRECTORATE", directorate__isnull=False)
                ),
                name="userprofile_role_directorate_consistency",
            )
        ]

    def clean(self):
        super().clean()
        errors = {}

        if self.role == "DIRECTORATE" and self.directorate_id is None:
            errors["directorate"] = (
                "A directorate is required for users with the Directorate role."
            )

        if self.role == "ADMIN" and self.directorate_id is not None:
            errors["directorate"] = (
                "Admin users are central and cannot be assigned to a directorate."
            )

        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if not kwargs.get("raw"):
            self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.user.username} - {self.role}"
