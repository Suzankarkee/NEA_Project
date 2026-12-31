import csv
import datetime
import io
import json
import re
import xml.etree.ElementTree as ET
import zipfile
from decimal import Decimal, InvalidOperation
from pathlib import Path

from django.contrib.auth import get_user_model
from django.contrib.auth.hashers import identify_hasher
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from apps.foreign_visits.models import ForeignVisit
from apps.foreign_visits.utils import canonicalize_country, normalize_sending_arrangement

from .models import (
    Branch,
    Department,
    Directorate,
    Employee,
    EmployeeIdentity,
    SubBranch,
    UserProfile,
)

User = get_user_model()

SECTIONS = (
    "directorates",
    "departments",
    "branches",
    "sub_branches",
    "employees",
    "users",
    "foreign_visits",
)

SHEET_ALIASES = {
    "directorates": "directorates",
    "directorate": "directorates",
    "departments": "departments",
    "department": "departments",
    "branches": "branches",
    "branch": "branches",
    "sub_branches": "sub_branches",
    "sub-branches": "sub_branches",
    "sub branches": "sub_branches",
    "subbranches": "sub_branches",
    "sub_branch": "sub_branches",
    "sub-branch": "sub_branches",
    "sub branch": "sub_branches",
    "employees": "employees",
    "employee": "employees",
    "users": "users",
    "user": "users",
    "foreign_visits": "foreign_visits",
    "foreign visits": "foreign_visits",
    "foreign-visits": "foreign_visits",
    "foreignvisits": "foreign_visits",
    "visits": "foreign_visits",
}


def _clean_str(val):
    if val is None:
        return ""
    return re.sub(r"\s+", " ", str(val).strip())


def _norm_key(key):
    return re.sub(r"[\s\-/]+", "_", _clean_str(key).lower()).strip("_")


def _parse_bool(val, default=True):
    if val is None or val == "":
        return default
    if isinstance(val, bool):
        return val
    text = _clean_str(val).lower()
    if text in ("1", "true", "yes", "y", "active"):
        return True
    if text in ("0", "false", "no", "n", "inactive"):
        return False
    raise ValueError(f"Invalid boolean value '{val}'.")


def _parse_int(val, default=None):
    if val is None or val == "":
        return default
    if isinstance(val, bool):
        raise ValueError(f"Invalid integer value '{val}'.")
    if isinstance(val, int):
        return val
    text = _clean_str(val)
    if re.fullmatch(r"-?\d+(\.0+)?", text):
        return int(float(text))
    raise ValueError(f"Invalid integer value '{val}'.")


def _parse_decimal(val, default=None):
    if val is None or val == "":
        return default
    try:
        return Decimal(_clean_str(val))
    except (InvalidOperation, ValueError):
        raise ValueError(f"Invalid decimal value '{val}'.")


def _parse_date(val, required=False):
    if val is None or val == "":
        if required:
            raise ValueError("Date is required.")
        return None
    if isinstance(val, datetime.date) and not isinstance(val, datetime.datetime):
        return val
    if isinstance(val, datetime.datetime):
        return val.date()
    text = _clean_str(val)
    # Excel serial date number support
    if re.fullmatch(r"\d+(\.\d+)?", text):
        serial = int(float(text))
        if 20000 <= serial <= 80000:
            return datetime.date(1899, 12, 30) + datetime.timedelta(days=serial)
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"Invalid date '{val}'. Expected YYYY-MM-DD.")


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


def _add_error(errors, section, row, field, message):
    errors.append(
        {
            "section": section,
            "row": row,
            "field": field,
            "message": str(message),
        }
    )


def _format_validation_error(exc):
    if hasattr(exc, "message_dict"):
        parts = []
        for field, msgs in exc.message_dict.items():
            if isinstance(msgs, (list, tuple)):
                parts.append(f"{field}: {', '.join(str(m) for m in msgs)}")
            else:
                parts.append(f"{field}: {msgs}")
        return "; ".join(parts)
    if hasattr(exc, "messages"):
        return "; ".join(str(m) for m in exc.messages)
    return str(exc)


def _read_xlsx_sheets(file_obj):
    """Read an .xlsx file into {sheet_name: [row_dicts_or_lists]}."""
    ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    rel_ns = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

    with zipfile.ZipFile(file_obj) as zf:
        shared_strings = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.findall("s:si", ns):
                shared_strings.append(
                    "".join(
                        t.text or ""
                        for t in si.iter(
                            "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                        )
                    )
                )

        # Map sheet names to their XML paths via workbook.xml + workbook.xml.rels
        sheet_paths = []
        if "xl/workbook.xml" in zf.namelist() and "xl/_rels/workbook.xml.rels" in zf.namelist():
            wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
            rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            rel_map = {}
            for rel in rels_root:
                rid = rel.attrib.get("Id")
                target = rel.attrib.get("Target", "")
                if rid and target:
                    target_path = target.lstrip("/")
                    if not target_path.startswith("xl/"):
                        target_path = f"xl/{target_path}"
                    rel_map[rid] = target_path
            for sheet_el in wb_root.findall(".//s:sheets/s:sheet", ns):
                name = sheet_el.attrib.get("name", "Sheet1")
                rid = sheet_el.attrib.get(rel_ns)
                if rid and rid in rel_map and rel_map[rid] in zf.namelist():
                    sheet_paths.append((name, rel_map[rid]))

        if not sheet_paths:
            for name in sorted(zf.namelist()):
                if name.startswith("xl/worksheets/sheet") and name.endswith(".xml"):
                    sheet_paths.append((Path(name).stem, name))

        def col_idx(ref):
            m = re.match(r"([A-Z]+)", ref or "")
            if not m:
                return 1
            idx = 0
            for ch in m.group(1):
                idx = idx * 26 + (ord(ch) - ord("A") + 1)
            return idx

        sheets = {}
        for sheet_name, xml_path in sheet_paths:
            ws = ET.fromstring(zf.read(xml_path))
            rows_by_num = {}
            max_col = 0
            for row_el in ws.findall(".//s:sheetData/s:row", ns):
                rnum = int(row_el.attrib.get("r", len(rows_by_num) + 1))
                rdict = {}
                for cell in row_el.findall("s:c", ns):
                    cell_type = cell.attrib.get("t")
                    cidx = col_idx(cell.attrib.get("r", "A1"))
                    max_col = max(max_col, cidx)
                    if cell_type == "inlineStr":
                        is_el = cell.find("s:is", ns)
                        val = (
                            "".join(
                                t.text or ""
                                for t in is_el.iter(
                                    "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
                                )
                            )
                            if is_el is not None
                            else ""
                        )
                    else:
                        val_el = cell.find("s:v", ns)
                        if val_el is not None and val_el.text is not None:
                            val = (
                                shared_strings[int(val_el.text)]
                                if cell_type == "s"
                                else val_el.text
                            )
                        else:
                            val = ""
                    rdict[cidx] = _clean_str(val)
                rows_by_num[rnum] = rdict

            matrix = []
            for rnum in range(1, max(rows_by_num.keys(), default=0) + 1):
                row_map = rows_by_num.get(rnum, {})
                matrix.append([row_map.get(c, "") for c in range(1, max_col + 1)])
            sheets[sheet_name] = matrix
        return sheets


def _rows_from_matrix(matrix):
    if not matrix:
        return [], []
    headers = [_norm_key(h) for h in matrix[0]]
    records = []
    for idx, row in enumerate(matrix[1:], start=2):
        if not any(_clean_str(c) for c in row):
            continue
        item = {"_row": idx}
        for col_i, header in enumerate(headers):
            if not header:
                continue
            item[header] = row[col_i] if col_i < len(row) else ""
        records.append(item)
    return headers, records


def _parse_single_table_records(headers, records):
    """Route a single CSV/sheet into the 7 canonical sections."""
    data = {s: [] for s in SECTIONS}
    header_set = set(headers)

    if "entity_type" in header_set or "record_type" in header_set or "type" in header_set:
        type_key = (
            "entity_type"
            if "entity_type" in header_set
            else ("record_type" if "record_type" in header_set else "type")
        )
        for rec in records:
            sec = SHEET_ALIASES.get(_clean_str(rec.get(type_key)).lower())
            if sec:
                data[sec].append(rec)
            else:
                data.setdefault("_unknown", []).append(rec)
        return data

    if "country" in header_set and ("visit_from" in header_set or "approved_departure_date" in header_set):
        data["foreign_visits"] = records
        return data

    if "username" in header_set and "role" in header_set:
        data["users"] = records
        return data

    if "employee_id" in header_set or "eid" in header_set:
        data["employees"] = records
        return data

    # Hierarchy table: either flat columns (directorate, department, branch, sub_branch)
    # or NEA cascade structure (directorate_name / directorate, department, branch, sub_branch).
    cur_dir = ""
    cur_dept = ""
    cur_branch = ""
    for rec in records:
        d_name = _clean_str(rec.get("directorate") or rec.get("directorate_name") or rec.get("name"))
        dep_name = _clean_str(rec.get("department") or rec.get("department_name"))
        br_name = _clean_str(rec.get("branch") or rec.get("branch_name"))
        sb_name = _clean_str(rec.get("sub_branch") or rec.get("sub_branch_name"))
        row_num = rec.get("_row")

        if d_name:
            cur_dir = d_name
            cur_dept = ""
            cur_branch = ""
            data["directorates"].append(
                {
                    "_row": row_num,
                    "name": d_name,
                    "code": rec.get("directorate_code") or rec.get("code") or "",
                    "email": rec.get("directorate_email") or (rec.get("email") if not (dep_name or br_name or sb_name) else ""),
                    "sort_order": rec.get("sort_order", ""),
                    "is_active": rec.get("is_active", ""),
                }
            )
        if dep_name and cur_dir:
            cur_dept = dep_name
            cur_branch = ""
            data["departments"].append(
                {
                    "_row": row_num,
                    "directorate": cur_dir,
                    "name": dep_name,
                    "code": rec.get("department_code") or "",
                    "unit_type": rec.get("unit_type") or "",
                    "email": rec.get("department_email") or (rec.get("email") if not (br_name or sb_name) else ""),
                    "sort_order": rec.get("sort_order", ""),
                    "is_active": rec.get("is_active", ""),
                }
            )
        if br_name and cur_dept:
            cur_branch = br_name
            data["branches"].append(
                {
                    "_row": row_num,
                    "directorate": cur_dir,
                    "department": cur_dept,
                    "name": br_name,
                    "code": rec.get("branch_code") or "",
                    "email": rec.get("branch_email") or (rec.get("email") if not sb_name else ""),
                    "sort_order": rec.get("sort_order", ""),
                    "is_active": rec.get("is_active", ""),
                }
            )
        if sb_name and cur_branch:
            data["sub_branches"].append(
                {
                    "_row": row_num,
                    "directorate": cur_dir,
                    "department": cur_dept,
                    "branch": cur_branch,
                    "name": sb_name,
                    "code": rec.get("sub_branch_code") or "",
                    "email": rec.get("sub_branch_email") or rec.get("email") or "",
                    "sort_order": rec.get("sort_order", ""),
                    "is_active": rec.get("is_active", ""),
                }
            )
    return data


def _normalize_json_payload(payload):
    """Normalize flat or nested JSON payload into the 7 canonical sections."""
    if not isinstance(payload, dict):
        raise ValueError("JSON root must be an object containing entity arrays.")

    data = {s: [] for s in SECTIONS}

    # Support nested hierarchy inside directorates -> departments -> branches -> sub_branches
    for idx, d in enumerate(payload.get("directorates") or [], start=1):
        if not isinstance(d, dict):
            raise ValueError(f"directorates[{idx}] must be an object.")
        d_copy = dict(d)
        d_copy.setdefault("_row", idx)
        nested_depts = d_copy.pop("departments", None)
        data["directorates"].append(d_copy)

        d_ref = d_copy.get("name") or d_copy.get("code") or ""
        if isinstance(nested_depts, list):
            for dept_idx, dept in enumerate(nested_depts, start=1):
                if not isinstance(dept, dict):
                    raise ValueError(f"directorates[{idx}].departments[{dept_idx}] must be an object.")
                dept_copy = dict(dept)
                dept_copy.setdefault("_row", f"{idx}.{dept_idx}")
                if not (dept_copy.get("directorate") or dept_copy.get("directorate_name") or dept_copy.get("directorate_code")):
                    dept_copy["directorate"] = d_ref
                nested_branches = dept_copy.pop("branches", None)
                data["departments"].append(dept_copy)

                dept_ref = dept_copy.get("name") or dept_copy.get("code") or ""
                if isinstance(nested_branches, list):
                    for br_idx, br in enumerate(nested_branches, start=1):
                        if not isinstance(br, dict):
                            raise ValueError(
                                f"directorates[{idx}].departments[{dept_idx}].branches[{br_idx}] must be an object."
                            )
                        br_copy = dict(br)
                        br_copy.setdefault("_row", f"{idx}.{dept_idx}.{br_idx}")
                        if not (br_copy.get("directorate") or br_copy.get("directorate_name") or br_copy.get("directorate_code")):
                            br_copy["directorate"] = d_ref
                        if not (br_copy.get("department") or br_copy.get("department_name") or br_copy.get("department_code")):
                            br_copy["department"] = dept_ref
                        nested_subs = br_copy.pop("sub_branches", None)
                        data["branches"].append(br_copy)

                        br_ref = br_copy.get("name") or br_copy.get("code") or ""
                        if isinstance(nested_subs, list):
                            for sb_idx, sb in enumerate(nested_subs, start=1):
                                if not isinstance(sb, dict):
                                    raise ValueError(
                                        f"directorates[{idx}].departments[{dept_idx}].branches[{br_idx}].sub_branches[{sb_idx}] must be an object."
                                    )
                                sb_copy = dict(sb)
                                sb_copy.setdefault("_row", f"{idx}.{dept_idx}.{br_idx}.{sb_idx}")
                                if not (sb_copy.get("directorate") or sb_copy.get("directorate_name")):
                                    sb_copy["directorate"] = d_ref
                                if not (sb_copy.get("department") or sb_copy.get("department_name")):
                                    sb_copy["department"] = dept_ref
                                if not (sb_copy.get("branch") or sb_copy.get("branch_name")):
                                    sb_copy["branch"] = br_ref
                                data["sub_branches"].append(sb_copy)

    for sec in ("departments", "branches", "sub_branches", "employees", "users", "foreign_visits"):
        items = payload.get(sec) or []
        if not isinstance(items, list):
            raise ValueError(f"'{sec}' must be a list.")
        for idx, item in enumerate(items, start=1):
            if not isinstance(item, dict):
                raise ValueError(f"{sec}[{idx}] must be an object.")
            item_copy = dict(item)
            item_copy.setdefault("_row", idx)
            data[sec].append(item_copy)

    return data


def parse_import_source(*, file_obj=None, file_name="", json_data=None):
    """Parse uploaded file (.json, .csv, .xlsx) or JSON dict into canonical sections."""
    if json_data is not None:
        return _normalize_json_payload(json_data)

    if file_obj is None:
        raise ValueError("No import file or JSON payload provided.")

    ext = Path(file_name or getattr(file_obj, "name", "")).suffix.lower()
    if ext == ".json":
        raw = file_obj.read()
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8-sig")
        payload = json.loads(raw)
        return _normalize_json_payload(payload)

    if ext == ".csv":
        raw = file_obj.read()
        if isinstance(raw, bytes):
            raw = raw.decode("utf-8-sig")
        reader = csv.reader(io.StringIO(raw))
        matrix = [[_clean_str(c) for c in row] for row in reader]
        headers, records = _rows_from_matrix(matrix)
        return _parse_single_table_records(headers, records)

    if ext == ".xlsx":
        raw_bytes = file_obj.read()
        if isinstance(raw_bytes, str):
            raise ValueError("XLSX file must be binary.")
        sheets = _read_xlsx_sheets(io.BytesIO(raw_bytes))
        if not sheets:
            return {s: [] for s in SECTIONS}

        # Check if workbook uses named entity sheets
        named_matches = {
            name: SHEET_ALIASES[_clean_str(name).lower()]
            for name in sheets
            if _clean_str(name).lower() in SHEET_ALIASES
        }
        if named_matches:
            data = {s: [] for s in SECTIONS}
            for sheet_name, sec in named_matches.items():
                _, recs = _rows_from_matrix(sheets[sheet_name])
                data[sec].extend(recs)
            return data

        # Otherwise treat first sheet as a single table
        first_matrix = next(iter(sheets.values()))
        headers, records = _rows_from_matrix(first_matrix)
        return _parse_single_table_records(headers, records)

    raise ValueError(f"Unsupported file format '{ext or 'unknown'}'. Use .xlsx, .csv, or .json.")


def _resolve_directorate(ref):
    text = _clean_str(ref)
    if not text:
        return None
    if text.isdigit():
        found = Directorate.objects.filter(pk=int(text)).first()
        if found:
            return found
    return (
        Directorate.objects.filter(name__iexact=text).first()
        or Directorate.objects.filter(code__iexact=text).first()
    )


def _resolve_department(ref, directorate=None):
    text = _clean_str(ref)
    if not text:
        return None
    qs = Department.objects.select_related("directorate")
    if directorate is not None:
        qs = qs.filter(directorate=directorate)
    if text.isdigit():
        found = qs.filter(pk=int(text)).first()
        if found:
            return found
    return qs.filter(name__iexact=text).first() or (
        qs.filter(code__iexact=text).first() if text else None
    )


def _resolve_branch(ref, department=None, directorate=None):
    text = _clean_str(ref)
    if not text:
        return None
    qs = Branch.objects.select_related("department__directorate")
    if department is not None:
        qs = qs.filter(department=department)
    elif directorate is not None:
        qs = qs.filter(department__directorate=directorate)
    if text.isdigit():
        found = qs.filter(pk=int(text)).first()
        if found:
            return found
    return qs.filter(name__iexact=text).first() or (
        qs.filter(code__iexact=text).first() if text else None
    )


def _resolve_sub_branch(ref, branch=None, department=None, directorate=None):
    text = _clean_str(ref)
    if not text:
        return None
    qs = SubBranch.objects.select_related("branch__department__directorate")
    if branch is not None:
        qs = qs.filter(branch=branch)
    elif department is not None:
        qs = qs.filter(branch__department=department)
    elif directorate is not None:
        qs = qs.filter(branch__department__directorate=directorate)
    if text.isdigit():
        found = qs.filter(pk=int(text)).first()
        if found:
            return found
    return qs.filter(name__iexact=text).first() or (
        qs.filter(code__iexact=text).first() if text else None
    )


def _validate_structure_before_save(data):
    """Pre-validate all rows for required fields and valid formats."""
    errors = []

    if data.get("_unknown"):
        for rec in data["_unknown"]:
            _add_error(
                errors,
                "unknown",
                rec.get("_row"),
                "entity_type",
                f"Unknown entity_type '{rec.get('entity_type') or rec.get('record_type') or rec.get('type')}'.",
            )

    for item in data["directorates"]:
        row = item.get("_row")
        if not _clean_str(item.get("name")):
            _add_error(errors, "directorates", row, "name", "Directorate name is required.")

    for item in data["departments"]:
        row = item.get("_row")
        if not _clean_str(item.get("name")):
            _add_error(errors, "departments", row, "name", "Department name is required.")
        if not _clean_str(
            item.get("directorate") or item.get("directorate_name") or item.get("directorate_code")
        ):
            _add_error(errors, "departments", row, "directorate", "Parent directorate is required.")

    for item in data["branches"]:
        row = item.get("_row")
        if not _clean_str(item.get("name")):
            _add_error(errors, "branches", row, "name", "Branch name is required.")
        if not _clean_str(
            item.get("department") or item.get("department_name") or item.get("department_code")
        ):
            _add_error(errors, "branches", row, "department", "Parent department is required.")

    for item in data["sub_branches"]:
        row = item.get("_row")
        if not _clean_str(item.get("name")):
            _add_error(errors, "sub_branches", row, "name", "Sub-branch name is required.")
        if not _clean_str(
            item.get("branch") or item.get("branch_name") or item.get("branch_code")
        ):
            _add_error(errors, "sub_branches", row, "branch", "Parent branch is required.")

    for item in data["employees"]:
        row = item.get("_row")
        eid = _clean_str(item.get("employee_id") or item.get("eid"))
        pan = _clean_str(item.get("pan_number") or item.get("pan"))
        if not eid:
            _add_error(errors, "employees", row, "employee_id", "Employee ID (EID) is required.")
        if not pan:
            _add_error(errors, "employees", row, "pan_number", "PAN number is required.")
        if not _clean_str(item.get("full_name")):
            _add_error(errors, "employees", row, "full_name", "Full name is required.")
        if not _clean_str(item.get("designation")):
            _add_error(errors, "employees", row, "designation", "Designation is required.")
        has_org = any(
            _clean_str(item.get(k))
            for k in (
                "directorate",
                "directorate_name",
                "directorate_code",
                "department",
                "assigned_department",
                "branch",
                "assigned_branch",
                "sub_branch",
                "assigned_sub_branch",
            )
        )
        if not has_org:
            _add_error(
                errors,
                "employees",
                row,
                "directorate",
                "Directorate (or assigned organizational unit) is required.",
            )

    for item in data["users"]:
        row = item.get("_row")
        if not _clean_str(item.get("username")):
            _add_error(errors, "users", row, "username", "Username is required.")
        role = _clean_str(item.get("role")).upper()
        if not role:
            _add_error(errors, "users", row, "role", "Role is required.")
        elif role not in {c[0] for c in UserProfile.ROLE_CHOICES}:
            _add_error(errors, "users", row, "role", f"Invalid role '{role}'.")

    for item in data["foreign_visits"]:
        row = item.get("_row")
        if not _clean_str(item.get("employee_id") or item.get("eid")):
            _add_error(errors, "foreign_visits", row, "employee_id", "Employee ID (EID) is required.")
        if not _clean_str(item.get("country")):
            _add_error(errors, "foreign_visits", row, "country", "Country is required.")
        try:
            vf = _parse_date(item.get("visit_from") or item.get("approved_departure_date"), required=True)
        except ValueError as exc:
            vf = None
            _add_error(errors, "foreign_visits", row, "visit_from", str(exc))
        try:
            vt = _parse_date(item.get("visit_to") or item.get("approved_arrival_date"), required=True)
        except ValueError as exc:
            vt = None
            _add_error(errors, "foreign_visits", row, "visit_to", str(exc))
        if vf and vt and vt < vf:
            _add_error(
                errors,
                "foreign_visits",
                row,
                "visit_to",
                "visit_to cannot be earlier than visit_from.",
            )

    return errors


def run_bulk_import(data, *, dry_run=False):
    """Validate and execute transactional bulk import in dependency order.

    Dependency order:
    Directorates -> Departments -> Branches -> Sub-Branches -> Employees -> Users -> Foreign Visits
    """
    created = {s: 0 for s in SECTIONS}
    updated = {s: 0 for s in SECTIONS}

    pre_errors = _validate_structure_before_save(data)
    if pre_errors:
        return {
            "dry_run": bool(dry_run),
            "created": created,
            "updated": updated,
            "errors": pre_errors,
        }

    errors = []

    with transaction.atomic():
        sid = transaction.savepoint()

        existing_dir_codes = {
            c.upper() for c in Directorate.objects.values_list("code", flat=True) if c
        }

        # 1. Directorates
        for item in data["directorates"]:
            row = item.get("_row")
            name = _clean_str(item.get("name"))
            code = _clean_str(item.get("code"))
            email = _clean_str(item.get("email"))
            username_ref = _clean_str(item.get("username_ref")) or email
            try:
                record_savepoint = transaction.savepoint()
                sort_order = _parse_int(item.get("sort_order"), default=0)
                is_active = _parse_bool(item.get("is_active"), default=True)
                existing = (
                    Directorate.objects.filter(name__iexact=name).first()
                    or (Directorate.objects.filter(code__iexact=code).first() if code else None)
                )
                if not code:
                    code = existing.code if existing else _generate_dir_code(name, existing_dir_codes)
                else:
                    existing_dir_codes.add(code.upper())

                if existing:
                    existing.name = name
                    existing.code = code
                    existing.email = email
                    existing.username_ref = username_ref
                    existing.sort_order = sort_order
                    existing.is_active = is_active
                    existing.full_clean()
                    existing.save()
                    updated["directorates"] += 1
                else:
                    obj = Directorate(
                        name=name,
                        code=code,
                        email=email,
                        username_ref=username_ref,
                        sort_order=sort_order,
                        is_active=is_active,
                    )
                    obj.full_clean()
                    obj.save()
                    created["directorates"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "directorates", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 2. Departments
        for item in data["departments"]:
            row = item.get("_row")
            name = _clean_str(item.get("name"))
            dir_ref = (
                item.get("directorate")
                or item.get("directorate_name")
                or item.get("directorate_code")
            )
            directorate = _resolve_directorate(dir_ref)
            if directorate is None:
                _add_error(
                    errors,
                    "departments",
                    row,
                    "directorate",
                    f"Directorate '{dir_ref}' not found.",
                )
                continue
            try:
                record_savepoint = transaction.savepoint()
                unit_type = _clean_str(item.get("unit_type")).upper() or _infer_unit_type(name)
                valid_types = {c[0] for c in Department.UNIT_TYPE_CHOICES}
                if unit_type not in valid_types:
                    raise ValueError(f"Invalid unit_type '{unit_type}'.")
                sort_order = _parse_int(item.get("sort_order"), default=0)
                is_active = _parse_bool(item.get("is_active"), default=True)
                existing = Department.objects.filter(
                    directorate=directorate, name__iexact=name
                ).first()
                _, was_created = Department.objects.update_or_create(
                    directorate=directorate,
                    name=existing.name if existing else name,
                    defaults={
                        "code": _clean_str(item.get("code")),
                        "unit_type": unit_type,
                        "email": _clean_str(item.get("email")),
                        "sort_order": sort_order,
                        "is_active": is_active,
                    },
                )
                if was_created:
                    created["departments"] += 1
                else:
                    updated["departments"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "departments", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 3. Branches
        for item in data["branches"]:
            row = item.get("_row")
            name = _clean_str(item.get("name"))
            dir_ref = (
                item.get("directorate")
                or item.get("directorate_name")
                or item.get("directorate_code")
            )
            dept_ref = (
                item.get("department")
                or item.get("department_name")
                or item.get("department_code")
            )
            directorate = _resolve_directorate(dir_ref) if _clean_str(dir_ref) else None
            department = _resolve_department(dept_ref, directorate=directorate)
            if department is None:
                _add_error(
                    errors,
                    "branches",
                    row,
                    "department",
                    f"Department '{dept_ref}' not found.",
                )
                continue
            try:
                record_savepoint = transaction.savepoint()
                sort_order = _parse_int(item.get("sort_order"), default=0)
                is_active = _parse_bool(item.get("is_active"), default=True)
                existing = Branch.objects.filter(
                    department=department, name__iexact=name
                ).first()
                _, was_created = Branch.objects.update_or_create(
                    department=department,
                    name=existing.name if existing else name,
                    defaults={
                        "code": _clean_str(item.get("code")),
                        "email": _clean_str(item.get("email")),
                        "sort_order": sort_order,
                        "is_active": is_active,
                    },
                )
                if was_created:
                    created["branches"] += 1
                else:
                    updated["branches"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "branches", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 4. Sub-Branches
        for item in data["sub_branches"]:
            row = item.get("_row")
            name = _clean_str(item.get("name"))
            dir_ref = (
                item.get("directorate")
                or item.get("directorate_name")
                or item.get("directorate_code")
            )
            dept_ref = (
                item.get("department")
                or item.get("department_name")
                or item.get("department_code")
            )
            br_ref = (
                item.get("branch")
                or item.get("branch_name")
                or item.get("branch_code")
            )
            directorate = _resolve_directorate(dir_ref) if _clean_str(dir_ref) else None
            department = _resolve_department(dept_ref, directorate=directorate) if _clean_str(dept_ref) else None
            branch = _resolve_branch(br_ref, department=department, directorate=directorate)
            if branch is None:
                _add_error(
                    errors,
                    "sub_branches",
                    row,
                    "branch",
                    f"Branch '{br_ref}' not found.",
                )
                continue
            try:
                record_savepoint = transaction.savepoint()
                sort_order = _parse_int(item.get("sort_order"), default=0)
                is_active = _parse_bool(item.get("is_active"), default=True)
                existing = SubBranch.objects.filter(
                    branch=branch, name__iexact=name
                ).first()
                _, was_created = SubBranch.objects.update_or_create(
                    branch=branch,
                    name=existing.name if existing else name,
                    defaults={
                        "code": _clean_str(item.get("code")),
                        "email": _clean_str(item.get("email")),
                        "sort_order": sort_order,
                        "is_active": is_active,
                    },
                )
                if was_created:
                    created["sub_branches"] += 1
                else:
                    updated["sub_branches"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "sub_branches", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 5. Employees
        for item in data["employees"]:
            row = item.get("_row")
            eid = _clean_str(item.get("employee_id") or item.get("eid")).upper()
            pan = _clean_str(item.get("pan_number") or item.get("pan"))

            dir_ref = item.get("directorate") or item.get("directorate_name") or item.get("directorate_code")
            dept_ref = item.get("assigned_department") or item.get("department")
            br_ref = item.get("assigned_branch") or item.get("branch")
            sb_ref = item.get("assigned_sub_branch") or item.get("sub_branch")

            directorate = _resolve_directorate(dir_ref) if _clean_str(dir_ref) else None
            department = _resolve_department(dept_ref, directorate=directorate) if _clean_str(dept_ref) else None
            branch = _resolve_branch(br_ref, department=department, directorate=directorate) if _clean_str(br_ref) else None
            sub_branch = _resolve_sub_branch(sb_ref, branch=branch, department=department, directorate=directorate) if _clean_str(sb_ref) else None

            if _clean_str(sb_ref) and sub_branch is None:
                _add_error(errors, "employees", row, "sub_branch", f"Sub-branch '{sb_ref}' not found.")
                continue
            if _clean_str(br_ref) and branch is None:
                _add_error(errors, "employees", row, "branch", f"Branch '{br_ref}' not found.")
                continue
            if _clean_str(dept_ref) and department is None:
                _add_error(errors, "employees", row, "department", f"Department '{dept_ref}' not found.")
                continue

            if sub_branch and not branch:
                branch = sub_branch.branch
            if branch and not department:
                department = branch.department
            if department and not directorate:
                directorate = department.directorate

            if directorate is None:
                _add_error(errors, "employees", row, "directorate", f"Directorate '{dir_ref}' not found.")
                continue

            try:
                record_savepoint = transaction.savepoint()
                is_active = _parse_bool(item.get("is_active"), default=True)
                identity = EmployeeIdentity.objects.filter(employee_id__iexact=eid).first()
                if identity and hasattr(identity, "employee"):
                    emp = identity.employee
                    emp.pan_number = pan
                    emp.directorate = directorate
                    emp.assigned_department = department
                    emp.assigned_branch = branch
                    emp.assigned_sub_branch = sub_branch
                    emp.full_name = _clean_str(item.get("full_name"))
                    emp.designation = _clean_str(item.get("designation"))
                    emp.department = department.name if department else _clean_str(item.get("department_label"))
                    emp.working_office = _clean_str(item.get("working_office"))
                    emp.email = _clean_str(item.get("email"))
                    emp.phone = _clean_str(item.get("phone"))
                    emp.is_active = is_active
                    emp.full_clean(exclude=["identity"])
                    emp.save()
                    updated["employees"] += 1
                else:
                    emp = Employee(
                        employee_id=eid,
                        pan_number=pan,
                        directorate=directorate,
                        assigned_department=department,
                        assigned_branch=branch,
                        assigned_sub_branch=sub_branch,
                        full_name=_clean_str(item.get("full_name")),
                        designation=_clean_str(item.get("designation")),
                        department=department.name if department else _clean_str(item.get("department_label")),
                        working_office=_clean_str(item.get("working_office")),
                        email=_clean_str(item.get("email")),
                        phone=_clean_str(item.get("phone")),
                        is_active=is_active,
                    )
                    emp.full_clean(exclude=["identity"])
                    emp.save()
                    created["employees"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "employees", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 6. Users
        for item in data["users"]:
            row = item.get("_row")
            username = _clean_str(item.get("username"))
            role = _clean_str(item.get("role")).upper()
            password = item.get("password") or ""
            password_hash = _clean_str(item.get("password_hash"))

            dir_ref = item.get("directorate") or item.get("directorate_name") or item.get("directorate_code")
            dept_ref = item.get("department")
            br_ref = item.get("branch")
            sb_ref = item.get("sub_branch")

            directorate = _resolve_directorate(dir_ref) if _clean_str(dir_ref) else None
            department = _resolve_department(dept_ref, directorate=directorate) if _clean_str(dept_ref) else None
            branch = _resolve_branch(br_ref, department=department, directorate=directorate) if _clean_str(br_ref) else None
            sub_branch = _resolve_sub_branch(sb_ref, branch=branch, department=department, directorate=directorate) if _clean_str(sb_ref) else None

            if _clean_str(sb_ref) and sub_branch is None:
                _add_error(errors, "users", row, "sub_branch", f"Sub-branch '{sb_ref}' not found.")
                continue
            if _clean_str(br_ref) and branch is None:
                _add_error(errors, "users", row, "branch", f"Branch '{br_ref}' not found.")
                continue
            if _clean_str(dept_ref) and department is None:
                _add_error(errors, "users", row, "department", f"Department '{dept_ref}' not found.")
                continue
            if _clean_str(dir_ref) and directorate is None:
                _add_error(errors, "users", row, "directorate", f"Directorate '{dir_ref}' not found.")
                continue

            if sub_branch and not branch:
                branch = sub_branch.branch
            if branch and not department:
                department = branch.department
            if department and not directorate:
                directorate = department.directorate

            emp = None
            emp_eid = _clean_str(item.get("employee_id") or item.get("eid")).upper()
            if emp_eid:
                emp_identity = EmployeeIdentity.objects.filter(employee_id__iexact=emp_eid).first()
                if not emp_identity or not hasattr(emp_identity, "employee"):
                    _add_error(errors, "users", row, "employee_id", f"Employee '{emp_eid}' not found.")
                    continue
                emp = emp_identity.employee

            try:
                record_savepoint = transaction.savepoint()
                is_active = _parse_bool(item.get("is_active"), default=True)
                can_emp = _parse_bool(item.get("can_manage_employees"), default=True)
                can_vis = _parse_bool(item.get("can_manage_visits"), default=True)
                can_exp = _parse_bool(item.get("can_export_reports"), default=True)
                can_org = _parse_bool(item.get("can_manage_org"), default=(role == "ADMIN"))

                if password_hash and not password_hash.startswith("!"):
                    try:
                        identify_hasher(password_hash)
                    except ValueError as exc:
                        raise ValueError("Invalid password_hash value.") from exc

                existing_user = User.objects.filter(username__iexact=username).first()
                if existing_user is None and not password and not password_hash:
                    transaction.savepoint_rollback(record_savepoint)
                    _add_error(errors, "users", row, "password", "Password is required when creating a new user.")
                    continue

                if existing_user is None:
                    if password_hash:
                        user = User(
                            username=username,
                            email=_clean_str(item.get("email")),
                            is_active=is_active,
                        )
                        user.password = password_hash
                        user.save()
                    else:
                        user = User.objects.create_user(
                            username=username,
                            password=str(password),
                            email=_clean_str(item.get("email")),
                            is_active=is_active,
                        )
                    was_created = True
                else:
                    user = existing_user
                    if password:
                        user.set_password(str(password))
                    elif password_hash:
                        user.password = password_hash
                    if _clean_str(item.get("email")):
                        user.email = _clean_str(item.get("email"))
                    user.is_active = is_active
                    user.save()
                    was_created = False

                UserProfile.objects.update_or_create(
                    user=user,
                    defaults={
                        "role": role,
                        "directorate": None if role == "ADMIN" else directorate,
                        "department": None if role == "ADMIN" else department,
                        "branch": None if role == "ADMIN" else branch,
                        "sub_branch": None if role == "ADMIN" else sub_branch,
                        "full_name": _clean_str(item.get("full_name")),
                        "designation": _clean_str(item.get("designation")),
                        "email": _clean_str(item.get("email")),
                        "phone": _clean_str(item.get("phone")),
                        "employee": emp,
                        "can_manage_employees": can_emp,
                        "can_manage_visits": can_vis,
                        "can_export_reports": can_exp,
                        "can_manage_org": can_org,
                    },
                )
                if was_created:
                    created["users"] += 1
                else:
                    updated["users"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "users", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        # 7. Foreign Visits
        for item in data["foreign_visits"]:
            row = item.get("_row")
            eid = _clean_str(item.get("employee_id") or item.get("eid")).upper()
            emp_identity = EmployeeIdentity.objects.filter(employee_id__iexact=eid).first()
            if not emp_identity or not hasattr(emp_identity, "employee"):
                _add_error(errors, "foreign_visits", row, "employee_id", f"Employee '{eid}' not found.")
                continue
            employee = emp_identity.employee

            try:
                record_savepoint = transaction.savepoint()
                country = canonicalize_country(_clean_str(item.get("country")))
                visit_from = _parse_date(item.get("visit_from") or item.get("approved_departure_date"), required=True)
                visit_to = _parse_date(item.get("visit_to") or item.get("approved_arrival_date"), required=True)
                actual_dep = _parse_date(item.get("actual_departure_date"), required=False)
                actual_arr = _parse_date(item.get("actual_arrival_date"), required=False)
                duration_days = _parse_int(item.get("duration_days"), default=None)
                per_day = _parse_decimal(item.get("per_day_allowance"), default=None)

                ta_provider = _clean_str(item.get("ta_provider")).upper()
                da_provider = _clean_str(item.get("da_provider")).upper()
                if ta_provider or da_provider:
                    ta_provided = ta_provider == ForeignVisit.Provider.NEA
                    da_provided = da_provider == ForeignVisit.Provider.NEA
                else:
                    ta_provided = _parse_bool(item.get("ta_provided"), default=False)
                    da_provided = _parse_bool(item.get("da_provided"), default=False)

                s_dir = _resolve_directorate(item.get("sending_directorate")) if _clean_str(item.get("sending_directorate")) else None
                s_dept = _resolve_department(item.get("sending_department"), directorate=s_dir) if _clean_str(item.get("sending_department")) else None
                s_br = _resolve_branch(item.get("sending_branch"), department=s_dept, directorate=s_dir) if _clean_str(item.get("sending_branch")) else None
                s_sb = _resolve_sub_branch(item.get("sending_sub_branch"), branch=s_br, department=s_dept, directorate=s_dir) if _clean_str(item.get("sending_sub_branch")) else None

                purpose = _clean_str(item.get("purpose"))
                remarks = _clean_str(item.get("remarks")) or purpose or "Imported via bulk import"
                arrangement = normalize_sending_arrangement(item.get("sending_arrangement"))

                defaults = {
                    "directorate": employee.directorate,
                    "assigned_department": employee.assigned_department,
                    "assigned_branch": employee.assigned_branch,
                    "assigned_sub_branch": employee.assigned_sub_branch,
                    "sending_directorate": s_dir,
                    "sending_department": s_dept,
                    "sending_branch": s_br,
                    "sending_sub_branch": s_sb,
                    "sending_office": _clean_str(item.get("sending_office")) or employee.directorate.name,
                    "working_office_snapshot": _clean_str(item.get("working_office_snapshot")) or employee.working_office or employee.get_assigned_office_label(),
                    "sending_arrangement": arrangement,
                    "sponsor_agency_name": _clean_str(item.get("sponsor_agency_name")),
                    "sending_office_or_agency": _clean_str(item.get("sending_office_or_agency")),
                    "visit_category": _clean_str(item.get("visit_category")),
                    "policy_reference": _clean_str(item.get("policy_reference")),
                    "approving_authority": _clean_str(item.get("approving_authority")),
                    "approval_reference": _clean_str(item.get("approval_reference")),
                    "purpose": purpose,
                    "fiscal_year": _clean_str(item.get("fiscal_year")),
                    "actual_departure_date": actual_dep,
                    "actual_arrival_date": actual_arr,
                    "duration_days": duration_days,
                    "ta_provider": ta_provider,
                    "da_provider": da_provider,
                    "ta_provided": ta_provided,
                    "da_provided": da_provided,
                    "dp_rate": _clean_str(item.get("dp_rate")),
                    "per_day_allowance": per_day,
                    "allowance_currency": _clean_str(item.get("allowance_currency")).upper() or ForeignVisit.AllowanceCurrency.USD,
                    "remarks": remarks,
                }

                existing_visit = ForeignVisit.objects.filter(
                    employee=employee,
                    country__iexact=country,
                    visit_from=visit_from,
                    visit_to=visit_to,
                ).first()

                if existing_visit:
                    for field, value in defaults.items():
                        setattr(existing_visit, field, value)
                    existing_visit.save()
                    updated["foreign_visits"] += 1
                else:
                    ForeignVisit.objects.create(
                        employee=employee,
                        country=country,
                        visit_from=visit_from,
                        visit_to=visit_to,
                        **defaults,
                    )
                    created["foreign_visits"] += 1
            except (ValidationError, IntegrityError, ValueError) as exc:
                transaction.savepoint_rollback(record_savepoint)
                _add_error(errors, "foreign_visits", row, "record", _format_validation_error(exc))
            else:
                transaction.savepoint_commit(record_savepoint)

        if errors or dry_run:
            transaction.savepoint_rollback(sid)

    return {
        "dry_run": bool(dry_run),
        "created": created if not errors else {s: 0 for s in SECTIONS},
        "updated": updated if not errors else {s: 0 for s in SECTIONS},
        "errors": errors,
    }
