from datetime import date

from django.contrib.auth import authenticate, get_user_model
from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework.test import APIClient, APITestCase

from apps.dashboard.models import ActivityLog
from apps.foreign_visits.models import ForeignVisit

from .models import Directorate, Employee, EmployeeIdentity, UserProfile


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

    def test_employee_eid_and_pan_pair_constraint_is_declared(self):
        constraint_names = {
            constraint.name for constraint in EmployeeIdentity._meta.constraints
        }
        self.assertIn("employee_eid_pan_ci_unique", constraint_names)
        self.assertEqual(
            EmployeeIdentity._meta.get_field("employee_id").primary_key,
            True,
        )
        self.assertEqual(
            [field.name for field in EmployeeIdentity._meta.concrete_fields],
            ["employee_id", "pan_number"],
        )

    def test_employee_identity_is_visible_in_admin(self):
        superuser = get_user_model().objects.create_superuser(
            username="employee_admin",
            password="AdminPass!987",
        )
        self.client.force_login(superuser)
        changelist = self.client.get(
            "/admin/employees/employee/",
            follow=True,
        )
        self.assertEqual(changelist.status_code, 200)
        self.assertContains(changelist, "NEA-1001")
        self.assertNotContains(changelist, "123456789")
        change_form = self.client.get(
            f"/admin/employees/employee/{self.employee.pk}/change/",
            follow=True,
        )
        self.assertEqual(change_form.status_code, 200)
        self.assertContains(change_form, "NEA-1001")
        self.assertNotContains(change_form, "PAN Number")

        identity_admin = self.client.get(
            "/admin/employees/employeeidentity/",
            follow=True,
        )
        self.assertEqual(identity_admin.status_code, 200)
        self.assertContains(identity_admin, "NEA-1001")
        self.assertContains(identity_admin, "123456789")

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
        self.admin = get_user_model().objects.create_superuser(
            username="employee_api_admin",
            password="AdminPass!987",
        )
        self.client.force_authenticate(user=self.admin)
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


class DirectorateAccountAPITests(APITestCase):
    def setUp(self):
        User = get_user_model()
        self.admin = User.objects.create_superuser(
            username="admin_api",
            password="AdminPass!987",
        )
        self.directorate = Directorate.objects.create(
            name="Existing Directorate",
            code="EXIST",
        )
        self.dir_user = User.objects.create_user(
            username="existing_dir",
            password="ExistingPass!987",
        )
        UserProfile.objects.create(
            user=self.dir_user,
            role="DIRECTORATE",
            directorate=self.directorate,
        )
        self.list_url = "/api/employees/directorates/"
        self.detail_url = f"{self.list_url}{self.directorate.id}/"
        self.reset_url = f"{self.detail_url}reset-password/"
        self.client.force_authenticate(user=self.admin)

    def create_payload(self, **overrides):
        payload = {
            "name": "Planning Directorate",
            "code": "PLAN",
            "username": "planning_dir",
            "password": "StrongPass!987",
        }
        payload.update(overrides)
        return payload

    def test_admin_list_returns_accounts_with_usage_counts(self):
        employee = Employee.objects.create(
            employee_id="NEA-ACC-1",
            directorate=self.directorate,
            pan_number="123456789",
            full_name="Account Employee",
            designation="Engineer",
            working_office="Office",
        )
        ForeignVisit.objects.create(
            employee=employee,
            directorate=self.directorate,
            sending_office=self.directorate.name,
            country="Japan",
            visit_from=date(2026, 1, 1),
            visit_to=date(2026, 1, 5),
            ta_provided=True,
            da_provided=False,
            remarks="Account list test",
        )

        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200)
        account = next(
            item for item in response.data
            if item["id"] == self.directorate.id
        )
        self.assertEqual(account["username"], "existing_dir")
        self.assertTrue(account["is_active"])
        self.assertEqual(account["employee_count"], 1)
        self.assertEqual(account["visit_count"], 1)
        self.assertIsNotNone(account["created_at"])

    def test_admin_can_create_account_and_login(self):
        response = self.client.post(
            self.list_url,
            self.create_payload(),
            format="json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["name"], "Planning Directorate")
        self.assertEqual(response.data["code"], "PLAN")
        self.assertEqual(response.data["username"], "planning_dir")
        self.assertTrue(response.data["is_active"])

        created = Directorate.objects.get(code="PLAN")
        profile = UserProfile.objects.select_related("user").get(
            directorate=created
        )
        self.assertEqual(profile.role, "DIRECTORATE")
        self.assertEqual(profile.user.username, "planning_dir")
        self.assertIsNotNone(
            authenticate(
                username="planning_dir",
                password="StrongPass!987",
            )
        )
        self.assertTrue(
            ActivityLog.objects.filter(
                action="CREATE_DIRECTORATE",
                object_id=str(created.id),
            ).exists()
        )

    def test_create_rejects_duplicate_username_and_weak_password(self):
        duplicate = self.client.post(
            self.list_url,
            self.create_payload(username="existing_dir"),
            format="json",
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertTrue(
            any("already in use" in msg for msg in duplicate.data["errors"])
        )

        weak = self.client.post(
            self.list_url,
            self.create_payload(
                name="Weak Password Directorate",
                code="WEAK",
                username="weak_dir",
                password="123",
            ),
            format="json",
        )
        self.assertEqual(weak.status_code, 400)
        self.assertTrue(weak.data["errors"])
        self.assertFalse(
            Directorate.objects.filter(code="WEAK").exists()
        )

    def test_partial_patch_preserves_username_and_updates_visit_snapshot(self):
        employee = Employee.objects.create(
            employee_id="NEA-ACC-2",
            directorate=self.directorate,
            pan_number="123456780",
            full_name="Snapshot Employee",
            designation="Engineer",
            working_office="Office",
        )
        visit = ForeignVisit.objects.create(
            employee=employee,
            directorate=self.directorate,
            sending_office=self.directorate.name,
            country="India",
            visit_from=date(2026, 2, 1),
            visit_to=date(2026, 2, 5),
            ta_provided=False,
            da_provided=False,
            remarks="Snapshot test",
        )

        response = self.client.patch(
            self.detail_url,
            {"name": "Renamed Directorate"},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["name"], "Renamed Directorate")
        self.assertEqual(response.data["username"], "existing_dir")
        visit.refresh_from_db()
        self.assertEqual(visit.sending_office, "Renamed Directorate")
        self.assertTrue(
            ActivityLog.objects.filter(
                action="UPDATE_DIRECTORATE",
                model_name="Directorate",
            ).exists()
        )

    def test_patch_deactivates_and_reactivates_account(self):
        deactivated = self.client.patch(
            self.detail_url,
            {"is_active": False},
            format="json",
        )
        self.assertEqual(deactivated.status_code, 200)
        self.assertFalse(deactivated.data["is_active"])
        self.dir_user.refresh_from_db()
        self.assertFalse(self.dir_user.is_active)
        self.assertIsNone(
            authenticate(
                username="existing_dir",
                password="ExistingPass!987",
            )
        )
        self.assertTrue(
            ActivityLog.objects.filter(
                action="DEACTIVATE_DIRECTORATE"
            ).exists()
        )

        reactivated = self.client.patch(
            self.detail_url,
            {"is_active": "true"},
            format="json",
        )
        self.assertEqual(reactivated.status_code, 200)
        self.assertTrue(reactivated.data["is_active"])
        self.dir_user.refresh_from_db()
        self.assertTrue(self.dir_user.is_active)
        self.assertIsNotNone(
            authenticate(
                username="existing_dir",
                password="ExistingPass!987",
            )
        )
        self.assertTrue(
            ActivityLog.objects.filter(
                action="ACTIVATE_DIRECTORATE"
            ).exists()
        )

    def test_combined_identity_and_status_update_logs_update(self):
        response = self.client.patch(
            self.detail_url,
            {
                "name": "Combined Directorate",
                "is_active": False,
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["name"], "Combined Directorate")
        self.assertFalse(response.data["is_active"])
        self.assertEqual(response.data["username"], "existing_dir")
        log = ActivityLog.objects.filter(
            action="UPDATE_DIRECTORATE"
        ).order_by("-id").first()
        self.assertIsNotNone(log)
        self.assertIn("deactivated", log.description)
        self.assertFalse(
            ActivityLog.objects.filter(
                action="DEACTIVATE_DIRECTORATE"
            ).exists()
        )

    def test_reset_password_validates_and_changes_login(self):
        mismatch = self.client.post(
            self.reset_url,
            {
                "new_password": "NewStrong!987",
                "confirm_password": "Different!987",
            },
            format="json",
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertTrue(mismatch.data["errors"])

        response = self.client.post(
            self.reset_url,
            {
                "new_password": "NewStrong!987",
                "confirm_password": "NewStrong!987",
            },
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(
            authenticate(
                username="existing_dir",
                password="ExistingPass!987",
            )
        )
        self.assertIsNotNone(
            authenticate(
                username="existing_dir",
                password="NewStrong!987",
            )
        )
        self.assertTrue(
            ActivityLog.objects.filter(action="RESET_PASSWORD").exists()
        )

    def test_delete_unused_account_removes_user_and_directorate(self):
        created = self.client.post(
            self.list_url,
            self.create_payload(),
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        created_id = created.data["id"]

        response = self.client.delete(f"{self.list_url}{created_id}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Directorate.objects.filter(pk=created_id).exists())
        self.assertFalse(
            get_user_model().objects.filter(username="planning_dir").exists()
        )
        self.assertIsNone(
            authenticate(
                username="planning_dir",
                password="StrongPass!987",
            )
        )

    def test_delete_blocked_when_employees_exist(self):
        Employee.objects.create(
            employee_id="NEA-ACC-3",
            directorate=self.directorate,
            pan_number="123456781",
            full_name="Protected Employee",
            designation="Engineer",
            working_office="Office",
        )

        response = self.client.delete(self.detail_url)
        self.assertEqual(response.status_code, 409)
        self.assertIn("error", response.data)
        self.assertTrue(
            Directorate.objects.filter(pk=self.directorate.id).exists()
        )
        self.dir_user.refresh_from_db()
        self.assertTrue(self.dir_user.is_active)

    def test_non_admin_cannot_manage_directorate_accounts(self):
        client = APIClient()
        client.force_authenticate(user=self.dir_user)

        self.assertEqual(client.get(self.list_url).status_code, 403)
        self.assertEqual(
            client.post(
                self.list_url,
                self.create_payload(),
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            client.patch(
                self.detail_url,
                {"name": "Forbidden"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            client.post(
                self.reset_url,
                {
                    "new_password": "NewStrong!987",
                    "confirm_password": "NewStrong!987",
                },
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(client.delete(self.detail_url).status_code, 403)
