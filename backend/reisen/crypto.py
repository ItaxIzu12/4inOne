"""Verschlüsselung in Reisen – ein Schlüsselring-Muster für alle vertraulichen Werte (D32, docs/BORDKARTE_KONZEPT.md).

Je Zweck ein eigener Ableitungs-Kontext und eine eigene Schlüsselliste in den Einstellungen: der erste Schlüssel
verschlüsselt, alle weiteren sowie `SECRET_KEY` und seine Fallbacks entschlüsseln noch – ein Schlüsselwechsel macht
gespeicherte Werte nicht unlesbar. Die Kontexte sind Teil der gespeicherten Daten und dürfen sich nie ändern.

- BOARDING: Bordkarten-Codes und Buchungsnummern (Buchungscode + Name erlauben bei vielen Airlines das Umbuchen);
- DOCUMENTS: Dateien von Ausweisen und Visa.
"""

from __future__ import annotations

import base64
import hashlib
from dataclasses import dataclass

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings


@dataclass(frozen=True)
class Keyring:
    context: str
    setting: str

    def _fernet(self) -> MultiFernet:
        secrets = [*getattr(settings, self.setting, []), settings.SECRET_KEY, *getattr(settings, 'SECRET_KEY_FALLBACKS', [])]
        unique = dict.fromkeys(s for s in secrets if s)
        return MultiFernet([
            Fernet(base64.urlsafe_b64encode(hashlib.sha256(f'{self.context}:{s}'.encode()).digest())) for s in unique
        ])

    def encrypt_bytes(self, data: bytes) -> bytes:
        return self._fernet().encrypt(data)

    def decrypt_bytes(self, data: bytes) -> bytes | None:
        try:
            return self._fernet().decrypt(data)
        except (InvalidToken, ValueError):
            return None

    def encrypt_text(self, message: str) -> str:
        return self.encrypt_bytes(message.encode('utf-8')).decode('ascii')

    def decrypt_text(self, token: str) -> str | None:
        try:
            plain = self.decrypt_bytes(token.encode('ascii'))
        except UnicodeEncodeError:
            return None
        return None if plain is None else plain.decode('utf-8')


BOARDING = Keyring('4inone-bordkarte', 'BOARDING_PASS_KEYS')
DOCUMENTS = Keyring('lumiknot-reisedokument', 'TRAVEL_DOCUMENT_KEYS')
