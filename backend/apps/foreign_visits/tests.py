from datetime import date, datetime, timedelta, timezone as datetime_timezone
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import DirectorateMembership
from apps.directorates.models import Directorate
from apps.employees.models import Employee
from apps.foreign_visits.models import ForeignVisit
from apps.foreign_visits.status import business_today, visit_status

User = get_user_model()
PASSWORD = "Visit!Api#Password2027"


class ForeignVisitApiTests(TestCase):
    def setUp(self):
        self.directorate_a = Directorate.objects.create(name="Planning", code="PLAN")
        self.directorate_b = Directorate.objects.create(name="Operations", code="OPS")
        self.admin = User.objects.create_superuser(
            username="visit_admin", email="visit-admin@example.invalid", password=PASSWORD
        )
        self.directorate_user = User.objects.create_user(
            username="planning_visit_user", password=PASSWORD
        )
        DirectorateMembership.objects.create(
            user=self.directorate_user, directorate=self.directorate_a
        )
        self.employee_a = self.make_employee("P-100", self.directorate_a)
        self.employee_b = self.make_employee("O-200", self.directorate_b)
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)
        self.directorate_client = APIClient()
        self.directorate_client.force_authenticate(self.directorate_user)

    @staticmethod
    def make_employee(eid, directorate=None):
        return Employee.objects.create(
            employee_id=eid,
            pan_number="1234567890",
            full_name=f"Employee {eid}",
            designation="Engineer",
            working_office="Grid Operations",
            directorate=directorate,
        )

    @staticmethod
    def visit_payload(employee, **overrides):
        today = business_today()
        payload = {
            "employee": employee.pk,
            "sending_office": "Independent Sending Office",
            "country": "Japan",
            "visit_from": (today + timedelta(days=3)).isoformat(),
            "visit_to": (today + timedelta(days=6)).isoformat(),
            "actual_departure_date": None,
            "actual_arrival_date": None,
            "duration_days": 3,
            "ta_provided": False,
            "da_provided": True,
            "dp_rate": "Category A",
            "per_day_allowance": "125.50",
            "allowance_currency": "USD",
            "remarks": "Official technical visit",
        }
        payload.update(overrides)
        return payload

    def create_visit(self, client, employee=None, **overrides):
        response = client.post(
            "/api/foreign-visits/",
            self.visit_payload(employee or self.employee_a, **overrides),
            format="json",
        )
        return response

    def test_admin_can_create_list_retrieve_update_and_delete_visit(self):
        created = self.create_visit(self.admin_client, country="Singapore")
        self.assertEqual(created.status_code, 201, created.data)
        visit_id = created.data["id"]
        self.assertEqual(created.data["employee"], self.employee_a.pk)
        self.assertEqual(created.data["employeeId"], self.employee_a.pk)
        self.assertEqual(created.data["directorate_id"], self.directorate_a.pk)
        self.assertEqual(created.data["sending_office"], "Independent Sending Office")
        self.assertEqual(created.data["approved_departure_date"], created.data["visit_from"])
        self.assertIn(created.data["status"], {"Upcoming", "Ongoing", "Completed"})
        self.assertIn("created_at", created.data)

        listed = self.admin_client.get("/api/foreign-visits/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(
            self.admin_client.get(f"/api/foreign-visits/{visit_id}/").status_code, 200
        )
        updated = self.admin_client.patch(
            f"/api/foreign-visits/{visit_id}/",
            {"country": "India", "sending_office": "Different Office"},
            format="json",
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data["country"], "India")
        self.assertEqual(updated.data["sending_office"], "Different Office")
        self.assertEqual(
            self.admin_client.delete(f"/api/foreign-visits/{visit_id}/").status_code, 204
        )
        self.assertFalse(ForeignVisit.objects.filter(pk=visit_id).exists())

    def test_directorate_user_crud_is_limited_to_own_visits(self):
        own = self.create_visit(self.directorate_client, country="Nepal")
        self.assertEqual(own.status_code, 201, own.data)
        own_id = own.data["id"]
        other = self.create_visit(self.admin_client, self.employee_b, country="India")

        listing = self.directorate_client.get("/api/foreign-visits/")
        self.assertEqual(listing.data["count"], 1)
        self.assertEqual(listing.data["results"][0]["id"], own_id)
        self.assertEqual(
            self.directorate_client.get(f"/api/foreign-visits/{other.data['id']}/").status_code,
            404,
        )
        self.assertEqual(
            self.directorate_client.patch(
                f"/api/foreign-visits/{other.data['id']}/", {"remarks": "No"}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(
            self.directorate_client.delete(f"/api/foreign-visits/{other.data['id']}/").status_code,
            404,
        )
        changed = self.directorate_client.patch(
            f"/api/foreign-visits/{own_id}/", {"remarks": "Updated purpose"}, format="json"
        )
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(
            self.directorate_client.delete(f"/api/foreign-visits/{own_id}/").status_code, 204
        )

    def test_cross_directorate_employee_is_rejected_on_create_and_update(self):
        create_response = self.create_visit(self.directorate_client, self.employee_b)
        self.assertEqual(create_response.status_code, 400)

        own = self.create_visit(self.directorate_client)
        self.assertEqual(own.status_code, 201, own.data)
        update_response = self.directorate_client.patch(
            f"/api/foreign-visits/{own.data['id']}/",
            {"employee": self.employee_b.pk},
            format="json",
        )
        self.assertEqual(update_response.status_code, 400)
        own_visit = ForeignVisit.objects.get(pk=own.data["id"])
        self.assertEqual(own_visit.employee_id, self.employee_a.pk)

    def test_unassigned_employee_is_admin_only_and_visit_directorate_is_derived(self):
        unassigned = self.make_employee("NO-DIR")
        self.assertEqual(self.directorate_client.get("/api/employees/").data["count"], 1)
        rejected = self.create_visit(self.directorate_client, unassigned)
        self.assertEqual(rejected.status_code, 400)

        created = self.create_visit(self.admin_client, unassigned)
        self.assertEqual(created.status_code, 201, created.data)
        self.assertIsNone(created.data["directorate_id"])
        self.assertIsNone(created.data["directorateId"])
        forged = self.admin_client.patch(
            f"/api/foreign-visits/{created.data['id']}/",
            {"directorate_id": self.directorate_a.pk},
            format="json",
        )
        self.assertEqual(forged.status_code, 400)

    def test_frontend_alias_fields_are_accepted_and_mapped(self):
        today = business_today()
        payload = {
            "employeeId": self.employee_a.pk,
            "sending_office": "UI-selected office name",
            "country": "Japan",
            "approved_departure_date": (today + timedelta(days=1)).isoformat(),
            "approved_arrival_date": (today + timedelta(days=4)).isoformat(),
            "ta_provided": True,
            "da_provided": False,
            "remarks": "Mapped from existing UI fields",
        }
        response = self.admin_client.post("/api/foreign-visits/", payload, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["employeeId"], self.employee_a.pk)
        self.assertEqual(response.data["visit_from"], payload["approved_departure_date"])
        self.assertEqual(response.data["visit_to"], payload["approved_arrival_date"])

    def test_invalid_dates_duration_allowance_and_required_values_are_rejected(self):
        today = business_today()
        cases = [
            {"visit_from": (today + timedelta(days=5)).isoformat(), "visit_to": (today + timedelta(days=4)).isoformat()},
            {"actual_departure_date": "2027-05-05", "actual_arrival_date": "2027-05-04"},
            {"duration_days": -1},
            {"per_day_allowance": "-0.01"},
            {"per_day_allowance": "1.239"},
            {"country": "   "},
            {"allowance_currency": "ABC"},
        ]
        for overrides in cases:
            with self.subTest(overrides=overrides):
                response = self.admin_client.post(
                    "/api/foreign-visits/",
                    self.visit_payload(self.employee_a, **overrides),
                    format="json",
                )
                self.assertEqual(response.status_code, 400, response.data)

    def test_employee_country_status_filters_search_and_pagination(self):
        today = business_today()
        self.create_visit(
            self.admin_client,
            country="Japan",
            visit_from=(today + timedelta(days=2)).isoformat(),
            visit_to=(today + timedelta(days=5)).isoformat(),
        )
        self.create_visit(
            self.admin_client,
            country="India",
            visit_from=(today - timedelta(days=5)).isoformat(),
            visit_to=(today - timedelta(days=2)).isoformat(),
        )
        self.create_visit(
            self.admin_client,
            country="Nepal",
            visit_from=(today - timedelta(days=1)).isoformat(),
            visit_to=(today + timedelta(days=1)).isoformat(),
        )
        for number in range(27):
            response = self.create_visit(
                self.admin_client,
                country=f"Country {number:02}",
                remarks=f"Search record {number:02}",
            )
            self.assertEqual(response.status_code, 201, response.data)

        first_page = self.admin_client.get("/api/foreign-visits/?page_size=10")
        self.assertEqual(first_page.data["count"], 30)
        self.assertEqual(len(first_page.data["results"]), 10)
        self.assertIsNotNone(first_page.data["next"])
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?page=3&page_size=10").data[
                "count"
            ],
            30,
        )
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?country=India").data["count"], 1
        )
        self.assertEqual(
            self.admin_client.get(
                f"/api/foreign-visits/?employee={self.employee_a.pk}"
            ).data["count"],
            30,
        )
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?status=Upcoming").data["count"], 28
        )
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?status=Completed").data["count"], 1
        )
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?status=Ongoing").data["count"], 1
        )
        self.assertEqual(
            self.admin_client.get("/api/foreign-visits/?search=Search%20record%2001").data[
                "count"
            ],
            1,
        )

    def test_inactive_directorate_blocks_existing_visit_api_session(self):
        client = APIClient()
        csrf = client.get("/api/auth/csrf/").json()["csrfToken"]
        response = client.post(
            "/api/auth/login/",
            {"username": "planning_visit_user", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(response.status_code, 200)
        self.directorate_a.is_active = False
        self.directorate_a.save(update_fields=("is_active",))
        self.assertEqual(client.get("/api/foreign-visits/").status_code, 403)

    def test_session_authenticated_visit_write_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        csrf = client.get("/api/auth/csrf/").json()["csrfToken"]
        login_response = client.post(
            "/api/auth/login/",
            {"username": "visit_admin", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(login_response.status_code, 200)
        payload = self.visit_payload(self.employee_a)
        self.assertEqual(
            client.post("/api/foreign-visits/", payload, format="json").status_code, 403
        )
        response = client.post(
            "/api/foreign-visits/",
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=login_response.data["csrfToken"],
        )
        self.assertEqual(response.status_code, 201, response.data)


class VisitStatusTimezoneTests(TestCase):
    def test_business_today_uses_kathmandu_date_from_aware_utc_time(self):
        utc_instant = datetime(2027, 1, 1, 19, 0, tzinfo=datetime_timezone.utc)
        with patch("apps.foreign_visits.status.timezone.now", return_value=utc_instant):
            self.assertEqual(business_today(), date(2027, 1, 2))

    def test_status_boundaries_match_frontend_approved_date_logic(self):
        today = date(2027, 1, 2)
        self.assertEqual(visit_status(date(2027, 1, 3), date(2027, 1, 4), today), "Upcoming")
        self.assertEqual(visit_status(date(2027, 1, 1), date(2027, 1, 1), today), "Completed")
        self.assertEqual(visit_status(date(2027, 1, 2), date(2027, 1, 2), today), "Ongoing")
