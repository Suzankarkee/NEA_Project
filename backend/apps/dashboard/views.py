from rest_framework.views import APIView
from rest_framework.response import Response

from django.utils import timezone
from django.db.models import Count

from apps.employees.models import Employee, Directorate
from apps.foreign_visits.models import ForeignVisit
from .models import ActivityLog
from .serializers import ActivityLogSerializer


class DashboardAPIView(APIView):

    def get(self, request):

        today = timezone.localdate()

        total_employees = Employee.objects.count()

        total_directorates = Directorate.objects.count()

        total_visits = ForeignVisit.objects.count()

        upcoming_visits = ForeignVisit.objects.filter(
            visit_from__gt=today
        ).count()

        ongoing_visits = ForeignVisit.objects.filter(
            visit_from__lte=today,
            visit_to__gte=today
        ).count()

        completed_visits = ForeignVisit.objects.filter(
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

        statistics = Directorate.objects.annotate(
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

        activities = ActivityLog.objects.select_related(
            "user"
        ).order_by("-timestamp")[:10]

        serializer = ActivityLogSerializer(
            activities,
            many=True
        )

        return Response(serializer.data)