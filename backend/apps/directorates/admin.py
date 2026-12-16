from django.contrib import admin

from .models import Directorate


@admin.register(Directorate)
class DirectorateAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "code",
        "is_active",
        "created_at",
    )

    search_fields = ("name", "code")

    list_filter = ("is_active",)

    ordering = ("name",)
