from django import forms
from django.contrib import admin

from .models import (
    Branch,
    Department,
    Directorate,
    Employee,
    EmployeeIdentity,
    SubBranch,
    UserProfile,
)


class EmployeeIdentityChoiceField(forms.ModelChoiceField):
    def label_from_instance(self, obj):
        return obj.employee_id


class EmployeeAdminForm(forms.ModelForm):
    identity = EmployeeIdentityChoiceField(
        queryset=EmployeeIdentity.objects.all(),
        label="Employee ID (EID)",
    )

    class Meta:
        model = Employee
        fields = [
            "identity",
            "directorate",
            "assigned_department",
            "assigned_branch",
            "assigned_sub_branch",
            "full_name",
            "designation",
            "department",
            "working_office",
            "email",
            "phone",
            "is_active",
        ]


@admin.register(Directorate)
class DirectorateAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "email", "is_active")
    list_filter = ("is_active",)
    search_fields = ("name", "email")
    ordering = ("name",)


@admin.register(Department)
class DepartmentAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "unit_type", "directorate", "email", "is_active")
    list_filter = ("directorate", "unit_type", "is_active")
    search_fields = ("name", "email", "directorate__name")
    list_select_related = ("directorate",)
    ordering = ("directorate__name", "name")


@admin.register(Branch)
class BranchAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "department", "directorate_name", "email", "is_active")
    list_filter = ("department__directorate", "is_active")
    search_fields = ("name", "email", "department__name", "department__directorate__name")
    list_select_related = ("department", "department__directorate")
    ordering = ("department__name", "name")

    @admin.display(description="Directorate", ordering="department__directorate__name")
    def directorate_name(self, obj):
        return obj.department.directorate.name


@admin.register(SubBranch)
class SubBranchAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "branch", "department_name", "email", "is_active")
    list_filter = ("branch__department__directorate", "is_active")
    search_fields = ("name", "email", "branch__name", "branch__department__name")
    list_select_related = ("branch", "branch__department", "branch__department__directorate")
    ordering = ("branch__name", "name")

    @admin.display(description="Department", ordering="branch__department__name")
    def department_name(self, obj):
        return obj.branch.department.name


@admin.register(EmployeeIdentity)
class EmployeeIdentityAdmin(admin.ModelAdmin):
    list_display = ("employee_id", "pan_number")
    search_fields = ("employee_id", "pan_number")
    ordering = ("employee_id",)


@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    form = EmployeeAdminForm
    list_display = (
        "eid",
        "pan_no",
        "full_name",
        "designation",
        "directorate",
        "department_display",
        "branch_display",
        "sub_branch_display",
        "working_office",
    )
    list_filter = ("directorate", "designation", "assigned_department", "is_active")
    search_fields = (
        "identity__employee_id",
        "identity__pan_number",
        "full_name",
        "designation",
        "directorate__name",
        "assigned_department__name",
        "assigned_branch__name",
        "assigned_sub_branch__name",
        "department",
        "working_office",
        "email",
    )
    list_select_related = (
        "directorate",
        "identity",
        "assigned_department",
        "assigned_branch",
        "assigned_sub_branch",
    )
    ordering = ("identity_id",)

    @admin.display(description="EID", ordering="identity__employee_id")
    def eid(self, obj):
        return obj.employee_id

    @admin.display(description="PAN No", ordering="identity__pan_number")
    def pan_no(self, obj):
        return obj.pan_number

    @admin.display(description="Department", ordering="assigned_department__name")
    def department_display(self, obj):
        return obj.assigned_department.name if obj.assigned_department_id else "-"

    @admin.display(description="Branch", ordering="assigned_branch__name")
    def branch_display(self, obj):
        return obj.assigned_branch.name if obj.assigned_branch_id else "-"

    @admin.display(description="Sub Branch", ordering="assigned_sub_branch__name")
    def sub_branch_display(self, obj):
        return obj.assigned_sub_branch.name if obj.assigned_sub_branch_id else "-"


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "role", "directorate")
    list_filter = ("role", "directorate")
    search_fields = (
        "user__username",
        "user__first_name",
        "user__last_name",
        "user__email",
        "full_name",
    )
    list_select_related = ("user", "directorate")
    autocomplete_fields = ("user", "directorate")
