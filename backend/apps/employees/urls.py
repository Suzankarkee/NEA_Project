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
    ProfileAPIView,
)
from .directorate_views import (
    DirectorateAccountListAPIView,
    DirectorateAccountDetailAPIView,
    DirectoratePasswordResetAPIView,
)
from .org_views import (
    OrgBranchDetailAPIView,
    OrgBranchListAPIView,
    OrgBulkExportAPIView,
    OrgBulkImportAPIView,
    OrgDepartmentDetailAPIView,
    OrgDepartmentListAPIView,
    OrgDirectorateDetailAPIView,
    OrgDirectorateListAPIView,
    OrgSubBranchDetailAPIView,
    OrgSubBranchListAPIView,
)
from .user_views import (
    UserAccountDetailAPIView,
    UserAccountListAPIView,
    UserAccountResetPasswordAPIView,
)


urlpatterns = [
    path("", EmployeeListAPIView.as_view(), name="employee-list"),

    # Organization Hierarchy Management
    path("org/bulk-import/", OrgBulkImportAPIView.as_view(), name="org-bulk-import"),
    path("org/bulk-export/", OrgBulkExportAPIView.as_view(), name="org-bulk-export"),
    path("org/directorates/", OrgDirectorateListAPIView.as_view(), name="org-directorate-list"),
    path("org/directorates/<int:pk>/", OrgDirectorateDetailAPIView.as_view(), name="org-directorate-detail"),
    path("org/departments/", OrgDepartmentListAPIView.as_view(), name="org-department-list"),
    path("org/departments/<int:pk>/", OrgDepartmentDetailAPIView.as_view(), name="org-department-detail"),
    path("org/branches/", OrgBranchListAPIView.as_view(), name="org-branch-list"),
    path("org/branches/<int:pk>/", OrgBranchDetailAPIView.as_view(), name="org-branch-detail"),
    path("org/sub-branches/", OrgSubBranchListAPIView.as_view(), name="org-sub-branch-list"),
    path("org/sub-branches/<int:pk>/", OrgSubBranchDetailAPIView.as_view(), name="org-sub-branch-detail"),

    # User Management (Admin only)
    path("users/", UserAccountListAPIView.as_view(), name="user-account-list"),
    path("users/<int:pk>/", UserAccountDetailAPIView.as_view(), name="user-account-detail"),
    path("users/<int:pk>/reset-password/", UserAccountResetPasswordAPIView.as_view(), name="user-account-reset-password"),

    # Directorate account management (Admin only, legacy compatible)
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

    # Authentication & Personnel Profile
    path("auth/login/", LoginAPIView.as_view(), name="login"),
    path("auth/me/", MeAPIView.as_view(), name="current-user"),
    path("auth/profile/", ProfileAPIView.as_view(), name="user-profile"),
    path("auth/logout/", LogoutAPIView.as_view(), name="logout"),
    path(
        "auth/change-password/",
        ChangePasswordAPIView.as_view(),
        name="change-password",
    ),
]