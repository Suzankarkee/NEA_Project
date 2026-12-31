from datetime import date

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework.test import APITestCase

from apps.employees.models import Directorate, Employee

from .models import ForeignVisit


class ForeignVisitModelTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(name="Test Directorate", code="TEST")
        self.employee = Employee.objects.create(
            employee_id="NEA-2001",
            directorate=self.directorate,
            pan_number="987654321",
            full_name="Visit Employee",
            designation="Engineer",
            working_office="Office",
        )

    def make_visit(self, **overrides):
        data = {
            "employee": self.employee,
            "directorate": self.directorate,
            "sending_office": self.directorate.name,
            "country": "Japan",
            "visit_from": date(2026, 5, 1),
            "visit_to": date(2026, 5, 10),
            "ta_provided": True,
            "da_provided": False,
            "remarks": "Official meeting",
        }
        data.update(overrides)
        return ForeignVisit.objects.create(**data)

    def test_approved_arrival_cannot_precede_departure(self):
        with self.assertRaises(ValidationError):
            self.make_visit(
                visit_from=date(2026, 5, 10),
                visit_to=date(2026, 5, 5),
            )

    def test_actual_arrival_cannot_precede_departure(self):
        with self.assertRaises(ValidationError):
            self.make_visit(
                actual_departure_date=date(2026, 5, 9),
                actual_arrival_date=date(2026, 5, 2),
            )

    def test_negative_allowance_is_rejected(self):
        with self.assertRaises(ValidationError):
            self.make_visit(per_day_allowance=-1)

    def test_auto_duration_uses_approved_dates(self):
        visit = self.make_visit()
        self.assertEqual(visit.duration_days, 9)

    def test_auto_duration_prefers_actual_dates(self):
        visit = self.make_visit(
            actual_departure_date=date(2026, 5, 2),
            actual_arrival_date=date(2026, 5, 8),
        )
        self.assertEqual(visit.duration_days, 6)

    def test_manual_duration_is_preserved(self):
        visit = self.make_visit(duration_days=99)
        self.assertEqual(visit.duration_days, 99)

    def test_status_property(self):
        upcoming = self.make_visit(
            visit_from=date(2099, 1, 1),
            visit_to=date(2099, 1, 5),
        )
        completed = self.make_visit(
            visit_from=date(2020, 1, 1),
            visit_to=date(2020, 1, 5),
        )
        self.assertEqual(upcoming.status, "Upcoming")
        self.assertEqual(completed.status, "Completed")

    def test_sending_office_auto_filled_from_directorate(self):
        visit = self.make_visit(sending_office="")
        self.assertEqual(visit.sending_office, self.directorate.name)

    def test_employee_directorate_mismatch_is_rejected(self):
        other_directorate = Directorate.objects.create(
            name="Other Directorate",
            code="OTHER",
        )
        with self.assertRaises(ValidationError):
            self.make_visit(directorate=other_directorate)


class ForeignVisitAPITests(APITestCase):
    def setUp(self):
        self.admin = get_user_model().objects.create_superuser(
            username="visit_api_admin",
            password="AdminPass!987",
        )
        self.client.force_authenticate(user=self.admin)
        self.directorate = Directorate.objects.create(
            name="API Directorate",
            code="API",
        )
        self.other_directorate = Directorate.objects.create(
            name="Other Directorate",
            code="OTHER",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-VISIT-1",
            directorate=self.directorate,
            pan_number="123456789",
            full_name="Visit Employee",
            designation="Engineer",
            working_office="Office",
        )
        self.other_employee = Employee.objects.create(
            employee_id="NEA-VISIT-2",
            directorate=self.other_directorate,
            pan_number="987654321",
            full_name="Other Employee",
            designation="Engineer",
            working_office="Other Office",
        )
        self.list_url = "/api/foreign-visits/"

    def visit_payload(self, **overrides):
        payload = {
            "employee": self.employee.id,
            "directorate": self.directorate.id,
            "sending_office": self.directorate.name,
            "country": "Japan",
            "visit_from": "2026-05-01",
            "visit_to": "2026-05-10",
            "ta_provided": True,
            "da_provided": False,
            "remarks": "Official meeting",
            "approving_authority": "Managing Director",
        }
        payload.update(overrides)
        return payload

    def create_visit(self, **overrides):
        data = {
            "employee": self.employee,
            "directorate": self.directorate,
            "sending_office": self.directorate.name,
            "country": "Japan",
            "visit_from": date(2026, 5, 1),
            "visit_to": date(2026, 5, 10),
            "ta_provided": True,
            "da_provided": False,
            "remarks": "Official meeting",
        }
        data.update(overrides)
        return ForeignVisit.objects.create(**data)

    def test_post_valid_visit_auto_calculates_duration(self):
        response = self.client.post(
            self.list_url,
            self.visit_payload(),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(ForeignVisit.objects.count(), 1)
        self.assertEqual(response.data["duration_days"], 9)

    def test_post_invalid_approved_dates_returns_400(self):
        response = self.client.post(
            self.list_url,
            self.visit_payload(
                visit_from="2026-05-10",
                visit_to="2026-05-01",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("visit_to", response.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

    def test_post_invalid_actual_dates_returns_400(self):
        response = self.client.post(
            self.list_url,
            self.visit_payload(
                actual_departure_date="2026-05-08",
                actual_arrival_date="2026-05-01",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("actual_arrival_date", response.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

    def test_post_negative_allowance_returns_400(self):
        response = self.client.post(
            self.list_url,
            self.visit_payload(per_day_allowance="-5"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("per_day_allowance", response.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

    def test_post_mismatched_employee_and_directorate_returns_400(self):
        response = self.client.post(
            self.list_url,
            self.visit_payload(
                employee=self.other_employee.id,
                directorate=self.directorate.id,
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("directorate", response.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

    def test_get_list_detail_and_missing(self):
        visit = self.create_visit()

        listing = self.client.get(self.list_url)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 1)

        detail = self.client.get(f"/api/foreign-visits/{visit.id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["country"], "Japan")

        missing = self.client.get("/api/foreign-visits/999999/")
        self.assertEqual(missing.status_code, 404)

    def test_put_updates_visit(self):
        visit = self.create_visit()

        response = self.client.put(
            f"/api/foreign-visits/{visit.id}/",
            self.visit_payload(country="Nepal"),
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["country"], "Nepal")

    def test_put_invalid_approved_dates_returns_400(self):
        visit = self.create_visit()

        response = self.client.put(
            f"/api/foreign-visits/{visit.id}/",
            self.visit_payload(
                visit_from="2026-05-10",
                visit_to="2026-05-01",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("visit_to", response.data)

    def test_put_invalid_actual_dates_returns_400(self):
        visit = self.create_visit()

        response = self.client.put(
            f"/api/foreign-visits/{visit.id}/",
            self.visit_payload(
                actual_departure_date="2026-05-08",
                actual_arrival_date="2026-05-01",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("actual_arrival_date", response.data)

    def test_put_negative_allowance_returns_400(self):
        visit = self.create_visit()

        response = self.client.put(
            f"/api/foreign-visits/{visit.id}/",
            self.visit_payload(per_day_allowance="-5"),
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("per_day_allowance", response.data)

    def test_patch_updates_visit(self):
        visit = self.create_visit()

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"country": "India"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["country"], "India")

    def test_patch_invalid_approved_dates_returns_400(self):
        visit = self.create_visit()

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"visit_to": "2026-04-30"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("visit_to", response.data)

    def test_patch_invalid_actual_dates_returns_400(self):
        visit = self.create_visit(
            actual_departure_date=date(2026, 5, 2),
            actual_arrival_date=date(2026, 5, 5),
        )

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"actual_arrival_date": "2026-05-01"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("actual_arrival_date", response.data)

    def test_patch_negative_allowance_returns_400(self):
        visit = self.create_visit()

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"per_day_allowance": "-5"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("per_day_allowance", response.data)

    def test_patch_mismatched_directorate_returns_400(self):
        visit = self.create_visit()

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"directorate": self.other_directorate.id},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("directorate", response.data)

    def test_delete_visit(self):
        visit = self.create_visit()

        response = self.client.delete(f"/api/foreign-visits/{visit.id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(ForeignVisit.objects.filter(pk=visit.id).exists())

    def test_patch_recalculates_auto_duration_when_approved_dates_change(self):
        visit = self.create_visit()
        self.assertEqual(visit.duration_days, 9)

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"visit_to": "2026-05-15"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 14)
        visit.refresh_from_db()
        self.assertEqual(visit.duration_days, 14)

    def test_patch_recalculates_auto_duration_when_actual_dates_added(self):
        visit = self.create_visit()
        self.assertEqual(visit.duration_days, 9)

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {
                "actual_departure_date": "2026-05-02",
                "actual_arrival_date": "2026-05-06",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 4)
        visit.refresh_from_db()
        self.assertEqual(visit.duration_days, 4)

    def test_patch_preserves_manual_duration_when_dates_change(self):
        visit = self.create_visit(duration_days=99)

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"visit_to": "2026-05-15"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 99)
        visit.refresh_from_db()
        self.assertEqual(visit.duration_days, 99)

    def test_patch_explicit_duration_overrides_auto_and_then_preserves(self):
        visit = self.create_visit()

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"duration_days": 5},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 5)

        response = self.client.patch(
            f"/api/foreign-visits/{visit.id}/",
            {"visit_to": "2026-05-15"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 5)

    def test_put_recalculates_auto_duration_when_dates_change(self):
        visit = self.create_visit()

        response = self.client.put(
            f"/api/foreign-visits/{visit.id}/",
            self.visit_payload(
                visit_from="2026-05-01",
                visit_to="2026-05-20",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["duration_days"], 19)
