from django.urls import path

from .views import (
    EmployeeAnalyticsAPIView,
    EmployeeDetailAPIView,
    EmployeeListAPIView,
)
from .auth_views import (
    LoginAPIView,
    MeAPIView,
    LogoutAPIView,
    ChangePasswordAPIView,
)
from .directorate_views import (
    DirectorateAccountListAPIView,
    DirectorateAccountDetailAPIView,
    DirectoratePasswordResetAPIView,
)


urlpatterns = [
    path("", EmployeeListAPIView.as_view(), name="employee-list"),

    # Directorate account management (Admin only)
    path(
        "directorates/",
        DirectorateAccountListAPIView.as_view(),
        name="directorate-account-list",
    ),
    path(
        "directorates/<int:pk>/",
        DirectorateAccountDetailAPIView.as_view(),
        name="directorate-account-detail",
    ),
    path(
        "directorates/<int:pk>/reset-password/",
        DirectoratePasswordResetAPIView.as_view(),
        name="directorate-account-reset-password",
    ),

    path("<int:pk>/", EmployeeDetailAPIView.as_view(), name="employee-detail"),
    path(
        "<int:pk>/analytics/",
        EmployeeAnalyticsAPIView.as_view(),
        name="employee-analytics",
    ),

    # Authentication
    path("auth/login/", LoginAPIView.as_view(), name="login"),
    path("auth/me/", MeAPIView.as_view(), name="current-user"),
    path("auth/logout/", LogoutAPIView.as_view(), name="logout"),
    path(
    "auth/change-password/",
    ChangePasswordAPIView.as_view(),
    name="change-password"
),
]