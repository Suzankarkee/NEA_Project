from django.urls import path

from .views import EmployeeListAPIView, EmployeeDetailAPIView
from .auth_views import (
    LoginAPIView,
    MeAPIView,
    LogoutAPIView,
    ChangePasswordAPIView,
)


urlpatterns = [
    path("", EmployeeListAPIView.as_view(), name="employee-list"),
    path("<int:pk>/", EmployeeDetailAPIView.as_view(), name="employee-detail"),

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