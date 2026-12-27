"""Travel bleibt ohne optionale Integrationen vollständig nutzbar (docs/travel/TRAVEL_EXTENSION_ARCHITECTURE.md § 2).

Reisen und die Reise-Verknüpfungen öffnen selbst keine Netzverbindung und binden keine KI-Bibliothek ein.
Außenanbindungen laufen über `core` (Ortssuche, Wechselkurse, Push) bzw. den zentralen AI Service Adapter
`integrations/ai` (docs/AI_INTEGRATION.md § 0). Ein neuer Anbieter bekommt dort seinen Platz, nicht im Bereich.
"""

from __future__ import annotations

import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
CHECKED = ('reisen', 'connections')

# Netzwerk-Clients und KI-/OCR-Bibliotheken. `urllib.parse` (nur Text zerlegen) ist erlaubt.
FORBIDDEN = (
    'urllib.request', 'urllib3', 'requests', 'httpx', 'aiohttp', 'http.client', 'socket', 'smtplib', 'imaplib',
    'openai', 'anthropic', 'ollama', 'transformers', 'torch', 'pytesseract', 'easyocr', 'google.generativeai',
)


def _imports(path: Path) -> set[str]:
    names: set[str] = set()
    for node in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
        if isinstance(node, ast.Import):
            names.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            names.add(node.module)
            names.update(f'{node.module}.{alias.name}' for alias in node.names)
    return names


def _forbidden(name: str) -> bool:
    return any(name == bad or name.startswith(f'{bad}.') for bad in FORBIDDEN)


def _sources():
    for app in CHECKED:
        for path in (BACKEND / app).rglob('*.py'):
            if 'migrations' in path.parts or path.name.startswith('test') or '/tests/' in str(path):
                continue
            yield path


def test_travel_opens_no_network_connections_and_embeds_no_ai():
    found = {
        f'{path.relative_to(BACKEND)}: {name}'
        for path in _sources()
        for name in _imports(path)
        if _forbidden(name)
    }
    assert not found, 'Außenanbindung nur über core bzw. integrations/ai: ' + ', '.join(sorted(found))


def test_checker_finds_violations():
    assert _forbidden('urllib.request') and _forbidden('requests.adapters') and _forbidden('openai')
    assert not _forbidden('urllib.parse') and not _forbidden('requestsfoo')
