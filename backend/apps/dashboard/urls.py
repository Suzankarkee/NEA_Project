from django.urls import path

from .views import (
    DashboardAPIView,
    DirectorateStatisticsAPIView,
    RecentActivityAPIView
)

urlpatterns = [
    path("summary/", DashboardAPIView.as_view(), name="dashboard-summary"),
    path("directorates/", DirectorateStatisticsAPIView.as_view(), name="directorate-statistics"),
    path("activities/", RecentActivityAPIView.as_view(), name="recent-activities"),
]