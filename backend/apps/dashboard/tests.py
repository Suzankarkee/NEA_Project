from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import DirectorateMembership
from apps.directorates.models import Directorate
from apps.employees.models import Employee
from apps.foreign_visits.models import ForeignVisit
from apps.foreign_visits.status import business_today


User = get_user_model()
PASSWORD = "Dashboard!Api#Password2027"


class DashboardApiTests(TestCase):
    def setUp(self):
        self.directorate_a = Directorate.objects.create(name="Planning", code="PLAN")
        self.directorate_b = Directorate.objects.create(name="Operations", code="OPS")
        self.admin = User.objects.create_superuser(
            username="dashboard_admin",
            email="dashboard-admin@example.invalid",
            password=PASSWORD,
        )
        self.user_a = User.objects.create_user(username="planning_user", password=PASSWORD)
        DirectorateMembership.objects.create(user=self.user_a, directorate=self.directorate_a)
        self.employee_a = self.make_employee("P-100", self.directorate_a)
        self.employee_b = self.make_employee("O-200", self.directorate_b)
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)
        self.client_a = APIClient()
        self.client_a.force_authenticate(self.user_a)

    @staticmethod
    def make_employee(eid, directorate):
        return Employee.objects.create(
            employee_id=eid,
            pan_number="1234567890",
            full_name=f"Employee {eid}",
            designation="Engineer",
            working_office="Grid Operations",
            directorate=directorate,
        )

    @staticmethod
    def make_visit(employee, start, end, **overrides):
        fields = {
            "employee": employee,
            "sending_office": "A sending office unrelated to the Directorate",
            "country": "Japan",
            "visit_from": start,
            "visit_to": end,
            "ta_provided": False,
            "da_provided": True,
            "per_day_allowance": "100.00",
            "allowance_currency": "USD",
            "remarks": "Official visit",
        }
        fields.update(overrides)
        return ForeignVisit.objects.create(**fields)

    def test_admin_receives_organization_wide_counts_and_real_directorate_comparison(self):
        today = business_today()
        own = self.make_visit(self.employee_a, today, today)
        other = self.make_visit(
            self.employee_b,
            today + timedelta(days=5),
            today + timedelta(days=8),
            country="India",
            sending_office="Planning",
            allowance_currency="EUR",
            per_day_allowance=None,
        )

        response = self.admin_client.get("/api/dashboard/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "ADMIN")
        self.assertEqual(response.data["summary"]["total_employees"], 2)
        self.assertEqual(response.data["summary"]["total_foreign_visits"], 2)
        self.assertEqual(response.data["summary"]["ongoing_visits"], 1)
        self.assertEqual(response.data["summary"]["upcoming_visits"], 1)
        self.assertEqual(response.data["summary"]["completed_visits"], 0)
        self.assertEqual(
            {row["name"]: row["total_foreign_visits"]
             for row in response.data["directorate_statistics"]},
            {"Planning": 1, "Operations": 1},
        )
        self.assertEqual(
            {row["label"] for row in response.data["charts"]["directorates"]},
            {"Planning", "Operations"},
        )
        self.assertEqual(
            response.data["allowance"]["by_currency"],
            [{
                "currency": "USD",
                "total_amount": "0.00",
                "average_per_funded_visit": "0.00",
                "funded_visits": 1,
                "eligible_days": 0,
            }],
        )
        self.assertEqual(response.data["recent_activity"], [])
        self.assertEqual(
            {row["id"] for row in response.data["lists"]["recent_visits"]},
            {own.pk, other.pk},
        )

    def test_directorate_user_cannot_receive_other_directorate_data(self):
        today = business_today()
        own = self.make_visit(
            self.employee_a, today + timedelta(days=2), today + timedelta(days=4), country="Nepal"
        )
        other = self.make_visit(
            self.employee_b, today + timedelta(days=3), today + timedelta(days=6), country="India"
        )

        # A supplied ID is ignored. The signed-in membership remains the scope.
        response = self.client_a.get(
            f"/api/dashboard/?directorate_id={self.directorate_b.pk}"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "DIRECTORATE")
        self.assertEqual(response.data["directorate"]["id"], self.directorate_a.pk)
        self.assertEqual(response.data["summary"]["total_employees"], 1)
        self.assertEqual(response.data["summary"]["total_foreign_visits"], 1)
        self.assertEqual(response.data["summary"]["upcoming_visits"], 1)
        self.assertEqual(response.data["charts"]["countries"], [{"label": "Nepal", "value": 1}])
        returned_ids = {
            row["id"]
            for row in (
                response.data["lists"]["recent_visits"]
                + response.data["lists"]["upcoming_and_ongoing_visits"]
            )
        }
        self.assertEqual(returned_ids, {own.pk})
        self.assertNotIn(other.pk, returned_ids)
        self.assertEqual(response.data["directorate_statistics"], [])
        self.assertNotIn("India", str(response.data))
        self.assertNotIn("O-200", str(response.data))

    def test_status_counts_match_foreign_visit_api_filters_at_date_boundaries(self):
        today = business_today()
        self.make_visit(self.employee_a, today + timedelta(days=1), today + timedelta(days=2))
        self.make_visit(self.employee_a, today - timedelta(days=1), today)
        self.make_visit(self.employee_a, today - timedelta(days=2), today - timedelta(days=1))

        dashboard = self.admin_client.get("/api/dashboard/")
        self.assertEqual(dashboard.status_code, 200)
        for status in ("Upcoming", "Ongoing", "Completed"):
            visit_api = self.admin_client.get(f"/api/foreign-visits/?status={status}")
            self.assertEqual(visit_api.status_code, 200)
            self.assertEqual(
                dashboard.data["summary"][f"{status.lower()}_visits"],
                visit_api.data["count"],
            )

    def test_empty_data_returns_zero_counts_and_empty_charts_and_lists(self):
        Employee.objects.all().delete()

        response = self.admin_client.get("/api/dashboard/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["summary"]["total_employees"], 0)
        self.assertEqual(response.data["summary"]["total_foreign_visits"], 0)
        self.assertEqual(response.data["summary"]["upcoming_visits"], 0)
        self.assertEqual(response.data["summary"]["ongoing_visits"], 0)
        self.assertEqual(response.data["summary"]["completed_visits"], 0)
        self.assertEqual(response.data["charts"]["monthly_visits"], [])
        self.assertEqual(response.data["charts"]["yearly_visits"], [])
        self.assertEqual(response.data["charts"]["countries"], [])
        self.assertEqual(response.data["charts"]["directorates"], [])
        self.assertEqual(response.data["allowance"]["by_currency"], [])
        self.assertEqual(response.data["lists"]["recent_visits"], [])
        self.assertEqual(response.data["lists"]["upcoming_and_ongoing_visits"], [])

    def test_unauthenticated_access_is_rejected(self):
        response = APIClient().get("/api/dashboard/")
        self.assertEqual(response.status_code, 403)
