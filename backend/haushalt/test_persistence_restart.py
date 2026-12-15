"""Home Phase 11 – Use Case F: Haushaltsdaten überstehen Abmelden, erneutes Anmelden und einen Neustart des Servers.

Läuft gegen einen ECHTEN Serverprozess (`manage.py runserver`) mit eigener SQLite-Datei und eigenem Dokumentenordner im
Temp-Verzeichnis des Tests – nie gegen backend/db.sqlite3, private_media oder die Entwicklungsdatenbank. Anmeldung,
Abmeldung und CSRF laufen wie im Browser (Cookies, Header), nicht über force_authenticate.

Dauer etwa 30–60 s (Migrationen). Abschalten mit LUMIKNOT_SKIP_RESTART_TEST=1."""

import http.cookiejar
import json
import os
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[1]
PDF = b'%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Title (Rechnung Waschmaschine) >>\nendobj\n' + uuid.uuid4().bytes

pytestmark = pytest.mark.skipif(os.environ.get('LUMIKNOT_SKIP_RESTART_TEST') == '1', reason='abgeschaltet')


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


class Browser:
    """Minimaler Browser: Cookies, CSRF-Header, Bearer-Token wie das Angular-Frontend."""

    def __init__(self, base):
        self.base, self.access = base, None
        self.jar = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))

    def csrf(self):
        self.call('GET', '/api/v1/auth/csrf/')
        return next(c.value for c in self.jar if c.name == 'csrftoken')

    def call(self, method, path, body=None, *, raw=None, content_type=None, auth=True):
        headers = {'Accept': 'application/json'}
        data = None
        if raw is not None:
            data, headers['Content-Type'] = raw, content_type
        elif body is not None:
            data, headers['Content-Type'] = json.dumps(body).encode(), 'application/json'
        token = next((c.value for c in self.jar if c.name == 'csrftoken'), None)
        if token and method != 'GET':
            headers['X-CSRFToken'] = token
        if auth and self.access:
            headers['Authorization'] = f'Bearer {self.access}'
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with self.opener.open(request, timeout=30) as response:
                payload = response.read()
                return response.status, payload
        except urllib.error.HTTPError as error:
            return error.code, error.read()

    def json(self, method, path, body=None, expect=(200, 201)):
        status, payload = self.call(method, path, body)
        assert status in expect, (method, path, status, payload[:400])
        return json.loads(payload) if payload else None


class Server:
    def __init__(self, env):
        self.env, self.port, self.process = env, _free_port(), None

    @property
    def base(self):
        return f'http://127.0.0.1:{self.port}'

    def start(self):
        self.process = subprocess.Popen(
            [sys.executable, 'manage.py', 'runserver', f'127.0.0.1:{self.port}', '--noreload'],
            cwd=BACKEND, env=self.env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
        )
        deadline = time.time() + 60
        while time.time() < deadline:
            if self.process.poll() is not None:
                raise RuntimeError(self.process.stderr.read().decode()[-2000:])
            try:
                urllib.request.urlopen(f'{self.base}/api/v1/auth/csrf/', timeout=2)
                return
            except OSError:
                time.sleep(0.3)
        raise TimeoutError('Server startet nicht')

    def stop(self):
        if self.process and self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=20)


@pytest.fixture
def server_env(tmp_path):
    env = {
        **{k: v for k, v in os.environ.items() if not k.startswith(('DATABASE', 'DJANGO_SETTINGS'))},
        'DEBUG': 'True',
        'SECRET_KEY': 'restart-test-only',
        'ALLOWED_HOSTS': '127.0.0.1,localhost',
        'DATABASE_URL': f'sqlite:///{tmp_path / "restart.sqlite3"}',
        'PRIVATE_MEDIA_ROOT': str(tmp_path / 'private'),
        'FX_FETCH_ENABLED': 'False',
        'RATE_LIMIT_REGISTER': '100',
        'RATE_LIMIT_LOGIN': '100',
        'DJANGO_SETTINGS_MODULE': 'config.settings',
    }
    migrate = subprocess.run([sys.executable, 'manage.py', 'migrate', '--noinput'], cwd=BACKEND, env=env,
                             capture_output=True, timeout=300)
    assert migrate.returncode == 0, migrate.stderr.decode()[-2000:]
    return env


def _multipart(fields: dict, file_field: str, filename: str, content: bytes):
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\n'
                 f'Content-Type: application/pdf\r\n\r\n'.encode() + content + b'\r\n')
    parts.append(f'--{boundary}--\r\n'.encode())
    return b''.join(parts), f'multipart/form-data; boundary={boundary}'


def test_use_case_f_data_and_documents_survive_logout_login_and_restart(server_env):
    server = Server(server_env)
    server.start()
    try:
        b = Browser(server.base)
        b.csrf()
        account = {'email': 'persistenz@example.com', 'password': 'Lange-Passphrase-2026!', 'confirm_password':
                   'Lange-Passphrase-2026!', 'name': 'Petra Persistenz', 'accept_privacy': True}
        b.access = b.json('POST', '/api/v1/auth/register/', account, expect=(201,))['access']

        task = b.json('POST', '/api/v1/haushalt/aufgaben/', {'title': 'Bad putzen', 'recurrence_mode': 'kalender',
                                                             'rrule': 'FREQ=WEEKLY;BYDAY=MO'})
        list_id = b.json('POST', '/api/v1/haushalt/einkauf/listen/', {'name': 'Wocheneinkauf'})['id']
        b.json('POST', '/api/v1/haushalt/einkauf/eintraege/', {'name': 'Hafermilch', 'shopping_list': list_id})
        product = b.json('POST', '/api/v1/haushalt/vorraete/produkte/', {'name': 'Reis', 'unit': 'g', 'min_stock': '500'})
        b.json('POST', f'/api/v1/haushalt/vorraete/produkte/{product["id"]}/zugang/', {'amount': '1,5', 'unit': 'kg'})
        entry = b.json('POST', '/api/v1/haushalt/ordner/', {'kind': 'geraet', 'name': 'Waschmaschine', 'purchase_price': '649.00'})
        body, content_type = _multipart({'doc_type': 'rechnung'}, 'file', 'rechnung.pdf', PDF)
        status, payload = b.call('POST', f'/api/v1/haushalt/ordner/{entry["id"]}/anhaenge/', raw=body, content_type=content_type)
        assert status == 201, payload
        doc = json.loads(payload)

        # Abmelden: das bisherige Access-Token gilt sofort nicht mehr
        old_access = b.access
        status, _ = b.call('POST', '/api/v1/auth/logout/', {}, auth=False)
        assert status == 204
        assert b.call('GET', '/api/v1/haushalt/aufgaben/')[0] == 401
        assert old_access
    finally:
        server.stop()

    # Kontrollierter Neustart: neuer Prozess, dieselbe Datenbank, derselbe Dokumentenordner
    server = Server(server_env)
    server.start()
    try:
        b = Browser(server.base)
        b.csrf()
        b.access = b.json('POST', '/api/v1/auth/login/', {'email': account['email'], 'password': account['password']})['access']
        tasks = b.json('GET', '/api/v1/haushalt/aufgaben/')
        assert [t['title'] for t in tasks] == ['Bad putzen'] and tasks[0]['id'] == task['id']
        assert tasks[0]['recurrence_mode'] == 'kalender'
        shopping = b.json('GET', f'/api/v1/haushalt/einkauf/?liste={list_id}')
        assert [i['name'] for i in shopping['items']] == ['Hafermilch']
        stored = b.json('GET', f'/api/v1/haushalt/vorraete/produkte/{product["id"]}/')
        assert stored['total_text'] == '1500 g' and stored['stock_state'] == 'ok'
        item = b.json('GET', f'/api/v1/haushalt/ordner/{entry["id"]}/')
        assert item['name'] == 'Waschmaschine'
        status, content = b.call('GET', f'/api/v1/haushalt/ordner/{entry["id"]}/anhaenge/{doc["id"]}/?download=1')
        assert status == 200 and content == PDF  # Byte für Byte dieselbe Datei
        # Ohne Anmeldung bleibt das Dokument gesperrt
        anonymous = Browser(server.base)
        assert anonymous.call('GET', f'/api/v1/haushalt/ordner/{entry["id"]}/anhaenge/{doc["id"]}/?download=1')[0] == 401
    finally:
        server.stop()
