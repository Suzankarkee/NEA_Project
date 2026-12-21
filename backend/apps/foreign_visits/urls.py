from django.urls import path

from .views import (
    ForeignVisitDetailAPIView,
    ForeignVisitExportAPIView,
    ForeignVisitListAPIView,
    ForeignVisitOptionsAPIView,
)

urlpatterns = [
    path("", ForeignVisitListAPIView.as_view(), name="foreign-visit-list"),
    path("options/", ForeignVisitOptionsAPIView.as_view(), name="foreign-visit-options"),
    path("export/", ForeignVisitExportAPIView.as_view(), name="foreign-visit-export"),
    path("<int:pk>/", ForeignVisitDetailAPIView.as_view(), name="foreign-visit-detail"),
]
