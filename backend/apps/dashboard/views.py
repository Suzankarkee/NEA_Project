from collections import Counter, defaultdict
from decimal import Decimal

from django.db.models import Count
from django.db.models.functions import TruncMonth, TruncYear
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsActivePortalUser
from apps.accounts.services import (
    get_active_membership,
    is_active_admin,
    scope_queryset,
)
from apps.directorates.models import Directorate
from apps.employees.models import Employee
from apps.foreign_visits.models import ForeignVisit
from apps.foreign_visits.serializers import ForeignVisitSerializer
from apps.foreign_visits.status import business_today, visit_status


RECENT_VISIT_LIMIT = 8
UPCOMING_VISIT_LIMIT = 5
TOP_COUNTRY_LIMIT = 6


def _eligible_days(visit):
    """Match the dashboard's allowance day choice using the stored visit dates."""
    if visit.actual_departure_date and visit.actual_arrival_date:
        return (visit.actual_arrival_date - visit.actual_departure_date).days
    if visit.visit_from and visit.visit_to:
        return (visit.visit_to - visit.visit_from).days
    return visit.duration_days


def _allowance_amount(visit):
    """Return (currency, amount, eligible days), or None for incomplete data."""
    if visit.per_day_allowance is None:
        return None
    days = _eligible_days(visit)
    if days is None or days < 0:
        return None
    return (
        visit.allowance_currency or "USD",
        visit.per_day_allowance * days,
        days,
    )


def _money(value):
    return format(value.quantize(Decimal("0.01")), "f")


def _allowance_summary(visits):
    by_currency = defaultdict(lambda: {
        "total_amount": Decimal("0"),
        "funded_visits": 0,
        "eligible_days": 0,
    })
    for visit in visits:
        result = _allowance_amount(visit)
        if result is None:
            continue
        currency, amount, days = result
        bucket = by_currency[currency]
        bucket["total_amount"] += amount
        bucket["funded_visits"] += 1
        bucket["eligible_days"] += days

    result = []
    for currency in sorted(by_currency):
        bucket = by_currency[currency]
        count = bucket["funded_visits"]
        result.append({
            "currency": currency,
            "total_amount": _money(bucket["total_amount"]),
            "average_per_funded_visit": _money(bucket["total_amount"] / count),
            "funded_visits": count,
            "eligible_days": bucket["eligible_days"],
        })
    return result


def _chart_rows(queryset, truncation, date_field="visit_from"):
    rows = (
        queryset.annotate(period=truncation(date_field))
        .values("period")
        .annotate(value=Count("pk"))
        .order_by("period")
    )
    chart_rows = [
        {"label": row["period"].strftime("%Y-%m" if truncation is TruncMonth else "%Y"),
         "value": row["value"]}
        for row in rows
    ]
    return chart_rows[-8:] if truncation is TruncMonth else chart_rows


def _country_counts(visits):
    rows = (
        visits.values("country")
        .annotate(value=Count("pk"))
        .order_by("-value", "country")[:TOP_COUNTRY_LIMIT]
    )
    return [{"label": row["country"], "value": row["value"]} for row in rows]


def _directorate_statistics():
    directorates = Directorate.objects.annotate(
        total_employees=Count("employees", distinct=True),
        total_foreign_visits=Count("employees__foreign_visits", distinct=True),
    )
    return sorted(
        [
            {
                "id": directorate.pk,
                "name": directorate.name,
                "total_employees": directorate.total_employees,
                "total_foreign_visits": directorate.total_foreign_visits,
            }
            for directorate in directorates
        ],
        key=lambda row: (-row["total_foreign_visits"], row["name"].casefold()),
    )


def _scoped_queryset(user):
    employees = scope_queryset(Employee.objects.all(), user, "directorate_id")
    visits = scope_queryset(
        ForeignVisit.objects.select_related("employee", "employee__directorate"),
        user,
        "employee__directorate_id",
    )
    return employees, visits


def _status_counts(visits, today):
    """Count statuses with the same helper used by ForeignVisit serialization."""
    counts = Counter({"Upcoming": 0, "Ongoing": 0, "Completed": 0})
    for visit_from, visit_to in visits.values_list("visit_from", "visit_to").iterator():
        counts[visit_status(visit_from, visit_to, today=today)] += 1
    return counts


def _visit_lists(visits, today, request):
    # ``visit_to >= today`` narrows the database work to possible upcoming or
    # ongoing visits. The shared helper makes the final status decision.
    active_queryset = visits.filter(visit_to__gte=today).order_by(
        "visit_from", "visit_to", "pk"
    )
    upcoming_and_ongoing = []
    for visit in active_queryset.iterator():
        if visit_status(visit.visit_from, visit.visit_to, today=today) in {
            "Upcoming", "Ongoing"
        }:
            upcoming_and_ongoing.append(visit)
            if len(upcoming_and_ongoing) == UPCOMING_VISIT_LIMIT:
                break

    # “Recent” follows the existing dashboard's visit-date meaning: latest
    # departure date first, with the newest database ID breaking ties.
    recent = visits.order_by("-visit_from", "-pk")[:RECENT_VISIT_LIMIT]
    serializer_context = {"request": request}
    return {
        "upcoming_and_ongoing_visits": ForeignVisitSerializer(
            upcoming_and_ongoing, many=True, context=serializer_context
        ).data,
        "recent_visits": ForeignVisitSerializer(
            recent, many=True, context=serializer_context
        ).data,
    }


def _build_dashboard(user, request):
    employees, visits = _scoped_queryset(user)
    today = business_today()
    status_counts = _status_counts(visits, today)
    total_employees = employees.count()
    total_visits = visits.count()

    visit_rows = list(visits)
    allowance_by_currency = _allowance_summary(visit_rows)
    allowance_by_directorate = defaultdict(list)
    allowance_by_country = defaultdict(list)
    allowance_by_month = defaultdict(list)
    for visit in visit_rows:
        amount = _allowance_amount(visit)
        if amount is None:
            continue
        currency, value, _days = amount
        directorate_name = visit.employee.directorate.name if visit.employee.directorate_id else None
        if directorate_name:
            allowance_by_directorate[directorate_name].append((currency, value))
        allowance_by_country[visit.country].append((currency, value))
        allowance_by_month[visit.visit_from.strftime("%Y-%m")].append((currency, value))

    charts = {
        "monthly_visits": _chart_rows(visits, TruncMonth),
        "yearly_visits": _chart_rows(visits, TruncYear),
        "countries": _country_counts(visits),
    }
    if is_active_admin(user):
        all_directorates = _directorate_statistics()
        charts["directorates"] = [
            {"label": item["name"], "value": item["total_foreign_visits"]}
            for item in all_directorates
        ] if total_visits else []
        directorate_count = Directorate.objects.count()
        active_directorate_count = Directorate.objects.filter(is_active=True).count()
        directorate_rows = all_directorates
        directorate_identity = None
    else:
        membership = get_active_membership(user)
        # The permission rejects missing/inactive memberships. Keep this guard
        # so this service remains safe if called independently in the future.
        if membership is None:
            directorate_rows = []
            directorate_identity = None
        else:
            directorate = membership.directorate
            directorate_rows = []
            directorate_identity = {
                "id": directorate.pk,
                "name": directorate.name,
                "code": directorate.code,
            }
        directorate_count = None
        active_directorate_count = None

    allowance_charts = {
        "by_currency": allowance_by_currency,
        "by_directorate": [
            {"label": name, "by_currency": _allowance_summary_from_pairs(pairs)}
            for name, pairs in sorted(allowance_by_directorate.items())
        ],
        "by_country": [
            {"label": name, "by_currency": _allowance_summary_from_pairs(pairs)}
            for name, pairs in sorted(allowance_by_country.items())
        ],
        "by_month": [
            {"label": month, "by_currency": _allowance_summary_from_pairs(pairs)}
            for month, pairs in sorted(allowance_by_month.items())
        ],
    }

    summary = {
        "total_employees": total_employees,
        "total_foreign_visits": total_visits,
        "upcoming_visits": status_counts["Upcoming"],
        "ongoing_visits": status_counts["Ongoing"],
        "completed_visits": status_counts["Completed"],
        "total_countries": visits.values("country").distinct().count(),
        "ta_provided_count": visits.filter(ta_provided=True).count(),
        "da_provided_count": visits.filter(da_provided=True).count(),
        "total_directorates": directorate_count,
        "active_directorates": active_directorate_count,
    }
    payload = {
        "role": "ADMIN" if is_active_admin(user) else "DIRECTORATE",
        "directorate": directorate_identity,
        "summary": summary,
        "charts": charts,
        "allowance": allowance_charts,
        "directorate_statistics": directorate_rows,
        "lists": _visit_lists(visits, today, request),
        # No backend audit log exists yet; do not present browser/demo entries
        # as real system activity.
        "recent_activity": [],
        "recent_activity_supported": False,
        "meta": {
            "business_date": today.isoformat(),
            "recent_visits_limit": RECENT_VISIT_LIMIT,
            "upcoming_and_ongoing_visits_limit": UPCOMING_VISIT_LIMIT,
            "recent_visits_order": "visit_from_desc_then_id_desc",
            "upcoming_and_ongoing_order": "visit_from_asc_then_visit_to_asc_then_id_asc",
            "upcoming_definition": "visit_from_after_business_date",
            "ongoing_definition": "visit_from_on_or_before_business_date_and_visit_to_on_or_after_business_date",
        },
    }
    return payload


def _allowance_summary_from_pairs(pairs):
    buckets = defaultdict(lambda: {"total": Decimal("0"), "count": 0})
    for currency, amount in pairs:
        buckets[currency]["total"] += amount
        buckets[currency]["count"] += 1
    return [
        {
            "currency": currency,
            "total_amount": _money(bucket["total"]),
            "funded_visits": bucket["count"],
        }
        for currency, bucket in sorted(buckets.items())
    ]


class DashboardView(APIView):
    permission_classes = (IsActivePortalUser,)

    def get(self, request):
        return Response(_build_dashboard(request.user, request))
