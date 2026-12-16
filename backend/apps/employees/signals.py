from django.conf import settings
from django.db.models.signals import post_save
from django.dispatch import receiver

from .models import UserProfile


@receiver(post_save, sender=settings.AUTH_USER_MODEL)
def ensure_superuser_profile(sender, instance, **kwargs):
    """Superusers act as ADMIN users, so keep an ADMIN profile in sync."""
    if instance.is_superuser:
        UserProfile.objects.get_or_create(
            user=instance,
            defaults={"role": "ADMIN", "directorate": None},
        )
