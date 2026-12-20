"""Prüfung hochgeladener Dateien (docs/SECURITY.md „File uploads“): Größe,
Typ am INHALT (Magic Bytes) statt am Dateinamen, bereinigter Anzeigename,
Speicher-Kontingent pro Person. Erlaubt sind nur Formate, die der Browser
nicht als aktive Inhalte ausführt (kein HTML/SVG)."""

import io
import re
import unicodedata
import zipfile
import zlib

from django.conf import settings
from django.core.files.storage import FileSystemStorage
from PIL import Image, ImageOps, UnidentifiedImageError



class PrivateStorage(FileSystemStorage):
    """Liest PRIVATE_MEDIA_ROOT bei jedem Zugriff statt einmal beim Import. Sonst landen Dateien aus Tests (die den
    Pfad auf ein Temp-Verzeichnis setzen) im echten privaten Speicher – seit 04.12.2026 behoben."""

    def __init__(self):
        super().__init__(base_url=None)

    @property
    def base_location(self):
        return str(settings.PRIVATE_MEDIA_ROOT)

    @property
    def location(self):
        import os

        return os.path.abspath(self.base_location)


def private_storage():
    """Private Ablage AUSSERHALB von MEDIA_ROOT und ohne URL: Dateien sind nie direkt erreichbar, nur über Endpunkte
    mit Rechteprüfung (docs/SECURITY.md). Als Funktion, damit Migrationen keinen rechnerspezifischen Pfad festschreiben.
    Seit 24.11.2026 hier statt in organisation/models.py (gemeinsam für Organisation und Haushalt)."""
    return PrivateStorage()


MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB je Datei
QUOTA = 500 * 1024 * 1024  # 500 MB je Person

# Typ → (Endungen, darf im Browser angezeigt werden)
ALLOWED = {
    'application/pdf': ({'pdf'}, True),
    'image/png': ({'png'}, True),
    'image/jpeg': ({'jpg', 'jpeg'}, True),
    'image/webp': ({'webp'}, True),
    'image/gif': ({'gif'}, True),
    'text/plain': ({'txt'}, False),
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ({'docx'}, False),
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ({'xlsx'}, False),
}
INLINE_TYPES = {t for t, (_, inline) in ALLOWED.items() if inline}

# Anhänge an Notizen (31.10.2026, Test für Fotos bei Gerät/Vertrag): nur Fotos und PDF, höchstens 10 je Notiz.
NOTE_TYPES = {'application/pdf', 'image/png', 'image/jpeg', 'image/webp'}
MAX_NOTE_FILES = 10

# Bilder werden neu gespeichert: ohne EXIF (GPS-Standort, Kamera, Aufnahmezeit), richtig gedreht, höchstens
# 4096 px an der langen Seite. Riesige Pixelmaße werden vor dem Dekodieren abgelehnt (Dekompressionsbomben).
REENCODE = {'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WEBP'}
MAX_PIXELS = 40_000_000
MAX_SIDE = 4096


def clean_image(upload, content_type: str) -> bytes | None:
    """Das Bild ohne Metadaten neu kodieren. None = kein gültiges Bild (oder zu groß)."""
    fmt = REENCODE[content_type]
    try:
        upload.seek(0)
        with Image.open(upload) as source:
            if source.format != fmt or source.width * source.height > MAX_PIXELS:
                return None
            source.load()
            image = ImageOps.exif_transpose(source)
            image.thumbnail((MAX_SIDE, MAX_SIDE))
            if fmt == 'JPEG' and image.mode not in ('RGB', 'L'):
                image = image.convert('RGB')
            out = io.BytesIO()
            # Ohne exif=/pnginfo=/icc_profile= schreibt Pillow keine Metadaten mit.
            options = {'quality': 88, 'optimize': True} if fmt in ('JPEG', 'WEBP') else {'optimize': True}
            image.save(out, fmt, **options)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None
    finally:
        upload.seek(0)
    return out.getvalue()


def shrink_to_webp(data: bytes, max_side: int) -> bytes | None:
    """Ein schon geprüftes Foto (aus `prepare_upload`, ohne Metadaten) auf höchstens `max_side` Pixel an der langen
    Seite verkleinern und als WebP speichern. Für Bilder, die oft und groß angezeigt, aber nie als Original gebraucht
    werden (Reise-Titelbilder, O16 vom 18.12.2026). None = nicht lesbar."""
    try:
        with Image.open(io.BytesIO(data)) as source:
            source.load()
            image = source if source.mode in ('RGB', 'RGBA', 'L', 'LA') else source.convert('RGBA')
            image.thumbnail((max_side, max_side))
            out = io.BytesIO()
            # Ohne exif=/icc_profile= schreibt Pillow keine Metadaten mit; method 4 = guter Kompromiss Größe/Zeit.
            image.save(out, 'WEBP', quality=82, method=4)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None
    return out.getvalue()


# Archive (Word/Excel sind ZIP): nie entpackt gespeichert, aber beim Prüfen geöffnet. Grenzen gegen Zip-Bomben und
# manipulierte Archive (docs/travel/TRAVEL_DOCUMENT_SECURITY.md § 3).
MAX_ARCHIVE_ENTRIES = 2000
MAX_ARCHIVE_UNPACKED = 100 * 1024 * 1024  # 100 MB entpackt
MAX_ARCHIVE_RATIO = 200  # entpackt/gepackt je Eintrag


def archive_is_safe(archive: zipfile.ZipFile) -> bool:
    """Keine Zip-Bombe, keine verschlüsselten Einträge, keine Pfade außerhalb des Archivs."""
    entries = archive.infolist()
    if len(entries) > MAX_ARCHIVE_ENTRIES:
        return False
    total = 0
    for info in entries:
        name = info.filename.replace('\\', '/')
        if name.startswith('/') or '..' in name.split('/') or ':' in name.split('/', 1)[0]:
            return False
        if info.flag_bits & 0x1:  # verschlüsselt
            return False
        total += info.file_size
        if total > MAX_ARCHIVE_UNPACKED:
            return False
        if info.compress_size and info.file_size / info.compress_size > MAX_ARCHIVE_RATIO:
            return False
    return True


# PDF: aktive Inhalte, die ein Betrachter ausführen oder nachladen könnte. Namen dürfen in PDF als #xx kodiert sein
# (/J#61vaScript); Objekt-Streams (/ObjStm) werden begrenzt entpackt und mitgeprüft.
PDF_ACTIVE = re.compile(rb'/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA|SubmitForm|ImportData)(?![A-Za-z0-9])')
PDF_NAME_ESCAPE = re.compile(rb'#([0-9A-Fa-f]{2})')
PDF_STREAM = re.compile(rb'<<(?:(?!>>).){0,400}?/ObjStm(?:(?!stream).)*?>>\s*stream\r?\n', re.DOTALL)
MAX_PDF_STREAMS = 200
MAX_PDF_UNPACKED = 20 * 1024 * 1024


def _pdf_names(data: bytes) -> bytes:
    return PDF_NAME_ESCAPE.sub(lambda m: bytes([int(m.group(1), 16)]), data)


def pdf_has_active_content(data: bytes) -> bool:
    """True, wenn das PDF Skripte, Startbefehle, eingebettete Dateien, Formular-Übermittlung oder XFA enthält – auch
    in Objekt-Streams. Prüft die Struktur am Text; ein PDF, das sich nicht entpacken lässt, gilt als verdächtig."""
    if PDF_ACTIVE.search(_pdf_names(data)):
        return True
    budget = MAX_PDF_UNPACKED
    for count, match in enumerate(PDF_STREAM.finditer(data)):
        if count >= MAX_PDF_STREAMS:
            return True
        end = data.find(b'endstream', match.end())
        if end == -1:
            return True
        raw = data[match.end():end]
        if b'/FlateDecode' not in match.group(0):
            unpacked = raw  # ungepackt: so prüfen, wie es ist
        else:
            try:
                unpacked = zlib.decompressobj().decompress(raw, budget + 1)
            except zlib.error:
                return True
        if len(unpacked) > budget:
            return True
        budget -= len(unpacked)
        if PDF_ACTIVE.search(_pdf_names(unpacked)):
            return True
    return False


def sniff(head: bytes, upload) -> str | None:
    """Erkennt den Typ am Dateianfang; None = nicht erlaubt."""
    if head.startswith(b'%PDF-'):
        return 'application/pdf'
    if head.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'image/png'
    if head.startswith(b'\xff\xd8\xff'):
        return 'image/jpeg'
    if head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return 'image/webp'
    if head[:6] in (b'GIF87a', b'GIF89a'):
        return 'image/gif'
    if head.startswith(b'PK\x03\x04'):
        # Office-Dokumente sind ZIP-Archive mit fester Struktur
        try:
            upload.seek(0)
            with zipfile.ZipFile(upload) as archive:
                if not archive_is_safe(archive):
                    return None
                names = set(archive.namelist())
        except zipfile.BadZipFile:
            return None
        finally:
            upload.seek(0)
        if 'word/document.xml' in names:
            return ALLOWED_KEYS['docx']
        if 'xl/workbook.xml' in names:
            return ALLOWED_KEYS['xlsx']
        return None
    if b'\x00' not in head:
        try:
            head.decode('utf-8')
        except UnicodeDecodeError:
            return None
        # Kein Markup: sonst könnte „Text“ im Browser als HTML gelesen werden
        if re.search(rb'<\s*(html|script|svg|!doctype)', head, re.IGNORECASE):
            return None
        return 'text/plain'
    return None


ALLOWED_KEYS = {
    'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}


def clean_name(raw: str) -> str:
    """Anzeigename ohne Pfad, Steuerzeichen und Header-Sonderzeichen."""
    name = raw.replace('\\', '/').rsplit('/', 1)[-1]
    name = unicodedata.normalize('NFC', name)
    name = ''.join(ch for ch in name if unicodedata.category(ch)[0] != 'C')
    name = re.sub(r'["<>|*?:;]', '_', name).strip(' .')
    return (name or 'Datei')[:160]


def matches_extension(name: str, content_type: str) -> bool:
    extension = name.rsplit('.', 1)[-1].lower() if '.' in name else ''
    return extension in ALLOWED[content_type][0]


class UploadRejected(ValueError):
    """Hochladen abgelehnt — die Meldung ist für Nutzer:innen gedacht."""


def prepare_upload(upload, allowed: set[str] | None = None) -> tuple[str, str, object]:
    """Gemeinsame Prüfung für alle Uploads (Notizen, Haushaltsordner): Größe, Typ am Inhalt, passende Endung,
    bereinigter Name; Fotos ohne Metadaten neu kodiert. Liefert (content_type, name, Inhalt zum Speichern)."""
    from django.core.files.base import ContentFile

    if upload is None:
        raise UploadRejected('Bitte eine Datei auswählen.')
    if upload.size > MAX_FILE_SIZE:
        raise UploadRejected('Die Datei ist größer als 10 MB.')
    head = upload.read(2048)
    upload.seek(0)
    content_type = sniff(head, upload)
    name = clean_name(upload.name or '')
    if content_type is None or not matches_extension(name, content_type):
        raise UploadRejected('Dieser Dateityp wird nicht unterstützt. Erlaubt sind PDF, Bilder (PNG, JPG, WebP, GIF), Text, Word und Excel.')
    if allowed is not None and content_type not in allowed:
        raise UploadRejected('Hier lassen sich Fotos (JPG, PNG, WebP) und PDF anhängen.')
    if content_type == 'application/pdf':
        upload.seek(0)
        risky = pdf_has_active_content(upload.read())
        upload.seek(0)
        if risky:
            # Nicht gespeichert = nicht in Umlauf: abgelehnte Dateien landen nie im Speicher (keine Quarantäne-Ablage)
            raise UploadRejected('Dieses PDF enthält aktive Inhalte (Skripte, eingebettete Dateien oder Formular-Aktionen) '
                                 'und wird aus Sicherheitsgründen nicht gespeichert. Speichere es als einfaches PDF oder Foto.')
    if content_type in REENCODE:
        cleaned = clean_image(upload, content_type)
        if cleaned is None:
            raise UploadRejected('Das Bild lässt sich nicht lesen oder ist zu groß (höchstens 40 Megapixel).')
        return content_type, name, ContentFile(cleaned)
    return content_type, name, upload
