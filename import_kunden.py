import csv
import getpass
import os
import subprocess
import sys
import tkinter as tk
from tkinter import filedialog, messagebox, simpledialog
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from app import app
from database import db
from models.kunden import Kunde
from models.standorte import Standort
from models.druckvorlagen import Druckvorlage
from models.leistungen import Leistung
from config import use_passphrase_mode, verify_passphrase


COLUMN_ALIASES = {
    "vorname": ("vorname", "Vorname"),
    "kuerzel": ("kuerzel", "Kürzel", "Kuerzel"),
    "nachname": ("nachname", "Nachname"),
    "adresse": ("adresse", "straße und hausnummer", "Strasse und Hausnummer", "Straße und Hausnummer"),
    "ort": ("ort", "stadt", "Stadt"),
    "plz": ("plz", "PLZ"),
    "email": ("email", "e-mail", "E-Mail"),
    "tel": ("tel", "telefon", "Telefon"),
    "aktiv": ("aktiv", "Aktiv"),
    "stundensatz": ("stundensatz", "Stundensatz"),
    "ust": ("ust", "umsatzsteuerpflichtig", "Umsatzsteuerpflichtig"),
    "bereich": ("bereich", "Bereich", "therapieform", "Therapieform"),
    "geschlecht": ("geschlecht", "Geschlecht"),
    "gebdatum": ("geburtsdatum", "Geburtsdatum", "gebdatum"),
    "krankenkasse": ("krankenkasse", "Krankenkasse"),
    "svnr": ("svnr", "sozv", "sozialversicherungsnummer", "Sozialversicherungsnummer:", "Sozialversicherungsnummer", "sv nummer", "versichertennummer", "versicherungsnummer"),
    "diagnose": ("diagnose", "Diagnose"),
    "zusatztext": ("zusatztext rechnung", "Zusatztext Rechnung", "rechnungstextuntenvorgabe"),
}


def clean(value):
    if value is None:
        return None
    value = str(value).strip()
    return value or None


def normalize_header(value):
    return str(value or "").strip()


def get_column(fieldnames, field):
    aliases = COLUMN_ALIASES[field]
    normalized = {normalize_header(name).lower().rstrip(":").strip(): name for name in fieldnames}
    for alias in aliases:
        alias_key = str(alias).strip().lower().rstrip(":").strip()
        name = normalized.get(alias_key)
        if name:
            return name
    return None


def detect_active(value):
    if value is None:
        return 1
    normalized = str(value).strip().strip('"\'').casefold()
    if normalized in {"0", "nein", "n", "no", "false", "falsch", "inaktiv", "nicht aktiv", "aus", "off"}:
        return 0
    if normalized in {"1", "ja", "j", "yes", "true", "wahr", "aktiv", "an", "on"}:
        return 1
    return 1


def generate_kuerzel(vorname, nachname):
    import re

    base = "".join(re.findall(r"[A-Za-zÄÖÜäöüß0-9]", f"{nachname or ''}{vorname or ''}"))
    base = base[:12].upper()
    return base or None


def choose_csv_path():
    if sys.platform == "darwin":
        downloads = os.path.expanduser("~/Downloads")
        script = (
            'set defaultFolder to POSIX file "' + downloads.replace('"', '\\"') + '"\n'
            'try\n'
            '  set chosenFile to choose file with prompt "CSV-Datei mit Kunden auswählen" default location defaultFolder\n'
            '  return POSIX path of chosenFile\n'
            'on error number -128\n'
            '  return ""\n'
            'end try'
        )
        result = subprocess.run(
            ["osascript", "-e", script],
            capture_output=True,
            text=True,
        )
        return result.stdout.strip() if result.returncode == 0 else ""

    root = tk.Tk()
    root.withdraw()
    root.update()
    root.lift()
    root.attributes("-topmost", True)
    root.after(250, lambda: root.attributes("-topmost", False))
    path = filedialog.askopenfilename(
        parent=root,
        initialdir=os.path.expanduser("~/Downloads"),
        title="CSV-Datei mit Kunden auswählen",
        filetypes=[("CSV-Dateien", "*.csv"), ("Alle Dateien", "*")],
    )
    root.destroy()
    return path


def import_csv(csv_path):
    counts = {"eingefuegt": 0, "uebersprungen": 0, "duplikate": 0}
    errors = []

    with app.app_context():
        standort = Standort.query.order_by(Standort.standard.desc(), Standort.id.asc()).first()
        druckvorlage = Druckvorlage.query.order_by(Druckvorlage.id.asc()).first()
        if not standort:
            raise RuntimeError("In der Datenbank ist kein Standort vorhanden.")
        if not druckvorlage:
            druckvorlage = Druckvorlage(
                name="Standard",
                pfad="",
                kuerzel="STD",
                timestamp=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            )
            db.session.add(druckvorlage)
            db.session.flush()

        with open(csv_path, "r", encoding="utf-8-sig", newline="") as csv_file:
            sample = csv_file.read(8192)
            csv_file.seek(0)
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=";,\t")
            except csv.Error:
                dialect = csv.excel
            reader = csv.DictReader(csv_file, dialect=dialect)
            fieldnames = reader.fieldnames or []

            required = ("Kürzel", "Nachname")
            missing = []
            if not get_column(fieldnames, "kuerzel"):
                missing.append(required[0])
            if not get_column(fieldnames, "nachname"):
                missing.append(required[1])
            if missing:
                raise RuntimeError("Fehlende CSV-Spalten: " + ", ".join(missing))

            now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

            for line_number, row in enumerate(reader, start=2):
                def value(field):
                    column = get_column(fieldnames, field)
                    return clean(row.get(column)) if column else None

                vorname = value("vorname")
                nachname = value("nachname")
                kuerzel = value("kuerzel") or generate_kuerzel(vorname, nachname)

                if not nachname:
                    counts["uebersprungen"] += 1
                    errors.append(f"Zeile {line_number}: Nachname fehlt")
                    continue
                if not kuerzel:
                    counts["uebersprungen"] += 1
                    errors.append(f"Zeile {line_number}: Kürzel konnte nicht erzeugt werden")
                    continue

                existing = Kunde.query.filter_by(kuerzel=kuerzel).first()
                if existing:
                    existing.vorname = value("vorname")
                    existing.nachname = value("nachname")
                    existing.adresse = value("adresse")
                    existing.ort = value("ort")
                    existing.plz = value("plz")
                    existing.email = value("email")
                    existing.tel = value("tel")
                    existing.aktiv = detect_active(value("aktiv"))
                    existing.ust = yes_value(value("ust"))
                    existing.therapieform = therapieform_value(value("bereich"))
                    existing.geschlecht = gender_value(value("geschlecht"))
                    existing.gebdatum = birthdate_value(value("gebdatum"))
                    existing.stundensatz = decimal_value(value("stundensatz"))
                    existing.krankenkasse = value("krankenkasse")
                    existing.svnr = value("svnr")
                    existing.diagnose = value("diagnose")
                    existing.rechnungTextObenVorgabe = ""
                    existing.rechnungTextUntenVorgabe = ""
                    existing.changestamp = now
                    counts["duplikate"] += 1
                    continue

                kunde = Kunde(
                    nachname=nachname,
                    vorname=vorname,
                    kuerzel=kuerzel,
                    adresse=value("adresse"),
                    ort=value("ort"),
                    plz=value("plz"),
                    email=value("email"),
                    tel=value("tel"),
                    aktiv=detect_active(value("aktiv")),
                    stundensatz=decimal_value(value("stundensatz")),
                    ust=yes_value(value("ust")),
                    therapieform=therapieform_value(value("bereich")),
                    geschlecht=gender_value(value("geschlecht")),
                    gebdatum=birthdate_value(value("gebdatum")),
                    krankenkasse=value("krankenkasse"),
                    svnr=value("svnr"),
                    diagnose=value("diagnose"),
                    rechnungTextObenVorgabe="",
                    rechnungTextUntenVorgabe="",
                    standort_id=standort.id,
                    druckvorlage_id=druckvorlage.id,
                    timestamp=now,
                    changestamp=now,
                )
                db.session.add(kunde)
                counts["eingefuegt"] += 1

            try:
                db.session.commit()
            except Exception:
                db.session.rollback()
                raise

    return counts, errors


def ask_database_password():
    if sys.platform == "darwin":
        try:
            return getpass.getpass("Datenbankpasswort: ")
        except (EOFError, KeyboardInterrupt):
            return ""

    root = tk.Tk()
    root.withdraw()
    root.update()
    root.lift()
    root.attributes("-topmost", True)
    root.after(250, lambda: root.attributes("-topmost", False))

    password = simpledialog.askstring(
        "Datenbankpasswort",
        "Bitte das Datenbankpasswort eingeben:",
        show="*",
        parent=root,
    )

    root.destroy()
    return password


def decimal_value(value):
    if value is None:
        return None
    text = str(value).strip().replace(" ", "").replace("€", "")
    if not text:
        return None
    text = text.replace(",", ".")
    try:
        return Decimal(text)
    except (InvalidOperation, ValueError):
        return None


def yes_value(value):
    if value is None:
        return 0
    normalized = str(value).strip().lower()
    if normalized in {"0", "nein", "n", "no", "false", "falsch", "aus"}:
        return 0
    return 1 if normalized in {"1", "ja", "j", "yes", "true", "wahr", "an"} else 0


def therapieform_value(value):
    if value is None:
        return None
    text = str(value).strip()
    if text.isdigit():
        return int(text)
    normalized = text.lower()
    for leistung in Leistung.query.all():
        if leistung.bezeichnung and leistung.bezeichnung.strip().lower() == normalized:
            return leistung.id
    return None


def birthdate_value(value):
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    for date_format in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, date_format).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return text


def gender_value(value):
    if value is None:
        return None
    normalized = str(value).strip().lower()
    if normalized in {"m", "männlich", "maennlich", "mann", "male"}:
        return "m"
    if normalized in {"w", "weiblich", "frau", "female"}:
        return "w"
    if normalized in {"d", "divers", "diverse"}:
        return "d"
    return None


def main():
    csv_path = sys.argv[1] if len(sys.argv) > 1 else choose_csv_path()
    if not csv_path:
        return

    if use_passphrase_mode():
        password = ask_database_password()
        if not password:
            return
        if not verify_passphrase(password):
            messagebox.showerror("Import fehlgeschlagen", "Das Datenbankpasswort ist falsch.")
            return

    try:
        counts, errors = import_csv(csv_path)
    except Exception as exc:
        messagebox.showerror("Import fehlgeschlagen", str(exc))
        return

    detail = (
        f"Import abgeschlossen:\n\n"
        f"Neu eingefügt: {counts['eingefuegt']}\n"
        f"Bereits vorhandene Kürzel: {counts['duplikate']}\n"
        f"Übersprungene Zeilen: {counts['uebersprungen']}"
    )
    if errors:
        detail += "\n\n" + "\n".join(errors[:20])
    messagebox.showinfo("Kundenimport", detail)


if __name__ == "__main__":
    main()
