"""
URL configuration for config project.
"""

from django.conf import settings
from django.contrib import admin
from django.urls import path, include, re_path
from django.views.static import serve

from apps.employees.auth_views import csrf_cookie

urlpatterns = [
    # Serve the frontend login page at root
    path('', serve, {'path': 'index.html', 'document_root': settings.FRONTEND_DIR}),

    # Django Admin
    path('admin/', admin.site.urls),

    # CSRF cookie initialization for the frontend
    path('api/csrf/', csrf_cookie, name='csrf-cookie'),

    # Employee and Foreign Visit API endpoints
    path('api/employees/', include('apps.employees.urls')),
    path('api/foreign-visits/', include('apps.foreign_visits.urls')),
    # Dashboard Endpoints
    path('api/dashboard/', include('apps.dashboard.urls')),

    # Serve static frontend pages and assets (same-origin for Cloudflare Tunnel)
    # Note: uploaded media files are served exclusively via authenticated
    # ForeignVisitDocumentAPIView (/api/foreign-visits/<pk>/documents/<document>/).
    re_path(
        r'^(?P<path>.+)$',
        serve,
        {'document_root': settings.FRONTEND_DIR},
    ),
]