from django.urls import path

from .agency_views import (
    AgencyAnalyticsAPIView,
    AgencyDetailAPIView,
    AgencyListAPIView,
)

urlpatterns = [
    path("", AgencyListAPIView.as_view(), name="agency-list"),
    path("<int:pk>/", AgencyDetailAPIView.as_view(), name="agency-detail"),
    path(
        "<int:pk>/analytics/",
        AgencyAnalyticsAPIView.as_view(),
        name="agency-analytics",
    ),
]
