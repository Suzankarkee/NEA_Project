from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import DirectorateMembership
from apps.directorates.models import Directorate
from apps.employees.models import Employee
from apps.foreign_visits.models import ForeignVisit

User = get_user_model()
PASSWORD = "Empl0yee!Api#Pass2027"


class EmployeeApiTests(TestCase):
    def setUp(self):
        self.directorate_a = Directorate.objects.create(name="Planning", code="PLAN")
        self.directorate_b = Directorate.objects.create(name="Operations", code="OPS")
        self.admin = User.objects.create_superuser(
            username="employee_admin", email="admin@example.invalid", password=PASSWORD
        )
        self.directorate_user = User.objects.create_user(
            username="planning_user", password=PASSWORD
        )
        DirectorateMembership.objects.create(
            user=self.directorate_user, directorate=self.directorate_a
        )
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)
        self.directorate_client = APIClient()
        self.directorate_client.force_authenticate(self.directorate_user)

    @staticmethod
    def employee_payload(eid="E-100", **overrides):
        payload = {
            "employee_id": eid,
            "pan_number": "1234567890",
            "full_name": "Example Employee",
            "designation": "Engineer",
            "working_office": "Grid Operations",
        }
        payload.update(overrides)
        return payload

    def test_admin_can_create_list_retrieve_update_and_delete_employee(self):
        payload = self.employee_payload(directorate_id=self.directorate_b.pk)
        created = self.admin_client.post("/api/employees/", payload, format="json")
        self.assertEqual(created.status_code, 201, created.data)
        employee_id = created.data["id"]
        self.assertEqual(created.data["directorate_id"], self.directorate_b.pk)
        self.assertEqual(created.data["directorateId"], self.directorate_b.pk)
        self.assertIn("created_at", created.data)

        listed = self.admin_client.get("/api/employees/")
        self.assertEqual(listed.status_code, 200)
        self.assertEqual(listed.data["count"], 1)
        self.assertEqual(listed.data["results"][0]["id"], employee_id)
        self.assertEqual(
            self.admin_client.get(f"/api/employees/{employee_id}/").status_code, 200
        )

        updated = self.admin_client.patch(
            f"/api/employees/{employee_id}/",
            {"full_name": "Updated Employee"},
            format="json",
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.data["full_name"], "Updated Employee")
        deleted = self.admin_client.delete(f"/api/employees/{employee_id}/")
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(Employee.objects.filter(pk=employee_id).exists())

    def test_directorate_user_crud_is_limited_to_assigned_directorate(self):
        own = self.directorate_client.post(
            "/api/employees/", self.employee_payload("P-1"), format="json"
        )
        self.assertEqual(own.status_code, 201, own.data)
        self.assertEqual(own.data["directorate_id"], self.directorate_a.pk)
        self.assertEqual(own.data["directorateId"], self.directorate_a.pk)

        other = Employee.objects.create(
            directorate=self.directorate_b,
            **self.employee_payload("O-1"),
        )
        self.assertEqual(self.directorate_client.get("/api/employees/").data["count"], 1)
        self.assertEqual(
            self.directorate_client.get(f"/api/employees/{other.pk}/").status_code, 404
        )
        self.assertEqual(
            self.directorate_client.patch(
                f"/api/employees/{other.pk}/", {"full_name": "Hijack"}, format="json"
            ).status_code,
            404,
        )
        self.assertEqual(self.directorate_client.delete(f"/api/employees/{other.pk}/").status_code, 404)

        changed = self.directorate_client.patch(
            f"/api/employees/{own.data['id']}/",
            {"working_office": "New office"},
            format="json",
        )
        self.assertEqual(changed.status_code, 200)
        removed = self.directorate_client.delete(f"/api/employees/{own.data['id']}/")
        self.assertEqual(removed.status_code, 204)

    def test_directorate_id_is_derived_for_directorate_users(self):
        rejected_create = self.directorate_client.post(
            "/api/employees/",
            self.employee_payload("P-2", directorateId=self.directorate_b.pk),
            format="json",
        )
        self.assertEqual(rejected_create.status_code, 400)

        employee = Employee.objects.create(
            directorate=self.directorate_a,
            **self.employee_payload("P-3"),
        )
        rejected_update = self.directorate_client.patch(
            f"/api/employees/{employee.pk}/",
            {"directorate_id": self.directorate_b.pk},
            format="json",
        )
        self.assertEqual(rejected_update.status_code, 400)
        employee.refresh_from_db()
        self.assertEqual(employee.directorate_id, self.directorate_a.pk)

    def test_unassigned_employee_is_admin_only_and_admin_can_filter_directorates(self):
        unassigned = Employee.objects.create(**self.employee_payload("NO-DIR"))
        self.assertEqual(self.admin_client.get("/api/employees/").data["count"], 1)
        self.assertEqual(self.directorate_client.get("/api/employees/").data["count"], 0)
        self.assertEqual(
            self.directorate_client.get(f"/api/employees/{unassigned.pk}/").status_code, 404
        )
        self.assertEqual(
            self.directorate_client.get(
                f"/api/employees/?directorate_id={self.directorate_b.pk}"
            ).data["count"],
            0,
        )
        self.assertEqual(
            self.admin_client.get(
                f"/api/employees/?directorate_id={self.directorate_a.pk}"
            ).data["count"],
            0,
        )

    def test_search_filters_and_pagination(self):
        for number in range(30):
            Employee.objects.create(
                directorate=self.directorate_a,
                **self.employee_payload(
                    f"P-{number:02}",
                    full_name=f"Searchable Person {number}",
                    designation="Engineer" if number % 2 == 0 else "Planner",
                    working_office="North" if number % 2 == 0 else "South",
                ),
            )

        first = self.directorate_client.get("/api/employees/?page_size=10")
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.data["count"], 30)
        self.assertEqual(len(first.data["results"]), 10)
        self.assertIsNotNone(first.data["next"])
        second = self.directorate_client.get("/api/employees/?page=3&page_size=10")
        self.assertEqual(len(second.data["results"]), 10)

        searched = self.directorate_client.get("/api/employees/?search=P-03")
        self.assertEqual(searched.data["count"], 1)
        designated = self.directorate_client.get("/api/employees/?designation=Planner")
        self.assertEqual(designated.data["count"], 15)
        office = self.directorate_client.get("/api/employees/?working_office=North")
        self.assertEqual(office.data["count"], 15)

    def test_employee_with_visit_history_returns_conflict_on_delete(self):
        employee = Employee.objects.create(
            directorate=self.directorate_a,
            **self.employee_payload("HAS-VISIT"),
        )
        ForeignVisit.objects.create(
            employee=employee,
            sending_office="Independent Sending Office",
            country="Japan",
            visit_from="2027-04-01",
            visit_to="2027-04-04",
            ta_provided=False,
            da_provided=False,
            remarks="Purpose",
        )
        response = self.admin_client.delete(f"/api/employees/{employee.pk}/")
        self.assertEqual(response.status_code, 409)
        self.assertIn("foreign visit history", response.data["detail"])
        self.assertTrue(Employee.objects.filter(pk=employee.pk).exists())

    def test_inactive_user_and_inactive_directorate_block_existing_sessions(self):
        client = APIClient()
        csrf = client.get("/api/auth/csrf/").json()["csrfToken"]
        login_response = client.post(
            "/api/auth/login/",
            {"username": "planning_user", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(login_response.status_code, 200)

        self.directorate_a.is_active = False
        self.directorate_a.save(update_fields=("is_active",))
        self.assertEqual(client.get("/api/employees/").status_code, 403)

        self.directorate_a.is_active = True
        self.directorate_a.save(update_fields=("is_active",))
        self.directorate_user.is_active = False
        self.directorate_user.save(update_fields=("is_active",))
        self.assertEqual(client.get("/api/employees/").status_code, 403)

    def test_session_authenticated_employee_write_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        token = client.get("/api/auth/csrf/").json()["csrfToken"]
        login_response = client.post(
            "/api/auth/login/",
            {"username": "employee_admin", "password": PASSWORD},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(login_response.status_code, 200)
        token = login_response.data["csrfToken"]
        payload = self.employee_payload("CSRF-1", directorate_id=self.directorate_a.pk)
        self.assertEqual(client.post("/api/employees/", payload, format="json").status_code, 403)
        response = client.post(
            "/api/employees/",
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(response.status_code, 201, response.data)
