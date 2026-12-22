from django.urls import path

from .views import (
    DashboardAPIView,
    DashboardMetadataAPIView,
    DirectorateStatisticsAPIView,
    OrganizationAnalyticsAPIView,
    RecentActivityAPIView,
)

urlpatterns = [
    path("summary/", DashboardAPIView.as_view(), name="dashboard-summary"),
    path("analytics/", OrganizationAnalyticsAPIView.as_view(), name="dashboard-analytics"),
    path("metadata/", DashboardMetadataAPIView.as_view(), name="dashboard-metadata"),
    path("directorates/", DirectorateStatisticsAPIView.as_view(), name="directorate-statistics"),
    path("activities/", RecentActivityAPIView.as_view(), name="recent-activities"),
]
