from django.urls import path

from .views import (
    ForeignVisitListAPIView,
    ForeignVisitDetailAPIView,
)

urlpatterns = [
    path("", ForeignVisitListAPIView.as_view(), name="foreign-visit-list"),
    path("<int:pk>/", ForeignVisitDetailAPIView.as_view(), name="foreign-visit-detail"),
]