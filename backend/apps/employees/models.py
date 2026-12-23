from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models, transaction
from django.db.models import Q
from django.db.models.functions import Lower
from django.db.models.signals import post_delete
from django.dispatch import receiver


_MISSING = object()


class Directorate(models.Model):
    name = models.CharField(max_length=255, unique=True)
    code = models.CharField(max_length=20, unique=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("name",)

    def __str__(self):
        return self.name


class EmployeeIdentity(models.Model):
    """Normalized employee identity: one row per unique EID + PAN pair."""

    employee_id = models.CharField(
        max_length=20,
        primary_key=True,
        verbose_name="Employee ID (EID)",
    )
    pan_number = models.CharField(max_length=10, verbose_name="PAN Number")

    class Meta:
        ordering = ("employee_id",)
        verbose_name = "Employee Identity"
        verbose_name_plural = "Employee Identities"
        constraints = [
            models.UniqueConstraint(
                Lower("employee_id"),
                name="employee_employee_id_ci_unique",
            ),
            models.UniqueConstraint(
                Lower("pan_number"),
                name="employee_pan_ci_unique",
            ),
            models.UniqueConstraint(
                Lower("employee_id"),
                Lower("pan_number"),
                name="employee_eid_pan_ci_unique",
            ),
        ]

    def __str__(self):
        return f"{self.employee_id} / {self.pan_number}"


class Employee(models.Model):
    identity = models.OneToOneField(
        EmployeeIdentity,
        on_delete=models.CASCADE,
        related_name="employee",
        verbose_name="Employee Identity (EID / PAN)",
    )
    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="employees",
        verbose_name="Directorate",
    )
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
        ordering = ("identity_id",)
        indexes = [
            models.Index(fields=["full_name"], name="employee_full_name_idx"),
            models.Index(fields=["working_office"], name="employee_working_office_idx"),
            models.Index(fields=["department"], name="employee_department_idx"),
        ]

    def __init__(self, *args, **kwargs):
        # Keep the public Employee(employee_id=..., pan_number=...) API working
        # while storing the normalized identity in EmployeeIdentity.
        employee_id = kwargs.pop("employee_id", _MISSING)
        pan_number = kwargs.pop("pan_number", _MISSING)
        super().__init__(*args, **kwargs)
        if employee_id is not _MISSING:
            self.employee_id = employee_id
        if pan_number is not _MISSING:
            self.pan_number = pan_number

    @property
    def employee_id(self):
        pending = getattr(self, "_pending_employee_id", None)
        if pending is not None:
            return pending
        return self.identity_id or ""

    @employee_id.setter
    def employee_id(self, value):
        self._pending_employee_id = " ".join((value or "").split()).upper()

    @property
    def pan_number(self):
        pending = getattr(self, "_pending_pan_number", None)
        if pending is not None:
            return pending
        if not self.identity_id:
            return ""
        return self.identity.pan_number

    @pan_number.setter
    def pan_number(self, value):
        self._pending_pan_number = " ".join((value or "").split())

    def clean(self):
        super().clean()
        employee_id = (self.employee_id or "").strip().upper()
        pan_number = (self.pan_number or "").strip()
        if not employee_id:
            raise ValidationError({"employee_id": "Employee ID (EID) is required."})
        if not pan_number:
            raise ValidationError({"pan_number": "PAN number is required."})

        errors = {}
        eid_dupes = EmployeeIdentity.objects.filter(employee_id__iexact=employee_id)
        if self.identity_id:
            eid_dupes = eid_dupes.exclude(pk=self.identity_id)
        if eid_dupes.exists():
            errors["employee_id"] = (
                f"An employee with EID '{employee_id}' already exists."
            )

        pan_dupes = EmployeeIdentity.objects.filter(pan_number__iexact=pan_number)
        if self.identity_id:
            pan_dupes = pan_dupes.exclude(pk=self.identity_id)
        if pan_dupes.exists():
            errors["pan_number"] = (
                f"An employee with PAN '{pan_number}' already exists."
            )
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        pending_eid = getattr(self, "_pending_employee_id", None)
        pending_pan = getattr(self, "_pending_pan_number", None)
        old_identity = None

        with transaction.atomic():
            identity = None
            if self.identity_id:
                try:
                    identity = self.identity
                except EmployeeIdentity.DoesNotExist:
                    identity = None

            if pending_eid is not None or pending_pan is not None or identity is None:
                desired_eid = (
                    pending_eid
                    if pending_eid is not None
                    else (identity.employee_id if identity else self.identity_id)
                )
                desired_pan = (
                    pending_pan
                    if pending_pan is not None
                    else (identity.pan_number if identity else "")
                )
                desired_eid = " ".join((desired_eid or "").split()).upper()
                desired_pan = " ".join((desired_pan or "").split())

                if identity is None:
                    identity = EmployeeIdentity.objects.create(
                        employee_id=desired_eid,
                        pan_number=desired_pan,
                    )
                elif pending_eid is not None and desired_eid != identity.employee_id:
                    old_identity = identity
                    identity = EmployeeIdentity.objects.create(
                        employee_id=desired_eid,
                        pan_number=desired_pan,
                    )
                elif pending_pan is not None and desired_pan != identity.pan_number:
                    identity.pan_number = desired_pan
                    identity.save(update_fields=["pan_number"])

                self.identity = identity
                if old_identity is not None and kwargs.get("update_fields"):
                    update_fields = set(kwargs["update_fields"])
                    update_fields.add("identity")
                    kwargs["update_fields"] = list(update_fields)

            super().save(*args, **kwargs)

            if old_identity is not None:
                EmployeeIdentity.objects.filter(pk=old_identity.pk).delete()

        self.__dict__.pop("_pending_employee_id", None)
        self.__dict__.pop("_pending_pan_number", None)

    def __str__(self):
        return f"{self.employee_id} - {self.full_name}"


@receiver(post_delete, sender=Employee)
def _delete_employee_identity(sender, instance, **kwargs):
    if instance.identity_id:
        EmployeeIdentity.objects.filter(pk=instance.identity_id).delete()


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
