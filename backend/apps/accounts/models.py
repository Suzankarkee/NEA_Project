from django.conf import settings
from django.db import models


class DirectorateMembership(models.Model):
    """Assign one ordinary Django account to one Directorate."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="directorate_membership",
        verbose_name="User Account",
    )
    directorate = models.ForeignKey(
        "directorates.Directorate",
        on_delete=models.PROTECT,
        related_name="user_memberships",
        verbose_name="Directorate",
    )
    is_active = models.BooleanField(default=True, verbose_name="Membership Active")

    class Meta:
        ordering = ("directorate__name", "user__username")
        verbose_name = "Directorate Membership"
        verbose_name_plural = "Directorate Memberships"

    def __str__(self):
        return f"{self.user.get_username()} — {self.directorate.name}"
