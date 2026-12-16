from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q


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
    working_office = models.CharField(max_length=255, verbose_name="Working Office")

    class Meta:
        ordering = ("employee_id",)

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
