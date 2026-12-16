from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ForeignVisit
from .serializers import ForeignVisitSerializer


class ForeignVisitListAPIView(APIView):
    # GET: Retrieve all foreign visits
    def get(self, request):
        visits = ForeignVisit.objects.all()

        serializer = ForeignVisitSerializer(visits, many=True)

        return Response(serializer.data)

    # POST: Create a new foreign visit
    def post(self, request):
        serializer = ForeignVisitSerializer(data=request.data)

        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=201)

        return Response(serializer.errors, status=400)


class ForeignVisitDetailAPIView(APIView):
    # GET: Retrieve one foreign visit
    def get(self, request, pk):
        try:
            visit = ForeignVisit.objects.get(pk=pk)
        except ForeignVisit.DoesNotExist:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        serializer = ForeignVisitSerializer(visit)

        return Response(serializer.data)

    # PUT: Replace an existing foreign visit
    def put(self, request, pk):
        try:
            visit = ForeignVisit.objects.get(pk=pk)
        except ForeignVisit.DoesNotExist:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        serializer = ForeignVisitSerializer(visit, data=request.data)

        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    # PATCH: Partially update a foreign visit
    def patch(self, request, pk):
        try:
            visit = ForeignVisit.objects.get(pk=pk)
        except ForeignVisit.DoesNotExist:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        serializer = ForeignVisitSerializer(
            visit,
            data=request.data,
            partial=True,
        )

        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)

        return Response(serializer.errors, status=400)

    # DELETE: Delete a foreign visit
    def delete(self, request, pk):
        try:
            visit = ForeignVisit.objects.get(pk=pk)
        except ForeignVisit.DoesNotExist:
            return Response(
                {"error": "Foreign visit not found"},
                status=404,
            )

        visit.delete()

        return Response(status=204)
