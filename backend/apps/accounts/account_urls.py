from django.urls import path

from .views import (
    DirectorateAccountDetailView,
    DirectorateAccountListCreateView,
    DirectoratePasswordResetView,
)

app_name = "account-management"

urlpatterns = [
    path(
        "directorate-users/",
        DirectorateAccountListCreateView.as_view(),
        name="directorate-user-list-create",
    ),
    path(
        "directorate-users/<int:pk>/",
        DirectorateAccountDetailView.as_view(),
        name="directorate-user-detail",
    ),
    path(
        "directorate-users/<int:pk>/password-reset/",
        DirectoratePasswordResetView.as_view(),
        name="directorate-user-password-reset",
    ),
]
