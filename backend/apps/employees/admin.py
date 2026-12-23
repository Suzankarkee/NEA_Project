from django import forms
from django.contrib import admin

from .models import Directorate, Employee, EmployeeIdentity, UserProfile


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
    list_display = ("id", "name", "code", "is_active")
    list_filter = ("is_active",)
    search_fields = ("name", "code")
    ordering = ("name",)


@admin.register(EmployeeIdentity)
class EmployeeIdentityAdmin(admin.ModelAdmin):
    list_display = ("employee_id", "pan_number")
    search_fields = ("employee_id", "pan_number")
    ordering = ("employee_id",)


@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    form = EmployeeAdminForm
    list_display = (
        "id",
        "eid",
        "full_name",
        "designation",
        "department",
        "working_office",
        "directorate",
        "is_active",
    )
    list_filter = ("directorate", "designation", "department", "is_active")
    search_fields = (
        "identity__employee_id",
        "identity__pan_number",
        "full_name",
        "designation",
        "department",
        "working_office",
        "email",
    )
    list_select_related = ("directorate", "identity")
    ordering = ("identity_id",)

    @admin.display(description="EID", ordering="identity__employee_id")
    def eid(self, obj):
        return obj.employee_id


@admin.register(UserProfile)
class UserProfileAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "role", "directorate")
    list_filter = ("role", "directorate")
    search_fields = (
        "user__username",
        "user__first_name",
        "user__last_name",
        "user__email",
    )
    list_select_related = ("user", "directorate")
    autocomplete_fields = ("user", "directorate")
