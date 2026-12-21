# routes/kunden_routes.py

import csv
import io
import re
from decimal import Decimal, InvalidOperation

from flask import Blueprint, request, jsonify
from database import db
from models import Kunde, GruppenKunde, Gruppe, Standort, Druckvorlage, Leistung
from datetime import datetime, timezone

kunden_bp = Blueprint("kunden", __name__)


def _empty_to_none(value):
    if value is None:
        return None
    if isinstance(value, str) and value.strip() == "":
        return None
    return value


def _to_int_or_none(value):
    value = _empty_to_none(value)
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _to_float_or_none(value):
    value = _empty_to_none(value)
    if value is None:
        return None

    if isinstance(value, str):
        normalized = value.strip().replace(" ", "")
        # deutsche Eingabe erlauben: 1.234,56 -> 1234.56
        normalized = normalized.replace(".", "").replace(",", ".")
    else:
        normalized = value

    try:
        return float(normalized)
    except (TypeError, ValueError):
        return None

def decimal_value(raw):
        if raw is None:
            return None
        text = str(raw).strip().replace(" ", "").replace("€", "")
        if not text:
            return None
        text = text.replace(".", "").replace(",", ".") if text.count(".") and text.count(",") else text.replace(",", ".")
        try:
            return Decimal(text)
        except (InvalidOperation, ValueError):
            return None

def yes_value(raw):
        if raw is None:
            return 0
        normalized = str(raw).strip().lower()
        if normalized in {"0", "nein", "n", "no", "false", "falsch", "aus"}:
            return 0
        return 1 if normalized in {"1", "ja", "j", "yes", "true", "wahr", "an"} else 0

def therapieform_value(raw):
        if raw is None:
            return None
        text = str(raw).strip()
        if text.isdigit():
            return int(text)
        normalized = text.lower()
        for leistung in Leistung.query.all():
            if leistung.bezeichnung and leistung.bezeichnung.strip().lower() == normalized:
                return leistung.id
        if normalized in {"einzeltherapie", "einzel therapie"}:
            return 1
        if normalized in {"gruppentherapie", "gruppen therapie"}:
            return 2
        if normalized in {"supervision", "einzelsupervision"}:
            return 3
        if normalized in {"gruppensupervision", "gruppe supervision"}:
            return 4
        if normalized in {"coaching"}:
            return 5
        if normalized in {"gruppencaching", "gruppencoaching"}:
            return 6
        return None

def birthdate_value(raw):
        if raw is None:
            return None
        text = str(raw).strip()
        if not text:
            return None
        for date_format in ("%d.%m.%Y", "%d/%m/%Y", "%Y-%m-%d"):
            try:
                return datetime.strptime(text, date_format).strftime("%Y-%m-%d")
            except ValueError:
                continue
        return text

# --- Alle Kunden ---
@kunden_bp.get("/kunden")
def get_all_kunden():
    kunden = Kunde.query.order_by(Kunde.nachname).all()
    return jsonify([{
        "id": k.id,
        "nachname": k.nachname,
        "vorname": k.vorname,
        "email": k.email,
        "adresse": k.adresse,
        "plz": k.plz,
        "ort": k.ort,
        "tel": k.tel,
        "stundensatz": k.stundensatz,
        "kuerzel": k.kuerzel,
        "geschlecht": k.geschlecht,
        "gebdatum": k.gebdatum,
        "ust": k.ust,
        "standardtermintext": k.standardtermintext,
        "rechnungTextObenVorgabe": k.rechnungTextObenVorgabe,
        "rechnungTextUntenVorgabe": k.rechnungTextUntenVorgabe,
        "doku": k.doku,
        "standort_id": k.standort_id,
        "druckvorlage_id": k.druckvorlage_id,
        "therapieform": k.therapieform,
        "aktiv": k.aktiv,
        "svnr": k.svnr,
        "krankenkasse": k.krankenkasse,
        "diagnose": k.diagnose,
        "pdf_passwort": k.pdf_passwort,
        "pdf_passwort_hinweis": k.pdf_passwort_hinweis,
        "dauer_min": k.dauer_min
    } for k in kunden])

# --- aktive Kunden ---
@kunden_bp.get("/kunden/aktiv")
def get_aktive_kunden():
    kunden = Kunde.query.filter_by(aktiv=1).order_by(Kunde.nachname).all()
    return jsonify([{
        "id": k.id,
        "nachname": k.nachname,
        "vorname": k.vorname,
        "email": k.email,
        "adresse": k.adresse,
        "plz": k.plz,
        "ort": k.ort,
        "tel": k.tel,
        "stundensatz": k.stundensatz,
        "kuerzel": k.kuerzel,
        "geschlecht": k.geschlecht,
        "gebdatum": k.gebdatum,
        "ust": k.ust,
        "standardtermintext": k.standardtermintext,
        "rechnungTextObenVorgabe": k.rechnungTextObenVorgabe,
        "rechnungTextUntenVorgabe": k.rechnungTextUntenVorgabe,
        "doku": k.doku,
        "standort_id": k.standort_id,
        "druckvorlage_id": k.druckvorlage_id,
        "therapieform": k.therapieform,
        "aktiv": k.aktiv,
        "svnr": k.svnr,
        "krankenkasse": k.krankenkasse,
        "diagnose": k.diagnose,
        "pdf_passwort": k.pdf_passwort,
        "pdf_passwort_hinweis": k.pdf_passwort_hinweis,
        "dauer_min": k.dauer_min
    } for k in kunden])

# --- inaktive Kunden ---
@kunden_bp.get("/kunden/inaktiv")
def get_inaktive_kunden():      
    kunden = Kunde.query.filter_by(aktiv=0).order_by(Kunde.nachname).all()
    return jsonify([{
        "id": k.id,
        "nachname": k.nachname,
        "vorname": k.vorname,
        "email": k.email,
        "adresse": k.adresse,
        "plz": k.plz,
        "ort": k.ort,
        "tel": k.tel,
        "stundensatz": k.stundensatz,
        "kuerzel": k.kuerzel,
        "geschlecht": k.geschlecht,
        "gebdatum": k.gebdatum,
        "ust": k.ust,
        "standardtermintext": k.standardtermintext,
        "rechnungTextObenVorgabe": k.rechnungTextObenVorgabe,
        "rechnungTextUntenVorgabe": k.rechnungTextUntenVorgabe,
        "doku": k.doku,
        "standort_id": k.standort_id,
        "druckvorlage_id": k.druckvorlage_id,
        "therapieform": k.therapieform,
        "aktiv": k.aktiv,
        "svnr": k.svnr,
        "krankenkasse": k.krankenkasse,
        "diagnose": k.diagnose,
        "pdf_passwort": k.pdf_passwort,
        "pdf_passwort_hinweis": k.pdf_passwort_hinweis,
        "dauer_min": k.dauer_min
    } for k in kunden])

# --- Einzelner Kunde ---
@kunden_bp.get("/kunden/<int:id>")
def get_kunde(id):
    k = Kunde.query.get_or_404(id)
    return jsonify({
        "id": k.id,
        "nachname": k.nachname,
        "vorname": k.vorname,
        "email": k.email,
        "adresse": k.adresse,
        "plz": k.plz,
        "ort": k.ort,
        "tel": k.tel,
        "stundensatz": k.stundensatz,
        "kuerzel": k.kuerzel,
        "geschlecht": k.geschlecht,
        "gebdatum": k.gebdatum,
        "ust": k.ust,
        "standardtermintext": k.standardtermintext,
        "rechnungTextObenVorgabe": k.rechnungTextObenVorgabe,
        "rechnungTextUntenVorgabe": k.rechnungTextUntenVorgabe,
        "doku": k.doku,
        "standort_id": k.standort_id,
        "druckvorlage_id": k.druckvorlage_id,
        "therapieform": k.therapieform,
        "aktiv": k.aktiv,
        "svnr": k.svnr,
        "krankenkasse": k.krankenkasse,
        "diagnose": k.diagnose,
        "pdf_passwort": k.pdf_passwort,
        "pdf_passwort_hinweis": k.pdf_passwort_hinweis,
        "dauer_min": k.dauer_min
    })

# --- Kunden per CSV importieren ---
@kunden_bp.post("/kunden/import-csv")
def import_kunden_csv():
    uploaded = request.files.get("file")
    if not uploaded or not uploaded.filename:
        return jsonify({"error": "Keine CSV-Datei ausgewählt"}), 400

    try:
        text = uploaded.read().decode("utf-8-sig")
    except UnicodeDecodeError:
        return jsonify({"error": "Die CSV-Datei muss UTF-8 kodiert sein"}), 400

    try:
        sample = text[:8192]
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=";,\t")
        except csv.Error:
            dialect = csv.excel
        reader = csv.DictReader(io.StringIO(text), dialect=dialect)
        fieldnames = reader.fieldnames or []
    except Exception as exc:
        return jsonify({"error": f"CSV konnte nicht gelesen werden: {exc}"}), 400

    def header_name(field):
        aliases = {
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
        }[field]
        normalized = {str(name).strip().lower().rstrip(":").strip(): name for name in fieldnames}
        for alias in aliases:
            alias_key = str(alias).strip().lower().rstrip(":").strip()
            if alias_key in normalized:
                return normalized[alias_key]
        return None

    def value(row, field):
        column = header_name(field)
        if not column:
            return None
        raw = row.get(column)
        if raw is None:
            return None
        result = str(raw).strip()
        return result or None

    def clean_kuerzel(vorname, nachname):
        base = "".join(re.findall(r"[A-Za-zÄÖÜäöüß0-9]", f"{nachname or ''}{vorname or ''}"))
        return base[:12].upper() or None

    def active_value(raw):
        if raw is None:
            return 1
        normalized = str(raw).strip().strip('"\'').casefold()
        if normalized in {"0", "nein", "n", "no", "false", "falsch", "inaktiv", "nicht aktiv", "aus", "off"}:
            return 0
        if normalized in {"1", "ja", "j", "yes", "true", "wahr", "aktiv", "an", "on"}:
            return 1
        return 1

    def gender_value(raw):
        if raw is None:
            return None
        normalized = str(raw).strip().lower()
        if normalized in {"m", "männlich", "maennlich", "mann", "male"}:
            return "m"
        if normalized in {"w", "weiblich", "frau", "female"}:
            return "w"
        if normalized in {"d", "divers", "diverse"}:
            return "d"
        return None

    if not header_name("nachname"):
        return jsonify({"error": "CSV-Spalte 'Nachname' fehlt"}), 400

    standort = Standort.query.order_by(Standort.standard.desc(), Standort.id.asc()).first()
    druckvorlage = Druckvorlage.query.order_by(Druckvorlage.id.asc()).first()
    if not standort:
        return jsonify({"error": "Kein Standort in der Datenbank vorhanden"}), 400
    if not druckvorlage:
        druckvorlage = Druckvorlage(
            name="Standard",
            pfad="",
            kuerzel="STD",
            timestamp=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        )
        db.session.add(druckvorlage)
        db.session.flush()

    counts = {"eingefuegt": 0, "duplikate": 0, "uebersprungen": 0}
    errors = []
    now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    try:
        for line_number, row in enumerate(reader, start=2):
            vorname = value(row, "vorname")
            nachname = value(row, "nachname")
            kuerzel = value(row, "kuerzel") or clean_kuerzel(vorname, nachname)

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
                existing.vorname = value(row, "vorname")
                existing.nachname = value(row, "nachname")
                existing.adresse = value(row, "adresse")
                existing.ort = value(row, "ort")
                existing.plz = value(row, "plz")
                existing.email = value(row, "email")
                existing.tel = value(row, "tel")
                existing.aktiv = active_value(value(row, "aktiv"))
                existing.ust = yes_value(value(row, "ust"))
                existing.therapieform = therapieform_value(value(row, "bereich"))
                existing.geschlecht = gender_value(value(row, "geschlecht"))
                existing.gebdatum = birthdate_value(value(row, "gebdatum"))
                existing.stundensatz = decimal_value(value(row, "stundensatz"))
                existing.krankenkasse = value(row, "krankenkasse")
                existing.svnr = value(row, "svnr")
                existing.diagnose = value(row, "diagnose")
                existing.rechnungTextObenVorgabe = ""
                existing.rechnungTextUntenVorgabe = ""
                existing.changestamp = now
                counts["duplikate"] += 1
                continue

            kunde = Kunde(
                nachname=nachname,
                vorname=vorname,
                kuerzel=kuerzel,
                adresse=value(row, "adresse"),
                ort=value(row, "ort"),
                plz=value(row, "plz"),
                email=value(row, "email"),
                tel=value(row, "tel"),
                aktiv=active_value(value(row, "aktiv")),
                stundensatz=decimal_value(value(row, "stundensatz")),
                ust=yes_value(value(row, "ust")),
                therapieform=therapieform_value(value(row, "bereich")),
                geschlecht=gender_value(value(row, "geschlecht")),
                gebdatum=birthdate_value(value(row, "gebdatum")),
                krankenkasse=value(row, "krankenkasse"),
                svnr=value(row, "svnr"),
                diagnose=value(row, "diagnose"),
                rechnungTextObenVorgabe="",
                rechnungTextUntenVorgabe="",
                standort_id=standort.id,
                druckvorlage_id=druckvorlage.id,
                timestamp=now,
                changestamp=now,
            )
            db.session.add(kunde)
            counts["eingefuegt"] += 1

        db.session.commit()
    except Exception as exc:
        db.session.rollback()
        return jsonify({"error": f"Import fehlgeschlagen: {exc}"}), 500

    return jsonify({
        "message": "Kundenimport abgeschlossen",
        "counts": counts,
        "errors": errors[:20],
    })


# --- Kunde anlegen ---
@kunden_bp.post("/kunden")
def add_kunde():
    data = request.get_json()

    kuerzel = data.get("kuerzel")
    if not kuerzel:
        return jsonify({"success": False, "error": "Kürzel ist erforderlich"}), 400
    exists = Kunde.query.filter_by(kuerzel=kuerzel).first()
    if exists:
        return jsonify({"success": False, "error": "Kürzel bereits vergeben"}), 409

    standort_id = _to_int_or_none(data.get("standort_id"))
    if standort_id is None:
        return jsonify({"success": False, "error": "Standort ist erforderlich"}), 400

    druckvorlage_id = _to_int_or_none(data.get("druckvorlage_id"))
    if druckvorlage_id is None:
        return jsonify({"success": False, "error": "Druckvorlage ist erforderlich"}), 400

    k = Kunde(
        nachname=data["nachname"],
        vorname=data.get("vorname"),
        email=data.get("email"),
        adresse=data.get("adresse"),
        plz=data.get("plz"),
        ort=data.get("ort"),
        tel=data.get("tel"),
        stundensatz=_to_float_or_none(data.get("stundensatz")),
        kuerzel=kuerzel,
        geschlecht=data.get("geschlecht"),
        gebdatum=data.get("gebdatum"),
        ust=_to_int_or_none(data.get("ust", 0)) or 0,
        standardtermintext=data.get("standardtermintext"),
        rechnungTextObenVorgabe=data.get("rechnungTextObenVorgabe"),
        rechnungTextUntenVorgabe=data.get("rechnungTextUntenVorgabe"),
        doku=data.get("doku"),
        standort_id=standort_id,
        druckvorlage_id=druckvorlage_id,
        therapieform=_to_int_or_none(data.get("therapieform")),
        aktiv=_to_int_or_none(data.get("aktiv", 1)) or 1,
        svnr=data.get("svnr"),
        krankenkasse=data.get("krankenkasse"),
        diagnose=data.get("diagnose"),
        pdf_passwort=data.get("pdf_passwort"),
        pdf_passwort_hinweis=data.get("pdf_passwort_hinweis"),
        timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        dauer_min=_to_int_or_none(data.get("dauer_min"))
    )

    db.session.add(k)
    db.session.commit()
    return jsonify({"success": True, "id": k.id}), 201

# --- Kunde ändern ---
@kunden_bp.put("/kunden/<int:id>")
def update_kunde(id):
    k = Kunde.query.get_or_404(id)
    data = request.get_json()

    if "kuerzel" in data:
        kuerzel = data.get("kuerzel")
        if not kuerzel:
            return jsonify({"success": False, "error": "Kürzel ist erforderlich"}), 400
        if kuerzel != k.kuerzel:
            exists = Kunde.query.filter_by(kuerzel=kuerzel).first()
            if exists:
                return jsonify({"success": False, "error": "Kürzel bereits vergeben"}), 409

    for field in [
        "nachname","vorname","email","adresse","plz","ort","tel",
        "stundensatz","kuerzel","geschlecht","gebdatum","ust",
        "standardtermintext",
        "rechnungTextObenVorgabe","rechnungTextUntenVorgabe",
        "doku","standort_id","druckvorlage_id","therapieform","aktiv",
        "svnr","krankenkasse","diagnose","pdf_passwort","pdf_passwort_hinweis","dauer_min"
    ]:
        if field in data:
            if field == "stundensatz":
                setattr(k, field, _to_float_or_none(data[field]))
            elif field in {"ust", "standort_id", "druckvorlage_id", "therapieform", "aktiv", "dauer_min"}:
                setattr(k, field, _to_int_or_none(data[field]))
            else:
                setattr(k, field, data[field])

    # changestamp immer setzen
    k.changestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    db.session.commit()
    return jsonify({"success": True})

# --- Kunde löschen ---
@kunden_bp.delete("/kunden/<int:id>")
def delete_kunde(id):
    k = Kunde.query.get_or_404(id)
    from models import Termin, Rechnung, TermineRechnung
    # Alle zugehörigen Termine finden
    termine = Termin.query.filter_by(kunde_id=k.id).all()
    termin_ids = [t.id for t in termine]

    # Alle Zuordnungen in TermineRechnung löschen und Rechnungen sammeln
    rechnungs_ids = set()
    for termin_id in termin_ids:
        zuordnungen = TermineRechnung.query.filter_by(termin_id=termin_id).all()
        for z in zuordnungen:
            rechnungs_ids.add(z.rechnung_id)
            db.session.delete(z)

    # Alle Termine löschen
    for t in termine:
        db.session.delete(t)

    # Rechnungen löschen, die nur noch mit gelöschten Terminen verknüpft sind
    from models import Mahnung
    for rid in rechnungs_ids:
        # Prüfe, ob noch Zuordnungen zu anderen Terminen existieren
        rest = TermineRechnung.query.filter_by(rechnung_id=rid).count()
        if rest == 0:
            r = Rechnung.query.get(rid)
            if r:
                # Mahnungen zur Rechnung löschen
                Mahnung.query.filter_by(rechnung_id=rid).delete(synchronize_session=False)
                db.session.delete(r)

    db.session.delete(k)
    db.session.commit()
    return jsonify({"success": True})

# --- Kunden einer Gruppe ---
@kunden_bp.get("/kunden/<int:gruppe_id>/gruppe")
def get_kunden_einer_gruppe(gruppe_id):
    gruppe = Gruppe.query.get_or_404(gruppe_id)
    if getattr(gruppe, "offene_gruppe", 0) == 1:
        return jsonify([])

    kunden = (
        db.session.query(
            Kunde.id,
            Kunde.vorname,
            Kunde.nachname,
            Kunde.kuerzel,
            GruppenKunde.betrag
        )
        .join(GruppenKunde, GruppenKunde.kunde_id == Kunde.id)
        .filter(GruppenKunde.gruppe_id == gruppe_id)
        .all()
    )

    return jsonify([
        {
            "id": k.id,
            "vorname": k.vorname,
            "nachname": k.nachname,
            "kuerzel": k.kuerzel,
            "betrag": k.betrag
        }
        for k in kunden
    ])

# --- Gruppen eines Kunden ---
@kunden_bp.get("/kunden/<int:kunde_id>/gruppen")
def get_gruppen_eines_kunden(kunde_id):
    gruppen = (
        db.session.query(
            Gruppe.id,
            Gruppe.gruppenname,
            Gruppe.gruppenkuerzel,
            GruppenKunde.betrag
        )
        .join(GruppenKunde, GruppenKunde.gruppe_id == Gruppe.id)
        .filter(GruppenKunde.kunde_id == kunde_id)
        .all()
    )

    return jsonify([
        {
            "id": g.id,
            "gruppenname": g.gruppenname,
            "gruppenkuerzel": g.gruppenkuerzel,
            "betrag": g.betrag
        }
        for g in gruppen
    ])

# -------------------------------------------------
# Kunden-Gruppen für einen Kunden aktualisieren
# -------------------------------------------------
@kunden_bp.put("/kunden/<int:kunde_id>/gruppen")
def update_kunden_gruppen(kunde_id):
    """
    Erwartet JSON:
    {
        "gruppen_ids": [1, 2, 3]  # alle Gruppen, in denen der Kunde sein soll
    }
    """
    data = request.get_json()
    neue_gruppen_ids = set(data.get("gruppen_ids", []))

    # Aktuelle Gruppen des Kunden
    aktuelle_gruppen = {gk.gruppe_id for gk in GruppenKunde.query.filter_by(kunde_id=kunde_id).all()}

    # Gruppen hinzufügen, in denen Kunde noch nicht ist
    hinzuzufuegen = neue_gruppen_ids - aktuelle_gruppen
    for gruppe_id in hinzuzufuegen:
        db.session.add(GruppenKunde(kunde_id=kunde_id, gruppe_id=gruppe_id))

    # Gruppen entfernen, aus denen Kunde raus soll
    zu_entfernen = aktuelle_gruppen - neue_gruppen_ids
    if zu_entfernen:
        GruppenKunde.query.filter(
            GruppenKunde.kunde_id == kunde_id,
            GruppenKunde.gruppe_id.in_(zu_entfernen)
        ).delete(synchronize_session=False)

    db.session.commit()
    return jsonify({"success": True})