from datetime import date

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework.test import APITestCase

from .models import Directorate, Employee, UserProfile


class EmployeeModelTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(
            name="Transmission Directorate",
            code="TD",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-1001",
            directorate=self.directorate,
            pan_number="123456789",
            full_name="Test Employee",
            designation="Engineer",
            working_office="Grid Office",
        )

    def test_employee_requires_directorate(self):
        with self.assertRaises(Exception):
            Employee.objects.create(
                employee_id="NEA-1002",
                pan_number="123456780",
                full_name="No Directorate",
                designation="Engineer",
                working_office="Grid Office",
            )

    def test_employee_delete_is_protected_by_foreign_visits(self):
        from datetime import date

        from apps.foreign_visits.models import ForeignVisit

        ForeignVisit.objects.create(
            employee=self.employee,
            directorate=self.directorate,
            sending_office=self.directorate.name,
            country="Japan",
            visit_from=date(2026, 1, 1),
            visit_to=date(2026, 1, 10),
            ta_provided=True,
            da_provided=True,
            remarks="Official visit",
        )
        with self.assertRaises(Exception):
            self.employee.delete()


class UserProfileTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(name="IT Directorate", code="IT")
        User = get_user_model()
        self.user = User.objects.create_user(username="diruser", password="testpass")
        # A regular user does not get an automatic profile (only superusers do).
        self.assertFalse(UserProfile.objects.filter(user=self.user).exists())

    def test_directorate_role_requires_directorate(self):
        with self.assertRaises(ValidationError):
            UserProfile.objects.create(user=self.user, role="DIRECTORATE")

    def test_directorate_role_with_directorate_is_valid(self):
        profile = UserProfile.objects.create(
            user=self.user,
            role="DIRECTORATE",
            directorate=self.directorate,
        )
        self.assertEqual(profile.role, "DIRECTORATE")

    def test_admin_role_rejects_directorate(self):
        other_user = get_user_model().objects.create_user(
            username="admin2", password="testpass"
        )
        with self.assertRaises(ValidationError):
            UserProfile.objects.create(
                user=other_user,
                role="ADMIN",
                directorate=self.directorate,
            )

    def test_superuser_gets_admin_profile(self):
        superuser = get_user_model().objects.create_superuser(
            username="root", password="testpass"
        )
        profile = UserProfile.objects.get(user=superuser)
        self.assertEqual(profile.role, "ADMIN")
        self.assertIsNone(profile.directorate)


class EmployeeAPITests(APITestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(
            name="API Directorate",
            code="API",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-API-1",
            directorate=self.directorate,
            pan_number="123456789",
            full_name="API Employee",
            designation="Engineer",
            working_office="Grid Office",
        )
        self.list_url = "/api/employees/"
        self.detail_url = f"/api/employees/{self.employee.id}/"

    def employee_payload(self, **overrides):
        payload = {
            "employee_id": "NEA-API-2",
            "directorate": self.directorate.id,
            "pan_number": "987654321",
            "full_name": "Second Employee",
            "designation": "Manager",
            "working_office": "Head Office",
        }
        payload.update(overrides)
        return payload

    def test_get_list_and_detail(self):
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]["employee_id"], "NEA-API-1")

        detail = self.client.get(self.detail_url)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data["full_name"], "API Employee")

        missing = self.client.get("/api/employees/999999/")
        self.assertEqual(missing.status_code, 404)

    def test_post_creates_employee(self):
        response = self.client.post(
            self.list_url,
            self.employee_payload(),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(Employee.objects.count(), 2)
        self.assertEqual(response.data["employee_id"], "NEA-API-2")

    def test_put_updates_employee(self):
        response = self.client.put(
            self.detail_url,
            self.employee_payload(
                employee_id="NEA-API-1",
                full_name="Updated Employee",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.full_name, "Updated Employee")

    def test_patch_updates_employee(self):
        response = self.client.patch(
            self.detail_url,
            {"designation": "Senior Engineer"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.designation, "Senior Engineer")

    def test_delete_employee_without_visits(self):
        response = self.client.delete(self.detail_url)
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Employee.objects.filter(pk=self.employee.id).exists())

    def test_delete_employee_with_visits_returns_409(self):
        from apps.foreign_visits.models import ForeignVisit

        ForeignVisit.objects.create(
            employee=self.employee,
            directorate=self.directorate,
            sending_office=self.directorate.name,
            country="Japan",
            visit_from=date(2026, 6, 1),
            visit_to=date(2026, 6, 10),
            ta_provided=True,
            da_provided=False,
            remarks="Protected delete test",
        )

        response = self.client.delete(self.detail_url)
        self.assertEqual(response.status_code, 409)
        self.assertIn("error", response.data)
        self.assertTrue(Employee.objects.filter(pk=self.employee.id).exists())
