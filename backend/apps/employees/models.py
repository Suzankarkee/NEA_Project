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
    email = models.CharField(max_length=255, blank=True, default="")
    username_ref = models.CharField(max_length=255, blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("sort_order", "name")
        verbose_name = "Directorate"
        verbose_name_plural = "Directorates"

    def __str__(self):
        return self.name


class Department(models.Model):
    UNIT_TYPE_CHOICES = [
        ("DEPARTMENT", "Department"),
        ("PROVINCE", "Provincial / Division Office"),
        ("DIVISION", "Division"),
        ("SECTION", "Section"),
    ]

    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="departments",
    )
    name = models.CharField(max_length=255)
    code = models.CharField(max_length=30, blank=True, default="")
    unit_type = models.CharField(
        max_length=20,
        choices=UNIT_TYPE_CHOICES,
        default="DEPARTMENT",
    )
    email = models.CharField(max_length=255, blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("directorate__name", "sort_order", "name")
        verbose_name = "Department / Province"
        verbose_name_plural = "Departments / Provinces"
        constraints = [
            models.UniqueConstraint(
                fields=["directorate", "name"],
                name="department_directorate_name_unique",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.directorate.name})"


class Branch(models.Model):
    department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="branches",
    )
    name = models.CharField(max_length=255)
    code = models.CharField(max_length=30, blank=True, default="")
    email = models.CharField(max_length=255, blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("department__name", "sort_order", "name")
        verbose_name = "Branch / Office"
        verbose_name_plural = "Branches / Offices"
        constraints = [
            models.UniqueConstraint(
                fields=["department", "name"],
                name="branch_department_name_unique",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.department.name})"


class SubBranch(models.Model):
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        related_name="sub_branches",
    )
    name = models.CharField(max_length=255)
    code = models.CharField(max_length=30, blank=True, default="")
    email = models.CharField(max_length=255, blank=True, default="")
    sort_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("branch__name", "sort_order", "name")
        verbose_name = "Sub-Branch"
        verbose_name_plural = "Sub-Branches"
        constraints = [
            models.UniqueConstraint(
                fields=["branch", "name"],
                name="subbranch_branch_name_unique",
            )
        ]

    def __str__(self):
        return f"{self.name} ({self.branch.name})"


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
        verbose_name = "Employee ID & PAN"
        verbose_name_plural = "Employee IDs & PANs"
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
    assigned_department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="employees",
        null=True,
        blank=True,
        verbose_name="Assigned Department / Province / Division",
    )
    assigned_branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        related_name="employees",
        null=True,
        blank=True,
        verbose_name="Assigned Branch / Office",
    )
    assigned_sub_branch = models.ForeignKey(
        SubBranch,
        on_delete=models.PROTECT,
        related_name="employees",
        null=True,
        blank=True,
        verbose_name="Assigned Sub Branch",
    )
    full_name = models.CharField(max_length=255, verbose_name="Full Name")
    designation = models.CharField(
        max_length=100, db_index=True, verbose_name="Designation"
    )
    department = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Department",
    )
    working_office = models.CharField(
        max_length=255,
        blank=True,
        default="",
        verbose_name="Working Office",
    )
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
    is_active = models.BooleanField(
        default=True, db_index=True, verbose_name="Active"
    )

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
        if self.assigned_sub_branch_id:
            if not self.assigned_branch_id:
                self.assigned_branch = self.assigned_sub_branch.branch
            elif self.assigned_sub_branch.branch_id != self.assigned_branch_id:
                errors["assigned_sub_branch"] = (
                    "Sub Branch does not belong to the selected Branch."
                )
        if self.assigned_branch_id:
            if not self.assigned_department_id:
                self.assigned_department = self.assigned_branch.department
            elif self.assigned_branch.department_id != self.assigned_department_id:
                errors["assigned_branch"] = (
                    "Branch does not belong to the selected Department."
                )
        if self.assigned_department_id:
            if not self.directorate_id:
                self.directorate = self.assigned_department.directorate
            elif self.assigned_department.directorate_id != self.directorate_id:
                errors["assigned_department"] = (
                    "Department does not belong to the selected Directorate."
                )
        if errors:
            raise ValidationError(errors)

    def get_assigned_office_label(self):
        if self.assigned_sub_branch_id:
            return self.assigned_sub_branch.name
        if self.assigned_branch_id:
            return self.assigned_branch.name
        if self.assigned_department_id:
            return self.assigned_department.name
        if self.working_office:
            return self.working_office
        return self.directorate.name if self.directorate_id else ""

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

            if not self.department and self.assigned_department_id:
                self.department = self.assigned_department.name
            if not self.working_office:
                self.working_office = self.get_assigned_office_label()

            super().save(*args, **kwargs)

            if old_identity is not None:
                EmployeeIdentity.objects.filter(pk=old_identity.pk).delete()

            if not kwargs.get("raw") and self.directorate_id:
                current = (
                    EmployeeAssignment.objects.filter(employee=self, is_current=True)
                    .first()
                )
                changed = (
                    current is None
                    or current.directorate_id != self.directorate_id
                    or current.department_id != self.assigned_department_id
                    or current.branch_id != self.assigned_branch_id
                    or current.sub_branch_id != self.assigned_sub_branch_id
                )
                if changed:
                    if current is not None:
                        EmployeeAssignment.objects.filter(pk=current.pk).update(
                            is_current=False
                        )
                    EmployeeAssignment.objects.create(
                        employee=self,
                        directorate=self.directorate,
                        department=self.assigned_department,
                        branch=self.assigned_branch,
                        sub_branch=self.assigned_sub_branch,
                        is_current=True,
                    )

        self.__dict__.pop("_pending_employee_id", None)
        self.__dict__.pop("_pending_pan_number", None)

    def __str__(self):
        return f"{self.employee_id} - {self.full_name}"


@receiver(post_delete, sender=Employee)
def _delete_employee_identity(sender, instance, **kwargs):
    if instance.identity_id:
        EmployeeIdentity.objects.filter(pk=instance.identity_id).delete()


class EmployeeAssignment(models.Model):
    LEVEL_CHOICES = [
        ("DIRECTORATE", "Directorate"),
        ("DEPARTMENT", "Department / Province / Division"),
        ("BRANCH", "Branch / Office"),
        ("SUB_BRANCH", "Sub Branch"),
    ]

    employee = models.ForeignKey(
        Employee,
        on_delete=models.CASCADE,
        related_name="assignments",
    )
    directorate = models.ForeignKey(
        Directorate,
        on_delete=models.PROTECT,
        related_name="employee_assignments",
    )
    department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="employee_assignments",
        null=True,
        blank=True,
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        related_name="employee_assignments",
        null=True,
        blank=True,
    )
    sub_branch = models.ForeignKey(
        SubBranch,
        on_delete=models.PROTECT,
        related_name="employee_assignments",
        null=True,
        blank=True,
    )
    assignment_level = models.CharField(
        max_length=20,
        choices=LEVEL_CHOICES,
        default="DIRECTORATE",
    )
    effective_from = models.DateField(null=True, blank=True)
    effective_to = models.DateField(null=True, blank=True)
    is_current = models.BooleanField(default=True)
    remarks = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-is_current", "-id")
        verbose_name = "Employee Placement History"
        verbose_name_plural = "Employee Placement History"
        constraints = [
            models.UniqueConstraint(
                fields=["employee"],
                condition=Q(is_current=True),
                name="employeeassignment_one_current_per_employee",
            )
        ]

    def derive_level(self):
        if self.sub_branch_id:
            return "SUB_BRANCH"
        if self.branch_id:
            return "BRANCH"
        if self.department_id:
            return "DEPARTMENT"
        return "DIRECTORATE"

    def clean(self):
        super().clean()
        errors = {}
        if self.sub_branch_id:
            if not self.branch_id:
                self.branch = self.sub_branch.branch
            elif self.sub_branch.branch_id != self.branch_id:
                errors["sub_branch"] = "Sub Branch does not belong to the selected Branch."
        if self.branch_id:
            if not self.department_id:
                self.department = self.branch.department
            elif self.branch.department_id != self.department_id:
                errors["branch"] = "Branch does not belong to the selected Department."
        if self.department_id:
            if not self.directorate_id:
                self.directorate = self.department.directorate
            elif self.department.directorate_id != self.directorate_id:
                errors["department"] = "Department does not belong to the selected Directorate."
        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if not kwargs.get("raw"):
            self.assignment_level = self.derive_level()
            self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.employee} -> {self.directorate} ({self.assignment_level})"


class UserProfile(models.Model):
    ROLE_CHOICES = [
        ("ADMIN", "Admin"),
        ("DIRECTORATE", "Directorate"),
        ("DEPARTMENT", "Department / Province"),
        ("BRANCH", "Branch / Office"),
        ("SUB_BRANCH", "Sub Branch"),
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
    department = models.ForeignKey(
        Department,
        on_delete=models.PROTECT,
        related_name="users",
        null=True,
        blank=True,
    )
    branch = models.ForeignKey(
        Branch,
        on_delete=models.PROTECT,
        related_name="users",
        null=True,
        blank=True,
    )
    sub_branch = models.ForeignKey(
        SubBranch,
        on_delete=models.PROTECT,
        related_name="users",
        null=True,
        blank=True,
    )
    # Personnel & contact info for the portal user
    full_name = models.CharField(max_length=255, blank=True, default="")
    designation = models.CharField(max_length=100, blank=True, default="")
    email = models.EmailField(max_length=255, blank=True, default="")
    phone = models.CharField(max_length=30, blank=True, default="")
    employee = models.OneToOneField(
        Employee,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="user_profile",
    )
    # Granular portal permissions
    can_manage_employees = models.BooleanField(default=True)
    can_manage_visits = models.BooleanField(default=True)
    can_export_reports = models.BooleanField(default=True)
    can_manage_org = models.BooleanField(default=False)

    class Meta:
        verbose_name = "Portal User Account"
        verbose_name_plural = "Portal User Accounts"
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(role="ADMIN", directorate__isnull=True)
                    | (~Q(role="ADMIN") & Q(directorate__isnull=False))
                ),
                name="userprofile_role_directorate_consistency",
            )
        ]

    def clean(self):
        super().clean()
        errors = {}

        if self.role == "ADMIN":
            if any([self.directorate_id, self.department_id, self.branch_id, self.sub_branch_id]):
                errors["directorate"] = (
                    "Admin users are central and cannot be assigned to an organizational unit."
                )
        else:
            if self.sub_branch_id and not self.branch_id:
                self.branch = self.sub_branch.branch
            if self.branch_id and not self.department_id:
                self.department = self.branch.department
            if self.department_id and not self.directorate_id:
                self.directorate = self.department.directorate

            if self.directorate_id is None:
                errors["directorate"] = (
                    "A directorate is required for non-Admin portal users."
                )
            if self.department_id and self.directorate_id and self.department.directorate_id != self.directorate_id:
                errors["department"] = "Department does not belong to the selected Directorate."
            if self.branch_id and self.department_id and self.branch.department_id != self.department_id:
                errors["branch"] = "Branch does not belong to the selected Department."
            if self.sub_branch_id and self.branch_id and self.sub_branch.branch_id != self.branch_id:
                errors["sub_branch"] = "Sub Branch does not belong to the selected Branch."

        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if not kwargs.get("raw"):
            self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.user.username} - {self.role}"
