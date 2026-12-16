"""
URL configuration for config project.
"""

from django.contrib import admin
from django.urls import path, include
from django.views.generic import RedirectView

urlpatterns = [
    # Redirect homepage to Django Admin
    path('', RedirectView.as_view(url='/admin/', permanent=False)),

    # Django Admin
    path('admin/', admin.site.urls),

    # Employee API endpoints
    path('api/employees/', include('apps.employees.urls')),
    path('api/foreign-visits/', include('apps.foreign_visits.urls')),
    # Dashboard Endpoints
    path('api/dashboard/', include('apps.dashboard.urls')),
]