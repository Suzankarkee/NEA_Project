from django.urls import path

from .views import (
    ForeignVisitDetailAPIView,
    ForeignVisitDocumentAPIView,
    ForeignVisitExportAPIView,
    ForeignVisitListAPIView,
    ForeignVisitOptionsAPIView,
)

urlpatterns = [
    path("", ForeignVisitListAPIView.as_view(), name="foreign-visit-list"),
    path("options/", ForeignVisitOptionsAPIView.as_view(), name="foreign-visit-options"),
    path("export/", ForeignVisitExportAPIView.as_view(), name="foreign-visit-export"),
    path("<int:pk>/", ForeignVisitDetailAPIView.as_view(), name="foreign-visit-detail"),
    path(
        "<int:pk>/documents/<str:document>/",
        ForeignVisitDocumentAPIView.as_view(),
        name="foreign-visit-document",
    ),
]
