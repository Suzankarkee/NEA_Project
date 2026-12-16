from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase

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
