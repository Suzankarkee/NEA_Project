from zoneinfo import ZoneInfo

from django.utils import timezone


BUSINESS_TIME_ZONE = ZoneInfo("Asia/Kathmandu")


def business_today():
    return timezone.localdate(timezone.now(), timezone=BUSINESS_TIME_ZONE)


def visit_status(visit_from, visit_to, today=None):
    today = today or business_today()
    if visit_from > today:
        return "Upcoming"
    if visit_to < today:
        return "Completed"
    return "Ongoing"
