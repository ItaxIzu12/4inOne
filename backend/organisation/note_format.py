"""Speicherformat der Notizen (Planner Phase 07, docs/planner/07-notes.md § 2).

Notizen speichern **eingeschränktes Markdown** als Text („Lumiknot-Markdown“): Überschriften `#`–`###`, Absätze,
`**fett**`, `_kursiv_`, `- ` Aufzählung, `1. ` nummerierte Liste, `- [ ]`/`- [x]` Checkliste, `[Text](URL)` und
Backslash-Escapes. Es wird **nie HTML gespeichert oder ausgeliefert** – der Browser baut die Ansicht aus diesem Text
selbst (ohne innerHTML). Spitze Klammern bleiben gewöhnliche Zeichen.

Der Server bereinigt (Zeilenenden, Steuerzeichen, unsichtbare Richtungszeichen) und prüft (Länge, Link-Ziele). Ältere
Notizen im Format `text` sind Klartext und werden nicht als Markdown gelesen.
"""

import re

from rest_framework.exceptions import ValidationError

MAX_BODY = 50_000
ALLOWED_SCHEMES = ('http://', 'https://', 'mailto:', 'tel:')

# Steuerzeichen außer Tab und Zeilenumbruch, dazu Bidi-Steuerzeichen (Trojan-Source-artige Täuschung in Links)
_CONTROL = re.compile(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f‪-‮⁦-⁩]')
# [Text](Ziel) – Ziel ohne Leerraum; Escape „\]“ beendet keinen Linktext
_LINK = re.compile(r'(?<!\\)\]\(([^)\s]*)\)')


def clean_body(body: str) -> str:
    """Zeilenenden vereinheitlichen und unsichtbare Steuerzeichen entfernen – ohne den sichtbaren Inhalt zu ändern."""
    body = body.replace('\r\n', '\n').replace('\r', '\n')
    return _CONTROL.sub('', body)


def safe_url(url: str) -> bool:
    """Nur absolute Ziele mit erlaubtem Schema (Allowlist). Entspricht `isSafeUrl` im Frontend."""
    value = url.strip()
    lower = value.lower()
    if not lower.startswith(ALLOWED_SCHEMES):
        return False
    if lower.startswith(('http://', 'https://')):
        return len(value) > len(lower.split('//', 1)[0]) + 2 and len(value) <= 2000
    return len(value) <= 2000


def validate_body(body: str, fmt: str) -> str:
    body = clean_body(body)
    if len(body) > MAX_BODY:
        raise ValidationError({'body': f'Die Notiz ist zu lang (höchstens {MAX_BODY:,} Zeichen).'.replace(',', '.')})
    if fmt == 'markdown':
        for url in _LINK.findall(body):
            if not safe_url(url):
                raise ValidationError({'body': 'Links sind nur mit http, https, mailto oder tel erlaubt.'})
    return body


def escape_markdown(text: str) -> str:
    """Klartext so maskieren, dass er als Markdown gelesen wieder genau dieser Text ist (ältere Notizen, Titel)."""
    text = re.sub(r'([\\*_\[\]])', r'\\\1', text)
    def mark(m):
        lead, marker = m.group(1), m.group(2)
        return lead + (marker[:-2] + '\\. ' if marker[0].isdigit() else '\\' + marker)
    return re.sub(r'^(\s*)(#{1,6} |[-*+] |\d+\. )', mark, text, flags=re.M)


# ---------------------------------------------------------------------------------------------------- Export als Text

_ESCAPE = re.compile(r'\\([\\*_\[\]#()\-+.!`>])')


def markdown_to_text(body: str) -> str:
    """Lesbarer Klartext für den Export: Markierungen weg, Links als „Text (URL)“, Checklisten als [ ] / [x]."""
    lines = []
    for line in body.split('\n'):
        line = re.sub(r'^(\s*)#{1,3} ', r'\1', line)
        line = re.sub(r'^(\s*)[-*] \[( |x|X)\] ', lambda m: f'{m.group(1)}[{"x" if m.group(2).lower() == "x" else " "}] ', line)
        line = re.sub(r'^(\s*)[-*] ', r'\1• ', line)
        line = re.sub(r'(?<!\\)\[([^\]]*)\]\(([^)\s]*)\)', lambda m: m.group(1) if m.group(1) == m.group(2) else f'{m.group(1)} ({m.group(2)})', line)
        line = re.sub(r'(?<!\\)\*\*(.+?)(?<!\\)\*\*', r'\1', line)
        line = re.sub(r'(?<![\\\w])_(.+?)(?<!\\)_(?!\w)', r'\1', line)
        line = re.sub(r'(?<![\\*])\*(?!\*)(.+?)(?<![\\*])\*(?!\*)', r'\1', line)
        lines.append(_ESCAPE.sub(r'\1', line))
    return '\n'.join(lines)
