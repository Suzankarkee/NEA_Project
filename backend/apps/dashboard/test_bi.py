from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase  # noqa: F401
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.employees.models import Directorate, Employee, UserProfile
from apps.foreign_visits.models import Agency, ForeignVisit
from apps.foreign_visits.utils import derive_fiscal_year

from .models import ActivityLog

User = get_user_model()


def make_profile_user(username, role, directorate=None):
    user = User.objects.create_user(username=username, password="StrongPass!987")
    UserProfile.objects.create(user=user, role=role, directorate=directorate)
    return user


class DashboardBITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username="dash_admin",
            password="AdminPass!987",
        )
        self.directorate_a = Directorate.objects.create(
            name="Transmission Directorate",
            code="DB-TR",
        )
        self.directorate_b = Directorate.objects.create(
            name="Distribution Directorate",
            code="DB-DI",
        )
        self.dir_user_a = make_profile_user(
            "dash_dir_a",
            "DIRECTORATE",
            self.directorate_a,
        )
        self.dir_user_b = make_profile_user(
            "dash_dir_b",
            "DIRECTORATE",
            self.directorate_b,
        )
        self.employee_a1 = Employee.objects.create(
            employee_id="NEA-DB-1",
            directorate=self.directorate_a,
            pan_number="111000111",
            full_name="Alice Sharma",
            designation="Engineer",
            department="Grid",
            working_office="Kathmandu Office",
        )
        self.employee_a2 = Employee.objects.create(
            employee_id="NEA-DB-2",
            directorate=self.directorate_a,
            pan_number="222000222",
            full_name="Bikash Rai",
            designation="Manager",
            department="HR",
            working_office="Lalitpur Office",
        )
        self.employee_b1 = Employee.objects.create(
            employee_id="NEA-DB-3",
            directorate=self.directorate_b,
            pan_number="333000333",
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
        self.v1 = self.make_visit(
            self.employee_a1,
            self.directorate_a,
            country="India",
            visit_from=date(2025, 7, 10),
            visit_to=date(2025, 7, 14),
            agency=self.agency_adb,
            ta_provider="NEA",
            da_provider="NEA",
        )
        self.v2 = self.make_visit(
            self.employee_a1,
            self.directorate_a,
            country="Japan",
            visit_from=date(2025, 7, 20),
            visit_to=date(2025, 7, 26),
            agency=self.agency_jica,
            ta_provider="OTHER_AGENCY",
            da_provider="NEA",
        )
        self.v3 = self.make_visit(
            self.employee_a2,
            self.directorate_a,
            country="India",
            visit_from=date(2025, 9, 1),
            visit_to=date(2025, 9, 5),
            agency=self.agency_adb,
            ta_provider="NEA",
            da_provider="NEA",
        )
        self.v4 = self.make_visit(
            self.employee_a2,
            self.directorate_a,
            country="United Kingdom",
            visit_from=date(2026, 1, 10),
            visit_to=date(2026, 1, 20),
            agency=self.agency_jica,
            ta_provider="OTHER_AGENCY",
            da_provider="OTHER_AGENCY",
        )
        self.v5 = self.make_visit(
            self.employee_b1,
            self.directorate_b,
            country="Japan",
            visit_from=date(2025, 7, 20),
            visit_to=date(2025, 7, 28),
            agency=self.agency_adb,
            ta_provider="NEA",
            da_provider="NEA",
        )
        self.v6 = self.make_visit(
            self.employee_b1,
            self.directorate_b,
            country="India",
            visit_from=date(2025, 7, 20),
            visit_to=date(2025, 7, 23),
            agency=self.agency_adb,
            ta_provider="",
            da_provider="",
            ta_provided=True,
            da_provided=False,
        )
        self.client.force_authenticate(user=self.admin)

    def make_visit(
        self,
        employee,
        directorate,
        *,
        country,
        visit_from,
        visit_to,
        agency,
        ta_provider,
        da_provider,
        ta_provided=None,
        da_provided=None,
    ):
        data = {
            "employee": employee,
            "directorate": directorate,
            "sending_office": directorate.name,
            "agency": agency,
            "country": country,
            "visit_from": visit_from,
            "visit_to": visit_to,
            "ta_provider": ta_provider,
            "da_provider": da_provider,
            "purpose": f"{country} official visit",
            "remarks": f"{country} official visit",
        }
        if ta_provided is not None:
            data["ta_provided"] = ta_provided
        if da_provided is not None:
            data["da_provided"] = da_provided
        return ForeignVisit.objects.create(**data)

    def test_summary_includes_bi_metrics(self):
        response = self.client.get("/api/dashboard/summary/")
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(data["total_employees"], 3)
        self.assertEqual(data["total_directorates"], 2)
        self.assertEqual(data["total_foreign_visits"], 6)
        self.assertEqual(data["total_employees_travelled"], 3)
        self.assertEqual(data["total_days_abroad"], 35)
        self.assertEqual(data["unique_countries_visited"], 3)
        self.assertEqual(data["total_agencies_engaged"], 2)
        self.assertEqual(
            data["current_fiscal_year"],
            derive_fiscal_year(timezone.localdate()),
        )
        self.assertEqual(
            data["upcoming_visits"]
            + data["ongoing_visits"]
            + data["completed_visits"],
            6,
        )

        self.client.force_authenticate(user=self.dir_user_a)
        scoped = self.client.get("/api/dashboard/summary/")
        self.assertEqual(scoped.status_code, 200)
        self.assertEqual(scoped.data["total_employees"], 2)
        self.assertEqual(scoped.data["total_directorates"], 1)
        self.assertEqual(scoped.data["total_foreign_visits"], 4)
        self.assertEqual(scoped.data["total_employees_travelled"], 2)
        self.assertEqual(scoped.data["total_days_abroad"], 24)
        self.assertEqual(scoped.data["unique_countries_visited"], 3)
        self.assertEqual(scoped.data["total_agencies_engaged"], 2)

        self.client.force_authenticate(user=self.dir_user_b)
        scoped_b = self.client.get("/api/dashboard/summary/")
        self.assertEqual(scoped_b.data["total_employees"], 1)
        self.assertEqual(scoped_b.data["total_directorates"], 1)
        self.assertEqual(scoped_b.data["total_foreign_visits"], 2)
        self.assertEqual(scoped_b.data["total_employees_travelled"], 1)
        self.assertEqual(scoped_b.data["total_days_abroad"], 11)
        self.assertEqual(scoped_b.data["unique_countries_visited"], 2)
        self.assertEqual(scoped_b.data["total_agencies_engaged"], 1)

    def test_organization_analytics_content_admin(self):
        response = self.client.get("/api/dashboard/analytics/")
        self.assertEqual(response.status_code, 200)
        data = response.data

        summary = data["summary"]
        self.assertEqual(summary["total_employees"], 3)
        self.assertEqual(summary["total_directorates"], 2)
        self.assertEqual(summary["total_foreign_visits"], 6)
        self.assertEqual(summary["total_employees_travelled"], 3)
        self.assertEqual(summary["total_days_abroad"], 35)
        self.assertEqual(summary["unique_countries_visited"], 3)
        self.assertEqual(summary["total_agencies_engaged"], 2)
        self.assertEqual(
            summary["upcoming_visits"]
            + summary["ongoing_visits"]
            + summary["completed_visits"],
            6,
        )

        self.assertEqual(
            [
                (
                    row["country"],
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                )
                for row in data["country_distribution"]
            ],
            [
                ("India", 3, 3, 11),
                ("Japan", 2, 2, 14),
                ("United Kingdom", 1, 1, 10),
            ],
        )

        offices = {
            row["working_office"]: (
                row["visit_count"],
                row["employee_count"],
                row["total_days"],
            )
            for row in data["working_office_distribution"]
        }
        self.assertEqual(
            offices,
            {
                "Kathmandu Office": (2, 1, 10),
                "Lalitpur Office": (2, 1, 14),
                "Pokhara Office": (2, 1, 11),
            },
        )

        sending = data["sending_office_distribution"]
        self.assertEqual(len(sending), 2)
        self.assertEqual(
            (
                sending[0]["sending_office"],
                sending[0]["visit_count"],
                sending[0]["employee_count"],
                sending[0]["total_days"],
            ),
            ("Transmission Directorate", 4, 2, 24),
        )
        self.assertEqual(
            (
                sending[1]["sending_office"],
                sending[1]["visit_count"],
                sending[1]["employee_count"],
                sending[1]["total_days"],
            ),
            ("Distribution Directorate", 2, 1, 11),
        )

        directorates = data["directorate_distribution"]
        self.assertEqual(
            [
                (
                    row["directorate__name"],
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                )
                for row in directorates
            ],
            [
                ("Transmission Directorate", 4, 2, 24),
                ("Distribution Directorate", 2, 1, 11),
            ],
        )

        agencies = data["agency_distribution"]
        self.assertEqual(len(agencies), 2)
        self.assertEqual(
            (
                agencies[0]["agency_name"],
                agencies[0]["agency_type"],
                agencies[0]["agency_country"],
                agencies[0]["visit_count"],
                agencies[0]["employee_count"],
                agencies[0]["total_days"],
            ),
            ("Asian Development Bank", "DONOR", "Philippines", 4, 3, 19),
        )
        self.assertEqual(
            (
                agencies[1]["agency_name"],
                agencies[1]["agency_type"],
                agencies[1]["agency_country"],
                agencies[1]["visit_count"],
                agencies[1]["employee_count"],
                agencies[1]["total_days"],
            ),
            ("JICA", "INTERNATIONAL_ORG", "Japan", 2, 2, 16),
        )

        self.assertEqual(
            [
                (
                    row["fiscal_year"],
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                    row["unique_countries"],
                )
                for row in data["fiscal_year_comparison"]
            ],
            [
                ("2081/82", 1, 1, 4, 1),
                ("2082/83", 5, 3, 31, 3),
            ],
        )

        monthly = data["monthly_trends"]
        self.assertEqual(
            [(row["month"], row["label"], row["visit_count"]) for row in monthly],
            [
                ("2025-07", "Jul '25", 4),
                ("2025-09", "Sep '25", 1),
                ("2026-01", "Jan '26", 1),
            ],
        )

        ta_da = {row["category"]: row["count"] for row in data["ta_da_distribution"]}
        self.assertEqual(
            ta_da,
            {"CAT_1": 3, "CAT_2": 1, "CAT_3": 1, "UNCLASSIFIED": 1},
        )
        self.assertEqual(sum(ta_da.values()), 6)

        ta_providers = {
            row["provider"]: (row["label"], row["count"])
            for row in data["ta_provider_distribution"]
        }
        self.assertEqual(
            ta_providers,
            {
                "NEA": ("NEA", 3),
                "OTHER_AGENCY": ("Agency", 2),
                "UNSPECIFIED": ("Not specified", 1),
            },
        )
        da_providers = {
            row["provider"]: (row["label"], row["count"])
            for row in data["da_provider_distribution"]
        }
        self.assertEqual(
            da_providers,
            {
                "NEA": ("NEA", 4),
                "OTHER_AGENCY": ("Agency", 1),
                "UNSPECIFIED": ("Not specified", 1),
            },
        )

        self.assertEqual(
            [
                (row["key"], row["days"], row["label"], row["count"])
                for row in data["duration_distribution"]
            ],
            [
                ("LT_5", 5, "Less than 5 days", 3),
                ("LT_7", 7, "Less than 7 days", 4),
            ],
        )
        self.assertEqual(len(data["duration_distribution"]), 2)

        frequency = data["employee_visit_frequency"]
        self.assertEqual(len(frequency), 3)
        self.assertEqual(
            (
                frequency[0]["full_name"],
                frequency[0]["visit_count"],
                frequency[0]["total_days"],
                frequency[0]["unique_countries"],
            ),
            ("Bikash Rai", 2, 14, 2),
        )
        self.assertEqual(
            [row["full_name"] for row in frequency],
            ["Bikash Rai", "Chandra Gurung", "Alice Sharma"],
        )

    def test_organization_analytics_extended_bi_metrics(self):
        response = self.client.get("/api/dashboard/analytics/")
        self.assertEqual(response.status_code, 200)
        data = response.data
        summary = data["summary"]

        self.assertEqual(summary["avg_duration_days"], 5.8)
        self.assertEqual(summary["median_duration_days"], 5.0)
        self.assertEqual(summary["max_duration_days"], 10)
        self.assertEqual(summary["repeat_travellers"], 3)
        self.assertEqual(summary["one_time_travellers"], 0)
        self.assertEqual(summary["repeat_traveller_pct"], 100.0)
        self.assertEqual(summary["avg_visits_per_traveller"], 2.0)
        self.assertEqual(summary["avg_days_per_traveller"], 11.7)

        buckets = {
            row["key"]: row["count"] for row in data["duration_buckets"]
        }
        self.assertEqual(
            buckets,
            {"1-7": 4, "8-14": 2, "15-30": 0, "31-60": 0, "61+": 0},
        )

        fiscal_months = {
            row["label"]: row["visit_count"]
            for row in data["fiscal_month_trends"]
        }
        self.assertEqual(len(data["fiscal_month_trends"]), 12)
        self.assertEqual(fiscal_months["Shrawan"], 3)
        self.assertEqual(fiscal_months["Bhadra"], 1)
        self.assertEqual(fiscal_months["Poush"], 1)
        self.assertEqual(fiscal_months["Asar"], 1)

        quarters = {
            row["quarter"]: row["visit_count"]
            for row in data["quarterly_distribution"]
        }
        self.assertEqual(quarters, {"Q1": 4, "Q2": 1, "Q3": 0, "Q4": 1})

        fy_rows = {row["fiscal_year"]: row for row in data["fiscal_year_comparison"]}
        self.assertIsNone(fy_rows["2081/82"]["growth_pct"])
        self.assertEqual(fy_rows["2082/83"]["growth_pct"], 400.0)
        self.assertEqual(fy_rows["2082/83"]["avg_duration_days"], 6.2)
        self.assertEqual(fy_rows["2082/83"]["share_pct"], 83.3)

        top_country = data["country_distribution"][0]
        self.assertEqual(top_country["share_pct"], 50.0)
        self.assertEqual(top_country["days_share_pct"], 31.4)
        self.assertEqual(top_country["avg_duration_days"], 3.7)

        quality = data["data_quality"]
        checks = {row["key"]: row for row in quality["checks"]}
        self.assertEqual(checks["fiscal_year"]["missing"], 0)
        self.assertEqual(checks["ta_da"]["missing"], 1)
        self.assertEqual(checks["sending_arrangement"]["missing"], 6)
        self.assertGreaterEqual(quality["overall_completeness_pct"], 0)

        filtered = self.client.get(
            "/api/dashboard/analytics/",
            {"fiscal_year": "2082/83"},
        )
        self.assertEqual(filtered.status_code, 200)
        comparison = filtered.data["comparison"]
        self.assertEqual(comparison["current_fiscal_year"], "2082/83")
        self.assertEqual(comparison["previous_fiscal_year"], "2081/82")
        self.assertEqual(comparison["previous"]["total_visits"], 1)
        self.assertEqual(comparison["deltas"]["total_visits_pct"], 400.0)
        self.assertEqual(comparison["deltas"]["total_days_pct"], 675.0)

    def test_organization_analytics_expense_metrics(self):
        allowance_rows = [
            (self.v1, "100.00", "USD"),
            (self.v2, "80.00", "USD"),
            (self.v3, "50.00", "USD"),
            (self.v4, "100.00", "EUR"),
            (self.v5, "80.00", "USD"),
            (self.v6, "25.00", "USD"),
        ]
        for visit, rate, currency in allowance_rows:
            ForeignVisit.objects.filter(pk=visit.pk).update(
                per_day_allowance=Decimal(rate),
                allowance_currency=currency,
            )

        response = self.client.get("/api/dashboard/analytics/")
        self.assertEqual(response.status_code, 200)
        expense = response.data["expense"]
        summary = expense["summary"]

        self.assertEqual(summary["primary_currency"], "USD")
        self.assertEqual(summary["currency_count"], 2)
        self.assertEqual(summary["allowance_recorded_visits"], 6)
        self.assertEqual(summary["allowance_coverage_pct"], 100.0)
        self.assertEqual(summary["funded_visits"], 5)
        self.assertEqual(summary["funded_days"], 25)
        self.assertEqual(summary["nea_visits"], 4)
        self.assertEqual(summary["total_allowance"], 1795.0)
        self.assertEqual(summary["nea_allowance"], 1720.0)
        self.assertEqual(summary["other_agency_allowance"], 0.0)
        self.assertEqual(summary["self_allowance"], 0.0)
        self.assertEqual(summary["unclassified_allowance"], 75.0)
        self.assertEqual(summary["nea_share_pct"], 95.8)
        self.assertEqual(summary["avg_allowance_per_funded_visit"], 359.0)
        self.assertEqual(summary["avg_allowance_per_day"], 71.8)

        by_currency = {
            row["currency"]: row for row in summary["by_currency"]
        }
        self.assertEqual(by_currency["USD"]["funded_visits"], 5)
        self.assertEqual(by_currency["USD"]["total_allowance"], 1795.0)
        self.assertEqual(by_currency["USD"]["funded_visits_share_pct"], 83.3)
        self.assertEqual(by_currency["EUR"]["funded_visits"], 1)
        self.assertEqual(by_currency["EUR"]["total_allowance"], 1000.0)
        self.assertEqual(by_currency["EUR"]["other_agency_allowance"], 1000.0)
        self.assertEqual(by_currency["EUR"]["avg_per_day"], 100.0)

        monthly = {
            row["label"]: (row["total_allowance"], row["nea_allowance"], row["funded_visits"])
            for row in expense["monthly_trends"]
        }
        self.assertEqual(
            monthly,
            {"Jul '25": (1595.0, 1520.0, 4), "Sep '25": (200.0, 200.0, 1)},
        )

        fy_rows = {
            row["fiscal_year"]: row for row in expense["by_fiscal_year"]
        }
        self.assertIsNone(fy_rows["2081/82"]["growth_pct"])
        self.assertEqual(fy_rows["2081/82"]["total_allowance"], 400.0)
        self.assertEqual(fy_rows["2082/83"]["total_allowance"], 1395.0)
        self.assertEqual(fy_rows["2082/83"]["nea_allowance"], 1320.0)
        self.assertEqual(fy_rows["2082/83"]["funded_visits"], 4)
        self.assertEqual(fy_rows["2082/83"]["funded_days"], 21)
        self.assertEqual(fy_rows["2082/83"]["avg_per_visit"], 348.75)
        self.assertEqual(fy_rows["2082/83"]["growth_pct"], 248.8)

        countries = {
            row["country"]: row for row in expense["by_country"]
        }
        self.assertEqual(countries["Japan"]["total_allowance"], 1120.0)
        self.assertEqual(countries["Japan"]["nea_allowance"], 1120.0)
        self.assertEqual(countries["Japan"]["funded_visits"], 2)
        self.assertEqual(countries["Japan"]["share_pct"], 62.4)
        self.assertEqual(countries["India"]["total_allowance"], 675.0)
        self.assertEqual(countries["India"]["nea_allowance"], 600.0)
        self.assertEqual(countries["India"]["avg_per_visit"], 225.0)
        self.assertEqual(countries["India"]["share_pct"], 37.6)

        directorates = {
            row["directorate__name"]: row for row in expense["by_directorate"]
        }
        self.assertEqual(
            directorates["Transmission Directorate"]["total_allowance"], 1080.0
        )
        self.assertEqual(
            directorates["Transmission Directorate"]["nea_allowance"], 1080.0
        )
        self.assertEqual(
            directorates["Distribution Directorate"]["total_allowance"], 715.0
        )
        self.assertEqual(
            directorates["Distribution Directorate"]["nea_allowance"], 640.0
        )

        top_visits = expense["top_visits"]
        self.assertEqual(len(top_visits), 5)
        self.assertEqual(
            (
                top_visits[0]["full_name"],
                top_visits[0]["country"],
                top_visits[0]["total_allowance"],
                top_visits[0]["payer"],
                top_visits[0]["payer_label"],
            ),
            ("Chandra Gurung", "Japan", 640.0, "nea", "NEA"),
        )
        self.assertEqual(top_visits[-1]["total_allowance"], 75.0)
        self.assertEqual(top_visits[-1]["payer"], "unclassified")

        checks = {
            row["key"]: row
            for row in response.data["data_quality"]["checks"]
        }
        self.assertEqual(checks["allowance"]["missing"], 0)

        india = self.client.get(
            "/api/dashboard/analytics/",
            {"country_group": "india"},
        )
        self.assertEqual(india.status_code, 200)
        india_summary = india.data["expense"]["summary"]
        self.assertEqual(india_summary["total_allowance"], 675.0)
        self.assertEqual(india_summary["nea_allowance"], 600.0)
        self.assertEqual(india_summary["funded_visits"], 3)

    def test_organization_analytics_filters(self):
        india = self.client.get(
            "/api/dashboard/analytics/",
            {"country_group": "india"},
        )
        self.assertEqual(india.status_code, 200)
        summary = india.data["summary"]
        self.assertEqual(summary["total_foreign_visits"], 3)
        self.assertEqual(summary["total_employees_travelled"], 3)
        self.assertEqual(summary["total_days_abroad"], 11)
        self.assertEqual(summary["unique_countries_visited"], 1)
        self.assertEqual(summary["total_agencies_engaged"], 1)
        self.assertEqual(
            [
                (row["country"], row["visit_count"], row["total_days"])
                for row in india.data["country_distribution"]
            ],
            [("India", 3, 11)],
        )
        self.assertEqual(
            {
                row["category"]: row["count"]
                for row in india.data["ta_da_distribution"]
            },
            {"CAT_1": 2, "CAT_2": 0, "CAT_3": 0, "UNCLASSIFIED": 1},
        )
        self.assertEqual(
            [row["count"] for row in india.data["duration_distribution"]],
            [3, 3],
        )

        combined = self.client.get(
            "/api/dashboard/analytics/",
            {"ta_da_category": "CAT_1", "fiscal_year": "2082/83"},
        )
        self.assertEqual(combined.status_code, 200)
        self.assertEqual(combined.data["summary"]["total_foreign_visits"], 2)
        self.assertEqual(combined.data["summary"]["total_employees_travelled"], 2)
        self.assertEqual(combined.data["summary"]["total_days_abroad"], 12)
        self.assertEqual(combined.data["summary"]["unique_countries_visited"], 2)
        self.assertEqual(
            [
                (row["country"], row["visit_count"], row["total_days"])
                for row in combined.data["country_distribution"]
            ],
            [("India", 1, 4), ("Japan", 1, 8)],
        )
        self.assertEqual(
            {
                row["category"]: row["count"]
                for row in combined.data["ta_da_distribution"]
            },
            {"CAT_1": 2, "CAT_2": 0, "CAT_3": 0},
        )
        self.assertEqual(
            [row["count"] for row in combined.data["duration_distribution"]],
            [1, 1],
        )

        lt_5 = self.client.get(
            "/api/dashboard/analytics/",
            {"duration_threshold": "LT_5"},
        )
        self.assertEqual(lt_5.data["summary"]["total_foreign_visits"], 3)
        self.assertEqual(lt_5.data["summary"]["unique_countries_visited"], 1)
        self.assertEqual(
            [row["count"] for row in lt_5.data["duration_distribution"]],
            [3, 3],
        )

        lt_7 = self.client.get(
            "/api/dashboard/analytics/",
            {"duration_threshold": "LT_7"},
        )
        self.assertEqual(lt_7.data["summary"]["total_foreign_visits"], 4)
        self.assertEqual(lt_7.data["summary"]["total_days_abroad"], 17)
        self.assertEqual(lt_7.data["summary"]["unique_countries_visited"], 2)
        self.assertEqual(
            [row["count"] for row in lt_7.data["duration_distribution"]],
            [3, 4],
        )

        office = self.client.get(
            "/api/dashboard/analytics/",
            {"working_office": "Lalitpur"},
        )
        self.assertEqual(office.data["summary"]["total_foreign_visits"], 2)
        self.assertEqual(office.data["summary"]["total_days_abroad"], 14)
        self.assertEqual(office.data["summary"]["total_employees_travelled"], 1)

    def test_organization_analytics_directorate_scoped(self):
        self.client.force_authenticate(user=self.dir_user_a)
        response = self.client.get("/api/dashboard/analytics/")
        self.assertEqual(response.status_code, 200)
        data = response.data

        summary = data["summary"]
        self.assertEqual(summary["total_employees"], 2)
        self.assertEqual(summary["total_directorates"], 1)
        self.assertEqual(summary["total_foreign_visits"], 4)
        self.assertEqual(summary["total_employees_travelled"], 2)
        self.assertEqual(summary["total_days_abroad"], 24)
        self.assertEqual(summary["unique_countries_visited"], 3)
        self.assertEqual(summary["total_agencies_engaged"], 2)
        self.assertEqual(
            [
                (
                    row["country"],
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                )
                for row in data["country_distribution"]
            ],
            [
                ("India", 2, 2, 8),
                ("Japan", 1, 1, 6),
                ("United Kingdom", 1, 1, 10),
            ],
        )
        self.assertEqual(
            [(row["directorate_id"], row["visit_count"]) for row in data["directorate_distribution"]],
            [(self.directorate_a.id, 4)],
        )
        self.assertEqual(
            {
                row["agency_name"]: (
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                )
                for row in data["agency_distribution"]
            },
            {
                "Asian Development Bank": (2, 2, 8),
                "JICA": (2, 2, 16),
            },
        )
        ta_da = {row["category"]: row["count"] for row in data["ta_da_distribution"]}
        self.assertEqual(ta_da, {"CAT_1": 2, "CAT_2": 1, "CAT_3": 1})
        self.assertEqual(
            [row["count"] for row in data["duration_distribution"]],
            [2, 3],
        )
        self.assertEqual(
            [row["sending_office"] for row in data["sending_office_distribution"]],
            ["Transmission Directorate"],
        )

        filtered = self.client.get(
            "/api/dashboard/analytics/",
            {"country_exact": "Japan"},
        )
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(filtered.data["summary"]["total_foreign_visits"], 1)
        self.assertEqual(filtered.data["summary"]["total_days_abroad"], 6)

        self.client.force_authenticate(user=self.dir_user_b)
        scoped_b = self.client.get("/api/dashboard/analytics/")
        self.assertEqual(scoped_b.status_code, 200)
        data_b = scoped_b.data
        self.assertEqual(data_b["summary"]["total_employees"], 1)
        self.assertEqual(data_b["summary"]["total_directorates"], 1)
        self.assertEqual(data_b["summary"]["total_foreign_visits"], 2)
        self.assertEqual(data_b["summary"]["total_employees_travelled"], 1)
        self.assertEqual(data_b["summary"]["total_days_abroad"], 11)
        self.assertEqual(data_b["summary"]["unique_countries_visited"], 2)
        self.assertEqual(data_b["summary"]["total_agencies_engaged"], 1)
        self.assertEqual(
            [
                (row["country"], row["visit_count"], row["total_days"])
                for row in data_b["country_distribution"]
            ],
            [("India", 1, 3), ("Japan", 1, 8)],
        )
        self.assertEqual(
            {
                row["category"]: row["count"]
                for row in data_b["ta_da_distribution"]
            },
            {"CAT_1": 1, "CAT_2": 0, "CAT_3": 0, "UNCLASSIFIED": 1},
        )
        self.assertEqual(
            [
                (
                    row["agency_name"],
                    row["visit_count"],
                    row["employee_count"],
                    row["total_days"],
                )
                for row in data_b["agency_distribution"]
            ],
            [("Asian Development Bank", 2, 1, 11)],
        )

    def test_metadata_endpoint_admin_and_directorate(self):
        response = self.client.get("/api/dashboard/metadata/")
        self.assertEqual(response.status_code, 200)
        data = response.data
        self.assertEqual(
            {row["id"] for row in data["directorates"]},
            {self.directorate_a.id, self.directorate_b.id},
        )
        self.assertEqual(
            {row["id"] for row in data["agencies"]},
            {self.agency_adb.id, self.agency_jica.id},
        )
        self.assertEqual(
            data["visited_countries"],
            ["India", "Japan", "United Kingdom"],
        )
        self.assertEqual(data["countries"], data["visited_countries"])
        self.assertEqual(data["fiscal_years"], ["2082/83", "2081/82"])
        self.assertEqual(
            data["working_offices"],
            ["Kathmandu Office", "Lalitpur Office", "Pokhara Office"],
        )
        self.assertEqual(
            data["sending_offices"],
            ["Distribution Directorate", "Transmission Directorate"],
        )
        self.assertEqual(
            [c["key"] for c in data["ta_da_categories"]],
            ["CAT_1", "CAT_2", "CAT_3", "CAT_4", "CAT_5", "CAT_6"],
        )
        self.assertEqual(
            data["providers"],
            [
                {"value": "NEA", "label": "NEA"},
                {"value": "OTHER_AGENCY", "label": "Agency"},
                {"value": "NONE", "label": "None (Self-sponsored)"},
            ],
        )
        self.assertEqual(
            [
                (t["key"], t["days"], t["label"])
                for t in data["duration_thresholds"]
            ],
            [
                ("LT_5", 5, "Less than 5 days"),
                ("LT_7", 7, "Less than 7 days"),
            ],
        )
        self.assertIn("DONOR", {t["value"] for t in data["agency_types"]})
        self.assertEqual(
            data["current_fiscal_year"],
            derive_fiscal_year(timezone.localdate()),
        )

        self.client.force_authenticate(user=self.dir_user_b)
        scoped = self.client.get("/api/dashboard/metadata/")
        self.assertEqual(scoped.status_code, 200)
        self.assertEqual(
            scoped.data["directorates"],
            [
                {
                    "id": self.directorate_b.id,
                    "name": "Distribution Directorate",
                    "code": "DB-DI",
                }
            ],
        )
        self.assertEqual(scoped.data["visited_countries"], ["India", "Japan"])
        self.assertEqual(scoped.data["fiscal_years"], ["2082/83"])
        self.assertEqual(
            scoped.data["sending_offices"],
            ["Distribution Directorate"],
        )
        self.assertEqual(scoped.data["working_offices"], ["Pokhara Office"])

    def test_directorate_statistics_and_activity_scoping(self):
        admin_stats = self.client.get("/api/dashboard/directorates/")
        self.assertEqual(admin_stats.status_code, 200)
        stats = {
            row["id"]: (row["total_employees"], row["total_visits"])
            for row in admin_stats.data
        }
        self.assertEqual(
            stats,
            {
                self.directorate_a.id: (2, 4),
                self.directorate_b.id: (1, 2),
            },
        )

        self.client.force_authenticate(user=self.dir_user_a)
        dir_stats = self.client.get("/api/dashboard/directorates/")
        self.assertEqual(dir_stats.status_code, 200)
        self.assertEqual(
            [
                (row["id"], row["total_employees"], row["total_visits"])
                for row in dir_stats.data
            ],
            [(self.directorate_a.id, 2, 4)],
        )

        self.client.force_authenticate(user=self.dir_user_b)
        dir_stats_b = self.client.get("/api/dashboard/directorates/")
        self.assertEqual(
            [
                (row["id"], row["total_employees"], row["total_visits"])
                for row in dir_stats_b.data
            ],
            [(self.directorate_b.id, 1, 2)],
        )

        ActivityLog.objects.create(
            user=self.dir_user_a,
            action="LOGIN",
            description="Directorate A login",
        )
        ActivityLog.objects.create(
            user=self.dir_user_b,
            action="LOGIN",
            description="Directorate B login",
        )
        ActivityLog.objects.create(
            user=None,
            action="LOGOUT",
            description="System logout",
        )

        self.client.force_authenticate(user=self.admin)
        admin_activities = self.client.get("/api/dashboard/activities/")
        self.assertEqual(admin_activities.status_code, 200)
        self.assertEqual(len(admin_activities.data), 3)

        self.client.force_authenticate(user=self.dir_user_a)
        activities_a = self.client.get("/api/dashboard/activities/")
        self.assertEqual(activities_a.status_code, 200)
        self.assertEqual(
            [row["description"] for row in activities_a.data],
            ["Directorate A login"],
        )

        self.client.force_authenticate(user=self.dir_user_b)
        activities_b = self.client.get("/api/dashboard/activities/")
        self.assertEqual(
            [row["description"] for row in activities_b.data],
            ["Directorate B login"],
        )

        # Inactive directorate profiles are denied access.
        inactive = Directorate.objects.create(
            name="Inactive Directorate",
            code="DB-IN",
            is_active=False,
        )
        inactive_user = make_profile_user(
            "dash_inactive",
            "DIRECTORATE",
            inactive,
        )
        self.client.force_authenticate(user=inactive_user)
        for url in (
            "/api/dashboard/summary/",
            "/api/dashboard/analytics/",
            "/api/dashboard/metadata/",
            "/api/dashboard/activities/",
        ):
            denied = self.client.get(url)
            self.assertEqual(denied.status_code, 403, url)
