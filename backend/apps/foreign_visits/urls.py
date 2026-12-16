from django.urls import path

from .views import ForeignVisitDetailView, ForeignVisitListCreateView

app_name = "foreign_visits"

urlpatterns = [
    path("", ForeignVisitListCreateView.as_view(), name="foreign-visit-list-create"),
    path("<int:visit_id>/", ForeignVisitDetailView.as_view(), name="foreign-visit-detail"),
]
