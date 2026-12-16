from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from rest_framework import serializers

from apps.directorates.models import Directorate

from .models import DirectorateMembership

User = get_user_model()


def validate_django_password(password, user):
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError(list(exc.messages)) from exc


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(
        max_length=256,
        trim_whitespace=False,
        write_only=True,
        style={"input_type": "password"},
    )


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(
        max_length=256,
        trim_whitespace=False,
        write_only=True,
        style={"input_type": "password"},
    )
    new_password = serializers.CharField(
        max_length=256,
        trim_whitespace=False,
        write_only=True,
        style={"input_type": "password"},
    )

    def validate_new_password(self, value):
        validate_django_password(value, self.context["request"].user)
        return value


class DirectorateAccountCreateSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=150, trim_whitespace=True)
    password = serializers.CharField(
        max_length=256,
        trim_whitespace=False,
        write_only=True,
        style={"input_type": "password"},
    )
    directorate_id = serializers.PrimaryKeyRelatedField(
        source="directorate",
        queryset=Directorate.objects.filter(is_active=True),
    )

    def validate_username(self, value):
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("This username is already in use.")
        return value

    def validate(self, attrs):
        candidate = User(username=attrs["username"])
        validate_django_password(attrs["password"], candidate)
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        password = validated_data.pop("password")
        directorate = validated_data.pop("directorate")
        user = User.objects.create_user(
            username=validated_data["username"],
            password=password,
            is_staff=False,
            is_superuser=False,
            is_active=True,
        )
        DirectorateMembership.objects.create(user=user, directorate=directorate)
        return user


class DirectorateAccountUpdateSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    membership_is_active = serializers.BooleanField(required=False)
    directorate_id = serializers.PrimaryKeyRelatedField(
        queryset=Directorate.objects.filter(is_active=True),
        required=False,
    )

    @transaction.atomic
    def update(self, instance, validated_data):
        membership = instance.directorate_membership
        if "is_active" in validated_data:
            instance.is_active = validated_data["is_active"]
        if "directorate_id" in validated_data:
            membership.directorate = validated_data["directorate_id"]
        if "membership_is_active" in validated_data:
            membership.is_active = validated_data["membership_is_active"]

        instance.save(update_fields=("is_active",))
        membership.save(update_fields=("directorate", "is_active"))
        return instance


class DirectoratePasswordResetSerializer(serializers.Serializer):
    password = serializers.CharField(
        max_length=256,
        trim_whitespace=False,
        write_only=True,
        style={"input_type": "password"},
    )

    def validate_password(self, value):
        validate_django_password(value, self.context["user"])
        return value


class DirectorateAccountReadSerializer(serializers.ModelSerializer):
    directorate_id = serializers.IntegerField(
        source="directorate_membership.directorate_id",
        read_only=True,
    )
    directorate_name = serializers.CharField(
        source="directorate_membership.directorate.name",
        read_only=True,
    )
    directorate_code = serializers.CharField(
        source="directorate_membership.directorate.code",
        read_only=True,
    )
    membership_is_active = serializers.BooleanField(
        source="directorate_membership.is_active",
        read_only=True,
    )

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "is_active",
            "membership_is_active",
            "directorate_id",
            "directorate_name",
            "directorate_code",
        )
        read_only_fields = fields
