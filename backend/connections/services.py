"""Die gesamte Connection-Logik an einer Stelle. Views reichen nur durch.

Sicherheitsregeln (docs/CONNECTION_ENGINE.md, AUTH_AND_PERMISSIONS.md):

- Eine Verbindung gewährt nie Zugriff. „Sichtbar“ heißt: das Objekt liegt im
  Queryset des Nutzers (registry.KINDS[...].visible) — dieselbe Regel wie in
  den Domain-APIs.
- Fremde und nicht existierende Objekte sind von außen nicht zu
  unterscheiden (beides `NotFound`), sonst ließen sich fremde IDs erraten.
- Eine Verbindung sieht nur, wer BEIDE Seiten sehen darf. Ist eine Seite
  unsichtbar, taucht die Verbindung gar nicht auf — auch nicht als Zähler
  oder maskierter Eintrag.
- Verknüpfen verlangt Schreibrecht auf BEIDE Seiten (registry.Kind.editable).
  Lösen darf, wer die Verbindung angelegt hat, oder wer beide Seiten
  bearbeiten darf. Sichtbar, aber nicht bearbeitbar → 403; unsichtbar → 404.
- Das Limit je Objekt zählt nur die eigenen Verbindungen — sonst verriete die
  Fehlermeldung, dass es versteckte Verbindungen anderer gibt.
"""

from django.db import IntegrityError, transaction
from django.db.models import Exists, OuterRef, Q

from connections.models import Connection, ObjectType, Origin, RelationType
from connections.registry import ALLOWED_PAIRS, KINDS, canonical_pair, partner_types

MAX_CONNECTIONS_PER_OBJECT = 50
CANDIDATE_LIMIT = 50


class ConnectionRuleError(Exception):
    """Regelverstoß mit HTTP-Status (views.py übersetzt)."""

    status = 400

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.message = message
        if status is not None:
            self.status = status


class NotFound(ConnectionRuleError):
    status = 404

    def __init__(self, message: str = 'Nicht gefunden.'):
        super().__init__(message, 404)


class Forbidden(ConnectionRuleError):
    status = 403

    def __init__(self, message: str = 'Dafür fehlt dir die Berechtigung.'):
        super().__init__(message, 403)


OBJECT_NOT_FOUND = 'Dieses Objekt wurde nicht gefunden.'
NOT_EDITABLE = 'Dieses Objekt kannst du nur ansehen — verknüpfen ist dafür nicht möglich.'


def get_visible_object(user, object_type: str, object_id: int):
    kind = KINDS.get(object_type)
    if kind is None:
        return None
    return kind.visible(user).filter(pk=object_id).first()


def can_connect_object(user, object_type: str, object_id: int) -> bool:
    """Darf der Nutzer dieses Objekt verknüpfen (Schreibrecht wie in der Domain)?"""
    kind = KINDS.get(object_type)
    return kind is not None and kind.editable_for(user).filter(pk=object_id).exists()


def _require_connectable(user, object_type: str, object_id: int):
    """Das Objekt, wenn der Nutzer es verknüpfen darf; sonst 404 (unsichtbar) bzw. 403 (nur lesbar)."""
    obj = get_visible_object(user, object_type, object_id)
    if obj is None:
        raise NotFound(OBJECT_NOT_FOUND)
    if not can_connect_object(user, object_type, object_id):
        raise Forbidden(NOT_EDITABLE)
    return obj


def _resolve(user, refs: set[tuple[str, int]], editable: bool = False) -> dict[tuple[str, int], object]:
    """Alle sichtbaren (bzw. bearbeitbaren) Objekte zu (Typ, ID)-Paaren, je Typ eine Abfrage."""
    by_type: dict[str, set[int]] = {}
    for object_type, object_id in refs:
        by_type.setdefault(object_type, set()).add(object_id)
    found = {}
    for object_type, ids in by_type.items():
        kind = KINDS.get(object_type)
        if kind is None:
            continue
        queryset = kind.editable_for(user) if editable else kind.visible(user)
        for obj in queryset.filter(pk__in=ids):
            found[(object_type, obj.pk)] = obj
    return found


def _resolve_with_rights(user, refs: set[tuple[str, int]]) -> tuple[dict[tuple[str, int], object], set[tuple[str, int]]]:
    """Wie _resolve (sichtbar), liefert aber in DERSELBEN Abfrage je Typ mit, welche Objekte bearbeitbar sind:
    Arten ohne eigene Schreibregel sind bearbeitbar, sobald sichtbar; für die anderen (Reise: nur Besitzer/
    Bearbeiter) rechnet ein EXISTS-Unterausdruck das Recht mit derselben Regel wie Kind.editable_for aus."""
    by_type: dict[str, set[int]] = {}
    for object_type, object_id in refs:
        by_type.setdefault(object_type, set()).add(object_id)
    found, editable = {}, set()
    for object_type, ids in by_type.items():
        kind = KINDS.get(object_type)
        if kind is None:
            continue
        queryset = kind.visible(user).filter(pk__in=ids)
        if kind.editable is not None:
            queryset = queryset.annotate(_can_edit=Exists(kind.editable_for(user).filter(pk=OuterRef('pk'))))
        for obj in queryset:
            found[(object_type, obj.pk)] = obj
            if kind.editable is None or obj._can_edit:
                editable.add((object_type, obj.pk))
    return found, editable


def can_delete_connection(user, connection: Connection, editable=None) -> bool:
    """Wer sie angelegt hat, oder wer beide Seiten bearbeiten darf. Sichtbarkeit prüft der Aufrufer.
    `editable`: bereits ermittelte bearbeitbare (Typ, ID)-Paare — sonst wird hier nachgeschlagen."""
    if connection.created_by_id == user.pk:
        return True
    sides = {(connection.source_type, connection.source_id), (connection.target_type, connection.target_id)}
    if editable is None:
        editable = _resolve(user, sides, editable=True)
    return all(side in editable for side in sides)


def _touching(object_type: str, object_id: int) -> Q:
    return Q(source_type=object_type, source_id=object_id) | Q(target_type=object_type, target_id=object_id)


def present(connection: Connection, objects: dict, can_delete: bool) -> dict:
    source = objects[(connection.source_type, connection.source_id)]
    target = objects[(connection.target_type, connection.target_id)]
    return {
        'id': connection.pk,
        'can_delete': can_delete,
        'relation_type': connection.relation_type,
        'relation_label': RelationType(connection.relation_type).label,
        'origin': connection.origin,
        'created_at': connection.created_at.isoformat(),
        'source': KINDS[connection.source_type].summary(source),
        'target': KINDS[connection.target_type].summary(target),
    }


def _visible_connections(user, connections) -> list[tuple[Connection, dict]]:
    """Nur Verbindungen, deren beide Seiten der Nutzer sehen darf."""
    connections = list(connections)
    refs = set()
    for connection in connections:
        refs.add((connection.source_type, connection.source_id))
        refs.add((connection.target_type, connection.target_id))
    objects = _resolve(user, refs)
    return [
        (connection, objects)
        for connection in connections
        if (connection.source_type, connection.source_id) in objects
        and (connection.target_type, connection.target_id) in objects
    ]


def get_connections_for_object(user, object_type: str, object_id: int) -> list[dict]:
    """Eine Abfrage für die Verbindungen, danach genau eine je beteiligtem Objekttyp — Sichtbarkeit des Objekts selbst,
    beider Seiten und das Löschrecht kommen aus denselben Abfragen (kein N+1, keine zweite Runde)."""
    focus = (object_type, object_id)
    connections = list(Connection.objects.filter(_touching(object_type, object_id)))
    refs = {focus}
    for connection in connections:
        refs.add((connection.source_type, connection.source_id))
        refs.add((connection.target_type, connection.target_id))
    objects, editable = _resolve_with_rights(user, refs)
    if focus not in objects:
        raise NotFound(OBJECT_NOT_FOUND)
    result = []
    for connection in connections:
        source = (connection.source_type, connection.source_id)
        target = (connection.target_type, connection.target_id)
        if source not in objects or target not in objects:
            continue  # nur Verbindungen, deren beide Seiten der Nutzer sehen darf
        item = present(connection, objects, can_delete_connection(user, connection, editable))
        item['other'] = item['target'] if source == focus else item['source']
        result.append(item)
    return result


SUMMARY_MAX_IDS = 200


def get_connection_summary(user, object_type: str, object_ids) -> dict[int, list[dict]]:
    """Für Listen („✈ Berlin Wochenende“ am Termin): je sichtbarem Objekt die sichtbaren Gegenstücke.

    Nur lesend und nur mit denselben Regeln wie get_connections_for_object: Eine Verbindung erscheint, wenn der
    Nutzer BEIDE Seiten sehen darf. Unsichtbare oder fremde IDs fehlen einfach in der Antwort — nicht von
    „nicht vorhanden“ zu unterscheiden, kein Zähler. Eine Abfrage für die Verbindungen, danach eine je Objekttyp."""
    ids = set(object_ids)
    if not ids or object_type not in KINDS:
        return {}
    connections = list(
        Connection.objects.filter(
            Q(source_type=object_type, source_id__in=ids) | Q(target_type=object_type, target_id__in=ids)
        ).order_by('created_at', 'pk')
    )
    refs = set()
    for connection in connections:
        refs.add((connection.source_type, connection.source_id))
        refs.add((connection.target_type, connection.target_id))
    objects = _resolve(user, refs)
    result: dict[int, list[dict]] = {}
    for connection in connections:
        source = (connection.source_type, connection.source_id)
        target = (connection.target_type, connection.target_id)
        if source not in objects or target not in objects:
            continue
        for focus, other in ((source, target), (target, source)):
            if focus[0] == object_type and focus[1] in ids:
                result.setdefault(focus[1], []).append(KINDS[other[0]].summary(objects[other]))
    return result


def _visible_connection(user, connection_id: int) -> tuple[Connection, dict]:
    connection = Connection.objects.filter(pk=connection_id).first()
    visible = _visible_connections(user, [connection]) if connection else []
    if not visible:
        raise NotFound('Diese Verbindung wurde nicht gefunden.')
    return visible[0]


def get_connection(user, connection_id: int) -> dict:
    connection, objects = _visible_connection(user, connection_id)
    return present(connection, objects, can_delete_connection(user, connection))


def user_can_view_connected_object(user, object_type: str, object_id: int) -> bool:
    return get_visible_object(user, object_type, object_id) is not None


def create_connection(
    user, type_a: str, id_a: int, type_b: str, id_b: int, relation_type: str | None = None,
    origin: str = Origin.MANUAL,
) -> dict:
    if (type_a, id_a) == (type_b, id_b):
        raise ConnectionRuleError('Ein Objekt lässt sich nicht mit sich selbst verknüpfen.')
    pair = canonical_pair(type_a, type_b)
    if pair is None:
        raise ConnectionRuleError('Diese beiden Arten lassen sich nicht verknüpfen.')
    allowed_relations = ALLOWED_PAIRS[pair]
    relation = relation_type or allowed_relations[0]
    if relation not in allowed_relations:
        raise ConnectionRuleError('Diese Art der Verknüpfung ist für dieses Paar nicht möglich.')

    (source_type, source_id), (target_type, target_id) = (
        ((type_a, id_a), (type_b, id_b)) if pair == (type_a, type_b) else ((type_b, id_b), (type_a, id_a))
    )
    source = get_visible_object(user, source_type, source_id)
    target = get_visible_object(user, target_type, target_id)
    if source is None or target is None:
        # Bewusst dieselbe Antwort für „gibt es nicht“ und „gehört dir nicht“.
        raise NotFound(OBJECT_NOT_FOUND)
    if not (can_connect_object(user, source_type, source_id) and can_connect_object(user, target_type, target_id)):
        raise Forbidden(NOT_EDITABLE)

    for object_type, object_id in ((source_type, source_id), (target_type, target_id)):
        own = Connection.objects.filter(_touching(object_type, object_id), created_by=user)
        if own.count() >= MAX_CONNECTIONS_PER_OBJECT:
            raise ConnectionRuleError(f'Mehr als {MAX_CONNECTIONS_PER_OBJECT} Verknüpfungen sind nicht möglich.')

    if Connection.objects.filter(
        source_type=source_type, source_id=source_id, target_type=target_type, target_id=target_id
    ).exists():
        raise ConnectionRuleError('Diese Verknüpfung besteht bereits.', 409)
    try:
        with transaction.atomic():
            connection = Connection.objects.create(
                source_type=source_type,
                source_id=source_id,
                target_type=target_type,
                target_id=target_id,
                relation_type=relation,
                origin=origin,
                created_by=user,
            )
    except IntegrityError:  # zwei gleichzeitige Anfragen
        raise ConnectionRuleError('Diese Verknüpfung besteht bereits.', 409) from None
    return present(connection, {(source_type, source_id): source, (target_type, target_id): target}, True)


def ensure_automated_connection(user, type_a: str, id_a: int, type_b: str, id_b: int, relation_type: str) -> None:
    """Verbindung, die ein Ablauf selbst anlegt (Reisen V2 E11: Reiseausgabe → Buchung). Gleiche Paar- und
    Sichtbarkeitsregeln wie create_connection, aber idempotent und ohne das Limit für Verknüpfungen von Hand – eine
    lange Reise kann mehr als 50 übernommene Ausgaben haben. Schreibrecht auf beide Seiten wird nicht verlangt: der
    aufrufende Ablauf hat seine eigene, engere Regel (nur wer bezahlt hat) und bucht nur in die eigenen Finanzen."""
    pair = canonical_pair(type_a, type_b)
    if pair is None or relation_type not in ALLOWED_PAIRS[pair]:
        raise ConnectionRuleError('Diese beiden Arten lassen sich nicht verknüpfen.')
    (source_type, source_id), (target_type, target_id) = (
        ((type_a, id_a), (type_b, id_b)) if pair == (type_a, type_b) else ((type_b, id_b), (type_a, id_a))
    )
    if get_visible_object(user, source_type, source_id) is None or get_visible_object(user, target_type, target_id) is None:
        raise NotFound(OBJECT_NOT_FOUND)
    try:
        with transaction.atomic():
            Connection.objects.get_or_create(
                source_type=source_type, source_id=source_id, target_type=target_type, target_id=target_id,
                defaults={'relation_type': relation_type, 'origin': Origin.AUTOMATED, 'created_by': user},
            )
    except IntegrityError:  # gleichzeitig angelegt – dann besteht sie schon
        pass


def delete_connection(user, connection_id: int) -> None:
    """Löst nur den Zusammenhang — beide Objekte bleiben unverändert."""
    connection, _ = _visible_connection(user, connection_id)  # 404, wenn nicht beide Seiten sichtbar
    if not can_delete_connection(user, connection):
        raise Forbidden('Diese Verknüpfung kannst du nicht entfernen.')
    connection.delete()


def options_for(object_type: str, user=None, object_id: int | None = None) -> list[dict]:
    """Womit sich ein Typ verbinden lässt (Schritt 1 der Oberfläche). Mit Objekt-ID wird zuerst
    geprüft, ob der Nutzer dieses Objekt überhaupt verknüpfen darf (404/403)."""
    if user is not None and object_id is not None:
        _require_connectable(user, object_type, object_id)
    result = []
    for partner in partner_types(object_type):
        pair = canonical_pair(object_type, partner)
        result.append(
            {'type': partner, 'label': KINDS[partner].label, 'domain': KINDS[partner].domain,
             'relation_type': ALLOWED_PAIRS[pair][0]}
        )
    return result


def candidates_for(user, object_type: str, object_id: int, target_type: str, query: str = '') -> list[dict]:
    """Objekte des Zieltyps, die der Nutzer verknüpfen darf und die noch nicht mit
    diesem Objekt verbunden sind (Schritt 2). Gefiltert wird hier im Backend."""
    if canonical_pair(object_type, target_type) is None:
        raise ConnectionRuleError('Diese beiden Arten lassen sich nicht verknüpfen.')
    anchor = _require_connectable(user, object_type, object_id)
    kind = KINDS[target_type]
    queryset = kind.editable_for(user)
    if query:
        queryset = queryset.filter(**{f'{kind.title_field}__icontains': query})
    already = set()
    for connection in Connection.objects.filter(_touching(object_type, object_id)):
        other = (
            (connection.target_type, connection.target_id)
            if (connection.source_type, connection.source_id) == (object_type, object_id)
            else (connection.source_type, connection.source_id)
        )
        if other[0] == target_type:
            already.add(other[1])
    from connections.relevance import fits

    # Gerät ↔ Aufgabe: Pflegewörter zählen nicht, wenn die Aufgabe ein ANDERES Gerät nennt
    other_devices: tuple[str, ...] = ()
    if ObjectType.DEVICE in (object_type, target_type):
        device_id = object_id if object_type == ObjectType.DEVICE else None
        other_devices = tuple(
            name for pk, name in KINDS[ObjectType.DEVICE].editable_for(user).values_list('pk', 'name') if pk != device_id
        )
    rows = []
    for obj in queryset.exclude(pk__in=already).order_by('-pk')[:CANDIDATE_LIMIT]:
        devices = tuple(n for n in other_devices if target_type != ObjectType.DEVICE or n != getattr(obj, 'name', None))
        rows.append({**kind.summary(obj), 'fits': fits(object_type, anchor, target_type, obj, devices)})
    # Passendes zuerst (13.11.2026) – die Auswahl zeigt ohne Suche nur das; alles andere findet man über die Suche
    rows.sort(key=lambda row: not row['fits'])
    return rows


def find_orphans() -> list[int]:
    """IDs von Verbindungen, deren Objekt es nicht mehr gibt.

    Normalerweise räumt signals.py sofort auf. Waisen entstehen nur, wenn ein
    Objekt an den Signalen vorbei verschwindet (Raw-SQL, `_raw_delete`, ein
    direkter Eingriff in die Datenbank, Import älterer Daten)."""
    orphan_ids: set[int] = set()
    for key, kind in KINDS.items():
        for side in ('source', 'target'):
            referenced = set(
                Connection.objects.filter(**{f'{side}_type': key}).values_list(f'{side}_id', flat=True).distinct()
            )
            existing: set[int] = set()
            ids = list(referenced)
            for start in range(0, len(ids), 500):  # SQLite begrenzt die Zahl der Parameter
                chunk = ids[start : start + 500]
                existing.update(kind.base().filter(pk__in=chunk).values_list('pk', flat=True))
            missing = referenced - existing
            for start in range(0, len(missing), 500):
                chunk = list(missing)[start : start + 500]
                orphan_ids.update(
                    Connection.objects.filter(**{f'{side}_type': key, f'{side}_id__in': chunk}).values_list('pk', flat=True)
                )
    return sorted(orphan_ids)


def prune_orphans() -> int:
    """Löscht Verbindungen ohne Objekt; gibt die Anzahl zurück."""
    orphan_ids = find_orphans()
    for start in range(0, len(orphan_ids), 500):
        Connection.objects.filter(pk__in=orphan_ids[start : start + 500]).delete()
    return len(orphan_ids)
