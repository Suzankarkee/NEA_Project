"""
URL configuration for config project.
"""

from django.contrib import admin
from django.urls import path, include
from django.views.generic import RedirectView

from apps.employees.auth_views import csrf_cookie

urlpatterns = [
    # Redirect homepage to Django Admin
    path('', RedirectView.as_view(url='/admin/', permanent=False)),

    # Django Admin
    path('admin/', admin.site.urls),

    # CSRF cookie initialization for the frontend
    path('api/csrf/', csrf_cookie, name='csrf-cookie'),

    # Employee API endpoints
    path('api/employees/', include('apps.employees.urls')),
    path('api/foreign-visits/', include('apps.foreign_visits.urls')),
    # Dashboard Endpoints
    path('api/dashboard/', include('apps.dashboard.urls')),
]