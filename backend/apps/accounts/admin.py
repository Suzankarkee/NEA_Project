from django.contrib import admin

from .models import DirectorateMembership


@admin.register(DirectorateMembership)
class DirectorateMembershipAdmin(admin.ModelAdmin):
    list_display = ("user", "directorate", "is_active")
    list_filter = ("is_active", "directorate")
    search_fields = ("user__username", "directorate__name", "directorate__code")
    autocomplete_fields = ("user", "directorate")
