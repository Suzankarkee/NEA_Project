from datetime import date

from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APITestCase

from apps.foreign_visits.models import Agency, ForeignVisit

from .models import Directorate, Employee, UserProfile

User = get_user_model()


def make_profile_user(username, role, directorate=None):
    user = User.objects.create_user(username=username, password="StrongPass!987")
    UserProfile.objects.create(user=user, role=role, directorate=directorate)
    return user


class EmployeeConstraintTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(
            name="Constraint Directorate",
            code="CONS",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-CI-1",
            directorate=self.directorate,
            pan_number="123123123",
            full_name="Case Employee",
            designation="Engineer",
            working_office="Office",
        )

    def test_case_insensitive_eid_and_pan_unique_constraints(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Employee.objects.create(
                    employee_id="nea-ci-1",
                    directorate=self.directorate,
                    pan_number="456456456",
                    full_name="Duplicate EID",
                    designation="Engineer",
                    working_office="Office",
                )

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Employee.objects.create(
                    employee_id="NEA-CI-2",
                    directorate=self.directorate,
                    pan_number="123123123",
                    full_name="Duplicate PAN",
                    designation="Engineer",
                    working_office="Office",
                )


class EmployeeAPIBITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username="emp_admin",
            password="AdminPass!987",
        )
        self.directorate_a = Directorate.objects.create(
            name="Transmission Directorate",
            code="TRANS",
        )
        self.directorate_b = Directorate.objects.create(
            name="Distribution Directorate",
            code="DIST",
        )
        self.dir_user_a = make_profile_user(
            "emp_dir_a",
            "DIRECTORATE",
            self.directorate_a,
        )
        self.dir_user_b = make_profile_user(
            "emp_dir_b",
            "DIRECTORATE",
            self.directorate_b,
        )
        self.employee_a1 = Employee.objects.create(
            employee_id="NEA-EMP-1",
            directorate=self.directorate_a,
            pan_number="101010101",
            full_name="Alice Sharma",
            designation="Engineer",
            department="Grid",
            working_office="Kathmandu Office",
        )
        self.employee_a2 = Employee.objects.create(
            employee_id="NEA-EMP-2",
            directorate=self.directorate_a,
            pan_number="202020202",
            full_name="Bikash Rai",
            designation="Manager",
            department="HR",
            working_office="Lalitpur Office",
        )
        self.employee_b1 = Employee.objects.create(
            employee_id="NEA-EMP-3",
            directorate=self.directorate_b,
            pan_number="303030303",
            full_name="Chandra Gurung",
            designation="Engineer",
            department="Grid",
            working_office="Pokhara Office",
        )
        self.agency_adb = Agency.objects.create(
            name="Asian Development Bank",
            agency_type="DONOR",
            country="Philippines",
        )
        self.agency_jica = Agency.objects.create(
            name="JICA",
            agency_type="INTERNATIONAL_ORG",
            country="Japan",
        )
        self.visit_a1 = ForeignVisit.objects.create(
            employee=self.employee_a1,
            directorate=self.directorate_a,
            sending_office=self.directorate_a.name,
            agency=self.agency_jica,
            country="Japan",
            visit_from=date(2025, 7, 20),
            visit_to=date(2025, 7, 26),
            ta_provider="NEA",
            da_provider="NEA",
            purpose="Training",
            remarks="Training",
        )
        self.visit_a2 = ForeignVisit.objects.create(
            employee=self.employee_a1,
            directorate=self.directorate_a,
            sending_office=self.directorate_a.name,
            agency=self.agency_adb,
            country="Japan",
            visit_from=date(2025, 8, 1),
            visit_to=date(2025, 8, 4),
            ta_provider="OTHER_AGENCY",
            da_provider="NEA",
            purpose="Meeting",
            remarks="Meeting",
        )
        self.visit_a3 = ForeignVisit.objects.create(
            employee=self.employee_a1,
            directorate=self.directorate_a,
            sending_office=self.directorate_a.name,
            agency=self.agency_adb,
            country="India",
            visit_from=date(2025, 5, 1),
            visit_to=date(2025, 5, 8),
            ta_provider="OTHER_AGENCY",
            da_provider="OTHER_AGENCY",
            purpose="Study tour",
            remarks="Study tour",
        )
        self.visit_b1 = ForeignVisit.objects.create(
            employee=self.employee_b1,
            directorate=self.directorate_b,
            sending_office=self.directorate_b.name,
            agency=self.agency_adb,
            country="United Kingdom",
            visit_from=date(2025, 9, 1),
            visit_to=date(2025, 9, 6),
            ta_provider="NEA",
            da_provider="NEA",
            purpose="Workshop",
            remarks="Workshop",
        )
        self.list_url = "/api/employees/"
        self.client.force_authenticate(user=self.admin)

    def employee_payload(self, **overrides):
        data = {
            "employee_id": "NEA-EMP-4",
            "directorate": self.directorate_a.id,
            "pan_number": "404040404",
            "full_name": "New Employee",
            "designation": "Officer",
            "department": "Finance",
            "working_office": "Head Office",
            "email": "new.employee@example.com",
            "phone": "9800000000",
        }
        data.update(overrides)
        return data

    def test_create_normalizes_and_prevents_case_insensitive_duplicates(self):
        response = self.client.post(
            self.list_url,
            self.employee_payload(
                employee_id="  nea-emp-4  ",
                pan_number=" 404040404 ",
                full_name="  New   Employee  ",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["employee_id"], "NEA-EMP-4")
        self.assertEqual(response.data["pan_number"], "404040404")
        self.assertEqual(response.data["full_name"], "New Employee")

        duplicate_eid = self.client.post(
            self.list_url,
            self.employee_payload(
                employee_id="nea-emp-4",
                pan_number="404040405",
            ),
            format="json",
        )
        self.assertEqual(duplicate_eid.status_code, 400)
        self.assertIn("employee_id", duplicate_eid.data)

        duplicate_pan = self.client.post(
            self.list_url,
            self.employee_payload(
                employee_id="NEA-EMP-5",
                pan_number="404040404",
            ),
            format="json",
        )
        self.assertEqual(duplicate_pan.status_code, 400)
        self.assertIn("pan_number", duplicate_pan.data)

        blank_eid = self.client.post(
            self.list_url,
            self.employee_payload(
                employee_id="   ",
                pan_number="505050505",
            ),
            format="json",
        )
        self.assertEqual(blank_eid.status_code, 400)
        self.assertIn("employee_id", blank_eid.data)
        self.assertEqual(Employee.objects.count(), 4)

    def test_search_filters_ordering_and_pagination(self):
        response = self.client.get(self.list_url, {"search": "alice"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [row["id"] for row in response.data],
            [self.employee_a1.id],
        )

        response = self.client.get(self.list_url, {"search": "NEA-EMP-3"})
        self.assertEqual(
            [row["id"] for row in response.data],
            [self.employee_b1.id],
        )

        response = self.client.get(self.list_url, {"search": "TRANS"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.employee_a1.id, self.employee_a2.id},
        )

        response = self.client.get(self.list_url, {"designation": "Engineer"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.employee_a1.id, self.employee_b1.id},
        )

        response = self.client.get(self.list_url, {"department": "Grid"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.employee_a1.id, self.employee_b1.id},
        )

        response = self.client.get(self.list_url, {"working_office": "Lalitpur"})
        self.assertEqual(
            [row["id"] for row in response.data],
            [self.employee_a2.id],
        )

        response = self.client.get(
            self.list_url,
            {"directorate": self.directorate_a.id},
        )
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.employee_a1.id, self.employee_a2.id},
        )

        response = self.client.get(self.list_url, {"is_active": "false"})
        self.assertEqual(response.data, [])

        descending = self.client.get(self.list_url, {"ordering": "-employee_id"})
        self.assertEqual(
            [row["employee_id"] for row in descending.data],
            ["NEA-EMP-3", "NEA-EMP-2", "NEA-EMP-1"],
        )

        by_name = self.client.get(self.list_url, {"sort": "full_name"})
        self.assertEqual(
            [row["full_name"] for row in by_name.data],
            ["Alice Sharma", "Bikash Rai", "Chandra Gurung"],
        )

        paginated = self.client.get(
            self.list_url,
            {"paginate": "1", "page_size": 2, "page": 2},
        )
        self.assertEqual(paginated.status_code, 200)
        self.assertEqual(paginated.data["count"], 3)
        self.assertEqual(paginated.data["page"], 2)
        self.assertEqual(paginated.data["total_pages"], 2)
        self.assertIsNotNone(paginated.data["previous"])
        self.assertIsNone(paginated.data["next"])
        self.assertEqual(
            [row["id"] for row in paginated.data["results"]],
            [self.employee_b1.id],
        )

    def test_directorate_employee_rbac_and_visit_count_scope(self):
        self.client.force_authenticate(user=self.dir_user_a)

        listing = self.client.get(self.list_url)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(listing["X-Total-Count"], "2")
        self.assertEqual(
            {row["id"] for row in listing.data},
            {self.employee_a1.id, self.employee_a2.id},
        )
        counts = {row["id"]: row["visit_count"] for row in listing.data}
        self.assertEqual(counts[self.employee_a1.id], 3)
        self.assertEqual(counts[self.employee_a2.id], 0)

        for method, url, data in (
            ("get", f"{self.list_url}{self.employee_b1.id}/", None),
            ("patch", f"{self.list_url}{self.employee_b1.id}/", {"designation": "X"}),
            ("delete", f"{self.list_url}{self.employee_b1.id}/", None),
        ):
            if method == "get":
                response = self.client.get(url)
            elif method == "patch":
                response = self.client.patch(url, data, format="json")
            else:
                response = self.client.delete(url)
            self.assertEqual(response.status_code, 404)

        created = self.client.post(
            self.list_url,
            self.employee_payload(
                employee_id="NEA-EMP-9",
                pan_number="909090909",
                directorate=self.directorate_b.id,
            ),
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data["directorate"], self.directorate_a.id)

        updated = self.client.patch(
            f"{self.list_url}{self.employee_a2.id}/",
            {
                "directorate": self.directorate_b.id,
                "designation": "Senior Manager",
            },
            format="json",
        )
        self.assertEqual(updated.status_code, 200, updated.data)
        self.assertEqual(updated.data["directorate"], self.directorate_a.id)
        self.assertEqual(updated.data["designation"], "Senior Manager")

        self.client.force_authenticate(user=self.dir_user_b)
        listing_b = self.client.get(self.list_url)
        self.assertEqual(
            [row["id"] for row in listing_b.data],
            [self.employee_b1.id],
        )
        self.assertEqual(listing_b.data[0]["visit_count"], 1)
        hidden = self.client.get(f"{self.list_url}{self.employee_a1.id}/")
        self.assertEqual(hidden.status_code, 404)

    def test_employee_analytics_bi_payload_and_filters(self):
        response = self.client.get(
            f"{self.list_url}{self.employee_a1.id}/analytics/"
        )
        self.assertEqual(response.status_code, 200)
        data = response.data

        self.assertEqual(data["employee"]["employee_id"], "NEA-EMP-1")
        self.assertEqual(
            data["employee"]["directorate_name"],
            "Transmission Directorate",
        )
        self.assertEqual(data["summary"]["total_visits"], 3)
        self.assertEqual(data["summary"]["total_days_abroad"], 16)
        self.assertEqual(data["summary"]["unique_countries_visited"], 2)
        self.assertEqual(
            data["summary"]["most_visited_country"],
            {"country": "Japan", "visit_count": 2, "total_days": 9},
        )

        self.assertEqual(
            [
                (
                    row["fiscal_year"],
                    row["visit_count"],
                    row["total_days"],
                )
                for row in data["fiscal_year_stats"]
            ],
            [("2081/82", 1, 7), ("2082/83", 2, 9)],
        )
        self.assertEqual(
            [
                (row["country"], row["visit_count"], row["total_days"])
                for row in data["country_stats"]
            ],
            [("Japan", 2, 9), ("India", 1, 7)],
        )

        self.assertEqual(len(data["sending_offices"]), 1)
        sending = data["sending_offices"][0]
        self.assertEqual(sending["sending_office"], "Transmission Directorate")
        self.assertEqual(sending["directorate_id"], self.directorate_a.id)
        self.assertEqual(sending["directorate_name"], "Transmission Directorate")
        self.assertEqual(sending["visit_count"], 3)
        self.assertEqual(sending["total_days"], 16)
        self.assertEqual(data["previous_sending_offices"], data["sending_offices"])

        self.assertEqual(len(data["agency_stats"]), 2)
        self.assertEqual(data["agency_stats"][0]["agency_name"], "Asian Development Bank")
        self.assertEqual(data["agency_stats"][0]["visit_count"], 2)
        self.assertEqual(data["agency_stats"][0]["total_days"], 10)
        self.assertEqual(data["agency_stats"][1]["agency_name"], "JICA")
        self.assertEqual(data["agency_stats"][1]["visit_count"], 1)
        self.assertEqual(data["agency_stats"][1]["total_days"], 6)

        self.assertEqual(
            {row["category"]: row["count"] for row in data["ta_da_distribution"]},
            {"CAT_1": 1, "CAT_2": 1, "CAT_3": 1},
        )
        self.assertEqual(
            {row["provider"]: row["count"] for row in data["ta_provider_distribution"]},
            {"NEA": 1, "OTHER_AGENCY": 2},
        )
        self.assertEqual(
            {row["provider"]: row["count"] for row in data["da_provider_distribution"]},
            {"NEA": 2, "OTHER_AGENCY": 1},
        )

        self.assertEqual(len(data["visit_history"]), 3)
        self.assertEqual(
            [row["country"] for row in data["visit_history"]],
            ["Japan", "Japan", "India"],
        )

        filtered = self.client.get(
            f"{self.list_url}{self.employee_a1.id}/analytics/",
            {
                "country_exact": "Japan",
                "duration_threshold": "LT_7",
                "ordering": "-visit_from",
            },
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(filtered.data["summary"]["total_visits"], 2)
        self.assertEqual(filtered.data["summary"]["total_days_abroad"], 9)
        self.assertEqual(filtered.data["summary"]["unique_countries_visited"], 1)
        self.assertEqual(
            filtered.data["summary"]["most_visited_country"]["visit_count"],
            2,
        )
        self.assertEqual(
            {row["category"]: row["count"] for row in filtered.data["ta_da_distribution"]},
            {"CAT_1": 1, "CAT_2": 1, "CAT_3": 0},
        )
        self.assertEqual(len(filtered.data["visit_history"]), 2)

        india_only = self.client.get(
            f"{self.list_url}{self.employee_a1.id}/analytics/",
            {"country_exact": "India"},
        )
        self.assertEqual(india_only.data["summary"]["total_visits"], 1)
        self.assertEqual(india_only.data["summary"]["total_days_abroad"], 7)

    def test_employee_analytics_rbac_and_missing(self):
        self.client.force_authenticate(user=self.dir_user_a)
        own = self.client.get(
            f"{self.list_url}{self.employee_a1.id}/analytics/"
        )
        self.assertEqual(own.status_code, 200)
        hidden = self.client.get(
            f"{self.list_url}{self.employee_b1.id}/analytics/"
        )
        self.assertEqual(hidden.status_code, 404)

        self.client.force_authenticate(user=self.dir_user_b)
        other = self.client.get(
            f"{self.list_url}{self.employee_a1.id}/analytics/"
        )
        self.assertEqual(other.status_code, 404)

        self.client.force_authenticate(user=self.admin)
        missing = self.client.get(f"{self.list_url}999999/analytics/")
        self.assertEqual(missing.status_code, 404)
