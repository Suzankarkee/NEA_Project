
from django.contrib import admin
from .models import Employee

@admin.register(Employee)
class EmployeeAdmin(admin.ModelAdmin):
    list_display = (
        'id',
        'employee_id',
        'pan_number',
        'full_name',
        'designation',
        'working_office',
    )
    search_fields = ('employee_id', 'pan_number', 'full_name', 'designation', 'working_office')
    ordering = ('employee_id',)
