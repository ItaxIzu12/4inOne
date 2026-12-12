"""Planner Phase 07 (10.12.2026): Notizen – Speicherformat (Lumiknot-Markdown) mit Prüfung auf dem Server, sichere
Links, Konflikte über die Version, Archiv und Wiederherstellen, Ordner und Schlagwörter, Export als Markdown/Text,
Verknüpfungen und Isolation zwischen Personen (docs/planner/07-notes.md)."""

import logging

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from organisation.models import NoteFolder, PersonalNote, PersonalProject, Tag
from organisation.note_format import escape_markdown, markdown_to_text, safe_url

pytestmark = pytest.mark.django_db

NOTES = '/api/v1/organisation/notes/'
FOLDERS = '/api/v1/organisation/note-folders/'


def _user(name):
    return get_user_model().objects.create_user(username=f'{name}@example.com', email=f'{name}@example.com', password='irrelevant-1A')


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def anna():
    return _user('anna')


@pytest.fixture
def dora():
    return _user('dora')


@pytest.fixture
def api(anna):
    return _client(anna)


def _note(api, **data):
    response = api.post(NOTES, {'title': 'Plan', 'body': 'Text', **data}, format='json')
    assert response.status_code == 201, response.data
    return response.data


# ---------------------------------------------------------------------------
# Format und Bearbeiten
# ---------------------------------------------------------------------------


def test_new_notes_are_markdown_and_keep_formatting(api):
    body = '# Reise\n\nErst **packen**, dann _los_.\n\n- [x] Pass\n- [ ] Ticket\n\n1. eins\n2. zwei\n\n[Fahrplan](https://www.bahn.de)'
    note = _note(api, body=body)
    assert note['body_format'] == 'markdown'
    assert note['body'] == body
    assert note['version'] == 1


def test_edit_with_current_version_and_conflict_with_old_version(api):
    note = _note(api)
    first = api.patch(f'{NOTES}{note["id"]}/', {'body': 'neu', 'version': 1}, format='json')
    assert first.status_code == 200
    assert first.data['version'] == 2
    # zweiter Tab mit veraltetem Stand: nichts wird überschrieben
    stale = api.patch(f'{NOTES}{note["id"]}/', {'body': 'alt', 'version': 1}, format='json')
    assert stale.status_code == 409
    assert stale.data['current_version'] == 2
    assert PersonalNote.objects.get(pk=note['id']).body == 'neu'


def test_older_text_notes_stay_text_until_saved_as_markdown(api, anna):
    legacy = PersonalNote.objects.create(owner=anna, title='Alt', body='Sterne * bleiben', body_format=PersonalNote.Format.TEXT)
    assert api.get(f'{NOTES}{legacy.pk}/').data['body_format'] == 'text'
    saved = api.patch(f'{NOTES}{legacy.pk}/', {'body': 'Sterne \\* bleiben', 'body_format': 'markdown'}, format='json')
    assert saved.status_code == 200
    assert saved.data['body_format'] == 'markdown'


def test_empty_note_and_too_long_note_are_rejected(api):
    assert api.post(NOTES, {'title': '', 'body': '  '}, format='json').status_code == 400
    assert api.post(NOTES, {'title': 'x', 'body': 'a' * 50_001}, format='json').status_code == 400
    assert api.post(NOTES, {'title': 'x', 'body': 'a' * 50_000}, format='json').status_code == 201


# ---------------------------------------------------------------------------
# Sicherheit: Links, Steuerzeichen, HTML
# ---------------------------------------------------------------------------


@pytest.mark.parametrize('url', [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x',
    'file:///etc/passwd', '//evil.example', 'https://', 'java%0ascript:alert(1)',
])
def test_unsafe_links_are_rejected_on_the_server(api, url):
    response = api.post(NOTES, {'title': 'x', 'body': f'[klick]({url})'}, format='json')
    assert response.status_code == 400
    assert 'body' in response.data
    assert not PersonalNote.objects.exists()


def test_safe_link_schemes_are_accepted():
    for url in ('https://lumiknot.de/hilfe', 'http://example.org', 'mailto:anna@example.com', 'tel:+4930123456'):
        assert safe_url(url), url
    assert not safe_url('javascript:alert(1)')


def test_html_is_stored_as_text_and_control_characters_are_removed(api):
    note = _note(api, body='<img src=x onerror=alert(1)> <script>alert(1)</script>\u0007\u202e')
    stored = PersonalNote.objects.get(pk=note['id']).body
    assert stored == '<img src=x onerror=alert(1)> <script>alert(1)</script>'  # nur Text – die App rendert nie HTML
    assert '‮' not in stored


def test_escaped_brackets_are_not_links(api):
    # \[x\](javascript:…) ist Text, kein Link – darf gespeichert werden
    note = _note(api, body='\\[x\\](javascript:alert(1))')
    assert note['body'] == '\\[x\\](javascript:alert(1))'


def test_note_content_is_not_logged(api, caplog):
    secret = 'GeheimerInhalt-7781'
    with caplog.at_level(logging.DEBUG):
        _note(api, body=secret)
        api.post(NOTES, {'title': 'x', 'body': f'{secret} [x](javascript:1)'}, format='json')
    assert secret not in caplog.text


# ---------------------------------------------------------------------------
# Ordner, Schlagwörter, Favoriten
# ---------------------------------------------------------------------------


def test_folder_tags_and_favorite(api, anna):
    folder = api.post(FOLDERS, {'name': 'Reisen'}, format='json').data
    tag = Tag.objects.create(owner=anna, name='wichtig')
    note = _note(api, folder_id=folder['id'], tag_ids=[tag.pk], pinned=True)
    assert note['folder_id'] == folder['id']
    assert note['tag_ids'] == [tag.pk]
    assert note['pinned'] is True
    # Ordner löschen: Notiz bleibt, nur ohne Ordner
    assert api.delete(f'{FOLDERS}{folder["id"]}/').status_code == 204
    assert PersonalNote.objects.get(pk=note['id']).folder_id is None


def test_foreign_folder_tag_and_project_are_refused(api, dora):
    folder = NoteFolder.objects.create(owner=dora, name='Dora')
    tag = Tag.objects.create(owner=dora, name='dora')
    project = PersonalProject.objects.create(owner=dora, title='Doras Projekt')
    for field, value in (('folder_id', folder.pk), ('tag_ids', [tag.pk]), ('project_id', project.pk)):
        response = api.post(NOTES, {'title': 'x', 'body': 'y', field: value}, format='json')
        assert response.status_code == 400, field
    assert not PersonalNote.objects.exists()


# ---------------------------------------------------------------------------
# Archiv
# ---------------------------------------------------------------------------


def test_archive_hides_blocks_edits_and_restore_brings_back(api):
    note = _note(api)
    archived = api.post(f'{NOTES}{note["id"]}/archive/')
    assert archived.status_code == 200
    assert archived.data['archived_at']
    assert [n['id'] for n in api.get(NOTES).data] == []
    assert [n['id'] for n in api.get(NOTES, {'archived': '1'}).data] == [note['id']]
    blocked = api.patch(f'{NOTES}{note["id"]}/', {'body': 'neu'}, format='json')
    assert blocked.status_code == 400
    restored = api.post(f'{NOTES}{note["id"]}/restore/')
    assert restored.status_code == 200
    assert restored.data['archived_at'] is None
    assert [n['id'] for n in api.get(NOTES).data] == [note['id']]


def test_restore_drops_an_archived_folder(api, anna):
    folder = NoteFolder.objects.create(owner=anna, name='Alt')
    note = _note(api, folder_id=folder.pk)
    api.post(f'{NOTES}{note["id"]}/archive/')
    api.post(f'{FOLDERS}{folder.pk}/archive/')
    restored = api.post(f'{NOTES}{note["id"]}/restore/')
    assert restored.data['folder_id'] is None


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------


def test_export_markdown_and_text(api, anna):
    note = _note(api, title='Reise *Herbst*', body='## Plan\n\n- [x] **Pass**\n- [ ] [Karte](https://maps.example.org)')
    md = api.get(f'{NOTES}{note["id"]}/export/', {'as': 'md'})
    assert md.status_code == 200
    assert md['Content-Type'].startswith('text/markdown')
    assert 'attachment' in md['Content-Disposition']
    assert md['X-Content-Type-Options'] == 'nosniff'
    text = md.content.decode()
    assert text.startswith('# Reise \\*Herbst\\*\n\n## Plan')
    txt = api.get(f'{NOTES}{note["id"]}/export/', {'as': 'txt'})
    assert txt['Content-Type'].startswith('text/plain')
    plain = txt.content.decode()
    assert plain.startswith('Reise *Herbst*\n\nPlan')
    assert '[x] Pass' in plain
    assert 'Karte (https://maps.example.org)' in plain
    assert '**' not in plain
    legacy = PersonalNote.objects.create(owner=anna, title='', body='# kein Titel', body_format=PersonalNote.Format.TEXT)
    assert api.get(f'{NOTES}{legacy.pk}/export/', {'as': 'md'}).content.decode().startswith('\\# kein Titel')
    assert api.get(f'{NOTES}{note["id"]}/export/', {'as': 'pdf'}).status_code == 400


def test_markdown_helpers_roundtrip():
    assert escape_markdown('- a *b* [c]\n# x\n12. y') == '\\- a \\*b\\* \\[c\\]\n\\# x\n12\\. y'
    assert markdown_to_text(escape_markdown('- a *b* [c]\n# x\n12. y')) == '- a *b* [c]\n# x\n12. y'


# ---------------------------------------------------------------------------
# Isolation und Verknüpfungen
# ---------------------------------------------------------------------------


def test_other_people_cannot_see_edit_archive_or_export(api, dora):
    note = _note(api, body='privat')
    other = _client(dora)
    assert other.get(f'{NOTES}{note["id"]}/').status_code == 404
    assert other.patch(f'{NOTES}{note["id"]}/', {'body': 'x', 'version': 1}, format='json').status_code == 404
    assert other.post(f'{NOTES}{note["id"]}/archive/').status_code == 404
    assert other.get(f'{NOTES}{note["id"]}/export/', {'as': 'md'}).status_code == 404
    assert other.delete(f'{NOTES}{note["id"]}/').status_code == 404
    assert other.get(NOTES).data == []
    assert PersonalNote.objects.get(pk=note['id']).body == 'privat'


def test_note_connects_to_own_task_but_not_to_foreign_objects(api, anna, dora):
    note = _note(api, title='Packliste')
    task = api.post('/api/v1/organisation/tasks/', {'title': 'Koffer'}, format='json').data
    linked = api.post('/api/v1/connections/', {'source_type': 'NOTE', 'source_id': note['id'], 'target_type': 'TASK', 'target_id': task['id']}, format='json')
    assert linked.status_code == 201, linked.data
    listed = api.get('/api/v1/connections/', {'object_type': 'NOTE', 'object_id': note['id']}).data
    titles = [c['other']['title'] if 'other' in c else c['target']['title'] for c in listed]
    assert 'Koffer' in titles
    foreign = _client(dora).post('/api/v1/organisation/tasks/', {'title': 'Doras'}, format='json').data
    refused = api.post('/api/v1/connections/', {'source_type': 'NOTE', 'source_id': note['id'], 'target_type': 'TASK', 'target_id': foreign['id']}, format='json')
    assert refused.status_code in (400, 404)
    # Dora sieht Annas Notiz auch nicht über die Verknüpfungen
    assert _client(dora).get('/api/v1/connections/', {'object_type': 'NOTE', 'object_id': note['id']}).status_code in (403, 404)
