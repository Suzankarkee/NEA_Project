import csv
import re
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.employees.models import Branch, Department, Directorate, SubBranch


def _clean(val):
    return re.sub(r"\s+", " ", (val or "").strip())


def _generate_dir_code(name, existing_codes):
    words = re.findall(r"[A-Za-z0-9]+", name or "")
    base = "".join(word[0] for word in words).upper()[:6] or "DIR"
    code = base
    suffix = 2
    while code.upper() in existing_codes:
        suffix_text = str(suffix)
        code = base[: max(1, 20 - len(suffix_text))] + suffix_text
        suffix += 1
    existing_codes.add(code.upper())
    return code


def _infer_unit_type(name):
    lowered = (name or "").lower()
    if "provincial office" in lowered or "province division" in lowered:
        return "PROVINCE"
    if "division" in lowered:
        return "DIVISION"
    if "section" in lowered:
        return "SECTION"
    return "DEPARTMENT"


def _read_xlsx_rows(path: Path):
    with zipfile.ZipFile(path) as zf:
        shared_strings = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
            for si in root.findall("s:si", ns):
                shared_strings.append(
                    "".join(
                        t.text or ""
                        for t in si.iter(
                            "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                        )
                    )
                )
        ws = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}

        def col_idx(ref):
            m = re.match(r"([A-Z]+)", ref)
            idx = 0
            for ch in m.group(1):
                idx = idx * 26 + (ord(ch) - ord("A") + 1)
            return idx

        rows_by_num = {}
        for row in ws.findall(".//s:sheetData/s:row", ns):
            rnum = int(row.attrib["r"])
            rdict = {}
            for cell in row.findall("s:c", ns):
                cell_type = cell.attrib.get("t")
                val_el = cell.find("s:v", ns)
                if val_el is not None and val_el.text is not None:
                    val = (
                        shared_strings[int(val_el.text)]
                        if cell_type == "s"
                        else val_el.text
                    )
                    rdict[col_idx(cell.attrib["r"])] = val
            rows_by_num[rnum] = rdict

        parsed = []
        for rnum in range(2, max(rows_by_num.keys(), default=1) + 1):
            row = rows_by_num.get(rnum, {})
            parsed.append(
                [
                    _clean(row.get(2, "")),
                    _clean(row.get(3, "")),
                    _clean(row.get(4, "")),
                    _clean(row.get(5, "")),
                    _clean(row.get(6, "")),
                    _clean(row.get(7, "")),
                    _clean(row.get(8, "")),
                    _clean(row.get(9, "")),
                ]
            )
        return parsed


def _read_csv_rows(path: Path):
    parsed = []
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle)
        next(reader, None)  # skip header
        for row in reader:
            padded = list(row) + [""] * max(0, 9 - len(row))
            parsed.append([_clean(padded[i]) for i in range(1, 9)])
    return parsed


class Command(BaseCommand):
    help = "Import NEA organizational hierarchy from Excel (.xlsx) or CSV."

    def add_arguments(self, parser):
        default_file = Path(settings.BASE_DIR).parent / "Nea Structure New 2081 (2).xlsx"
        parser.add_argument(
            "--file",
            default=str(default_file),
            help="Path to the .xlsx or .csv organizational structure file.",
        )

    def handle(self, *args, **options):
        file_path = Path(options["file"])
        if not file_path.exists():
            raise CommandError(f"Structure file not found: {file_path}")

        if file_path.suffix.lower() == ".csv":
            rows = _read_csv_rows(file_path)
        else:
            rows = _read_xlsx_rows(file_path)

        existing_codes = {
            c.upper() for c in Directorate.objects.values_list("code", flat=True)
        }
        stats = {
            "directorates": 0,
            "departments": 0,
            "branches": 0,
            "sub_branches": 0,
        }

        cur_dir = None
        cur_dept = None
        cur_branch = None
        dir_order = 0
        dept_order = 0
        branch_order = 0
        sub_order = 0

        with transaction.atomic():
            for d_name, d_email, dep_name, dep_email, br_name, br_email, sb_name, sb_email in rows:
                if not any([d_name, d_email, dep_name, dep_email, br_name, br_email, sb_name, sb_email]):
                    continue

                if d_name:
                    dir_order += 1
                    dept_order = 0
                    branch_order = 0
                    sub_order = 0
                    cur_dir = Directorate.objects.filter(name__iexact=d_name).first()
                    if cur_dir is None:
                        cur_dir = Directorate.objects.create(
                            name=d_name,
                            code=_generate_dir_code(d_name, existing_codes),
                            email=d_email,
                            username_ref=d_email,
                            sort_order=dir_order,
                            is_active=True,
                        )
                        stats["directorates"] += 1
                    else:
                        updated = False
                        if d_email and not cur_dir.email:
                            cur_dir.email = d_email
                            cur_dir.username_ref = cur_dir.username_ref or d_email
                            updated = True
                        if cur_dir.sort_order == 0:
                            cur_dir.sort_order = dir_order
                            updated = True
                        if updated:
                            cur_dir.save()
                    cur_dept = None
                    cur_branch = None

                # Column C sometimes holds numeric office code (e.g. 251311) for a Provincial Office
                dept_code = d_email if (not d_name and d_email and dep_name) else ""

                if dep_name and cur_dir is not None:
                    dept_order += 1
                    branch_order = 0
                    sub_order = 0
                    cur_dept, created = Department.objects.update_or_create(
                        directorate=cur_dir,
                        name=dep_name,
                        defaults={
                            "code": dept_code,
                            "unit_type": _infer_unit_type(dep_name),
                            "email": dep_email,
                            "sort_order": dept_order,
                            "is_active": True,
                        },
                    )
                    if created:
                        stats["departments"] += 1
                    cur_branch = None

                if br_name and cur_dept is not None:
                    branch_order += 1
                    sub_order = 0
                    cur_branch, created = Branch.objects.update_or_create(
                        department=cur_dept,
                        name=br_name,
                        defaults={
                            "email": br_email,
                            "sort_order": branch_order,
                            "is_active": True,
                        },
                    )
                    if created:
                        stats["branches"] += 1

                if sb_name and cur_branch is not None:
                    sub_order += 1
                    _, created = SubBranch.objects.update_or_create(
                        branch=cur_branch,
                        name=sb_name,
                        defaults={
                            "email": sb_email,
                            "sort_order": sub_order,
                            "is_active": True,
                        },
                    )
                    if created:
                        stats["sub_branches"] += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Imported structure: {stats['directorates']} directorates, "
                f"{stats['departments']} departments, {stats['branches']} branches, "
                f"{stats['sub_branches']} sub branches created."
            )
        )
