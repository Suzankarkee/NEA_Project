import io
import json
import tempfile
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import make_password
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import CommandError, call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.foreign_visits.models import ForeignVisit

from .models import (
    Branch,
    Department,
    Directorate,
    Employee,
    SubBranch,
    UserProfile,
)

User = get_user_model()


def _build_minimal_xlsx(sheets_dict):
    """Build a valid multi-sheet .xlsx binary in memory for testing."""
    buf = io.BytesIO()
    sheet_names = list(sheets_dict.keys())

    workbook_sheets_xml = []
    rels_xml = []
    content_types_overrides = []

    for idx, name in enumerate(sheet_names, start=1):
        workbook_sheets_xml.append(
            f'<sheet name="{escape(name)}" sheetId="{idx}" r:id="rId{idx}"/>'
        )
        rels_xml.append(
            f'<Relationship Id="rId{idx}" '
            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{idx}.xml"/>'
        )
        content_types_overrides.append(
            f'<Override PartName="/xl/worksheets/sheet{idx}.xml" '
            f'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        )

    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            + "".join(content_types_overrides)
            + "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" '
            'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
            'Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{''.join(workbook_sheets_xml)}</sheets>"
            "</workbook>",
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels_xml)
            + "</Relationships>",
        )

        for idx, name in enumerate(sheet_names, start=1):
            rows_xml = []
            for r_idx, row in enumerate(sheets_dict[name], start=1):
                cells_xml = []
                for c_idx, val in enumerate(row):
                    col_letter = chr(ord("A") + c_idx)
                    text = escape(str(val))
                    cells_xml.append(
                        f'<c r="{col_letter}{r_idx}" t="inlineStr"><is><t>{text}</t></is></c>'
                    )
                rows_xml.append(f'<row r="{r_idx}">{"".join(cells_xml)}</row>')
            zf.writestr(
                f"xl/worksheets/sheet{idx}.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                f"<sheetData>{''.join(rows_xml)}</sheetData>"
                "</worksheet>",
            )

    return buf.getvalue()


class BulkImportTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_user(
            username="central_admin",
            password="AdminPassword123!",
            is_superuser=True,
        )
        UserProfile.objects.update_or_create(
            user=self.admin_user,
            defaults={"role": "ADMIN"},
        )

        self.existing_dir = Directorate.objects.create(
            name="Existing Directorate",
            code="EXD",
        )
        self.dir_user = User.objects.create_user(
            username="dir_user",
            password="DirPassword123!",
        )
        UserProfile.objects.create(
            user=self.dir_user,
            role="DIRECTORATE",
            directorate=self.existing_dir,
        )
        self.url = "/api/employees/org/bulk-import/"

    def _sample_payload(self):
        return {
            "directorates": [
                {
                    "name": "Distribution and Consumer Services",
                    "code": "DCS",
                    "email": "dcs@nea.org.np",
                    "departments": [
                        {
                            "name": "Kathmandu Regional Office",
                            "unit_type": "PROVINCE",
                            "branches": [
                                {
                                    "name": "Baneshwor Distribution Center",
                                    "sub_branches": [
                                        {
                                            "name": "Koteshwor Sub-Branch",
                                        }
                                    ],
                                }
                            ],
                        }
                    ],
                }
            ],
            "employees": [
                {
                    "employee_id": "NEA1001",
                    "pan_number": "123456789",
                    "full_name": "Sita Sharma",
                    "designation": "Engineer",
                    "directorate": "DCS",
                    "department": "Kathmandu Regional Office",
                    "branch": "Baneshwor Distribution Center",
                    "sub_branch": "Koteshwor Sub-Branch",
                    "email": "sita@nea.org.np",
                }
            ],
            "users": [
                {
                    "username": "sita.portal",
                    "password": "StrongPassword123!",
                    "role": "SUB_BRANCH",
                    "sub_branch": "Koteshwor Sub-Branch",
                    "employee_id": "NEA1001",
                    "full_name": "Sita Sharma",
                    "email": "sita@nea.org.np",
                }
            ],
            "foreign_visits": [
                {
                    "employee_id": "NEA1001",
                    "country": "Japan",
                    "visit_from": "2025-05-01",
                    "visit_to": "2025-05-10",
                    "purpose": "Grid modernization training",
                    "ta_provider": "OTHER_AGENCY",
                    "da_provider": "NEA",
                    "sending_arrangement": "OWN_DEPARTMENT",
                    "approving_authority": "Managing Director",
                    "remarks": "Approved training visit",
                }
            ],
        }

    def test_requires_admin_permission(self):
        resp_anon = self.client.post(self.url, self._sample_payload(), format="json")
        self.assertIn(resp_anon.status_code, (401, 403))

        self.client.force_authenticate(user=self.dir_user)
        resp_dir = self.client.post(self.url, self._sample_payload(), format="json")
        self.assertEqual(resp_dir.status_code, 403)

    def test_json_dry_run_and_idempotent_import(self):
        self.client.force_authenticate(user=self.admin_user)

        # Dry run first: validates and counts without saving
        dry_payload = dict(self._sample_payload(), dry_run=True)
        dry_resp = self.client.post(self.url, dry_payload, format="json")
        self.assertEqual(dry_resp.status_code, 200, dry_resp.data)
        self.assertTrue(dry_resp.data["dry_run"])
        self.assertEqual(dry_resp.data["errors"], [])
        self.assertEqual(
            dry_resp.data["created"],
            {
                "directorates": 1,
                "departments": 1,
                "branches": 1,
                "sub_branches": 1,
                "employees": 1,
                "users": 1,
                "foreign_visits": 1,
            },
        )
        self.assertFalse(Directorate.objects.filter(code="DCS").exists())
        self.assertEqual(Employee.objects.count(), 0)
        self.assertEqual(ForeignVisit.objects.count(), 0)

        # Real import
        resp = self.client.post(self.url, self._sample_payload(), format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        self.assertFalse(resp.data["dry_run"])
        self.assertEqual(resp.data["created"]["directorates"], 1)
        self.assertEqual(resp.data["created"]["employees"], 1)
        self.assertEqual(resp.data["created"]["users"], 1)
        self.assertEqual(resp.data["created"]["foreign_visits"], 1)

        self.assertTrue(Directorate.objects.filter(code="DCS").exists())
        self.assertTrue(Department.objects.filter(name="Kathmandu Regional Office").exists())
        self.assertTrue(Branch.objects.filter(name="Baneshwor Distribution Center").exists())
        self.assertTrue(SubBranch.objects.filter(name="Koteshwor Sub-Branch").exists())
        self.assertEqual(Employee.objects.count(), 1)
        self.assertEqual(ForeignVisit.objects.count(), 1)
        self.assertTrue(User.objects.filter(username="sita.portal").exists())

        # Re-run same payload: updates instead of duplicating
        resp2 = self.client.post(self.url, self._sample_payload(), format="json")
        self.assertEqual(resp2.status_code, 200, resp2.data)
        self.assertEqual(
            resp2.data["created"],
            {
                "directorates": 0,
                "departments": 0,
                "branches": 0,
                "sub_branches": 0,
                "employees": 0,
                "users": 0,
                "foreign_visits": 0,
            },
        )
        self.assertEqual(
            resp2.data["updated"],
            {
                "directorates": 1,
                "departments": 1,
                "branches": 1,
                "sub_branches": 1,
                "employees": 1,
                "users": 1,
                "foreign_visits": 1,
            },
        )
        self.assertEqual(Employee.objects.count(), 1)
        self.assertEqual(ForeignVisit.objects.count(), 1)

    def test_transactional_rollback_on_validation_error(self):
        self.client.force_authenticate(user=self.admin_user)
        bad_payload = self._sample_payload()
        # Break the foreign visit (references non-existent employee)
        bad_payload["foreign_visits"][0]["employee_id"] = "MISSING999"

        resp = self.client.post(self.url, bad_payload, format="json")
        self.assertEqual(resp.status_code, 400)
        self.assertTrue(len(resp.data["errors"]) >= 1)
        self.assertEqual(resp.data["errors"][0]["section"], "foreign_visits")
        # Entire transaction rolled back: DCS directorate was NOT saved
        self.assertFalse(Directorate.objects.filter(code="DCS").exists())
        self.assertEqual(Employee.objects.count(), 0)

    def test_upload_json_csv_and_xlsx_files(self):
        self.client.force_authenticate(user=self.admin_user)

        # 1. JSON file upload
        json_file = SimpleUploadedFile(
            "company.json",
            json.dumps(self._sample_payload()).encode("utf-8"),
            content_type="application/json",
        )
        resp_json = self.client.post(self.url, {"file": json_file}, format="multipart")
        self.assertEqual(resp_json.status_code, 200, resp_json.data)
        self.assertEqual(resp_json.data["created"]["employees"], 1)

        # 2. CSV file upload (employees)
        csv_content = (
            "employee_id,pan_number,full_name,designation,directorate\n"
            "NEA2002,987654321,Ram Thapa,Manager,DCS\n"
        ).encode("utf-8")
        csv_file = SimpleUploadedFile("employees.csv", csv_content, content_type="text/csv")
        resp_csv = self.client.post(self.url, {"file": csv_file}, format="multipart")
        self.assertEqual(resp_csv.status_code, 200, resp_csv.data)
        self.assertEqual(resp_csv.data["created"]["employees"], 1)
        self.assertEqual(Employee.objects.count(), 2)

        # 3. Multi-sheet XLSX file upload
        xlsx_bytes = _build_minimal_xlsx(
            {
                "Directorates": [
                    ["name", "code", "email"],
                    ["Transmission Directorate", "TRD", "trd@nea.org.np"],
                ],
                "Departments": [
                    ["directorate", "name", "unit_type"],
                    ["TRD", "Grid Operation Department", "DEPARTMENT"],
                ],
                "Employees": [
                    ["employee_id", "pan_number", "full_name", "designation", "directorate", "department"],
                    ["NEA3003", "555666777", "Hari Karki", "Director", "TRD", "Grid Operation Department"],
                ],
            }
        )
        xlsx_file = SimpleUploadedFile(
            "company.xlsx",
            xlsx_bytes,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp_xlsx = self.client.post(self.url, {"file": xlsx_file}, format="multipart")
        self.assertEqual(resp_xlsx.status_code, 200, resp_xlsx.data)
        self.assertEqual(resp_xlsx.data["created"]["directorates"], 1)
        self.assertEqual(resp_xlsx.data["created"]["departments"], 1)
        self.assertEqual(resp_xlsx.data["created"]["employees"], 1)

    def test_management_command_import_full_data(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            json_path = Path(tmpdir) / "full_data.json"
            json_path.write_text(json.dumps(self._sample_payload()), encoding="utf-8")

            out = io.StringIO()
            call_command("import_full_data", file=str(json_path), dry_run=True, stdout=out)
            self.assertIn("[DRY RUN]", out.getvalue())
            self.assertFalse(Directorate.objects.filter(code="DCS").exists())

            out2 = io.StringIO()
            call_command("import_full_data", file=str(json_path), stdout=out2)
            self.assertIn("Bulk import succeeded", out2.getvalue())
            self.assertTrue(Directorate.objects.filter(code="DCS").exists())
            self.assertEqual(ForeignVisit.objects.count(), 1)

            bad_path = Path(tmpdir) / "bad.json"
            bad_payload = self._sample_payload()
            bad_payload["employees"][0]["pan_number"] = ""
            bad_path.write_text(json.dumps(bad_payload), encoding="utf-8")
            with self.assertRaises(CommandError):
                call_command("import_full_data", file=str(bad_path), stderr=io.StringIO())

    def test_bulk_export_backup_includes_hierarchy_columns(self):
        self.client.force_authenticate(user=self.admin_user)
        resp = self.client.post(self.url, self._sample_payload(), format="json")
        self.assertEqual(resp.status_code, 200)

        export_resp = self.client.get("/api/employees/org/bulk-export/?download=1")
        self.assertEqual(export_resp.status_code, 200)
        data = export_resp.data
        self.assertEqual(len(data["departments"]), 1)
        self.assertEqual(len(data["branches"]), 1)
        self.assertEqual(len(data["sub_branches"]), 1)
        emp = data["employees"][0]
        self.assertEqual(emp["department"], "Kathmandu Regional Office")
        self.assertEqual(emp["branch"], "Baneshwor Distribution Center")
        self.assertEqual(emp["sub_branch"], "Koteshwor Sub-Branch")
        user = next(item for item in data["users"] if item["username"] == "sita.portal")
        self.assertEqual(
            user["password_hash"],
            User.objects.get(username="sita.portal").password,
        )
        visit = data["foreign_visits"][0]
        self.assertEqual(visit["department"], "Kathmandu Regional Office")
        self.assertEqual(visit["branch"], "Baneshwor Distribution Center")
        self.assertEqual(visit["sub_branch"], "Koteshwor Sub-Branch")
        self.assertIn("sending_office", visit)
        self.assertIn("working_office_snapshot", visit)

    def test_restores_user_with_password_hash(self):
        self.client.force_authenticate(user=self.admin_user)
        password_hash = make_password("RestorePassword123!")
        payload = {
            "users": [
                {
                    "username": "restored.admin",
                    "role": "ADMIN",
                    "password_hash": password_hash,
                }
            ]
        }
        resp = self.client.post(self.url, payload, format="json")
        self.assertEqual(resp.status_code, 200, resp.data)
        user = User.objects.get(username="restored.admin")
        self.assertEqual(user.password, password_hash)
        self.assertTrue(user.check_password("RestorePassword123!"))

    def test_multiple_record_errors_are_collected_and_rolled_back(self):
        self.client.force_authenticate(user=self.admin_user)
        payload = {
            "directorates": [
                {
                    "name": "Invalid Directorate",
                    "code": "TOO-LONG-CODE-123456789",
                },
                {"name": "Valid Directorate", "code": "VAL"},
            ]
        }
        resp = self.client.post(self.url, payload, format="json")
        self.assertEqual(resp.status_code, 400, resp.data)
        self.assertEqual(len(resp.data["errors"]), 1, resp.data["errors"])
        self.assertEqual(resp.data["errors"][0]["section"], "directorates")
        self.assertFalse(Directorate.objects.filter(code="VAL").exists())
        self.assertFalse(Directorate.objects.filter(name="Invalid Directorate").exists())
