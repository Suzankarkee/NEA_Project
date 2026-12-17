
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.employees.permissions import get_user_profile
from apps.dashboard.utils import log_activity

from .models import ForeignVisit
from .serializers import ForeignVisitSerializer


def get_foreign_visit_queryset(user):
    profile = get_user_profile(user)

    # Superusers and Admins can access all foreign visits.
    if user.is_superuser or (
        profile
        and profile.role == "ADMIN"
        and profile.directorate_id is None
    ):
        return ForeignVisit.objects.all()

    # Directorate users can access visits belonging to their directorate.
    if (
        profile
        and profile.role == "DIRECTORATE"
        and profile.directorate_id is not None
        and profile.directorate.is_active
    ):
        return ForeignVisit.objects.filter(
            directorate_id=profile.directorate_id,
            employee__directorate_id=profile.directorate_id,
        )

    return ForeignVisit.objects.none()


class ForeignVisitListAPIView(APIView):

    # GET: Retrieve authorized foreign visits.
    def get(self, request):
        visits = get_foreign_visit_queryset(request.user)

        serializer = ForeignVisitSerializer(visits, many=True)

        return Response(serializer.data)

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

    # GET: Retrieve one authorized foreign visit.
    def get(self, request, pk):
        visit = get_foreign_visit_queryset(request.user).filter(
            pk=pk
        ).first()

        if visit is None:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        serializer = ForeignVisitSerializer(visit)

        return Response(serializer.data)

    # PUT: Replace an existing foreign visit.
    def put(self, request, pk):
        visit = get_foreign_visit_queryset(request.user).filter(
            pk=pk
        ).first()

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
        visit = get_foreign_visit_queryset(request.user).filter(
            pk=pk
        ).first()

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
        visit = get_foreign_visit_queryset(request.user).filter(
            pk=pk
        ).first()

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
