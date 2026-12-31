import csv
import importlib
import tempfile
from datetime import date, timedelta
from io import StringIO
from pathlib import Path

from django.apps import apps as global_apps
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.employees.models import Directorate, Employee, UserProfile

from . import utils
from .models import ForeignVisit
from .views import EXPORT_COLUMNS

User = get_user_model()


def make_profile_user(username, role, directorate=None):
    user = User.objects.create_user(username=username, password="StrongPass!987")
    UserProfile.objects.create(user=user, role=role, directorate=directorate)
    return user


class DomainUtilsTests(TestCase):
    def test_canonicalize_country_aliases_case_and_whitespace(self):
        self.assertEqual(utils.canonicalize_country("  japan  "), "Japan")
        self.assertEqual(utils.canonicalize_country("India"), "India")
        self.assertEqual(utils.canonicalize_country("india"), "India")
        self.assertEqual(utils.canonicalize_country("UK"), "United Kingdom")
        self.assertEqual(utils.canonicalize_country("u.k."), "United Kingdom")
        self.assertEqual(utils.canonicalize_country("usa"), "United States")
        self.assertEqual(utils.canonicalize_country("  south   korea "), "South Korea")
        self.assertEqual(utils.canonicalize_country("UAE"), "United Arab Emirates")
        self.assertEqual(utils.canonicalize_country("Atlantis"), "Atlantis")
        self.assertEqual(utils.canonicalize_country("   "), "")

    def test_placeholder_country_detection(self):
        for value in (
            "Other Countries",
            "  other countries ",
            "other",
            "Others",
            "OTHER COUNTRY",
        ):
            self.assertTrue(utils.is_placeholder_country(value), value)
        self.assertFalse(utils.is_placeholder_country("India"))
        self.assertFalse(utils.is_placeholder_country("Japan"))

    def test_country_options_are_unique_india_first_and_placeholder_free(self):
        options = utils.get_country_options(
            [
                "India",
                "india",
                "Japan",
                "  japan ",
                "USA",
                "United States",
                "Other Countries",
                "",
            ]
        )
        self.assertEqual(options[0], "India")
        self.assertEqual(options.count("India"), 1)
        self.assertEqual(options.count("Japan"), 1)
        self.assertEqual(options.count("United States"), 1)
        self.assertNotIn("USA", options)
        self.assertNotIn("Other Countries", options)
        self.assertEqual(options, sorted(options, key=lambda n: (n != "India", n.casefold())))

    def test_country_options_include_territories_and_accent_variants(self):
        options = utils.get_country_options()
        for country in (
            "Curaçao",
            "Réunion",
            "Åland Islands",
            "Bonaire, Sint Eustatius and Saba",
            "U.S. Virgin Islands",
            "Western Sahara",
            "Puerto Rico",
            "Macao",
            "South Sudan",
        ):
            self.assertIn(country, options)
        self.assertEqual(utils.canonicalize_country("curacao"), "Curaçao")
        self.assertEqual(utils.canonicalize_country("reunion"), "Réunion")
        self.assertEqual(utils.canonicalize_country("aland islands"), "Åland Islands")
        self.assertEqual(utils.canonicalize_country("burma"), "Myanmar")
        self.assertEqual(utils.canonicalize_country("Cape Verde"), "Cabo Verde")

    def test_normalize_ta_da_provider_accepts_codes_and_labels(self):
        self.assertEqual(utils.normalize_ta_da_provider("nea"), "NEA")
        self.assertEqual(utils.normalize_ta_da_provider("Agency"), "OTHER_AGENCY")
        self.assertEqual(
            utils.normalize_ta_da_provider("other_agency"), "OTHER_AGENCY"
        )
        self.assertEqual(utils.normalize_ta_da_provider("none"), "NONE")
        self.assertEqual(
            utils.normalize_ta_da_provider("None (Self-sponsored)"), "NONE"
        )
        self.assertEqual(utils.normalize_ta_da_provider(""), "")

    def test_confirmed_duration_thresholds_only(self):
        thresholds = utils.get_duration_thresholds()
        self.assertEqual(
            [t["key"] for t in thresholds],
            ["LT_5", "LT_7"],
        )
        self.assertEqual(
            [t["days"] for t in thresholds],
            [5, 7],
        )
        self.assertEqual(
            [t["label"] for t in thresholds],
            ["Less than 5 days", "Less than 7 days"],
        )

    @override_settings(
        VISIT_DURATION_THRESHOLDS=[
            {"key": "lt_10", "days": 10, "label": "Less than 10 days"},
            {"key": "bad", "days": 0, "label": "Ignored"},
            {"key": "lt_10", "days": 20, "label": "Duplicate ignored"},
        ]
    )
    def test_duration_thresholds_are_configurable_and_deduplicated(self):
        thresholds = utils.get_duration_thresholds()
        self.assertEqual(
            thresholds,
            [{"key": "LT_10", "days": 10, "label": "Less than 10 days"}],
        )

    def test_nepal_fiscal_year_boundary(self):
        # Nepali fiscal year starts on 1 Shrawan (approx Jul 16-17; shifts by year).
        # Use the real bikram-sambat calendar; verify exact boundaries with NEA.
        self.assertEqual(utils.derive_fiscal_year(date(2025, 7, 15)), "2081/82")
        self.assertEqual(utils.derive_fiscal_year(date(2025, 7, 16)), "2081/82")  # still FY 2081/82
        self.assertEqual(utils.derive_fiscal_year(date(2025, 7, 17)), "2082/83")  # 1 Shrawan 2082
        self.assertEqual(utils.derive_fiscal_year(date(2026, 1, 10)), "2082/83")
        self.assertEqual(utils.derive_fiscal_year(date(2026, 7, 16)), "2082/83")  # still FY 2082/83
        self.assertEqual(utils.derive_fiscal_year(date(2026, 7, 17)), "2083/84")  # 1 Shrawan 2083

    def test_ta_da_provider_helpers(self):
        self.assertEqual(utils.derive_ta_da_category("NEA", "NEA"), "CAT_1")
        self.assertEqual(
            utils.derive_ta_da_category("OTHER_AGENCY", "NEA"), "CAT_2"
        )
        self.assertEqual(
            utils.derive_ta_da_category("OTHER_AGENCY", "OTHER_AGENCY"), "CAT_3"
        )
        self.assertEqual(utils.derive_ta_da_category("NEA", "OTHER_AGENCY"), "UNCLASSIFIED")
        self.assertEqual(utils.derive_ta_da_category("", ""), "UNCLASSIFIED")

        self.assertEqual(
            utils.derive_providers_from_legacy(True, True), ("NEA", "NEA")
        )
        self.assertEqual(
            utils.derive_providers_from_legacy(False, True),
            ("OTHER_AGENCY", "NEA"),
        )
        self.assertEqual(
            utils.derive_providers_from_legacy(False, False),
            ("OTHER_AGENCY", "OTHER_AGENCY"),
        )
        self.assertEqual(utils.derive_providers_from_legacy(True, False), ("", ""))


class CountryMigrationTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(name="Migration Directorate", code="MIG")
        self.employee = Employee.objects.create(
            employee_id="NEA-MIG-1",
            directorate=self.directorate,
            pan_number="123123123",
            full_name="Migration Employee",
            designation="Engineer",
            working_office="Office",
        )

    def test_canonicalization_migration_updates_existing_rows_without_deleting(self):
        migration = importlib.import_module(
            "apps.foreign_visits.migrations.0006_canonicalize_country_names"
        )
        visit = ForeignVisit.objects.bulk_create(
            [
                ForeignVisit(
                    employee=self.employee,
                    directorate=self.directorate,
                    sending_office=self.directorate.name,
                    country="japan",
                    visit_from=date(2025, 1, 1),
                    visit_to=date(2025, 1, 5),
                    ta_provided=True,
                    da_provided=False,
                    remarks="Legacy record",
                )
            ]
        )[0]

        self.assertEqual(ForeignVisit.objects.count(), 1)

        migration.normalize_country_names(global_apps, None)
        migration.normalize_country_names(global_apps, None)

        visit.refresh_from_db()
        self.assertEqual(visit.country, "Japan")
        self.assertEqual(ForeignVisit.objects.count(), 1)
        self.assertTrue(ForeignVisit.objects.filter(pk=visit.pk).exists())


class ForeignVisitModelRulesTests(TestCase):
    def setUp(self):
        self.directorate = Directorate.objects.create(name="Rules Directorate", code="RULE")
        self.employee = Employee.objects.create(
            employee_id="NEA-RULE-1",
            directorate=self.directorate,
            pan_number="555555555",
            full_name="Rules Employee",
            designation="Engineer",
            working_office="Rules Office",
        )

    def make_visit(self, **overrides):
        data = {
            "employee": self.employee,
            "directorate": self.directorate,
            "sending_office": self.directorate.name,
            "country": "Japan",
            "visit_from": date(2025, 7, 16),
            "visit_to": date(2025, 7, 21),
            "ta_provider": "NEA",
            "da_provider": "NEA",
            "remarks": "Official visit",
        }
        data.update(overrides)
        return ForeignVisit.objects.create(**data)

    def test_country_is_canonicalized_and_placeholder_rejected(self):
        visit = self.make_visit(country="  japan ")
        self.assertEqual(visit.country, "Japan")

        alias_visit = self.make_visit(country="UK")
        self.assertEqual(alias_visit.country, "United Kingdom")

        with self.assertRaises(ValidationError):
            self.make_visit(country="Other Countries")

    def test_provider_pairs_derive_category_and_legacy_booleans(self):
        visit = self.make_visit(
            ta_provider="OTHER_AGENCY",
            da_provider="NEA",
        )
        self.assertEqual(visit.ta_da_category, "CAT_2")
        self.assertEqual(visit.ta_provided, False)
        self.assertEqual(visit.da_provided, True)

        with self.assertRaises(ValidationError):
            self.make_visit(ta_provider="NEA", da_provider="OTHER_AGENCY")

    def test_legacy_booleans_map_to_categories_and_unclassified(self):
        cat1 = self.make_visit(
            ta_provider="",
            da_provider="",
            ta_provided=True,
            da_provided=True,
        )
        self.assertEqual(cat1.ta_provider, "NEA")
        self.assertEqual(cat1.da_provider, "NEA")
        self.assertEqual(cat1.ta_da_category, "CAT_1")

        cat2 = self.make_visit(
            ta_provider="",
            da_provider="",
            ta_provided=False,
            da_provided=True,
        )
        self.assertEqual(cat2.ta_provider, "OTHER_AGENCY")
        self.assertEqual(cat2.da_provider, "NEA")
        self.assertEqual(cat2.ta_da_category, "CAT_2")

        cat3 = self.make_visit(
            ta_provider="",
            da_provider="",
            ta_provided=False,
            da_provided=False,
        )
        self.assertEqual(cat3.ta_provider, "OTHER_AGENCY")
        self.assertEqual(cat3.da_provider, "OTHER_AGENCY")
        self.assertEqual(cat3.ta_da_category, "CAT_3")

        unclassified = self.make_visit(
            country="India",
            ta_provider="",
            da_provider="",
            ta_provided=True,
            da_provided=False,
        )
        self.assertEqual(unclassified.ta_provider, "")
        self.assertEqual(unclassified.da_provider, "")
        self.assertEqual(unclassified.ta_da_category, "UNCLASSIFIED")
        self.assertEqual(unclassified.ta_da_category_label, "Unclassified / Legacy")

    def test_duration_and_fiscal_year_use_actual_dates_first(self):
        visit = self.make_visit(
            visit_from=date(2025, 6, 1),
            visit_to=date(2025, 6, 10),
            actual_departure_date=date(2025, 7, 15),
            actual_arrival_date=date(2025, 7, 20),
        )
        self.assertEqual(visit.duration_days, 5)
        self.assertEqual(visit.fiscal_year, "2081/82")

    def test_sending_arrangement_requires_actual_sender(self):
        with self.assertRaises(ValidationError) as missing_sender:
            self.make_visit(sending_arrangement="ANOTHER_OFFICE")
        self.assertIn(
            "sending_office_or_agency",
            missing_sender.exception.message_dict,
        )

        with self.assertRaises(ValidationError) as missing_arrangement:
            self.make_visit(sending_office_or_agency="Grid Office")
        self.assertIn(
            "sending_arrangement",
            missing_arrangement.exception.message_dict,
        )

        visit = self.make_visit(
            sending_arrangement="ANOTHER_OFFICE",
            sending_office_or_agency="  Grid   Office ",
        )
        self.assertEqual(visit.sending_office_or_agency, "Grid Office")

        # ANOTHER_AGENCY does not require an agency name.
        agency_visit = self.make_visit(
            sending_arrangement="ANOTHER_AGENCY",
            sending_office_or_agency="",
            visit_from=date(2024, 9, 1),
            visit_to=date(2024, 9, 3),
        )
        self.assertEqual(agency_visit.sending_arrangement, "AGENCY")
        self.assertEqual(agency_visit.sending_office_or_agency, "")

class ForeignVisitAPITests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            username="fv_admin",
            password="AdminPass!987",
        )
        self.client.force_authenticate(user=self.admin)
        self.directorate = Directorate.objects.create(
            name="Transmission Directorate",
            code="TRANS",
        )
        self.other_directorate = Directorate.objects.create(
            name="Distribution Directorate",
            code="DIST",
        )
        self.employee = Employee.objects.create(
            employee_id="NEA-FV-1",
            directorate=self.directorate,
            pan_number="111222333",
            full_name="Alice Sharma",
            designation="Engineer",
            working_office="Kathmandu Grid Office",
        )
        self.other_employee = Employee.objects.create(
            employee_id="NEA-FV-2",
            directorate=self.other_directorate,
            pan_number="444555666",
            full_name="Bob Thapa",
            designation="Manager",
            working_office="Pokhara Office",
        )
        self.agency_name = "Asian Development Bank"
        self.other_agency_name = "Japan International Cooperation Agency"
        self.list_url = "/api/foreign-visits/"
        self.options_url = "/api/foreign-visits/options/"
        self.export_url = "/api/foreign-visits/export/"

    def payload(self, **overrides):
        data = {
            "employee": self.employee.id,
            "directorate": self.directorate.id,
            "sending_office": self.directorate.name,
            "sponsor_agency_name": self.agency_name,
            "country": "India",
            "purpose": "Official training",
            "remarks": "Official training",
            "approving_authority": "Managing Director",
            "visit_from": "2025-07-10",
            "visit_to": "2025-07-14",
            "ta_provider": "NEA",
            "da_provider": "NEA",
        }
        data.update(overrides)
        return data

    def make_visit(self, **overrides):
        data = {
            "employee": self.employee,
            "directorate": self.directorate,
            "sending_office": self.directorate.name,
            "sponsor_agency_name": self.agency_name,
            "country": "India",
            "visit_from": date(2025, 7, 10),
            "visit_to": date(2025, 7, 14),
            "purpose": "Official training",
            "remarks": "Official training",
            "ta_provider": "NEA",
            "da_provider": "NEA",
        }
        data.update(overrides)
        return ForeignVisit.objects.create(**data)

    def test_create_with_three_confirmed_provider_pairs(self):
        cases = [
            ("NEA", "NEA", "CAT_1", True, True),
            ("OTHER_AGENCY", "NEA", "CAT_2", False, True),
            ("OTHER_AGENCY", "OTHER_AGENCY", "CAT_3", False, False),
        ]
        for ta, da, category, ta_provided, da_provided in cases:
            with self.subTest(ta=ta, da=da):
                response = self.client.post(
                    self.list_url,
                    self.payload(
                        ta_provider=ta,
                        da_provider=da,
                        country="Japan",
                        visit_from="2025-08-01",
                        visit_to="2025-08-04",
                    ),
                    format="json",
                )
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(response.data["ta_provider"], ta)
                self.assertEqual(response.data["da_provider"], da)
                self.assertEqual(response.data["ta_da_category"], category)
                self.assertEqual(response.data["ta_provided"], ta_provided)
                self.assertEqual(response.data["da_provided"], da_provided)
                self.assertIn("Category", response.data["ta_da_category_label"])
                self.assertEqual(response.data["duration_days"], 3)

    def test_create_normalizes_provider_country_and_arrangement_variants(self):
        response = self.client.post(
            self.list_url,
            self.payload(
                ta_provider="self",
                da_provider="None (Self-sponsored)",
                country="curacao",
                sending_arrangement="own office",
                sending_office_or_agency="Kathmandu Grid Office",
            ),
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["ta_provider"], "NONE")
        self.assertEqual(response.data["da_provider"], "NONE")
        self.assertEqual(response.data["ta_da_category"], "CAT_6")
        self.assertEqual(response.data["country"], "Curaçao")
        self.assertEqual(response.data["sending_arrangement"], "OWN_DEPARTMENT")
        self.assertFalse(response.data["ta_provided"])
        self.assertFalse(response.data["da_provided"])

    def test_filter_by_category_4_through_6(self):
        created = self.client.post(
            self.list_url,
            self.payload(ta_provider="NONE", da_provider="NEA"),
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        filtered = self.client.get(self.list_url, {"ta_da_category": "CAT_4"})
        self.assertEqual(filtered.status_code, 200)
        self.assertEqual(len(filtered.data), 1)
        self.assertEqual(filtered.data[0]["id"], created.data["id"])

    def test_create_rejects_invalid_blank_or_incomplete_provider_pair(self):
        invalid_cases = [
            {"ta_provider": "NEA", "da_provider": "OTHER_AGENCY"},
            {"ta_provider": "NEA", "da_provider": ""},
            {"ta_provider": "", "da_provider": "NEA"},
            {"ta_provider": "", "da_provider": ""},
        ]
        for overrides in invalid_cases:
            with self.subTest(overrides=overrides):
                response = self.client.post(
                    self.list_url,
                    self.payload(**overrides),
                    format="json",
                )
                self.assertEqual(response.status_code, 400)
                self.assertIn("ta_provider", response.data)

        # Legacy payload with no provider or legacy booleans is also rejected.
        legacy_missing = self.payload()
        legacy_missing.pop("ta_provider")
        legacy_missing.pop("da_provider")
        response = self.client.post(self.list_url, legacy_missing, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("ta_provided", response.data)
        self.assertIn("da_provided", response.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

    def test_create_legacy_booleans_map_to_confirmed_categories(self):
        cases = [
            (True, True, "CAT_1", "NEA", "NEA"),
            (False, True, "CAT_2", "OTHER_AGENCY", "NEA"),
            (False, False, "CAT_3", "OTHER_AGENCY", "OTHER_AGENCY"),
            (True, False, "UNCLASSIFIED", "", ""),
        ]
        for ta_provided, da_provided, category, ta, da in cases:
            with self.subTest(ta_provided=ta_provided, da_provided=da_provided):
                data = self.payload()
                data.pop("ta_provider")
                data.pop("da_provider")
                data["ta_provided"] = ta_provided
                data["da_provided"] = da_provided
                response = self.client.post(self.list_url, data, format="json")
                self.assertEqual(response.status_code, 201, response.data)
                self.assertEqual(response.data["ta_da_category"], category)
                self.assertEqual(response.data["ta_provider"], ta)
                self.assertEqual(response.data["da_provider"], da)

    def test_sending_arrangement_requires_sender_in_api_payloads(self):
        missing_sender = self.client.post(
            self.list_url,
            self.payload(sending_arrangement="OWN_OFFICE"),
            format="json",
        )
        self.assertEqual(missing_sender.status_code, 400)
        self.assertIn("sending_office_or_agency", missing_sender.data)
        self.assertEqual(ForeignVisit.objects.count(), 0)

        created = self.client.post(
            self.list_url,
            self.payload(
                sending_arrangement="OWN_OFFICE",
                sending_office_or_agency="Kathmandu Grid Office",
            ),
            format="json",
        )
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(
            created.data["sending_office_or_agency"],
            "Kathmandu Grid Office",
        )

        rejected_update = self.client.put(
            f"{self.list_url}{created.data['id']}/",
            self.payload(
                sending_arrangement="ANOTHER_OFFICE",
                sending_office_or_agency="   ",
                sending_directorate=None,
                sending_department=None,
                sending_branch=None,
                sending_sub_branch=None,
            ),
            format="json",
        )
        self.assertEqual(rejected_update.status_code, 400)
        self.assertIn("sending_office_or_agency", rejected_update.data)

        missing_arrangement = self.client.patch(
            f"{self.list_url}{created.data['id']}/",
            {"sending_arrangement": "", "sending_office_or_agency": "Grid Office"},
            format="json",
        )
        self.assertEqual(missing_arrangement.status_code, 400)
        self.assertIn("sending_arrangement", missing_arrangement.data)

        optional_agency_name = self.client.post(
            self.list_url,
            self.payload(
                sending_arrangement="ANOTHER_AGENCY",
                sponsor_agency_name="",
                ta_provider="OTHER_AGENCY",
                da_provider="NEA",
                visit_from="2025-07-01",
                visit_to="2025-07-05",
            ),
            format="json",
        )
        self.assertEqual(optional_agency_name.status_code, 201, optional_agency_name.data)
        self.assertEqual(optional_agency_name.data["sending_arrangement"], "AGENCY")
        self.assertEqual(optional_agency_name.data["sending_office_or_agency"], "")
        self.assertEqual(optional_agency_name.data["sponsor_agency_name"], "")

    def test_country_storage_and_placeholder_validation(self):
        india = self.client.post(self.list_url, self.payload(country="India"), format="json")
        self.assertEqual(india.status_code, 201)
        self.assertEqual(india.data["country"], "India")

        japan = self.client.post(
            self.list_url,
            self.payload(country="  japan ", visit_from="2025-08-01", visit_to="2025-08-02"),
            format="json",
        )
        self.assertEqual(japan.status_code, 201)
        self.assertEqual(japan.data["country"], "Japan")

        uk = self.client.post(
            self.list_url,
            self.payload(country="UK", visit_from="2025-09-01", visit_to="2025-09-02"),
            format="json",
        )
        self.assertEqual(uk.status_code, 201)
        self.assertEqual(uk.data["country"], "United Kingdom")

        usa = self.client.post(
            self.list_url,
            self.payload(country="USA", visit_from="2025-10-01", visit_to="2025-10-02"),
            format="json",
        )
        self.assertEqual(usa.status_code, 201)
        self.assertEqual(usa.data["country"], "United States")

        placeholder = self.client.post(
            self.list_url,
            self.payload(country="Other Countries"),
            format="json",
        )
        self.assertEqual(placeholder.status_code, 400)
        self.assertIn("country", placeholder.data)
        self.assertEqual(ForeignVisit.objects.count(), 4)

    def test_create_and_update_approval_documents_via_multipart(self):
        with tempfile.TemporaryDirectory() as media_root:
            with self.settings(MEDIA_ROOT=media_root):
                nomination = SimpleUploadedFile(
                    "nomination.pdf",
                    b"%PDF-1.4 nomination",
                    content_type="application/pdf",
                )
                created = self.client.post(
                    self.list_url,
                    self.payload(
                        approving_authority="MD",
                        nomination_letter=nomination,
                    ),
                    format="multipart",
                )
                self.assertEqual(created.status_code, 201, created.data)
                self.assertEqual(created.data["approving_authority"], "MD")
                self.assertTrue(
                    created.data["nomination_letter"].endswith(
                        "/foreign_visits/nomination_letters/nomination.pdf"
                    )
                )
                self.assertIsNone(created.data["departure_approval_letter"])

                self.assertEqual(
                    created.data["nomination_letter_download_url"],
                    f"/api/foreign-visits/{created.data['id']}/documents/nomination_letter/",
                )
                self.assertIsNone(created.data["departure_approval_letter_download_url"])

                visit = ForeignVisit.objects.get(pk=created.data["id"])
                self.assertTrue(
                    (visit.nomination_letter.name).startswith(
                        "foreign_visits/nomination_letters/"
                    )
                )
                self.assertEqual(
                    visit.nomination_letter_data,
                    b"%PDF-1.4 nomination",
                )

                # Disk copy is served first, then the database copy is used if
                # the media file is missing.
                document_url = f"{self.list_url}{visit.id}/documents/nomination_letter/"
                from_disk = self.client.get(document_url)
                self.assertEqual(from_disk.status_code, 200)
                self.assertEqual(
                    b"".join(from_disk.streaming_content),
                    b"%PDF-1.4 nomination",
                )
                from_disk.close()
                Path(visit.nomination_letter.path).unlink()
                from_db = self.client.get(document_url)
                self.assertEqual(from_db.status_code, 200)
                self.assertEqual(
                    b"".join(from_db.streaming_content),
                    b"%PDF-1.4 nomination",
                )
                from_db.close()

                departure = SimpleUploadedFile(
                    "departure.pdf",
                    b"%PDF-1.4 departure",
                    content_type="application/pdf",
                )
                updated = self.client.put(
                    f"{self.list_url}{visit.id}/",
                    self.payload(
                        approving_authority="Director",
                        departure_approval_letter=departure,
                    ),
                    format="multipart",
                )
                self.assertEqual(updated.status_code, 200, updated.data)
                self.assertEqual(updated.data["approving_authority"], "Director")
                self.assertEqual(
                    updated.data["nomination_letter"],
                    created.data["nomination_letter"],
                )
                self.assertTrue(
                    updated.data["departure_approval_letter"].endswith(
                        "/foreign_visits/departure_approval_letters/departure.pdf"
                    )
                )
                self.assertEqual(
                    updated.data["nomination_letter_download_url"],
                    created.data["nomination_letter_download_url"],
                )
                self.assertEqual(
                    updated.data["departure_approval_letter_download_url"],
                    f"/api/foreign-visits/{visit.id}/documents/departure_approval_letter/",
                )
                visit.refresh_from_db()
                self.assertEqual(
                    visit.departure_approval_letter_data,
                    b"%PDF-1.4 departure",
                )
                departure_url = (
                    f"{self.list_url}{visit.id}/documents/departure_approval_letter/"
                )
                Path(visit.departure_approval_letter.path).unlink()
                from_db = self.client.get(departure_url)
                self.assertEqual(from_db.status_code, 200)
                self.assertEqual(
                    b"".join(from_db.streaming_content),
                    b"%PDF-1.4 departure",
                )
                from_db.close()

    def test_update_can_switch_between_provider_and_legacy_payloads(self):
        created = self.client.post(self.list_url, self.payload(), format="json")
        self.assertEqual(created.status_code, 201)
        visit_id = created.data["id"]

        legacy_put = self.payload()
        legacy_put.pop("ta_provider")
        legacy_put.pop("da_provider")
        legacy_put["ta_provided"] = True
        legacy_put["da_provided"] = False
        response = self.client.put(
            f"{self.list_url}{visit_id}/",
            legacy_put,
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["ta_da_category"], "UNCLASSIFIED")
        self.assertEqual(response.data["ta_provider"], "")
        self.assertEqual(response.data["da_provider"], "")

        # Switching back to a confirmed pair via PATCH works.
        response = self.client.patch(
            f"{self.list_url}{visit_id}/",
            {"ta_provider": "OTHER_AGENCY", "da_provider": "NEA"},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["ta_da_category"], "CAT_2")

    def test_blank_provider_update_only_allowed_for_legacy_unclassified(self):
        categorised = self.make_visit()
        response = self.client.patch(
            f"{self.list_url}{categorised.id}/",
            {"ta_provider": "", "da_provider": ""},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("ta_provider", response.data)
        categorised.refresh_from_db()
        self.assertEqual(categorised.ta_da_category, "CAT_1")

        legacy = self.make_visit(
            ta_provider="",
            da_provider="",
            ta_provided=True,
            da_provided=False,
        )
        response = self.client.patch(
            f"{self.list_url}{legacy.id}/",
            {"ta_provider": "", "da_provider": ""},
            format="json",
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["ta_da_category"], "UNCLASSIFIED")

    # --- filtered/sorted fixture dataset ---------------------------------

    def create_filter_dataset(self):
        self.v1 = self.make_visit(
            country="India",
            visit_from=date(2025, 7, 10),
            visit_to=date(2025, 7, 14),
            sponsor_agency_name=self.agency_name,
            purpose="Grid training",
            remarks="Grid training",
        )
        self.v2 = self.make_visit(
            country="Japan",
            visit_from=date(2025, 7, 20),
            visit_to=date(2025, 7, 26),
            sponsor_agency_name=self.other_agency_name,
            purpose="Policy meeting",
            remarks="Policy meeting",
            ta_provider="OTHER_AGENCY",
            da_provider="NEA",
        )
        self.v3 = self.make_visit(
            country="United Kingdom",
            visit_from=date(2026, 1, 10),
            visit_to=date(2026, 1, 20),
            sponsor_agency_name=self.other_agency_name,
            purpose="UK grid study",
            remarks="UK grid study",
            ta_provider="OTHER_AGENCY",
            da_provider="OTHER_AGENCY",
        )
        self.v4 = self.make_visit(
            country="India",
            visit_from=date(2026, 3, 1),
            visit_to=date(2026, 3, 4),
            sponsor_agency_name=self.agency_name,
            purpose="Vendor inspection",
            remarks="Vendor inspection",
            ta_provider="",
            da_provider="",
            ta_provided=True,
            da_provided=False,
        )
        self.v5 = self.make_visit(
            employee=self.other_employee,
            directorate=self.other_directorate,
            sending_office=self.other_directorate.name,
            country="Qatar",
            visit_from=date(2026, 2, 1),
            visit_to=date(2026, 2, 9),
            sponsor_agency_name=self.agency_name,
            purpose="Qatar meeting",
            remarks="Qatar meeting",
        )
        return [self.v1, self.v2, self.v3, self.v4, self.v5]

    def test_combined_filters_search_and_category_conditions(self):
        self.create_filter_dataset()

        response = self.client.get(self.list_url, {"search": "NEA-FV-1"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data), 4)

        response = self.client.get(
            self.list_url,
            {"employee": self.employee.id, "country_exact": "India"},
        )
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.v1.id, self.v4.id},
        )

        response = self.client.get(
            self.list_url,
            {"country_group": "other", "ta_provider": "OTHER_AGENCY", "da_provider": "NEA"},
        )
        self.assertEqual([row["id"] for row in response.data], [self.v2.id])

        response = self.client.get(
            self.list_url,
            {"country_group": "india", "duration_threshold": "LT_5"},
        )
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.v1.id, self.v4.id},
        )

        response = self.client.get(self.list_url, {"duration_threshold": "LT_7"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.v1.id, self.v2.id, self.v4.id},
        )

        response = self.client.get(self.list_url, {"duration_threshold": "LT_5"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.v1.id, self.v4.id},
        )

        response = self.client.get(self.list_url, {"lt_days": "5", "country_group": "india"})
        self.assertEqual(
            {row["id"] for row in response.data},
            {self.v1.id, self.v4.id},
        )

        response = self.client.get(self.list_url, {"ta_da_category": "UNCLASSIFIED"})
        self.assertEqual([row["id"] for row in response.data], [self.v4.id])

        response = self.client.get(self.list_url, {"ta_da_category": "CAT_3"})
        self.assertEqual([row["id"] for row in response.data], [self.v3.id])

        response = self.client.get(
            self.list_url,
            {"agency": self.agency_name, "fiscal_year": "2082/83"},
        )
        self.assertEqual(
            [row["id"] for row in response.data],
            [self.v4.id, self.v5.id],
        )

        response = self.client.get(
            self.list_url,
            {
                "sending_office": "Transmission",
                "working_office": "Kathmandu",
            },
        )
        self.assertEqual(len(response.data), 4)

        response = self.client.get(
            self.list_url,
            {"directorate": self.other_directorate.id},
        )
        self.assertEqual([row["id"] for row in response.data], [self.v5.id])

        response = self.client.get(self.list_url, {"search": "grid study"})
        self.assertEqual([row["id"] for row in response.data], [self.v3.id])

        response = self.client.get(self.list_url, {"country": "japan"})
        self.assertEqual([row["id"] for row in response.data], [self.v2.id])

    def test_status_and_date_range_filters(self):
        today = timezone.localdate()
        completed = self.make_visit(
            country="India",
            visit_from=today - timedelta(days=10),
            visit_to=today - timedelta(days=5),
        )
        ongoing = self.make_visit(
            country="Japan",
            visit_from=today - timedelta(days=1),
            visit_to=today + timedelta(days=1),
        )
        upcoming = self.make_visit(
            country="United Kingdom",
            visit_from=today + timedelta(days=5),
            visit_to=today + timedelta(days=8),
        )
        far_past = self.make_visit(
            country="Qatar",
            visit_from=date(2020, 1, 1),
            visit_to=date(2020, 1, 3),
        )

        response = self.client.get(self.list_url, {"status": "Completed"})
        self.assertIn(completed.id, {row["id"] for row in response.data})
        self.assertNotIn(ongoing.id, {row["id"] for row in response.data})
        self.assertIn(far_past.id, {row["id"] for row in response.data})

        response = self.client.get(self.list_url, {"status": "Ongoing"})
        self.assertEqual({row["id"] for row in response.data}, {ongoing.id})

        response = self.client.get(self.list_url, {"status": "Upcoming"})
        self.assertEqual({row["id"] for row in response.data}, {upcoming.id})

        response = self.client.get(
            self.list_url,
            {
                "date_from": (today - timedelta(days=2)).isoformat(),
                "date_to": (today + timedelta(days=2)).isoformat(),
            },
        )
        self.assertEqual({row["id"] for row in response.data}, {ongoing.id})

    def test_sorting_and_pagination_envelope(self):
        self.create_filter_dataset()

        listing = self.client.get(self.list_url)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 5)
        self.assertEqual(listing["X-Total-Count"], "5")

        ordered = self.client.get(self.list_url, {"ordering": "duration_days"})
        self.assertEqual(
            [row["duration_days"] for row in ordered.data],
            [3, 4, 6, 8, 10],
        )
        reverse = self.client.get(self.list_url, {"sort": "-duration_days"})
        self.assertEqual(
            [row["duration_days"] for row in reverse.data],
            [10, 8, 6, 4, 3],
        )

        page1 = self.client.get(
            self.list_url,
            {"paginate": "1", "page": 1, "page_size": 2},
        )
        self.assertEqual(page1.status_code, 200)
        self.assertEqual(page1.data["count"], 5)
        self.assertEqual(page1.data["page"], 1)
        self.assertEqual(page1.data["page_size"], 2)
        self.assertEqual(page1.data["total_pages"], 3)
        self.assertIsNotNone(page1.data["next"])
        self.assertIsNone(page1.data["previous"])
        self.assertEqual(len(page1.data["results"]), 2)

        page3 = self.client.get(
            self.list_url,
            {"paginate": "1", "page": 3, "page_size": 2},
        )
        self.assertEqual(page3.data["page"], 3)
        self.assertEqual(len(page3.data["results"]), 1)
        self.assertIsNone(page3.data["next"])
        self.assertIsNotNone(page3.data["previous"])

        clamped_page = self.client.get(
            self.list_url,
            {"paginate": "1", "page": 99, "page_size": 2},
        )
        self.assertEqual(clamped_page.data["page"], 3)
        self.assertEqual(clamped_page.data["total_pages"], 3)
        self.assertEqual(len(clamped_page.data["results"]), 1)

        clamped_size = self.client.get(
            self.list_url,
            {"paginate": "1", "page": 1, "page_size": 9999},
        )
        self.assertEqual(clamped_size.data["page_size"], 200)
        self.assertEqual(clamped_size.data["total_pages"], 1)
        self.assertEqual(len(clamped_size.data["results"]), 5)

        filtered_page = self.client.get(
            self.list_url,
            {
                "country_group": "other",
                "ordering": "duration_days",
                "page": 1,
                "page_size": 1,
                "paginate": "1",
            },
        )
        self.assertEqual(filtered_page.data["count"], 3)
        self.assertEqual(filtered_page.data["results"][0]["id"], self.v2.id)
        self.assertEqual(filtered_page.data["results"][0]["country"], "Japan")

    def test_options_metadata_contract(self):
        self.create_filter_dataset()
        response = self.client.get(self.options_url)
        self.assertEqual(response.status_code, 200)
        data = response.data

        self.assertEqual(
            data["duration_thresholds"],
            [
                {"key": "LT_5", "days": 5, "label": "Less than 5 days"},
                {"key": "LT_7", "days": 7, "label": "Less than 7 days"},
            ],
        )
        self.assertEqual(
            data["country_primary_options"],
            [
                {"value": "India", "label": "India"},
                {"value": "OTHER", "label": "Other Countries"},
            ],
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
            data["visited_countries"],
            ["India", "Japan", "Qatar", "United Kingdom"],
        )
        self.assertIn("India", data["countries"])
        self.assertIn("Japan", data["countries"])
        self.assertNotIn("Other Countries", data["countries"])
        self.assertEqual(data["fiscal_years"], ["2082/83", "2081/82"])
        self.assertIn(self.directorate.name, data["sending_offices"])
        self.assertIn("Kathmandu Grid Office", data["working_offices"])
        self.assertEqual(
            data["sponsor_agency_names"],
            [
                "Asian Development Bank",
                "Japan International Cooperation Agency",
            ],
        )
        self.assertEqual(data["current_fiscal_year"], utils.derive_fiscal_year(timezone.localdate()))

        directorate_user = make_profile_user(
            "fv_dir_options",
            "DIRECTORATE",
            self.directorate,
        )
        self.client.force_authenticate(user=directorate_user)
        scoped = self.client.get(self.options_url)
        self.assertEqual(scoped.status_code, 200)
        self.assertEqual(
            scoped.data["visited_countries"],
            ["India", "Japan", "United Kingdom"],
        )
        self.assertNotIn("Qatar", scoped.data["visited_countries"])
        self.assertEqual(scoped.data["sending_offices"], [self.directorate.name])

    def test_csv_and_xls_exports_respect_filters(self):
        self.create_filter_dataset()

        csv_response = self.client.get(
            self.export_url,
            {"format": "csv", "country_group": "india"},
        )
        self.assertEqual(csv_response.status_code, 200)
        self.assertTrue(csv_response["Content-Type"].startswith("text/csv"))
        self.assertEqual(csv_response["X-Total-Count"], "2")
        rows = list(csv.reader(StringIO(csv_response.content.decode("utf-8"))))
        self.assertEqual(rows[0], EXPORT_COLUMNS)
        self.assertEqual(len(rows), 3)
        country_idx = EXPORT_COLUMNS.index("Destination Country")
        self.assertEqual({row[country_idx] for row in rows[1:]}, {"India"})

        xls_response = self.client.get(
            self.export_url,
            {"format": "xls", "ta_da_category": "CAT_2"},
        )
        self.assertEqual(xls_response.status_code, 200)
        self.assertTrue(
            xls_response["Content-Type"].startswith("application/vnd.ms-excel")
        )
        self.assertEqual(xls_response["X-Total-Count"], "1")
        html = xls_response.content.decode("utf-8")
        self.assertIn("<table", html)
        self.assertIn("Japan", html)
        self.assertIn("Category 2 (TA: Agency, DA: NEA)", html)
        self.assertNotIn("United Kingdom", html)

        filtered_empty = self.client.get(
            self.export_url,
            {
                "format": "csv",
                "country_exact": "United Kingdom",
                "duration_threshold": "LT_7",
            },
        )
        self.assertEqual(filtered_empty.status_code, 200)
        self.assertEqual(filtered_empty["X-Total-Count"], "0")
        empty_rows = list(
            csv.reader(StringIO(filtered_empty.content.decode("utf-8")))
        )
        self.assertEqual(empty_rows, [EXPORT_COLUMNS])

        invalid = self.client.get(self.export_url, {"format": "pdf"})
        self.assertEqual(invalid.status_code, 400)

        directorate_user = make_profile_user(
            "fv_dir_export",
            "DIRECTORATE",
            self.directorate,
        )
        self.client.force_authenticate(user=directorate_user)
        scoped = self.client.get(self.export_url, {"format": "csv"})
        self.assertEqual(scoped.status_code, 200)
        self.assertEqual(scoped["X-Total-Count"], "4")
        scoped_rows = list(csv.reader(StringIO(scoped.content.decode("utf-8"))))
        self.assertEqual(len(scoped_rows), 5)
        self.assertNotIn("Qatar", scoped.content.decode("utf-8"))
        self.assertNotIn("NEA-FV-2", scoped.content.decode("utf-8"))

    def test_directorate_rbac_scoping_and_forced_ownership(self):
        self.create_filter_dataset()
        directorate_user = make_profile_user(
            "fv_dir_scope",
            "DIRECTORATE",
            self.directorate,
        )
        self.client.force_authenticate(user=directorate_user)

        listing = self.client.get(self.list_url)
        self.assertEqual(listing.status_code, 200)
        self.assertEqual(len(listing.data), 4)
        self.assertNotIn(self.v5.id, {row["id"] for row in listing.data})
        self.assertEqual(listing["X-Total-Count"], "4")

        # Other directorate's visit is hidden on every verb.
        detail = self.client.get(f"{self.list_url}{self.v5.id}/")
        self.assertEqual(detail.status_code, 404)
        patch = self.client.patch(
            f"{self.list_url}{self.v5.id}/",
            {"country": "Nepal"},
            format="json",
        )
        self.assertEqual(patch.status_code, 404)
        delete = self.client.delete(f"{self.list_url}{self.v5.id}/")
        self.assertEqual(delete.status_code, 404)

        # Server overrides spoofed directorate/sending office on create.
        create = self.client.post(
            self.list_url,
            self.payload(
                directorate=self.other_directorate.id,
                sending_office="Spoofed Office",
                country="Japan",
                visit_from="2026-05-01",
                visit_to="2026-05-03",
            ),
            format="json",
        )
        self.assertEqual(create.status_code, 201, create.data)
        self.assertEqual(create.data["directorate"], self.directorate.id)
        self.assertEqual(create.data["sending_office"], self.directorate.name)

        # Server keeps ownership on update and blocks moving employee.
        update = self.client.patch(
            f"{self.list_url}{self.v1.id}/",
            {"directorate": self.other_directorate.id, "country": "China"},
            format="json",
        )
        self.assertEqual(update.status_code, 200, update.data)
        self.assertEqual(update.data["directorate"], self.directorate.id)
        self.assertEqual(update.data["country"], "China")

        cross_employee = self.client.post(
            self.list_url,
            self.payload(
                employee=self.other_employee.id,
                directorate=self.directorate.id,
                visit_from="2026-06-01",
                visit_to="2026-06-03",
            ),
            format="json",
        )
        self.assertEqual(cross_employee.status_code, 400)
        self.assertIn("directorate", cross_employee.data)

        # Inactive directorate loses access immediately.
        inactive = Directorate.objects.create(
            name="Inactive Directorate",
            code="INACT",
            is_active=False,
        )
        inactive_user = make_profile_user(
            "fv_inactive_user",
            "DIRECTORATE",
            inactive,
        )
        self.client.force_authenticate(user=inactive_user)
        denied = self.client.get(self.list_url)
        self.assertIn(denied.status_code, (401, 403))
