from pathlib import PurePosixPath

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import ForeignVisit
from .nepali_date import ad_to_bs_str, normalize_fiscal_year
from .utils import (
    ALLOWED_TA_DA_PAIRS,
    SENDING_ARRANGEMENT_LABELS,
    TA_DA_CATEGORY_LABELS,
    TA_DA_PROVIDER_LABELS,
    VISIT_TYPE_LABELS,
    canonicalize_country,
    is_placeholder_country,
    normalize_sending_arrangement,
    normalize_ta_da_provider,
    normalize_whitespace,
    resolve_sponsor_agency_name,
)


class ForeignVisitSerializer(serializers.ModelSerializer):
    ALLOWED_DOCUMENT_EXTENSIONS = {
        ".pdf",
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".doc",
        ".docx",
    }
    DURATION_DATE_FIELDS = (
        "visit_from",
        "visit_to",
        "actual_departure_date",
        "actual_arrival_date",
    )

    # Read-only enriched fields for efficient UI rendering and BI tables.
    employee_eid = serializers.CharField(
        source="employee.employee_id",
        read_only=True,
    )
    employee_name = serializers.CharField(
        source="employee.full_name",
        read_only=True,
    )
    employee_designation = serializers.CharField(
        source="employee.designation",
        read_only=True,
    )
    employee_department = serializers.CharField(
        source="employee.department",
        read_only=True,
    )
    employee_phone = serializers.CharField(
        source="employee.phone",
        read_only=True,
        default="",
    )
    employee_pan = serializers.CharField(
        source="employee.pan_number",
        read_only=True,
    )
    working_office = serializers.SerializerMethodField()
    assigned_department_name = serializers.CharField(
        source="assigned_department.name", read_only=True, default=""
    )
    assigned_branch_name = serializers.CharField(
        source="assigned_branch.name", read_only=True, default=""
    )
    assigned_sub_branch_name = serializers.CharField(
        source="assigned_sub_branch.name", read_only=True, default=""
    )
    sending_directorate_name = serializers.CharField(
        source="sending_directorate.name", read_only=True, default=""
    )
    sending_department_name = serializers.CharField(
        source="sending_department.name", read_only=True, default=""
    )
    sending_branch_name = serializers.CharField(
        source="sending_branch.name", read_only=True, default=""
    )
    sending_sub_branch_name = serializers.CharField(
        source="sending_sub_branch.name", read_only=True, default=""
    )
    sending_unit_path = serializers.SerializerMethodField()
    agency_name = serializers.SerializerMethodField()
    ta_provider_label = serializers.SerializerMethodField()
    da_provider_label = serializers.SerializerMethodField()
    ta_da_category = serializers.SerializerMethodField()
    ta_da_category_label = serializers.SerializerMethodField()
    visit_type = serializers.SerializerMethodField()
    visit_type_label = serializers.SerializerMethodField()
    sending_arrangement_label = serializers.SerializerMethodField()
    visit_from_bs = serializers.SerializerMethodField()
    visit_to_bs = serializers.SerializerMethodField()
    actual_departure_date_bs = serializers.SerializerMethodField()
    actual_arrival_date_bs = serializers.SerializerMethodField()
    status = serializers.CharField(read_only=True)
    display_purpose = serializers.CharField(read_only=True)
    nomination_letter_download_url = serializers.SerializerMethodField()
    departure_approval_letter_download_url = serializers.SerializerMethodField()

    # Allow legacy payloads to omit ta_provided/da_provided when sending
    # ta_provider/da_provider explicitly (validated in validate()).
    ta_provided = serializers.BooleanField(required=False)
    da_provided = serializers.BooleanField(required=False)
    remarks = serializers.CharField(required=False, allow_blank=True, default="")

    class Meta:
        model = ForeignVisit
        fields = [
            "id",
            "employee",
            "employee_eid",
            "employee_name",
            "employee_designation",
            "employee_department",
            "employee_phone",
            "employee_pan",
            "agency_name",
            "sponsor_agency_name",
            "directorate",
            "assigned_department",
            "assigned_department_name",
            "assigned_branch",
            "assigned_branch_name",
            "assigned_sub_branch",
            "assigned_sub_branch_name",
            "sending_office",
            "working_office",
            "working_office_snapshot",
            "sending_arrangement",
            "sending_arrangement_label",
            "sending_directorate",
            "sending_directorate_name",
            "sending_department",
            "sending_department_name",
            "sending_branch",
            "sending_branch_name",
            "sending_sub_branch",
            "sending_sub_branch_name",
            "sending_unit_path",
            "sending_office_or_agency",
            "visit_category",
            "policy_reference",
            "approving_authority",
            "approval_reference",
            "nomination_letter",
            "departure_approval_letter",
            "nomination_letter_download_url",
            "departure_approval_letter_download_url",
            "country",
            "purpose",
            "display_purpose",
            "fiscal_year",
            "visit_from",
            "visit_to",
            "visit_from_bs",
            "visit_to_bs",
            "actual_departure_date",
            "actual_arrival_date",
            "actual_departure_date_bs",
            "actual_arrival_date_bs",
            "duration_days",
            "ta_provider",
            "ta_provider_label",
            "da_provider",
            "da_provider_label",
            "ta_da_category",
            "ta_da_category_label",
            "visit_type",
            "visit_type_label",
            "ta_provided",
            "da_provided",
            "dp_rate",
            "per_day_allowance",
            "allowance_currency",
            "status",
            "remarks",
        ]
        read_only_fields = [
            "id",
            "employee_eid",
            "employee_name",
            "employee_designation",
            "employee_department",
            "employee_phone",
            "employee_pan",
            "agency_name",
            "working_office",
            "sending_arrangement_label",
            "display_purpose",
            "ta_provider_label",
            "da_provider_label",
            "ta_da_category",
            "ta_da_category_label",
            "visit_type",
            "visit_type_label",
            "visit_from_bs",
            "visit_to_bs",
            "actual_departure_date_bs",
            "actual_arrival_date_bs",
            "status",
            "nomination_letter_download_url",
            "departure_approval_letter_download_url",
        ]

    def _document_download_url(self, obj, field_name):
        if obj.pk is None:
            return None
        field_file = getattr(obj, field_name)
        has_file = bool(field_file and getattr(field_file, "name", ""))
        has_db_copy = getattr(obj, f"{field_name}_data", None) is not None
        if not has_file and not has_db_copy:
            return None
        return f"/api/foreign-visits/{obj.pk}/documents/{field_name}/"

    def get_nomination_letter_download_url(self, obj):
        return self._document_download_url(obj, "nomination_letter")

    def get_departure_approval_letter_download_url(self, obj):
        return self._document_download_url(obj, "departure_approval_letter")

    def get_working_office(self, obj):
        return obj.working_office_snapshot or (
            obj.employee.working_office if obj.employee_id else ""
        )

    def get_sending_unit_path(self, obj):
        parts = []
        if obj.sending_directorate_id:
            parts.append(obj.sending_directorate.name)
        if obj.sending_department_id:
            parts.append(obj.sending_department.name)
        if obj.sending_branch_id:
            parts.append(obj.sending_branch.name)
        if obj.sending_sub_branch_id:
            parts.append(obj.sending_sub_branch.name)
        if parts:
            return " → ".join(parts)
        return obj.sending_office_or_agency or obj.sponsor_agency_name or ""

    def get_agency_name(self, obj):
        return resolve_sponsor_agency_name(
            obj.sponsor_agency_name,
            obj.sending_arrangement,
            obj.sending_office_or_agency,
        )

    def get_ta_provider_label(self, obj):
        return TA_DA_PROVIDER_LABELS.get(obj.ta_provider or "", "Not specified")

    def get_da_provider_label(self, obj):
        return TA_DA_PROVIDER_LABELS.get(obj.da_provider or "", "Not specified")

    def get_ta_da_category(self, obj):
        return obj.ta_da_category

    def get_ta_da_category_label(self, obj):
        return TA_DA_CATEGORY_LABELS.get(
            obj.ta_da_category,
            "Unclassified / Legacy",
        )

    def get_visit_type(self, obj):
        return obj.visit_type

    def get_visit_type_label(self, obj):
        return VISIT_TYPE_LABELS.get(obj.visit_type, "Unclassified / Legacy")

    def get_sending_arrangement_label(self, obj):
        return SENDING_ARRANGEMENT_LABELS.get(
            (obj.sending_arrangement or "").strip().upper(),
            "Not recorded / Legacy",
        )

    def get_visit_from_bs(self, obj):
        return ad_to_bs_str(obj.visit_from)

    def get_visit_to_bs(self, obj):
        return ad_to_bs_str(obj.visit_to)

    def get_actual_departure_date_bs(self, obj):
        return ad_to_bs_str(obj.actual_departure_date)

    def get_actual_arrival_date_bs(self, obj):
        return ad_to_bs_str(obj.actual_arrival_date)

    @staticmethod
    def _raise_model_validation_error(exc):
        if hasattr(exc, "message_dict"):
            detail = {}
            for field, messages in exc.message_dict.items():
                key = "non_field_errors" if field == "__all__" else field
                detail[key] = messages
        else:
            detail = {"non_field_errors": exc.messages}
        raise serializers.ValidationError(detail)

    def to_internal_value(self, data):
        # Normalize select values before DRF's ChoiceField validation so inputs
        # such as "agency", "other_agency", "None (Self-sponsored)",
        # "own_office" or "OWn office" work from any client.
        if hasattr(data, "get"):
            try:
                mutable = data.copy()
            except AttributeError:
                mutable = dict(data)
            # Multipart form submissions send empty strings for cleared optional
            # fields. Convert those to None so nullable dates/FKs/numeric fields
            # are cleared cleanly instead of failing validation.
            for field in (
                "actual_departure_date",
                "actual_arrival_date",
                "duration_days",
                "per_day_allowance",
                "nomination_letter",
                "departure_approval_letter",
                "assigned_department",
                "assigned_branch",
                "assigned_sub_branch",
                "sending_directorate",
                "sending_department",
                "sending_branch",
                "sending_sub_branch",
            ):
                if field in mutable:
                    value = mutable.get(field)
                    if isinstance(value, str) and value.strip().lower() in (
                        "",
                        "null",
                        "none",
                    ):
                        mutable[field] = None
            if "ta_provider" in mutable:
                mutable["ta_provider"] = normalize_ta_da_provider(
                    mutable.get("ta_provider")
                )
            if "da_provider" in mutable:
                mutable["da_provider"] = normalize_ta_da_provider(
                    mutable.get("da_provider")
                )
            if "sending_arrangement" in mutable:
                mutable["sending_arrangement"] = normalize_sending_arrangement(
                    mutable.get("sending_arrangement")
                )
            if "country" in mutable and mutable.get("country") is not None:
                mutable["country"] = canonicalize_country(
                    str(mutable.get("country"))
                )
            data = mutable
        return super().to_internal_value(data)

    def _validate_document_file(self, value):
        if not value:
            return value
        ext = PurePosixPath(getattr(value, "name", "") or "").suffix.lower()
        if ext not in self.ALLOWED_DOCUMENT_EXTENSIONS:
            raise serializers.ValidationError(
                "Unsupported file type. Allowed formats: PDF, PNG, JPG, WEBP, DOC, DOCX."
            )
        return value

    def validate_nomination_letter(self, value):
        return self._validate_document_file(value)

    def validate_departure_approval_letter(self, value):
        return self._validate_document_file(value)

    def validate(self, attrs):
        instance = self.instance

        def current(field):
            if field in attrs:
                return attrs[field]
            if instance is not None:
                return getattr(instance, field, None)
            return None

        errors = {}

        visit_from = current("visit_from")
        visit_to = current("visit_to")
        if visit_from and visit_to and visit_to < visit_from:
            errors["visit_to"] = [
                "Approved arrival date cannot be earlier than departure date."
            ]

        actual_departure = current("actual_departure_date")
        actual_arrival = current("actual_arrival_date")
        if (
            actual_departure
            and actual_arrival
            and actual_arrival < actual_departure
        ):
            errors["actual_arrival_date"] = [
                "Actual arrival date cannot be earlier than departure date."
            ]

        allowance = current("per_day_allowance")
        if allowance is not None and allowance < 0:
            errors["per_day_allowance"] = [
                "Per day allowance cannot be negative."
            ]

        employee = current("employee")
        directorate = current("directorate")
        if (
            employee is not None
            and directorate is not None
            and employee.directorate_id != directorate.id
        ):
            errors["directorate"] = [
                "Selected directorate must match the employee's directorate."
            ]

        # Ensure remarks or purpose is provided on create.
        purpose = (current("purpose") or "").strip()
        remarks = (current("remarks") or "").strip()
        if instance is None and not purpose and not remarks:
            errors["remarks"] = ["Please provide visit purpose or remarks."]
        elif not remarks and purpose:
            attrs["remarks"] = purpose

        # Approved By is required for new records and full updates.
        approving_authority = (current("approving_authority") or "").strip()
        if instance is None or "approving_authority" in attrs:
            if not approving_authority:
                errors["approving_authority"] = ["Approved By is required."]

        # Validate TA/DA provider logic strictly against the confirmed categories.
        ta_provider_in = "ta_provider" in attrs
        da_provider_in = "da_provider" in attrs
        legacy_ta_in = "ta_provided" in attrs
        legacy_da_in = "da_provided" in attrs

        if ta_provider_in or da_provider_in:
            ta_provider = (
                attrs["ta_provider"] if ta_provider_in else current("ta_provider")
            ) or ""
            da_provider = (
                attrs["da_provider"] if da_provider_in else current("da_provider")
            ) or ""

            if ta_provider or da_provider:
                if (ta_provider, da_provider) not in ALLOWED_TA_DA_PAIRS:
                    allowed = "; ".join(
                        f"{TA_DA_CATEGORY_LABELS[cat]} ({ta}, {da})"
                        for (ta, da), cat in sorted(ALLOWED_TA_DA_PAIRS.items())
                    )
                    errors["ta_provider"] = [
                        f"Invalid TA/DA provider combination. Allowed: {allowed}."
                    ]
                else:
                    attrs["ta_provided"] = ta_provider == ForeignVisit.Provider.NEA
                    attrs["da_provided"] = da_provider == ForeignVisit.Provider.NEA
            else:
                # Blank providers are only valid for a legacy payload that
                # carries booleans, or when preserving a record that already has
                # no provider category (legacy unclassified visit).
                existing_blank = instance is not None and not (
                    instance.ta_provider or instance.da_provider
                )
                if instance is None:
                    if not (legacy_ta_in and legacy_da_in):
                        errors["ta_provider"] = [
                            "Please select both TA Provider and DA Provider."
                        ]
                elif not (legacy_ta_in or legacy_da_in) and not existing_blank:
                    errors["ta_provider"] = [
                        "Please select both TA Provider and DA Provider."
                    ]
        else:
            # Pure legacy payload or an unrelated partial update.
            if instance is None:
                if not legacy_ta_in:
                    errors["ta_provided"] = ["This field is required."]
                if not legacy_da_in:
                    errors["da_provided"] = ["This field is required."]

        # Normalize and validate the sending arrangement + actual sender.
        valid_arrangements = {
            value for value, _label in SENDING_ARRANGEMENT_LABELS.items() if value
        }
        sending_arrangement = current("sending_arrangement") or ""
        if "sending_arrangement" in attrs:
            sending_arrangement = normalize_sending_arrangement(
                attrs["sending_arrangement"] or ""
            )
            attrs["sending_arrangement"] = sending_arrangement
        sending_office_or_agency = current("sending_office_or_agency") or ""
        if "sending_office_or_agency" in attrs:
            sending_office_or_agency = normalize_whitespace(
                attrs["sending_office_or_agency"] or ""
            )
            attrs["sending_office_or_agency"] = sending_office_or_agency

        if "sponsor_agency_name" in attrs:
            attrs["sponsor_agency_name"] = normalize_whitespace(
                attrs["sponsor_agency_name"] or ""
            )

        if sending_arrangement and sending_arrangement not in valid_arrangements:
            errors["sending_arrangement"] = [
                "Invalid sending arrangement. Choose Own Department, Another Office, "
                "or Agency."
            ]
        has_sending_unit = bool(
            current("sending_directorate")
            or current("sending_department")
            or current("sending_branch")
            or current("sending_sub_branch")
        )
        if (
            sending_arrangement
            and sending_arrangement != "AGENCY"
            and not sending_office_or_agency
            and not has_sending_unit
        ):
            errors["sending_office_or_agency"] = [
                "Select a sending organizational unit or record the sending office name."
            ]
        if sending_office_or_agency and not sending_arrangement:
            errors["sending_arrangement"] = [
                "Select a sending arrangement for the recorded sending office."
            ]

        # Normalize free-form configurable policy/category metadata.
        for field in (
            "visit_category",
            "policy_reference",
            "approving_authority",
            "approval_reference",
        ):
            if field in attrs:
                attrs[field] = normalize_whitespace(attrs[field] or "")

        # Normalize and validate Nepali fiscal year if provided.
        if "fiscal_year" in attrs and attrs["fiscal_year"]:
            try:
                attrs["fiscal_year"] = normalize_fiscal_year(attrs["fiscal_year"])
            except ValueError as exc:
                errors["fiscal_year"] = [str(exc)]

        # Normalize country whitespace and reject placeholder values.
        if "country" in attrs and attrs["country"] is not None:
            cleaned_country = canonicalize_country(attrs["country"])
            if not cleaned_country or is_placeholder_country(cleaned_country):
                errors["country"] = [
                    "Enter the actual destination country; "
                    "'Other Countries' is not stored as a country."
                ]
            else:
                attrs["country"] = cleaned_country

        if errors:
            raise serializers.ValidationError(errors)

        return attrs

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)

    def update(self, instance, validated_data):
        dates_changed = any(
            field in validated_data
            and validated_data[field] != getattr(instance, field)
            for field in self.DURATION_DATE_FIELDS
        )
        duration_supplied = "duration_days" in validated_data

        if (
            not duration_supplied
            and dates_changed
            and instance.duration_days is not None
            and instance.duration_days == instance.calculate_duration()
        ):
            # The existing duration matched the auto-calculated value for the
            # old dates, so treat it as auto-generated and let save() recalculate
            # it from the updated dates. A manual value that differed from the
            # auto value is preserved.
            validated_data["duration_days"] = None

        fy_supplied = "fiscal_year" in validated_data and bool(
            (validated_data.get("fiscal_year") or "").strip()
        )
        if (
            not fy_supplied
            and dates_changed
            and instance.fiscal_year == instance.calculate_fiscal_year()
        ):
            validated_data["fiscal_year"] = ""

        # If working_office_snapshot is blank and employee changed, refresh snapshot.
        if (
            "employee" in validated_data
            and validated_data["employee"].id != instance.employee_id
            and not validated_data.get("working_office_snapshot")
        ):
            validated_data["working_office_snapshot"] = (
                validated_data["employee"].working_office
            )

        # If caller explicitly changed legacy ta_provided/da_provided without
        # touching provider fields, clear providers so save() re-syncs cleanly.
        if (
            ("ta_provided" in validated_data or "da_provided" in validated_data)
            and "ta_provider" not in validated_data
            and "da_provider" not in validated_data
        ):
            validated_data["ta_provider"] = ""
            validated_data["da_provider"] = ""

        try:
            return super().update(instance, validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)
