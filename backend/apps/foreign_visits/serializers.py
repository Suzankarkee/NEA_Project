import re

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import Agency, ForeignVisit
from .nepali_date import ad_to_bs_str, normalize_fiscal_year
from .utils import (
    ALLOWED_TA_DA_PAIRS,
    SENDING_ARRANGEMENT_LABELS,
    TA_DA_CATEGORY_LABELS,
    TA_DA_PROVIDER_LABELS,
    VISIT_TYPE_LABELS,
    canonicalize_country,
    is_placeholder_country,
    normalize_ta_da_provider,
    normalize_whitespace,
)


class AgencySerializer(serializers.ModelSerializer):
    agency_type_label = serializers.CharField(
        source="get_agency_type_display",
        read_only=True,
    )
    visit_count = serializers.SerializerMethodField()
    employee_count = serializers.SerializerMethodField()

    class Meta:
        model = Agency
        fields = [
            "id",
            "name",
            "agency_type",
            "agency_type_label",
            "country",
            "email",
            "phone",
            "website",
            "address",
            "description",
            "is_active",
            "visit_count",
            "employee_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "agency_type_label",
            "visit_count",
            "employee_count",
            "created_at",
            "updated_at",
        ]

    def get_visit_count(self, obj):
        annotated = getattr(obj, "total_visits", None)
        if annotated is not None:
            return annotated
        return obj.foreign_visits.count()

    def get_employee_count(self, obj):
        annotated = getattr(obj, "total_employees", None)
        if annotated is not None:
            return annotated
        return obj.foreign_visits.values("employee_id").distinct().count()

    def validate_name(self, value):
        normalized = normalize_whitespace(value)
        if not normalized:
            raise serializers.ValidationError("Agency name is required.")
        duplicates = Agency.objects.filter(name__iexact=normalized)
        if self.instance is not None:
            duplicates = duplicates.exclude(pk=self.instance.pk)
        if duplicates.exists():
            raise serializers.ValidationError(
                f"An agency named '{normalized}' already exists."
            )
        return normalized

    def validate_country(self, value):
        cleaned = normalize_whitespace(value)
        if not cleaned:
            return ""
        if is_placeholder_country(cleaned):
            raise serializers.ValidationError(
                "Enter the actual agency country, not a placeholder."
            )
        return canonicalize_country(cleaned)

    def validate_phone(self, value):
        cleaned = normalize_whitespace(value or "")
        if cleaned and not re.match(r"^\+\d{1,3}(?:-\d{1,4})?\s+\d{9,11}$", cleaned):
            raise serializers.ValidationError(
                "Phone must include a country code and 9-11 digits, e.g. +977 9841000000."
            )
        return cleaned

    @staticmethod
    def _raise_model_validation_error(exc):
        if hasattr(exc, "message_dict"):
            detail = {
                ("non_field_errors" if k == "__all__" else k): v
                for k, v in exc.message_dict.items()
            }
        else:
            detail = {"non_field_errors": exc.messages}
        raise serializers.ValidationError(detail)

    def create(self, validated_data):
        try:
            return super().create(validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)

    def update(self, instance, validated_data):
        try:
            return super().update(instance, validated_data)
        except DjangoValidationError as exc:
            self._raise_model_validation_error(exc)


class ForeignVisitSerializer(serializers.ModelSerializer):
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
    employee_pan = serializers.CharField(
        source="employee.pan_number",
        read_only=True,
    )
    working_office = serializers.SerializerMethodField()
    agency_name = serializers.SerializerMethodField()
    agency_type = serializers.SerializerMethodField()
    agency_country = serializers.SerializerMethodField()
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
            "employee_pan",
            "agency",
            "agency_name",
            "sponsor_agency_name",
            "agency_type",
            "agency_country",
            "directorate",
            "sending_office",
            "working_office",
            "working_office_snapshot",
            "sending_arrangement",
            "sending_arrangement_label",
            "sending_office_or_agency",
            "visit_category",
            "policy_reference",
            "approving_authority",
            "approval_reference",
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
            "employee_pan",
            "agency_name",
            "agency_type",
            "agency_country",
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
        ]

    def get_working_office(self, obj):
        return obj.working_office_snapshot or (
            obj.employee.working_office if obj.employee_id else ""
        )

    def get_agency_name(self, obj):
        if obj.agency_id:
            return obj.agency.name
        if obj.sponsor_agency_name:
            return obj.sponsor_agency_name
        if obj.sending_arrangement == "ANOTHER_AGENCY":
            return obj.sending_office_or_agency or ""
        return ""

    def get_agency_type(self, obj):
        return obj.agency.get_agency_type_display() if obj.agency_id else ""

    def get_agency_country(self, obj):
        return obj.agency.country if obj.agency_id else ""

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
            if "ta_provider" in mutable:
                mutable["ta_provider"] = normalize_ta_da_provider(
                    mutable.get("ta_provider")
                )
            if "da_provider" in mutable:
                mutable["da_provider"] = normalize_ta_da_provider(
                    mutable.get("da_provider")
                )
            if "sending_arrangement" in mutable:
                arrangement_raw = normalize_whitespace(
                    str(mutable.get("sending_arrangement") or "")
                )
                arrangement_raw = re.sub(r"[\s\-]+", "_", arrangement_raw).upper()
                mutable["sending_arrangement"] = arrangement_raw
            if "country" in mutable and mutable.get("country") is not None:
                mutable["country"] = canonicalize_country(
                    str(mutable.get("country"))
                )
            data = mutable
        return super().to_internal_value(data)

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
            sending_arrangement = (attrs["sending_arrangement"] or "").strip().upper()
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
                "Invalid sending arrangement. Choose Own Office, Another Office, "
                "or Another Agency."
            ]
        if sending_arrangement and not sending_office_or_agency:
            errors["sending_office_or_agency"] = [
                "Record the sending office name for the "
                "selected sending arrangement."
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
