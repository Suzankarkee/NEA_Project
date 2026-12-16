from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.directorates.models import Directorate
from apps.employees.models import Employee
from apps.foreign_visits.models import ForeignVisit

from .models import DirectorateMembership
from .services import scope_queryset

User = get_user_model()
PASSWORD = "M0untain!River#73x"


class AuthenticationAndAuthorizationTests(TestCase):
    def setUp(self):
        self.directorate_a = Directorate.objects.create(
            name="Planning Directorate", code="PLAN"
        )
        self.directorate_b = Directorate.objects.create(
            name="Operations Directorate", code="OPS"
        )
        self.admin = User.objects.create_superuser(
            username="central_admin",
            email="admin@example.invalid",
            password=PASSWORD,
        )
        self.staff = User.objects.create_user(
            username="ordinary_staff",
            password=PASSWORD,
            is_staff=True,
            is_superuser=False,
        )
        self.directorate_user = User.objects.create_user(
            username="planning_user",
            password=PASSWORD,
        )
        self.membership = DirectorateMembership.objects.create(
            user=self.directorate_user,
            directorate=self.directorate_a,
        )

    def test_active_superuser_login_returns_admin_role_and_rotates_session(self):
        client = APIClient()
        session = client.session
        session["pre_login_value"] = "present"
        session.save()
        old_session_key = session.session_key

        response = client.post(
            "/api/auth/login/",
            {"username": "central_admin", "password": PASSWORD},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "ADMIN")
        self.assertNotEqual(client.session.session_key, old_session_key)
        self.assertNotIn("password", response.data)

    def test_staff_without_superuser_or_membership_does_not_get_admin_access(self):
        response = self.client.post(
            "/api/auth/login/",
            {"username": "ordinary_staff", "password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, 403)

        client = APIClient()
        client.force_authenticate(self.staff)
        response = client.get("/api/accounts/directorate-users/")
        self.assertEqual(response.status_code, 403)

    def test_inactive_superuser_cannot_log_in(self):
        self.admin.is_active = False
        self.admin.save(update_fields=("is_active",))

        response = self.client.post(
            "/api/auth/login/",
            {"username": "central_admin", "password": PASSWORD},
            format="json",
        )
        self.assertNotEqual(response.status_code, 200)

    def test_inactive_membership_blocks_login_and_existing_api_access(self):
        response = self.client.post(
            "/api/auth/login/",
            {"username": "planning_user", "password": PASSWORD},
            format="json",
        )
        self.assertEqual(response.status_code, 200)

        self.membership.is_active = False
        self.membership.save(update_fields=("is_active",))

        client = APIClient()
        client.force_authenticate(self.directorate_user)
        self.assertEqual(client.get("/api/auth/me/").status_code, 403)

        another_client = APIClient()
        response = another_client.post(
            "/api/auth/login/",
            {"username": "planning_user", "password": PASSWORD},
            format="json",
        )
        self.assertNotEqual(response.status_code, 200)

    def test_inactive_directorate_blocks_login_and_api_access(self):
        self.directorate_a.is_active = False
        self.directorate_a.save(update_fields=("is_active",))

        response = self.client.post(
            "/api/auth/login/",
            {"username": "planning_user", "password": PASSWORD},
            format="json",
        )
        self.assertNotEqual(response.status_code, 200)

        client = APIClient()
        client.force_authenticate(self.directorate_user)
        self.assertEqual(client.get("/api/auth/me/").status_code, 403)

    def test_directorate_user_is_scoped_to_own_employee_and_visit_rows(self):
        employee_a = Employee.objects.create(
            employee_id="A-1",
            pan_number="1234567890",
            full_name="Employee A",
            designation="Engineer",
            working_office="Office A",
            directorate=self.directorate_a,
        )
        employee_b = Employee.objects.create(
            employee_id="B-1",
            pan_number="0987654321",
            full_name="Employee B",
            designation="Engineer",
            working_office="Office B",
            directorate=self.directorate_b,
        )
        visit_a = ForeignVisit.objects.create(
            employee=employee_a,
            sending_office="Planning Directorate",
            country="Japan",
            visit_from="2027-02-01",
            visit_to="2027-02-05",
            ta_provided=False,
            da_provided=False,
            remarks="Planning project",
        )
        visit_b = ForeignVisit.objects.create(
            employee=employee_b,
            sending_office="Operations Directorate",
            country="India",
            visit_from="2027-03-01",
            visit_to="2027-03-05",
            ta_provided=False,
            da_provided=False,
            remarks="Operations project",
        )

        scoped_employees = scope_queryset(
            Employee.objects.all(), self.directorate_user, "directorate_id"
        )
        scoped_visits = scope_queryset(
            ForeignVisit.objects.all(),
            self.directorate_user,
            "employee__directorate_id",
        )
        self.assertQuerySetEqual(
            scoped_employees.order_by("pk"),
            [employee_a],
        )
        self.assertQuerySetEqual(scoped_visits.order_by("pk"), [visit_a])
        self.assertNotIn(employee_b.pk, scoped_employees.values_list("pk", flat=True))
        self.assertNotIn(visit_b.pk, scoped_visits.values_list("pk", flat=True))

    def test_account_creation_uses_django_hash_and_never_returns_password(self):
        client = APIClient()
        client.force_authenticate(self.admin)
        new_password = "Another!SecurePassword#2027"
        response = client.post(
            "/api/accounts/directorate-users/",
            {
                "username": "second_planning_user",
                "password": new_password,
                "directorate_id": self.directorate_a.pk,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertNotIn("password", response.data)
        created_user = User.objects.get(username="second_planning_user")
        self.assertTrue(created_user.check_password(new_password))
        self.assertNotEqual(created_user.password, new_password)
        self.assertFalse(created_user.is_staff)
        self.assertFalse(created_user.is_superuser)

    def test_password_reset_uses_django_hash_and_never_returns_password(self):
        directorate_client = APIClient()
        login_response = directorate_client.post(
            "/api/auth/login/",
            {"username": "planning_user", "password": PASSWORD},
            format="json",
        )
        self.assertEqual(login_response.status_code, 200)
        self.assertEqual(directorate_client.get("/api/auth/me/").status_code, 200)

        client = APIClient()
        client.force_authenticate(self.admin)
        new_password = "Reset!SecurePassword#2028"
        response = client.post(
            f"/api/accounts/directorate-users/{self.directorate_user.pk}/password-reset/",
            {"password": new_password},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertNotIn("password", response.data)
        self.directorate_user.refresh_from_db()
        self.assertTrue(self.directorate_user.check_password(new_password))
        self.assertNotEqual(self.directorate_user.password, new_password)
        self.assertEqual(directorate_client.get("/api/auth/me/").status_code, 403)


class SessionAndCsrfTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(name="Grid Directorate", code="GRID")
        self.user = User.objects.create_user(username="grid_user", password=PASSWORD)
        DirectorateMembership.objects.create(user=self.user, directorate=self.directorate)

    def test_login_requires_csrf_and_sets_session(self):
        client = APIClient(enforce_csrf_checks=True)
        denied = client.post(
            "/api/auth/login/",
            {"username": "grid_user", "password": PASSWORD},
            format="json",
        )
        self.assertEqual(denied.status_code, 403)

        client.get("/api/auth/csrf/")
        token = client.cookies["csrftoken"].value
        response = client.post(
            "/api/auth/login/",
            {"username": "grid_user", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["role"], "DIRECTORATE")

    def test_logout_invalidates_the_session(self):
        client = APIClient()
        self.assertEqual(
            client.post(
                "/api/auth/login/",
                {"username": "grid_user", "password": PASSWORD},
                format="json",
            ).status_code,
            200,
        )
        response = client.post("/api/auth/logout/")
        self.assertEqual(response.status_code, 204)
        self.assertEqual(client.get("/api/auth/me/").status_code, 403)

    def test_password_change_rotates_current_session_and_invalidates_other_sessions(self):
        first_client = APIClient()
        self.assertEqual(
            first_client.post(
                "/api/auth/login/",
                {"username": "grid_user", "password": PASSWORD},
                format="json",
            ).status_code,
            200,
        )
        old_session_key = first_client.session.session_key

        second_client = APIClient()
        self.assertEqual(
            second_client.post(
                "/api/auth/login/",
                {"username": "grid_user", "password": PASSWORD},
                format="json",
            ).status_code,
            200,
        )

        new_password = "Changed!SecurePassword#2029"
        response = first_client.post(
            "/api/auth/password/change/",
            {"current_password": PASSWORD, "new_password": new_password},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertNotEqual(first_client.session.session_key, old_session_key)
        self.assertEqual(first_client.get("/api/auth/me/").status_code, 200)
        self.assertEqual(second_client.get("/api/auth/me/").status_code, 403)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(new_password))
