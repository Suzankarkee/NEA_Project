from datetime import timedelta

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.employees.models import Directorate, Employee
from apps.foreign_visits.models import ForeignVisit

from .models import ActivityLog


class DashboardAPITests(APITestCase):
    def setUp(self):
        self.today = timezone.localdate()
        self.directorate = Directorate.objects.create(
            name="Dashboard Directorate",
            code="DASH",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-DASH-1",
            directorate=self.directorate,
            pan_number="123456789",
            full_name="Dashboard Employee",
            designation="Engineer",
            working_office="Office",
        )
        self.upcoming = self.make_visit(
            self.today + timedelta(days=5),
            self.today + timedelta(days=10),
        )
        self.ongoing = self.make_visit(
            self.today - timedelta(days=1),
            self.today + timedelta(days=1),
        )
        self.completed = self.make_visit(
            self.today - timedelta(days=10),
            self.today - timedelta(days=3),
        )
        self.user = get_user_model().objects.create_user(
            username="dashboard_user",
            password="testpass",
        )
        self.admin = get_user_model().objects.create_superuser(
            username="dashboard_admin",
            password="AdminPass!987",
        )
        self.client.force_authenticate(user=self.admin)
        ActivityLog.objects.create(
            user=self.user,
            action="LOGIN",
            description="User logged in",
        )
        ActivityLog.objects.create(
            user=None,
            action="LOGOUT",
            description="Anonymous/system logout",
        )

    def make_visit(self, visit_from, visit_to):
        return ForeignVisit.objects.create(
            employee=self.employee,
            directorate=self.directorate,
            sending_office=self.directorate.name,
            country="Japan",
            visit_from=visit_from,
            visit_to=visit_to,
            ta_provided=True,
            da_provided=False,
            remarks="Dashboard test",
        )

    def test_summary_counts(self):
        response = self.client.get("/api/dashboard/summary/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["total_employees"], 1)
        self.assertEqual(response.data["total_directorates"], 1)
        self.assertEqual(response.data["total_foreign_visits"], 3)
        self.assertEqual(response.data["upcoming_visits"], 1)
        self.assertEqual(response.data["ongoing_visits"], 1)
        self.assertEqual(response.data["completed_visits"], 1)

    def test_directorate_statistics(self):
        response = self.client.get("/api/dashboard/directorates/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["total_employees"], 1)
        self.assertEqual(response.data[0]["total_visits"], 3)

    def test_recent_activities_serializes_nullable_user(self):
        response = self.client.get("/api/dashboard/activities/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 2)
        usernames = {
            activity["action"]: activity["username"]
            for activity in response.data
        }
        roles = {
            activity["action"]: activity["role"]
            for activity in response.data
        }
        self.assertEqual(usernames["LOGIN"], "dashboard_user")
        self.assertIsNone(usernames["LOGOUT"])
        self.assertEqual(roles["LOGIN"], "USER")
        self.assertEqual(roles["LOGOUT"], "SYSTEM")

    def test_recent_activities_limit_query(self):
        limited = self.client.get("/api/dashboard/activities/?limit=1")
        self.assertEqual(limited.status_code, 200)
        self.assertEqual(len(limited.data), 1)

        invalid = self.client.get("/api/dashboard/activities/?limit=not-a-number")
        self.assertEqual(invalid.status_code, 200)
        self.assertEqual(len(invalid.data), 2)

        clamped = self.client.get("/api/dashboard/activities/?limit=5000")
        self.assertEqual(clamped.status_code, 200)
        self.assertEqual(len(clamped.data), 2)
