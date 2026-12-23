import csv
import mimetypes
from datetime import date
from html import escape as html_escape
from io import BytesIO, StringIO
from pathlib import PurePosixPath

from django.db.models import Q
from django.http import FileResponse, HttpResponse
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.dashboard.utils import log_activity
from apps.employees.permissions import IsAdminOrDirectorate, get_user_profile

from .models import ForeignVisit
from .nepali_date import (
    ad_to_bs_str,
    get_fiscal_year_bounds,
    normalize_fiscal_year,
)
from .serializers import ForeignVisitSerializer
from .utils import (
    SENDING_ARRANGEMENT_CHOICES,
    TA_DA_CATEGORY_LABELS,
    VISIT_TYPE_BY_CATEGORY,
    VISIT_TYPE_LABELS,
    VISIT_TYPE_TA_DA_PAIRS,
    build_duration_lt_q,
    build_duration_threshold_q,
    build_ta_da_category_q,
    canonicalize_country,
    derive_fiscal_year,
    get_country_options,
    get_duration_thresholds,
    get_policy_db_values,
    get_policy_options,
    get_sponsor_agency_options,
    normalize_visit_category_filter,
    paginate_queryset,
    resolve_sponsor_agency_name,
)

ALLOWED_ORDERINGS = {
    "visit_from": "visit_from",
    "-visit_from": "-visit_from",
    "visit_to": "visit_to",
    "-visit_to": "-visit_to",
    "duration_days": "duration_days",
    "-duration_days": "-duration_days",
    "duration": "duration_days",
    "-duration": "-duration_days",
    "country": "country",
    "-country": "-country",
    "fiscal_year": "fiscal_year",
    "-fiscal_year": "-fiscal_year",
    "sending_office": "sending_office",
    "-sending_office": "-sending_office",
    "directorate": "directorate__name",
    "-directorate": "-directorate__name",
    "working_office": "working_office_snapshot",
    "-working_office": "-working_office_snapshot",
    "working_office_snapshot": "working_office_snapshot",
    "-working_office_snapshot": "-working_office_snapshot",
    "employee": "employee__full_name",
    "-employee": "-employee__full_name",
    "employee_name": "employee__full_name",
    "-employee_name": "-employee__full_name",
    "employee_id": "employee__identity__employee_id",
    "-employee_id": "-employee__identity__employee_id",
    "employee_eid": "employee__identity__employee_id",
    "-employee_eid": "-employee__identity__employee_id",
    "agency": "sponsor_agency_name",
    "-agency": "-sponsor_agency_name",
    "purpose": "purpose",
    "-purpose": "-purpose",
    "remarks": "remarks",
    "-remarks": "-remarks",
    "ta_provider": "ta_provider",
    "-ta_provider": "-ta_provider",
    "da_provider": "da_provider",
    "-da_provider": "-da_provider",
    "ta_da_category": "ta_provider",
    "-ta_da_category": "-ta_provider",
    "visit_type": "ta_provider",
    "-visit_type": "-ta_provider",
    "sending_arrangement": "sending_arrangement",
    "-sending_arrangement": "-sending_arrangement",
    "sending_office_or_agency": "sending_office_or_agency",
    "-sending_office_or_agency": "-sending_office_or_agency",
    "sending_agency": "sending_office_or_agency",
    "-sending_agency": "-sending_office_or_agency",
    "visit_category": "visit_category",
    "-visit_category": "-visit_category",
    "policy_reference": "policy_reference",
    "-policy_reference": "-policy_reference",
    "approving_authority": "approving_authority",
    "-approving_authority": "-approving_authority",
    "approval_reference": "approval_reference",
    "-approval_reference": "-approval_reference",
    "status": "visit_from",
    "-status": "-visit_from",
    "id": "id",
    "-id": "-id",
}


def get_foreign_visit_queryset(user):
    profile = get_user_profile(user)
    base = ForeignVisit.objects.select_related(
        "employee",
        "employee__identity",
        "employee__directorate",
        "directorate",
    )

    # Superusers and Admins can access all foreign visits.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return base

    # Directorate users can access visits belonging to their directorate.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        return base.filter(
            directorate_id=profile.directorate_id,
            employee__directorate_id=profile.directorate_id,
        )

    return ForeignVisit.objects.none()


def apply_foreign_visit_filters(qs, params):
    """Apply server-side filtering parameters to a ForeignVisit queryset."""
    search = (params.get("search") or params.get("q") or "").strip()
    if search:
        qs = qs.filter(
            Q(employee__identity__employee_id__icontains=search)
            | Q(employee__full_name__icontains=search)
            | Q(employee__identity__pan_number__icontains=search)
            | Q(employee__designation__icontains=search)
            | Q(employee__working_office__icontains=search)
            | Q(working_office_snapshot__icontains=search)
            | Q(sending_office__icontains=search)
            | Q(directorate__name__icontains=search)
            | Q(country__icontains=search)
            | Q(sponsor_agency_name__icontains=search)
            | Q(purpose__icontains=search)
            | Q(remarks__icontains=search)
            | Q(fiscal_year__icontains=search)
            | Q(sending_arrangement__icontains=search)
            | Q(sending_office_or_agency__icontains=search)
            | Q(visit_category__icontains=search)
            | Q(policy_reference__icontains=search)
            | Q(approving_authority__icontains=search)
            | Q(approval_reference__icontains=search)
        )

    employee_pk = (params.get("employee") or "").strip()
    if employee_pk.isdigit():
        qs = qs.filter(employee_id=int(employee_pk))

    employee_id = (params.get("employee_id") or "").strip()
    if employee_id:
        qs = qs.filter(employee__identity__employee_id__icontains=employee_id)

    employee_name = (params.get("employee_name") or "").strip()
    if employee_name:
        qs = qs.filter(employee__full_name__icontains=employee_name)

    agency = (params.get("agency") or "").strip()
    if agency and agency.upper() != "ALL":
        if agency.lower() == "none":
            qs = qs.filter(sponsor_agency_name="").filter(
                ~Q(sending_arrangement="ANOTHER_AGENCY")
                | Q(sending_office_or_agency="")
            )
        else:
            qs = qs.filter(
                Q(sponsor_agency_name__icontains=agency)
                | Q(
                    sending_arrangement="ANOTHER_AGENCY",
                    sending_office_or_agency__icontains=agency,
                )
            )

    agency_name = (params.get("agency_name") or "").strip()
    if agency_name:
        qs = qs.filter(
            Q(sponsor_agency_name__icontains=agency_name)
            | Q(
                sending_arrangement="ANOTHER_AGENCY",
                sending_office_or_agency__icontains=agency_name,
            )
        )

    working_office = (params.get("working_office") or "").strip()
    if working_office and working_office.upper() != "ALL":
        qs = qs.filter(
            Q(working_office_snapshot__icontains=working_office)
            | (
                Q(working_office_snapshot="")
                & Q(employee__working_office__icontains=working_office)
            )
        )

    sending_office = (params.get("sending_office") or "").strip()
    if sending_office and sending_office.upper() != "ALL":
        qs = qs.filter(sending_office__icontains=sending_office)

    directorate = (params.get("directorate") or "").strip()
    if directorate and directorate.upper() != "ALL" and directorate.isdigit():
        qs = qs.filter(directorate_id=int(directorate))

    country = (params.get("country") or "").strip()
    if country and country.upper() != "ALL":
        qs = qs.filter(country__icontains=canonicalize_country(country))

    country_exact = (params.get("country_exact") or "").strip()
    if country_exact and country_exact.upper() != "ALL":
        qs = qs.filter(country__iexact=canonicalize_country(country_exact))

    country_group = (params.get("country_group") or "").strip().lower()
    if country_group == "india":
        qs = qs.filter(country__iexact="India")
    elif country_group in ("other", "other_countries", "non_india"):
        qs = qs.exclude(country__iexact="India")

    fiscal_year = (params.get("fiscal_year") or "").strip()
    if fiscal_year and fiscal_year.upper() != "ALL":
        try:
            fiscal_year = normalize_fiscal_year(fiscal_year)
        except ValueError:
            pass
        qs = qs.filter(fiscal_year=fiscal_year)

    ta_provider = (params.get("ta_provider") or "").strip().upper()
    if ta_provider and ta_provider != "ALL":
        qs = qs.filter(ta_provider=ta_provider)

    da_provider = (params.get("da_provider") or "").strip().upper()
    if da_provider and da_provider != "ALL":
        qs = qs.filter(da_provider=da_provider)

    ta_da_category = (params.get("ta_da_category") or "").strip().upper()
    if ta_da_category and ta_da_category != "ALL":
        cat_q = build_ta_da_category_q(ta_da_category)
        if cat_q is not None:
            qs = qs.filter(cat_q)
        elif ta_da_category == "BOTH":
            qs = qs.filter(ta_provided=True, da_provided=True)
        elif ta_da_category == "TA_YES":
            qs = qs.filter(ta_provided=True)
        elif ta_da_category == "DA_YES":
            qs = qs.filter(da_provided=True)
        elif ta_da_category == "NONE":
            qs = qs.filter(ta_provided=False, da_provided=False)

    visit_type = (params.get("visit_type") or "").strip().upper()
    if visit_type and visit_type != "ALL":
        type_category = normalize_visit_category_filter(visit_type)
        type_q = build_ta_da_category_q(type_category)
        if type_q is not None:
            qs = qs.filter(type_q)

    category_alias = (params.get("category") or "").strip()
    if category_alias and category_alias.upper() != "ALL":
        normalized_category = normalize_visit_category_filter(category_alias)
        if normalized_category in (
            "CAT_1",
            "CAT_2",
            "CAT_3",
            "CAT_4",
            "CAT_5",
            "CAT_6",
            "UNCLASSIFIED",
        ):
            cat_q = build_ta_da_category_q(normalized_category)
            if cat_q is not None:
                qs = qs.filter(cat_q)
        else:
            qs = qs.filter(visit_category__icontains=category_alias)

    sending_arrangement = (params.get("sending_arrangement") or "").strip().upper()
    if sending_arrangement and sending_arrangement != "ALL":
        if sending_arrangement in (
            "UNSPECIFIED",
            "LEGACY",
            "NONE",
            "NOT_RECORDED",
            "NOT RECORDED",
        ):
            qs = qs.filter(sending_arrangement="")
        else:
            qs = qs.filter(sending_arrangement=sending_arrangement)

    sending_office_or_agency = (
        params.get("sending_office_or_agency")
        or params.get("sending_agency")
        or ""
    ).strip()
    if sending_office_or_agency and sending_office_or_agency.upper() != "ALL":
        qs = qs.filter(sending_office_or_agency__icontains=sending_office_or_agency)

    visit_category = (params.get("visit_category") or "").strip()
    if visit_category and visit_category.upper() != "ALL":
        qs = qs.filter(visit_category__icontains=visit_category)

    policy_reference = (
        params.get("policy_reference") or params.get("policy") or ""
    ).strip()
    if policy_reference and policy_reference.upper() != "ALL":
        qs = qs.filter(policy_reference__icontains=policy_reference)

    approving_authority = (params.get("approving_authority") or "").strip()
    if approving_authority and approving_authority.upper() != "ALL":
        qs = qs.filter(approving_authority__icontains=approving_authority)

    approval_reference = (params.get("approval_reference") or "").strip()
    if approval_reference and approval_reference.upper() != "ALL":
        qs = qs.filter(approval_reference__icontains=approval_reference)

    duration_threshold = (params.get("duration_threshold") or "").strip().upper()
    if duration_threshold and duration_threshold != "ALL":
        threshold_q = build_duration_threshold_q(duration_threshold)
        if threshold_q is not None:
            qs = qs.filter(threshold_q)

    for key in ("lt_days", "duration_lt"):
        raw_lt = (params.get(key) or "").strip()
        if raw_lt:
            lt_q = build_duration_lt_q(raw_lt)
            if lt_q is not None:
                qs = qs.filter(lt_q)

    min_duration = (params.get("min_duration") or "").strip()
    try:
        min_duration_value = int(min_duration)
    except (TypeError, ValueError):
        min_duration_value = None
    if min_duration_value is not None and min_duration_value >= 0:
        qs = qs.filter(duration_days__gte=min_duration_value)

    max_duration = (params.get("max_duration") or "").strip()
    try:
        max_duration_value = int(max_duration)
    except (TypeError, ValueError):
        max_duration_value = None
    if max_duration_value is not None and max_duration_value >= 0:
        qs = qs.filter(duration_days__lte=max_duration_value)

    status = (params.get("status") or "").strip()
    if status and status.upper() != "ALL":
        today = timezone.localdate()
        status_lower = status.lower()
        if status_lower == "upcoming":
            qs = qs.filter(visit_from__gt=today)
        elif status_lower == "completed":
            qs = qs.filter(visit_to__lt=today)
        elif status_lower == "ongoing":
            qs = qs.filter(visit_from__lte=today, visit_to__gte=today)

    date_from = (params.get("date_from") or params.get("from_date") or "").strip()
    if date_from:
        try:
            parsed_from = date.fromisoformat(date_from)
            qs = qs.filter(visit_from__gte=parsed_from)
        except ValueError:
            pass

    date_to = (params.get("date_to") or params.get("to_date") or "").strip()
    if date_to:
        try:
            parsed_to = date.fromisoformat(date_to)
            qs = qs.filter(visit_to__lte=parsed_to)
        except ValueError:
            pass

    ordering = (
        params.get("ordering")
        or params.get("sort")
        or ""
    ).strip()
    order_field = ALLOWED_ORDERINGS.get(ordering)
    if order_field:
        qs = qs.order_by(order_field, "-id")
    else:
        qs = qs.order_by("-visit_from", "-id")

    return qs


class ForeignVisitListAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    # GET: Retrieve authorized foreign visits with server-side filtering & opt-in pagination.
    def get(self, request):
        visits = apply_foreign_visit_filters(
            get_foreign_visit_queryset(request.user),
            request.query_params,
        )

        items, envelope = paginate_queryset(request, visits)
        serializer = ForeignVisitSerializer(items, many=True)

        if envelope is not None:
            envelope["results"] = serializer.data
            return Response(envelope)

        response = Response(serializer.data)
        response["X-Total-Count"] = str(visits.count())
        return response

    # POST: Create a foreign visit.
    def post(self, request):
        profile = get_user_profile(request.user)

        data = request.data.copy()

        if not request.user.is_superuser:
            if profile and profile.role == "DIRECTORATE":
                if not profile.directorate.is_active:
                    return Response(
                        {"error": "Directorate is inactive"},
                        status=403,
                    )

                data["directorate"] = profile.directorate_id
                data["sending_office"] = profile.directorate.name

            elif not (
                profile
                and profile.role == "ADMIN"
                and profile.directorate_id is None
            ):
                return Response(
                    {"error": "Invalid user profile"},
                    status=403,
                )

        serializer = ForeignVisitSerializer(data=data)

        if serializer.is_valid():
            visit = serializer.save()

            log_activity(
                user=request.user,
                action="CREATE_VISIT",
                model_name="ForeignVisit",
                object_id=visit.id,
                description=f"Created foreign visit {visit.id}",
            )

            return Response(serializer.data, status=201)

        return Response(serializer.errors, status=400)


class ForeignVisitDetailAPIView(APIView):
    permission_classes = [IsAdminOrDirectorate]

    # GET: Retrieve one authorized foreign visit.
    def get(self, request, pk):
        visit = (
            get_foreign_visit_queryset(request.user)
            .filter(pk=pk)
            .first()
        )

        if visit is None:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        serializer = ForeignVisitSerializer(visit)

        return Response(serializer.data)

    # PUT: Replace an existing foreign visit.
    def put(self, request, pk):
        visit = (
            get_foreign_visit_queryset(request.user)
            .filter(pk=pk)
            .first()
        )

        if visit is None:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        data = request.data.copy()
        profile = get_user_profile(request.user)

        if not request.user.is_superuser:
            if profile and profile.role == "DIRECTORATE":
                data["directorate"] = profile.directorate_id
                data["sending_office"] = profile.directorate.name

        serializer = ForeignVisitSerializer(visit, data=data)

        if serializer.is_valid():
            visit = serializer.save()

            log_activity(
                user=request.user,
                action="UPDATE_VISIT",
                model_name="ForeignVisit",
                object_id=visit.id,
                description=f"Updated foreign visit {visit.id}",
            )

            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    # PATCH: Partially update an existing foreign visit.
    def patch(self, request, pk):
        visit = (
            get_foreign_visit_queryset(request.user)
            .filter(pk=pk)
            .first()
        )

        if visit is None:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        data = request.data.copy()
        profile = get_user_profile(request.user)

        if not request.user.is_superuser:
            if profile and profile.role == "DIRECTORATE":
                data["directorate"] = profile.directorate_id
                data["sending_office"] = profile.directorate.name

        serializer = ForeignVisitSerializer(
            visit,
            data=data,
            partial=True,
        )

        if serializer.is_valid():
            visit = serializer.save()

            log_activity(
                user=request.user,
                action="UPDATE_VISIT",
                model_name="ForeignVisit",
                object_id=visit.id,
                description=f"Updated foreign visit {visit.id}",
            )

            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    # DELETE: Delete an authorized foreign visit.
    def delete(self, request, pk):
        visit = (
            get_foreign_visit_queryset(request.user)
            .filter(pk=pk)
            .first()
        )

        if visit is None:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        visit_id = visit.id

        visit.delete()

        log_activity(
            user=request.user,
            action="DELETE_VISIT",
            model_name="ForeignVisit",
            object_id=visit_id,
            description=f"Deleted foreign visit {visit_id}",
        )

        return Response(status=204)


class ForeignVisitDocumentAPIView(APIView):
    """Serve an uploaded letter from disk, falling back to the DB copy."""

    permission_classes = [IsAdminOrDirectorate]
    DOCUMENT_FIELDS = {
        "nomination_letter": "nomination_letter",
        "departure_approval_letter": "departure_approval_letter",
    }

    def get(self, request, pk, document):
        field_name = self.DOCUMENT_FIELDS.get(document)
        if field_name is None:
            return Response({"error": "Document not found"}, status=404)

        visit = (
            get_foreign_visit_queryset(request.user)
            .filter(pk=pk)
            .first()
        )
        if visit is None:
            return Response({"error": "Foreign visit not found"}, status=404)

        field_file = getattr(visit, field_name)
        filename = ""
        if field_file and getattr(field_file, "name", ""):
            filename = PurePosixPath(field_file.name).name

        # Prefer the on-disk copy, then fall back to the database copy.
        if field_file and getattr(field_file, "name", ""):
            try:
                if field_file.storage.exists(field_file.name):
                    stored = field_file.storage.open(field_file.name, "rb")
                    content_type = (
                        mimetypes.guess_type(filename)[0]
                        or "application/octet-stream"
                    )
                    return FileResponse(
                        stored,
                        content_type=content_type,
                        filename=filename,
                        as_attachment=False,
                    )
            except OSError:
                pass

        data = getattr(visit, f"{field_name}_data", None)
        if data:
            content = bytes(data)
            if not filename:
                filename = f"{field_name}.bin"
            content_type = (
                mimetypes.guess_type(filename)[0]
                or "application/octet-stream"
            )
            return FileResponse(
                BytesIO(content),
                content_type=content_type,
                filename=filename,
                as_attachment=False,
            )

        return Response({"error": "Document not found"}, status=404)


class ForeignVisitOptionsAPIView(APIView):
    """Return configured dropdown options driven by backend settings and DB."""

    permission_classes = [IsAdminOrDirectorate]

    def get(self, request):
        visits = get_foreign_visit_queryset(request.user)
        options_visits = visits.order_by()
        raw_countries = [
            c
            for c in options_visits.values_list("country", flat=True).distinct()
            if c
        ]
        visited_countries = sorted(
            {canonicalize_country(c) for c in raw_countries if c}
        )
        sending_office_or_agency_options = sorted(
            {
                value
                for value in options_visits.values_list(
                    "sending_office_or_agency", flat=True
                ).distinct()
                if value
            }
        )
        policy_options = get_policy_options(
            get_policy_db_values(options_visits)
        )
        sponsor_agency_names = get_sponsor_agency_options(options_visits)
        return Response(
            {
                "duration_thresholds": get_duration_thresholds(),
                "ta_da_categories": [
                    {
                        "key": "CAT_1",
                        "label": TA_DA_CATEGORY_LABELS["CAT_1"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_1"],
                        "ta_provider": "NEA",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_2",
                        "label": TA_DA_CATEGORY_LABELS["CAT_2"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_2"],
                        "ta_provider": "OTHER_AGENCY",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_3",
                        "label": TA_DA_CATEGORY_LABELS["CAT_3"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_3"],
                        "ta_provider": "OTHER_AGENCY",
                        "da_provider": "OTHER_AGENCY",
                    },
                    {
                        "key": "CAT_4",
                        "label": TA_DA_CATEGORY_LABELS["CAT_4"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_4"],
                        "ta_provider": "NONE",
                        "da_provider": "NEA",
                    },
                    {
                        "key": "CAT_5",
                        "label": TA_DA_CATEGORY_LABELS["CAT_5"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_5"],
                        "ta_provider": "NEA",
                        "da_provider": "NONE",
                    },
                    {
                        "key": "CAT_6",
                        "label": TA_DA_CATEGORY_LABELS["CAT_6"],
                        "visit_type": VISIT_TYPE_BY_CATEGORY["CAT_6"],
                        "ta_provider": "NONE",
                        "da_provider": "NONE",
                    },
                ],
                "visit_types": [
                    {
                        "key": visit_type_key,
                        "value": visit_type_key,
                        "category": category_key,
                        "label": VISIT_TYPE_LABELS[visit_type_key],
                        "ta_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key][
                            "ta_provider"
                        ],
                        "da_provider": VISIT_TYPE_TA_DA_PAIRS[visit_type_key][
                            "da_provider"
                        ],
                    }
                    for category_key, visit_type_key in VISIT_TYPE_BY_CATEGORY.items()
                    if visit_type_key != "UNCLASSIFIED"
                ],
                "sending_arrangements": [
                    {"key": value, "value": value, "label": label}
                    for value, label in SENDING_ARRANGEMENT_CHOICES
                ],
                "sending_office_or_agency": sending_office_or_agency_options,
                "sending_office_or_agency_options": sending_office_or_agency_options,
                "policy_options": policy_options,
                "visit_categories": policy_options["visit_categories"],
                "policy_references": policy_options["policy_references"],
                "approving_authorities": policy_options["approving_authorities"],
                "approval_references": policy_options["approval_references"],
                "country_primary_options": [
                    {"value": "India", "label": "India"},
                    {"value": "OTHER", "label": "Other Countries"},
                ],
                "countries": get_country_options(
                    options_visits.values_list("country", flat=True).distinct()
                ),
                "visited_countries": visited_countries,
                "sponsor_agency_names": sponsor_agency_names,
                "today_ad": timezone.localdate().isoformat(),
                "today_bs": ad_to_bs_str(timezone.localdate()),
                "current_fiscal_year": derive_fiscal_year(timezone.localdate()),
                "current_fiscal_year_info": get_fiscal_year_bounds(
                    derive_fiscal_year(timezone.localdate())
                ),
                "providers": [
                    {"value": "NEA", "label": "NEA"},
                    {"value": "OTHER_AGENCY", "label": "Agency"},
                    {"value": "NONE", "label": "None (Self-sponsored)"},
                ],
                "fiscal_years": sorted(
                    {
                        fy
                        for fy in options_visits.values_list(
                            "fiscal_year", flat=True
                        ).distinct()
                        if fy
                    },
                    reverse=True,
                ),
                "sending_offices": sorted(
                    {
                        o
                        for o in options_visits.values_list(
                            "sending_office", flat=True
                        ).distinct()
                        if o
                    }
                ),
                "working_offices": sorted(
                    {
                        o
                        for o in options_visits.values_list(
                            "working_office_snapshot", flat=True
                        ).distinct()
                        if o
                    }
                ),
            }
        )


EXPORT_COLUMNS = [
    "Employee ID (EID)",
    "PAN Number",
    "Employee Name",
    "Designation",
    "Directorate",
    "Working Office",
    "Sending Office (Directorate)",
    "Sending Arrangement",
    "Sending Office",
    "Agency",
    "Destination Country",
    "Fiscal Year",
    "Purpose",
    "Remarks",
    "Approved Departure Date",
    "Approved Arrival Date",
    "Actual Departure Date",
    "Actual Arrival Date",
    "Duration (Days)",
    "TA Provider",
    "DA Provider",
    "TA/DA Category",
    "Visit Type",
    "Visit Category",
    "Policy / Regulation Reference",
    "Approving Authority",
    "Approval Reference / Document Number",
    "Status",
]


def _export_rows(visits):
    rows = []
    for visit in visits:
        rows.append(
            [
                visit.employee.employee_id,
                visit.employee.pan_number,
                visit.employee.full_name,
                visit.employee.designation,
                visit.directorate.name,
                visit.working_office_snapshot or visit.employee.working_office,
                visit.sending_office,
                visit.sending_arrangement_label,
                visit.sending_office_or_agency,
                resolve_sponsor_agency_name(
                    visit.sponsor_agency_name,
                    visit.sending_arrangement,
                    visit.sending_office_or_agency,
                ),
                visit.country,
                visit.fiscal_year,
                visit.purpose,
                visit.remarks,
                visit.visit_from.isoformat() if visit.visit_from else "",
                visit.visit_to.isoformat() if visit.visit_to else "",
                (
                    visit.actual_departure_date.isoformat()
                    if visit.actual_departure_date
                    else ""
                ),
                (
                    visit.actual_arrival_date.isoformat()
                    if visit.actual_arrival_date
                    else ""
                ),
                "" if visit.duration_days is None else visit.duration_days,
                visit.ta_provider,
                visit.da_provider,
                visit.ta_da_category_label,
                visit.visit_type_label,
                visit.visit_category,
                visit.policy_reference,
                visit.approving_authority,
                visit.approval_reference,
                visit.status,
            ]
        )
    return rows


class ForeignVisitExportAPIView(APIView):
    """Export filtered foreign visit records as CSV or Excel-compatible HTML."""

    permission_classes = [IsAdminOrDirectorate]

    def perform_content_negotiation(self, request, force=False):
        # ``?format=csv|xls`` is an export parameter, not a DRF renderer
        # override. Force default negotiation so DRF does not reject it as an
        # unknown renderer before this view runs.
        return super().perform_content_negotiation(request, force=True)

    def get(self, request):
        visits = apply_foreign_visit_filters(
            get_foreign_visit_queryset(request.user),
            request.query_params,
        )
        export_format = (request.query_params.get("format") or "csv").strip().lower()
        if export_format not in ("csv", "xls"):
            return Response(
                {"error": "Unsupported export format. Use 'csv' or 'xls'."},
                status=400,
            )

        rows = _export_rows(visits)
        if export_format == "xls":
            head = "".join(f"<th>{html_escape(col)}</th>" for col in EXPORT_COLUMNS)
            body = "".join(
                "<tr>"
                + "".join(f"<td>{html_escape(str(value))}</td>" for value in row)
                + "</tr>"
                for row in rows
            )
            content = (
                '<html><head><meta charset="utf-8"></head><body>'
                "<h2>NEA Foreign Visit Report</h2>"
                f"<table border=\"1\"><thead><tr>{head}</tr></thead>"
                f"<tbody>{body}</tbody></table></body></html>"
            )
            response = HttpResponse(
                content,
                content_type="application/vnd.ms-excel; charset=utf-8",
            )
            response["Content-Disposition"] = (
                'attachment; filename="nea-foreign-visits.xls"'
            )
        else:
            buffer = StringIO()
            writer = csv.writer(buffer)
            writer.writerow(EXPORT_COLUMNS)
            writer.writerows(rows)
            response = HttpResponse(
                buffer.getvalue(),
                content_type="text/csv; charset=utf-8",
            )
            response["Content-Disposition"] = (
                'attachment; filename="nea-foreign-visits.csv"'
            )

        response["X-Total-Count"] = str(len(rows))
        return response
