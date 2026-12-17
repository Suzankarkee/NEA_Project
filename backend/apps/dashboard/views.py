from rest_framework.views import APIView
from rest_framework.response import Response

from django.utils import timezone
from django.db.models import Count

from apps.employees.models import Employee, Directorate
from apps.employees.permissions import get_user_profile
from apps.foreign_visits.models import ForeignVisit

from .models import ActivityLog
from .serializers import ActivityLogSerializer


def get_dashboard_querysets(user):
    """
    Return data restricted according to the authenticated user's role.
    """

    profile = get_user_profile(user)

    # Superusers and central Admin users can access organization-wide data.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return (
            Employee.objects.all(),
            Directorate.objects.all(),
            ForeignVisit.objects.all(),
        )

    # Directorate users can access only their own directorate's data.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        directorate_id = profile.directorate_id

        return (
            Employee.objects.filter(directorate_id=directorate_id),
            Directorate.objects.filter(id=directorate_id),
            ForeignVisit.objects.filter(
                directorate_id=directorate_id,
                employee__directorate_id=directorate_id,
            ),
        )

    # Invalid profiles receive no organizational data.
    return (
        Employee.objects.none(),
        Directorate.objects.none(),
        ForeignVisit.objects.none(),
    )


class DashboardAPIView(APIView):

    def get(self, request):

        today = timezone.localdate()

        employees, directorates, visits = get_dashboard_querysets(
            request.user
        )

        total_employees = employees.count()

        total_directorates = directorates.count()

        total_visits = visits.count()

        upcoming_visits = visits.filter(
            visit_from__gt=today
        ).count()

        ongoing_visits = visits.filter(
            visit_from__lte=today,
            visit_to__gte=today
        ).count()

        completed_visits = visits.filter(
            visit_to__lt=today
        ).count()

        return Response({

            "total_employees": total_employees,

            "total_directorates": total_directorates,

            "total_foreign_visits": total_visits,

            "upcoming_visits": upcoming_visits,

            "ongoing_visits": ongoing_visits,

            "completed_visits": completed_visits,

        })


class DirectorateStatisticsAPIView(APIView):

    def get(self, request):

        employees, directorates, visits = get_dashboard_querysets(
            request.user
        )

        statistics = directorates.annotate(
            total_employees=Count("employees", distinct=True),
            total_visits=Count("foreign_visits", distinct=True)
        ).values(
            "id",
            "name",
            "code",
            "total_employees",
            "total_visits"
        )

        return Response(list(statistics))


class RecentActivityAPIView(APIView):

    def get(self, request):

        profile = get_user_profile(request.user)

        # Admin and superusers can see all activities.
        if request.user.is_superuser or (
            profile
            and profile.role == "ADMIN"
            and profile.directorate_id is None
        ):
            activities = ActivityLog.objects.all()

        # Directorate users see activities by users in their directorate.
        elif (
            profile
            and profile.role == "DIRECTORATE"
            and profile.directorate_id is not None
            and profile.directorate.is_active
        ):
            activities = ActivityLog.objects.filter(
                user__profile__directorate_id=profile.directorate_id
            )

        else:
            activities = ActivityLog.objects.none()

        try:
            limit = int(request.query_params.get("limit", 10))
        except (TypeError, ValueError):
            limit = 10

        if limit < 1:
            limit = 10
        if limit > 1000:
            limit = 1000

        activities = activities.select_related(
            "user",
            "user__profile",
        ).order_by("-timestamp")[:limit]

        serializer = ActivityLogSerializer(
            activities,
            many=True
        )

        return Response(serializer.data)