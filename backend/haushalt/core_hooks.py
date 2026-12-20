"""Haushalt meldet sich bei `core` an (core/registry.py, docs/ARCHITECTURE.md § 3.1, 24.11.2026).

Der Code stand bis 24.11.2026 in core/onboarding_views.py und core/household_views.py; Verhalten unverändert.
"""

from __future__ import annotations

from django.db.models import Q

from core import registry


def has_user_data(user, personal) -> bool:
    from haushalt.models import FolderEntry, ShoppingItem, ShoppingTrip, Task, TaskCompletion

    checks = [
        ShoppingItem.objects.filter(Q(added_by=user) | Q(shopping_list__household__in=personal)),
        ShoppingTrip.objects.filter(Q(completed_by=user) | Q(household__in=personal)),
        TaskCompletion.objects.filter(Q(done_by=user) | Q(household__in=personal)),
        Task.objects.filter(Q(created_by=user) | Q(assigned_to=user) | Q(household__in=personal)),
        FolderEntry.objects.filter(Q(created_by=user) | Q(household__in=personal)),
    ]
    return any(query.exists() for query in checks)


def guide_steps(user, household) -> dict:
    from haushalt.models import FolderEntry, ShoppingItem, Task

    return {
        'haushalt': {
            'task': household is not None and Task.objects.filter(household=household).exists(),
            'shopping': household is not None and ShoppingItem.objects.filter(shopping_list__household=household).exists(),
            'folder': household is not None and FolderEntry.objects.filter(household=household).exists(),
        },
    }


def contract_sources(user, ids) -> list[dict]:
    """Öffentliche Schnittstelle des Haushaltsordners für Finanzen › Verträge & Abos (D27): Verträge aus Haushalten,
    in denen `user` erwachsenes Mitglied ist (Kind-Konten sehen den Ordner nicht). Beträge nur, wenn `user` sie sehen
    darf (services.can_see_cost) — sonst None. Nur lesend; geändert wird über die Haushalts-API."""
    from django.db.models import Count

    from core.models import HouseholdMembership
    from haushalt import services
    from haushalt.models import FolderEntry

    households = HouseholdMembership.objects.filter(user=user).exclude(role=HouseholdMembership.Role.CHILD_ACCOUNT).values('household_id')
    entries = FolderEntry.objects.filter(kind=FolderEntry.Kind.CONTRACT, household_id__in=households).annotate(files=Count('attachments'))
    if ids is not None:
        entries = entries.filter(pk__in=list(ids))
    result = []
    for entry in entries.order_by('name', 'pk'):
        visible = services.can_see_cost(entry, user)
        deadline = services.cancellation_deadline(entry)
        result.append({
            'id': entry.pk, 'name': entry.name, 'provider': entry.provider, 'category': entry.category,
            'status': services.contract_status(entry), 'stored_status': entry.status, 'billing_cycle': entry.billing_cycle,
            'cost': entry.cost if visible else None, 'cost_visible': visible,
            'next_cost': entry.next_cost if visible else None, 'next_cost_from': entry.next_cost_from if visible else None,
            'start_date': entry.start_date, 'end_date': entry.end_date, 'auto_renewal': entry.auto_renewal,
            'notice_deadline': deadline, 'reminder_day': services.reminder_lead_day(entry, deadline),
            'reminder_lead_days': entry.reminder_lead_days, 'attachment_count': entry.files, 'household_id': entry.household_id,
        })
    return result


def member_removed(household, user) -> None:
    from haushalt.services import remove_member_assignments

    remove_member_assignments(household, user)


def orphan_files(dry_run: bool) -> dict[str, int]:
    """Home Phase 07: Dateien von Haushaltsdokumenten ohne Datensatz (docs/home/HOME_DOCUMENT_SECURITY.md § 6)."""
    from core.files import private_storage

    from . import inventory

    return {'verwaiste Haushaltsdokumente (Dateien)': inventory.remove_orphans(private_storage(), dry_run=dry_run)}


def register() -> None:
    registry.register(registry.HAS_USER_DATA, has_user_data, order=20)
    registry.register(registry.GUIDE_STEPS, guide_steps, order=20)
    registry.register(registry.MEMBER_REMOVED, member_removed, order=20)
    registry.register(registry.CONTRACT_SOURCES, contract_sources, order=20)
    registry.register(registry.ORPHAN_FILES, orphan_files, order=20)
