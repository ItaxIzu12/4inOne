"""Bordkarten-API (Schritt 1, Original-Import docs/travel/TRAVEL_BOARDING_PASS_IMPORT.md): nur die eigene Person sieht
und verwaltet ihre Bordkarten, nur für Reisen, die sie sehen darf.

GET    /api/v1/reisen/boarding-passes/?trip=<id>     eigene Bordkarten dieser Reise (mit entschlüsseltem Code)
POST   /api/v1/reisen/boarding-passes/               multipart `file` + `trip` – Wallet-Datei, Screenshot oder PDF
                                                     (nur der Code wird gespeichert) –, oder JSON {trip, format, message}
POST   /api/v1/reisen/boarding-passes/preview/       multipart `file` + `trip`: prüfen und lesen, speichert NICHTS
POST   /api/v1/reisen/boarding-passes/import/        multipart `file` + `trip` + `segments` (JSON): bestätigter Import,
                                                     speichert das Original unverändert und verschlüsselt
PATCH  /api/v1/reisen/boarding-passes/<id>/          {booking: <id>|null} – Flug bestätigen oder lösen
DELETE /api/v1/reisen/boarding-passes/<id>/
GET    /api/v1/reisen/boarding-passes/<id>/original/ Original-Datei (nur die eigene Person)
"""

import json

from django.db import transaction
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from core.throttling import LocalCacheThrottle
from reisen import boarding, boarding_import
from reisen.models import BoardingPass, BoardingPassFile
from reisen.boarding_match import assigned_booking, candidates, match_for
from reisen.access import MAX_ID, trips_visible_to


def _visible_flights(user, trip_ids):
    from django.db.models import Q

    from reisen.models import TripBooking

    return list(TripBooking.objects.filter(trip_id__in=trip_ids, kind=TripBooking.Kind.FLIGHT)
                .filter(Q(visibility=TripBooking.Visibility.TRIP) | Q(created_by=user)))
MAX_PER_TRIP = 20


class BoardingPassWriteThrottle(LocalCacheThrottle):
    scope = 'boarding_pass'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': str(request.user.pk)}


class CodeInput(serializers.Serializer):
    trip = serializers.IntegerField(min_value=1, max_value=MAX_ID)
    format = serializers.ChoiceField(choices=boarding.FORMATS)
    message = serializers.CharField(max_length=boarding.MAX_MESSAGE, trim_whitespace=False)


def present(bp: BoardingPass, booking: int | None = None) -> dict:
    original = bp.original
    return {'booking': booking, 'trip_title': bp.trip.title if bp.trip_id else '',
        'confirmed': bp.confirmed_at is not None, 'leg': bp.leg, 'legs': bp.legs, 'version': bp.version,
        'superseded_by': bp.superseded_by_id, 'corrected_fields': list(bp.corrected_fields or []),
        'original': ({'name': original.name, 'content_type': original.content_type, 'size': original.size}
                     if original else None),
        'id': bp.pk, 'trip': bp.trip_id, 'format': bp.barcode_format or None,
        'message': boarding.decrypt(bp.barcode_ciphertext) if bp.barcode_ciphertext else None,
        'source': bp.source, 'passenger_name': bp.passenger_name, 'pnr_hint': bp.pnr_hint, 'airline_name': bp.airline_name,
        'flight_number': bp.flight_number, 'from_code': bp.from_code, 'from_name': bp.from_name, 'to_code': bp.to_code,
        'to_name': bp.to_name, 'flight_date': bp.flight_date.isoformat() if bp.flight_date else None,
        'boarding_time': bp.boarding_time, 'departure_time': bp.departure_time, 'gate': bp.gate, 'seat': bp.seat,
        'group': bp.group, 'sequence': bp.sequence,
    }


class _View(APIView):
    permission_classes = [IsAuthenticated]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        return response


class BoardingPassListView(_View):
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_throttles(self):
        return [BoardingPassWriteThrottle()] if self.request.method == 'POST' else []

    def _trip(self, request, raw):
        try:
            trip_id = int(raw)
        except (TypeError, ValueError):
            return None
        if not 1 <= trip_id <= MAX_ID:
            return None
        return trips_visible_to(request.user).filter(pk=trip_id).first()

    def get(self, request):
        # Ohne ?trip= alle eigenen Bordkarten (Seite „Flüge & Bordkarten“, Reisen V2 Stufe 3) – nur aus Reisen, die ich
        # (noch) sehen darf.
        if 'trip' not in request.query_params:
            passes = BoardingPass.objects.filter(owner=request.user, trip__in=trips_visible_to(request.user)).select_related('trip', 'original')
        else:
            trip = self._trip(request, request.query_params.get('trip'))
            if trip is None:
                return Response({'detail': 'Reise nicht gefunden.'}, status=404)
            passes = BoardingPass.objects.filter(owner=request.user, trip=trip).select_related('trip', 'original')
        passes = list(passes)
        flights = _visible_flights(request.user, {bp.trip_id for bp in passes})
        return Response([present(bp, assigned_booking(bp, [f for f in flights if f.trip_id == bp.trip_id])) for bp in passes])

    def post(self, request):
        upload = request.FILES.get('file')
        trip = self._trip(request, request.data.get('trip'))
        if trip is None:
            return Response({'detail': 'Reise nicht gefunden.'}, status=404)
        if BoardingPass.objects.filter(owner=request.user, trip=trip, superseded_by__isnull=True).count() >= MAX_PER_TRIP:
            return Response({'detail': f'Höchstens {MAX_PER_TRIP} Bordkarten je Reise.'}, status=400)
        try:
            if upload is not None:
                if upload.size > boarding.MAX_SCAN_BYTES:
                    raise boarding.BoardingPassError('Die Datei ist zu groß (höchstens 10 MB).')
                raw = upload.read()
                if raw[:4] == b'PK\x03\x04' or upload.name.lower().endswith('.pkpass'):  # ZIP = Wallet-Datei
                    fmt, message, data = boarding.parse_pkpass(raw)
                    source = 'pkpass'
                else:  # Screenshot oder PDF: Code lesen, Bild/PDF selbst wird nicht gespeichert
                    fmt, message = boarding.read_code(raw)
                    data = boarding.parse_bcbp(message) or boarding.PassData()
                    source = 'image'
            else:
                body = CodeInput(data=request.data)
                body.is_valid(raise_exception=True)
                fmt, message = body.validated_data['format'], body.validated_data['message']
                data = boarding.parse_bcbp(message) or boarding.PassData()
                source = 'image'
        except boarding.BoardingPassError as error:
            return Response({'detail': str(error)}, status=400)
        bp = BoardingPass.objects.create(
            owner=request.user, trip=trip, barcode_format=fmt, barcode_ciphertext=boarding.encrypt(message), source=source,
            passenger_name=data.passenger_name[:60], pnr_hint=boarding.masked_pnr(data.pnr), airline_name=data.airline_name[:60],
            flight_number=data.flight_number[:12], from_code=data.from_code[:3], from_name=data.from_name[:60],
            to_code=data.to_code[:3], to_name=data.to_name[:60], flight_date=data.flight_date,
            boarding_time=data.boarding_time[:20], departure_time=data.departure_time[:20], gate=data.gate[:10],
            seat=data.seat[:6], group=data.group[:10], sequence=data.sequence[:6],
        )
        flights = _visible_flights(request.user, {trip.pk})
        booking = match_for(bp, flights)
        body = present(bp, booking)
        if booking is None and len(candidates(bp, flights)) > 1:
            body['ambiguous'] = True  # mehrere Flüge passen – nichts zuordnen, keinen weiteren Flug vorschlagen
        # Kein passender Flug: Vorschlag aus dem Code (deterministisch, keine KI) – gespeichert wird er erst, wenn die
        # Person ihn in der Oberfläche übernimmt (ganz normale Buchung über bookings/).
        if booking is None and not body.get('ambiguous') and bp.from_code and bp.to_code and bp.flight_date:
            body['suggestion'] = {
                'kind': 'FLIGHT', 'from_place': bp.from_code, 'to_place': bp.to_code, 'start_date': bp.flight_date.isoformat(),
                'airline': bp.airline_name, 'flight_number': bp.flight_number, 'seat': bp.seat, 'status': 'BOOKED',
            }
        return Response(body, status=status.HTTP_201_CREATED)


def _trip_for(request, raw):
    try:
        trip_id = int(raw)
    except (TypeError, ValueError):
        return None
    if not 1 <= trip_id <= MAX_ID:
        return None
    return trips_visible_to(request.user).filter(pk=trip_id).first()


def _rejected(error: boarding_import.ImportRejected) -> Response:
    return Response({'detail': str(error), 'kind': error.kind}, status=400)


class _ImportBase(_View):
    parser_classes = [MultiPartParser, FormParser]

    def get_throttles(self):
        return [BoardingPassWriteThrottle()]


class BoardingPassPreviewView(_ImportBase):
    """Schritte 1–7 des Ablaufs (TRAVEL_DOCUMENT_IMPORT_FLOW.md): prüfen, lesen, kennzeichnen, Flug vorschlagen.
    Die Datei wird nur im Speicher gelesen und danach verworfen."""

    def post(self, request):
        trip = _trip_for(request, request.data.get('trip'))
        if trip is None:
            return Response({'detail': 'Reise nicht gefunden.'}, status=404)
        try:
            analysis = boarding_import.analyse(request.FILES.get('file'))
        except boarding_import.ImportRejected as error:
            return _rejected(error)
        flights = _visible_flights(request.user, {trip.pk})
        return Response(boarding_import.preview(analysis, request.user, trip, flights))


class SegmentInput(serializers.Serializer):
    leg = serializers.IntegerField(min_value=1, max_value=20)
    add = serializers.BooleanField(default=True)
    booking = serializers.IntegerField(min_value=1, max_value=MAX_ID, required=False, allow_null=True)
    replaces = serializers.IntegerField(min_value=1, max_value=MAX_ID, required=False, allow_null=True)
    fields = serializers.DictField(required=False)


class BoardingPassImportView(_ImportBase):
    """Schritte 8–10: die Person hat die Vorschau geprüft und bestätigt. Die Datei kommt erneut mit und wird erneut
    geprüft (nichts Unbestätigtes liegt auf dem Server); gespeichert wird sie unverändert und verschlüsselt."""

    def post(self, request):
        from reisen import documents

        trip = _trip_for(request, request.data.get('trip'))
        if trip is None:
            return Response({'detail': 'Reise nicht gefunden.'}, status=404)
        try:
            raw_segments = json.loads(request.data.get('segments') or '[]')
        except (TypeError, ValueError, RecursionError):
            return Response({'segments': 'Ungültige Angaben.'}, status=400)
        body = SegmentInput(data=raw_segments, many=True)
        if not isinstance(raw_segments, list) or not body.is_valid():
            return Response({'segments': 'Ungültige Angaben.'}, status=400)
        chosen = {row['leg']: row for row in body.validated_data}
        try:
            analysis = boarding_import.analyse(request.FILES.get('file'))
        except boarding_import.ImportRejected as error:
            return _rejected(error)
        if BoardingPassFile.objects.filter(owner=request.user, trip=trip, file_hash=analysis.file_hash).exists():
            return Response({'detail': 'Diese Datei ist in dieser Reise schon gespeichert.', 'kind': 'duplicate_file'}, status=409)
        legs = {s.leg: s for s in analysis.segments}
        if set(chosen) - set(legs):
            return Response({'segments': 'Diese Segmente gibt es in der Datei nicht.'}, status=400)
        wanted = [legs[leg] for leg in sorted(legs) if chosen.get(leg, {'add': True})['add']]
        if not wanted:
            return Response({'segments': 'Bitte mindestens ein Segment übernehmen.'}, status=400)
        flights = {f.pk: f for f in _visible_flights(request.user, {trip.pk}) if f.status != 'CANCELLED'}
        active = {bp.pk: bp for bp in boarding_import.active_passes(request.user, trip)}
        hashes = {boarding_import.pass_code_hash(bp): bp for bp in active.values()}
        if len(active) + len(wanted) - len({chosen.get(s.leg, {}).get('replaces') for s in wanted} - {None}) > MAX_PER_TRIP:
            return Response({'detail': f'Höchstens {MAX_PER_TRIP} Bordkarten je Reise.'}, status=400)
        if documents.used_bytes(request.user) + analysis.size > documents.QUOTA:
            return Response({'detail': 'Dein Speicher für Reisen ist voll (250 MB). Lösche alte Dokumente oder Bordkarten.'}, status=400)

        plans, errors = [], {}
        replaced: set[int] = set()
        for segment in wanted:
            choice = chosen.get(segment.leg, {})
            values, field_errors = boarding_import.clean_fields(choice.get('fields'))
            booking_id = choice.get('booking')
            if booking_id is not None and booking_id not in flights:
                field_errors['booking'] = 'Bitte einen Flug dieser Reise wählen.'
            replaces = choice.get('replaces')
            if replaces is not None and (replaces not in active or replaces in replaced):
                field_errors['replaces'] = 'Diese Bordkarte lässt sich nicht ersetzen.'
            duplicate = hashes.get(boarding_import.code_hash(segment.message, segment.leg)) if segment.message else None
            if duplicate is not None and replaces != duplicate.pk:
                field_errors['duplicate'] = 'Diese Bordkarte ist schon gespeichert. Ersetze sie oder lass das Segment weg.'
            if analysis.kind == 'unreadable':
                merged = {**{n: getattr(segment.data, n) for n in boarding_import.EDITABLE}, **values}
                if booking_id is None and not (merged.get('from_code') and merged.get('to_code') and merged.get('flight_date')):
                    field_errors['booking'] = 'Ohne lesbaren Code: bitte einen Flug wählen oder Strecke und Datum eintragen.'
            if field_errors:
                errors[str(segment.leg)] = field_errors
                continue
            if replaces is not None:
                replaced.add(replaces)
            plans.append((segment, values, booking_id, replaces))
        if errors:
            status_code = 409 if any('duplicate' in e for e in errors.values()) else 400
            return Response({'segments': errors}, status=status_code)

        created = self._store(request.user, trip, analysis, plans, active)
        booking_rows = list(flights.values())
        return Response([present(bp, assigned_booking(bp, booking_rows)) for bp in created], status=status.HTTP_201_CREATED)

    def _store(self, user, trip, analysis, plans, active):
        from django.core.files.base import ContentFile

        original = BoardingPassFile(owner=user, trip=trip, content_type=analysis.content_type, name=analysis.name,
                                    size=analysis.size, file_hash=analysis.file_hash)
        # Unverändert: genau die hochgeladenen Bytes, nur verschlüsselt abgelegt
        original.file.save('original', ContentFile(boarding.crypto.BOARDING.encrypt_bytes(analysis.raw)), save=False)
        try:
            with transaction.atomic():
                return self._records(user, trip, analysis, plans, active, original)
        except Exception:
            original.file.storage.delete(original.file.name)  # nichts Halbes liegen lassen
            raise

    def _records(self, user, trip, analysis, plans, active, original):
        original.save()
        now = timezone.now()
        created = []
        for segment, values, booking_id, replaces in plans:
            data = segment.data
            detected = {n: getattr(data, n) for n in boarding_import.EDITABLE}
            final = {**detected, **values}
            corrected = sorted(n for n, v in values.items() if (v or None) != (detected.get(n) or None))
            old = active.get(replaces) if replaces else None
            bp = BoardingPass.objects.create(
                owner=user, trip=trip, original=original, booking_id=booking_id, confirmed_at=now,
                barcode_format=analysis.barcode_format if segment.message else '',
                barcode_ciphertext=boarding.encrypt(segment.message) if segment.message else '',
                code_hash=boarding_import.code_hash(segment.message, segment.leg), leg=segment.leg,
                legs=len(analysis.segments), version=(old.version + 1) if old else 1, corrected_fields=corrected,
                source='pkpass' if analysis.content_type == boarding_import.PKPASS else 'pdf',
                passenger_name=(final['passenger_name'] or '')[:60], pnr_hint=boarding.masked_pnr(data.pnr),
                airline_name=(final['airline_name'] or '')[:60], flight_number=(final['flight_number'] or '')[:12],
                from_code=(final['from_code'] or '')[:3], from_name=(data.from_name or '')[:60],
                to_code=(final['to_code'] or '')[:3], to_name=(data.to_name or '')[:60], flight_date=final['flight_date'],
                boarding_time=(final['boarding_time'] or '')[:20], departure_time=(final['departure_time'] or '')[:20],
                gate=(final['gate'] or '')[:10], seat=(final['seat'] or '')[:6], group=(final['group'] or '')[:10],
                sequence=(data.sequence or '')[:6],
            )
            if old is not None:
                old.superseded_by = bp
                old.save(update_fields=['superseded_by'])
            created.append(bp)
        return created


class AssignInput(serializers.Serializer):
    booking = serializers.IntegerField(min_value=1, max_value=MAX_ID, allow_null=True)


class BoardingPassDetailView(_View):
    def _own(self, request, pk):
        if pk > MAX_ID:
            return None
        return (BoardingPass.objects.filter(owner=request.user, pk=pk, trip__in=trips_visible_to(request.user))
                .select_related('trip', 'original').first())

    def patch(self, request, pk):
        """Flug bestätigen (Schritt 8) oder lösen – nur ein sichtbarer, nicht stornierter Flug derselben Reise."""
        bp = self._own(request, pk)
        if bp is None:
            return Response(status=404)
        body = AssignInput(data=request.data)
        body.is_valid(raise_exception=True)
        booking_id = body.validated_data['booking']
        flights = [f for f in _visible_flights(request.user, {bp.trip_id}) if f.status != 'CANCELLED']
        if bp.superseded_by_id:
            return Response({'detail': 'Diese Bordkarte wurde durch eine neuere Version ersetzt.'}, status=400)
        if booking_id is not None and booking_id not in {f.pk for f in flights}:
            return Response({'booking': 'Bitte einen Flug dieser Reise wählen.'}, status=400)
        bp.booking_id, bp.confirmed_at = booking_id, timezone.now()
        bp.save(update_fields=['booking', 'confirmed_at'])
        return Response(present(bp, assigned_booking(bp, flights)))

    def delete(self, request, pk):
        if pk > MAX_ID:
            return Response(status=404)
        deleted, _ = BoardingPass.objects.filter(owner=request.user, pk=pk).delete()
        return Response(status=204 if deleted else 404)


class BoardingPassOriginalView(_View):
    """Geschützter Download: nur die eigene Person, nur für sichtbare Reisen; entschlüsselt im Speicher, Prüfsumme
    verglichen, nie im Cache, nie als aktiver Inhalt (nosniff, CSP sandbox)."""

    def get(self, request, pk):
        if pk > MAX_ID:
            return Response(status=404)
        bp = (BoardingPass.objects.filter(owner=request.user, pk=pk, trip__in=trips_visible_to(request.user))
              .select_related('original').first())
        if bp is None or bp.original is None:
            return Response(status=404)
        original = bp.original
        try:
            with original.file.open('rb') as handle:
                data = boarding.crypto.BOARDING.decrypt_bytes(handle.read())
        except (FileNotFoundError, OSError, ValueError):
            data = None
        if data is None or boarding_import.file_hash(data) != original.file_hash:
            return Response({'detail': 'Das Original lässt sich nicht lesen. Bitte die Bordkarte erneut importieren.'}, status=410)
        is_pdf = original.content_type == boarding_import.PDF
        response = HttpResponse(data, content_type=original.content_type)
        safe = original.name.replace('"', '') or ('bordkarte.pdf' if is_pdf else 'bordkarte.pkpass')
        disposition = 'inline' if is_pdf and request.query_params.get('download') != '1' else 'attachment'
        response['Content-Disposition'] = f'{disposition}; filename="{safe}"'
        response['X-Content-Type-Options'] = 'nosniff'
        response['Content-Security-Policy'] = "default-src 'none'; sandbox"
        response['Referrer-Policy'] = 'no-referrer'
        return response
