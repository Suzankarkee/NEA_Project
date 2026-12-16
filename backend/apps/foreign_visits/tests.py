from datetime import date

from django.core.exceptions import ValidationError
from django.test import TestCase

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
