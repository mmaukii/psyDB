from flask import Blueprint, Flask, render_template, request, redirect, url_for, render_template_string, jsonify, make_response, send_from_directory, session
import sqlite3
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from database import db
import os
import hashlib
import logging
import signal
import shutil
import threading
import subprocess
import sys
from logging.handlers import TimedRotatingFileHandler
from routes import kunden_bp, standorte_bp, termine_bp, rechnungen_bp, kalender_bp, gruppen_bp, gruppentermine_bp, gruppenkunden_bp ,  mahnungen_bp, programmvariablen_bp, dashboard_bp, druckvorlagen_bp, doku_bp, leistungen_bp
from routes.auswertung_routes import auswertung_bp
from services.backup_service import backup_sqlite_db
from services.programmvariablen_secret_service import encrypt_secret_value, is_sensitive_programmvariable
from config import DB_FILE, MAX_BACKUPS, set_passphrase, use_passphrase_mode, is_encryption_ready, verify_passphrase, is_passphrase_initialized, set_new_passphrase, should_force_passphrase_prompt, mark_passphrase_prompt_done  # <-- import aus ini
import time
from models import Rechnung, Mahnung, Termin, Kunde, Leistung, Druckvorlage, Standort

app = Flask(__name__)


def _build_secret_key():
    from config import config as app_config

    salt = app_config.get("security", "passphrase_salt", fallback="").strip()
    seed = f"psydb-session::{DB_FILE}::{salt}"
    return hashlib.sha256(seed.encode("utf-8")).hexdigest()


app.config["SECRET_KEY"] = _build_secret_key()
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(minutes=15)


def configure_logging(flask_app):
    # Hinweis: Konkrete Log-Ausgaben (info/warning/error) in den jeweiligen Ablaufen noch erganzen.
    handler = TimedRotatingFileHandler(
        "app.log",
        when="midnight",
        interval=1,
        backupCount=30,
        encoding="utf-8",
    )
    handler.setLevel(logging.INFO)
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))

    if not any(isinstance(existing_handler, TimedRotatingFileHandler) for existing_handler in flask_app.logger.handlers):
        flask_app.logger.addHandler(handler)
    flask_app.logger.setLevel(logging.INFO)


configure_logging(app)

PASSPHRASE_INACTIVITY_TIMEOUT = timedelta(minutes=15)


def _passphrase_activity_key():
    return "passphrase_last_activity"


def _touch_passphrase_activity():
    session[_passphrase_activity_key()] = datetime.now(timezone.utc).timestamp()
    session.permanent = True


def _passphrase_activity_expired():
    last_activity = session.get(_passphrase_activity_key())
    if last_activity is None:
        return True

    try:
        last_activity = float(last_activity)
    except (TypeError, ValueError):
        return True

    last_seen = datetime.fromtimestamp(last_activity, tz=timezone.utc)
    return datetime.now(timezone.utc) - last_seen >= PASSPHRASE_INACTIVITY_TIMEOUT


def _redirect_to_unlock():
    return redirect(url_for("unlock", next=request.full_path.rstrip("?")))


def _mark_redirect_as_unlocked(target_url):
    parsed = urlsplit(target_url)
    query_items = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query_items["unlocked"] = "1"
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(query_items), parsed.fragment))


@app.before_request
def require_unlock():
    if not use_passphrase_mode():
        return
    if request.path in ("/unlock", "/api/activity"):
        return
    if is_encryption_ready() and not should_force_passphrase_prompt():
        if not _passphrase_activity_expired():
            _touch_passphrase_activity()
            return
    if request.path.startswith("/static/"):
        return
    if request.path in ("/favicon.ico", "/psyDB.ico"):
        return
    if request.path.startswith("/api/"):
        return jsonify({"error": "Passwort abgelaufen. Bitte erneut entsperren."}), 401
    return _redirect_to_unlock()

# SQLAlchemy konfigurieren
app.config["SQLALCHEMY_DATABASE_URI"] = f"sqlite:///{DB_FILE}"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db.init_app(app)


def migrate_rechnungsnr_to_text_if_needed():
    """Migriert rechnungsnr auf TEXT, damit führende Nullen erhalten bleiben."""
    conn = sqlite3.connect(DB_FILE)
    try:
        cur = conn.cursor()
        cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='rechnungen'")
        if not cur.fetchone():
            return

        cur.execute("PRAGMA table_info(rechnungen)")
        columns = cur.fetchall()
        rechnungsnr_info = next((col for col in columns if col[1] == "rechnungsnr"), None)
        if not rechnungsnr_info:
            return

        rechnungsnr_type = str(rechnungsnr_info[2] or "").strip().lower()
        if "text" in rechnungsnr_type or "char" in rechnungsnr_type:
            return

        cur.execute("PRAGMA foreign_keys=OFF")
        conn.execute("BEGIN")

        cur.execute(
            """
            CREATE TABLE rechnungen_new (
                id INTEGER NOT NULL PRIMARY KEY,
                datum VARCHAR,
                betrag FLOAT,
                rechnungsnr TEXT UNIQUE,
                bezahlt INTEGER,
                rechnungTextOben VARCHAR,
                rechnungTextUnten VARCHAR,
                kommentar VARCHAR,
                timestamp VARCHAR,
                changestamp VARCHAR,
                zahlungsziel_tage INTEGER,
                zahlungsverweis VARCHAR
            )
            """
        )

        cur.execute(
            """
            SELECT
                id, datum, betrag, rechnungsnr, bezahlt,
                rechnungTextOben, rechnungTextUnten, kommentar,
                timestamp, changestamp, zahlungsziel_tage, zahlungsverweis
            FROM rechnungen
            """
        )
        rows = cur.fetchall()

        insert_sql = (
            "INSERT INTO rechnungen_new "
            "(id, datum, betrag, rechnungsnr, bezahlt, rechnungTextOben, rechnungTextUnten, kommentar, "
            "timestamp, changestamp, zahlungsziel_tage, zahlungsverweis) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
        )

        for row in rows:
            nr = row[3]
            nr_text = None
            if nr is not None:
                nr_text = str(nr).strip()
                if nr_text.isdigit() and len(nr_text) < 5:
                    nr_text = nr_text.zfill(5)

            cur.execute(insert_sql, (
                row[0], row[1], row[2], nr_text, row[4],
                row[5], row[6], row[7], row[8], row[9], row[10], row[11]
            ))

        cur.execute("DROP TABLE rechnungen")
        cur.execute("ALTER TABLE rechnungen_new RENAME TO rechnungen")

        conn.commit()
        cur.execute("PRAGMA foreign_keys=ON")
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def migrate_leistungen_add_ust_if_needed():
    """Ergänzt leistungen.ust (0/1), falls die Spalte in einer bestehenden DB noch fehlt."""
    conn = sqlite3.connect(DB_FILE)
    try:
        cur = conn.cursor()
        cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='leistungen'")
        if not cur.fetchone():
            return

        cur.execute("PRAGMA table_info(leistungen)")
        columns = cur.fetchall()
        has_ust = any(col[1] == "ust" for col in columns)
        if has_ust:
            return

        cur.execute("ALTER TABLE leistungen ADD COLUMN ust INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def migrate_kunden_add_tel_if_needed():
    """Ergänzt kunden.tel, falls die Spalte in einer bestehenden DB noch fehlt."""
    conn = sqlite3.connect(DB_FILE)
    try:
        cur = conn.cursor()
        cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='kunden'")
        if not cur.fetchone():
            return

        cur.execute("PRAGMA table_info(kunden)")
        columns = cur.fetchall()
        has_tel = any(col[1] == "tel" for col in columns)
        if has_tel:
            return

        cur.execute("ALTER TABLE kunden ADD COLUMN tel VARCHAR")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def migrate_gruppen_add_offene_gruppe_if_needed():
    """Ergaenzt gruppen.offene_gruppe (0/1), falls die Spalte in einer bestehenden DB noch fehlt."""
    conn = sqlite3.connect(DB_FILE)
    try:
        cur = conn.cursor()
        cur.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='gruppen'")
        if not cur.fetchone():
            return

        cur.execute("PRAGMA table_info(gruppen)")
        columns = cur.fetchall()
        has_offene_gruppe = any(col[1] == "offene_gruppe" for col in columns)
        if has_offene_gruppe:
            return

        cur.execute("ALTER TABLE gruppen ADD COLUMN offene_gruppe INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

with app.app_context():
    db.create_all()
    migrate_rechnungsnr_to_text_if_needed()
    migrate_leistungen_add_ust_if_needed()
    migrate_kunden_add_tel_if_needed()
    migrate_gruppen_add_offene_gruppe_if_needed()
    # Initiale Programmvariablen einfügen, falls nicht vorhanden
    from models import Programmvariable
    from models import Standort
    # Dummy-Standort anlegen, falls keiner existiert
    if not Standort.query.first():
        dummy = Standort(
            name='Dummy',
            adresse='xx',
            plz='xx',
            ort='xx',
            email='dummy@example.com',
            kuerzel='XX',
            bic='xx',
            iban='xx',
            kontoName='dummy',
            bankname='dummy',
            timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            standard=1
        )
        db.session.add(dummy)
        db.session.commit()
    programmvariable_defaults = [
        {'name': 'webdav_pfad', 'wert': '', 'bezeichnung': 'Pfad für Webdav', 'sort': 503, 'checkbox': False},
        {'name': 'webdav_user', 'wert': '', 'bezeichnung': 'WebDAV Benutzer', 'sort': 504, 'checkbox': False},
        {'name': 'termine_kalender', 'wert': '', 'bezeichnung': 'Webdav Kalender für Termine', 'sort': 501, 'checkbox': False},
        {'name': 'andere_kalender', 'wert': '', 'bezeichnung': 'weitere Webdav Kalender, bei mehreren mit ";" trennen', 'sort': 502, 'checkbox': False},
        {'name': 'kalender_sync', 'wert': '0', 'bezeichnung': 'Kalender synchronisieren?', 'sort': 520, 'checkbox': True},
        {'name': 'kalender_sync_art', 'wert': '0', 'bezeichnung': 'Ereignisse auch vom online Kalender holen (ansonsten wird nur nach online Kalender geschrieben)', 'sort': 505, 'checkbox': True},
        {'name': 'kalender_sync_nur_zum_server', 'wert': '1', 'bezeichnung': 'Kalender nur zum Server synchronisieren', 'sort': 522, 'checkbox': True},
        {'name': 'kalender_sync_abfragen', 'wert': '0', 'bezeichnung': 'Fragen bevor Änderung vom Onlinekalender übernommen werden', 'sort': 550, 'checkbox': True},
        {'name': 'kalender_sync_beim_start', 'wert': '1', 'bezeichnung': 'Kalender beim Programmstart automatisch synchronisieren', 'sort': 551, 'checkbox': True},
        {'name': 'letzte_kalender_sync', 'wert': '', 'bezeichnung': None, 'sort': None, 'checkbox': False},

        {'name': 'zahlungsziel_tage_rechnung', 'wert': '14', 'bezeichnung': 'Zahlungsziel Tage für Rechnungen', 'sort': 100, 'checkbox': False},
        {'name': 'zahlungsziel_tage_mahnung', 'wert': '14', 'bezeichnung': 'Zahlungsziel Tage für Mahnungen', 'sort': 101, 'checkbox': False},
        {'name': 'mahnspesen', 'wert': '5', 'bezeichnung': 'Mahnspesen', 'sort': 102, 'checkbox': False},
        {'name': 'verzugszinsen_proz', 'wert': '4', 'bezeichnung': 'Verzugszinsen in %', 'sort': 103, 'checkbox': False},

        {'name': 'rechnung_text_oben', 'wert': 'Sehr geehrte Damen und Herren,\nanbei erhalten Sie Ihre aktuelle Rechnung.', 'bezeichnung': 'Standardtext Rechnung oben', 'sort': 100, 'checkbox': False},
        {'name': 'rechnung_text_unten', 'wert': 'Bitte bei der Überweisung die Rechnungsnummer als Verwendungszweck angeben.\n\nVielen Dank für Ihr Vertrauen.\n', 'bezeichnung': 'Standardtext Rechnung unten', 'sort': 101, 'checkbox': False},
        {'name': 'email_text_nach_anrede', 'wert': 'anbei erhalten Sie Ihre aktuelle Rechnung als PDF.', 'bezeichnung': 'Standardtext E-Mail nach Anrede', 'sort': 110, 'checkbox': False},
        {'name': 'rechnung_text_email', 'wert': 'anbei die letzte Rechnung.', 'bezeichnung': 'Text nach Anrede in Rechnungsmail', 'sort': 103, 'checkbox': False},
        {'name': 'mahnung_text_email', 'wert': 'anbei die Mahnung für die Rechnung wie im Betreff angeführt.\n', 'bezeichnung': 'Text nach Anrede in Mahnungsmail', 'sort': 103, 'checkbox': False},
        {'name': 'mahnung1_text_oben', 'wert': 'Sehr geehrte Damen und Herren,\nwir erinnern Sie höflich an die offene Forderung aus unserer Rechnung.', 'bezeichnung': 'Standardtext Mahnung 1 oben', 'sort': 120, 'checkbox': False},
        {'name': 'mahnung1_text_unten', 'wert': 'Bitte überweisen Sie den fälligen Betrag zeitnah. Vielen Dank für Ihre Zusammenarbeit.', 'bezeichnung': 'Standardtext Mahnung 1 unten', 'sort': 121, 'checkbox': False},
        {'name': 'mahnung2_text_oben', 'wert': 'Sehr geehrte Damen und Herren,\nwir möchten Sie noch einmal freundlich auf die offene Forderung hinweisen.', 'bezeichnung': 'Standardtext Mahnung 2 oben', 'sort': 122, 'checkbox': False},
        {'name': 'mahnung2_text_unten', 'wert': 'Bitte begleichen Sie die offene Summe unverzüglich, damit weitere Schritte vermieden werden.', 'bezeichnung': 'Standardtext Mahnung 2 unten', 'sort': 123, 'checkbox': False},

        {'name': 'standard_mail_versand_adresse', 'wert': '', 'bezeichnung': 'Standard mail Versand Adresse', 'sort': 200, 'checkbox': False},
        {'name': 'rechnungsnummer_jahr_vorne', 'wert': '1', 'bezeichnung': 'Jahreszahl bei Rechnungsnummer vorne', 'sort': 201, 'checkbox': True},
        {'name': 'auto_kuerzel_kunden', 'wert': '1', 'bezeichnung': 'Kürzel bei Kunden automatisch erstellen', 'sort': 322, 'checkbox': True},
        {'name': 'rechnungs_pfad', 'wert': '', 'bezeichnung': 'Ordner für automatische Rechnungsablage bei email-Versand (absolut oder relativ). Wenn leer keine Ablage', 'sort': 301, 'checkbox': False},
        {'name': 'pdf_ausgabe_verschluesseln', 'wert': '1', 'bezeichnung': 'PDF Ausgaben verschlüsseln (Rechnungen und Mahnungen)', 'sort': 302, 'checkbox': True},
        {'name': 'pdf_owner_password', 'wert': 'pggRech', 'bezeichnung': 'PDF Zweitpasswort (Owner)', 'sort': 304, 'checkbox': False},
        {'name': 'max_backups', 'wert': '10', 'bezeichnung': 'Maximale Backups', 'sort': 303, 'checkbox': False},
        {'name': 'logo_file', 'wert': '/static/firmen_neu.png', 'bezeichnung': 'Pfad zur Logodatei', 'sort': 330, 'checkbox': False},

        {'name': 'db_passphrase_set', 'wert': '0', 'bezeichnung': 'DB Passwort gesetzt (0/1)', 'sort': None, 'checkbox': False},
        {'name': 'db_passphrase_check', 'wert': '', 'bezeichnung': 'DB Passwort Prüftoken', 'sort': None, 'checkbox': False},
    ]

    for defaults in programmvariable_defaults:
        programmvariable = Programmvariable.query.filter_by(name=defaults['name']).first()
        if not programmvariable:
            initial_wert = defaults['wert']
            if is_sensitive_programmvariable(defaults['name']):
                initial_wert = encrypt_secret_value(initial_wert)

            programmvariable = Programmvariable(
                name=defaults['name'],
                wert=initial_wert,
                bezeichnung=defaults['bezeichnung'],
                sort=defaults['sort'],
                checkbox=defaults['checkbox'],
            )
            db.session.add(programmvariable)
            continue

        if not programmvariable.bezeichnung and defaults['bezeichnung'] is not None:
            programmvariable.bezeichnung = defaults['bezeichnung']
        if programmvariable.sort is None and defaults['sort'] is not None:
            programmvariable.sort = defaults['sort']
        if programmvariable.checkbox is None:
            programmvariable.checkbox = defaults['checkbox']

        if is_sensitive_programmvariable(defaults['name']) and programmvariable.wert:
            encrypted_value = encrypt_secret_value(programmvariable.wert)
            if encrypted_value != programmvariable.wert:
                programmvariable.wert = encrypted_value

    if not Leistung.query.first():
        standard_leistungen = [
            {'id': 1, 'value': 1, 'bezeichnung': 'Einzeltherapie', 'dauer_min': 52, 'betrag': 80, 'ust': 0, 'gruppe': 0},
            {'id': 2, 'value': 2, 'bezeichnung': 'Paartherapie', 'dauer_min': 60, 'betrag': 120, 'ust': 0, 'gruppe': 0},
            {'id': 3, 'value': 3, 'bezeichnung': 'Familientherapie', 'dauer_min': 75, 'betrag': 140, 'ust': 0, 'gruppe': None},
            {'id': 4, 'value': 4, 'bezeichnung': 'Gruppentherapie', 'dauer_min': 90, 'betrag': 50, 'ust': 0, 'gruppe': 1},
            {'id': 5, 'value': 5, 'bezeichnung': 'Einzelsupervision', 'dauer_min': 55, 'betrag': 90, 'ust': 0, 'gruppe': None},
            {'id': 6, 'value': 6, 'bezeichnung': 'Gruppensupervision', 'dauer_min': 90, 'betrag': 60, 'ust': 0, 'gruppe': 1},
            {'id': 7, 'value': 7, 'bezeichnung': 'Einzelselbsterfahrung', 'dauer_min': 50, 'betrag': 80, 'ust': 0, 'gruppe': None},
            {'id': 8, 'value': 8, 'bezeichnung': 'Gruppenselbsterfahrung', 'dauer_min': 90, 'betrag': 50, 'ust': 0, 'gruppe': 1},
            {'id': 9, 'value': 9, 'bezeichnung': 'Coaching', 'dauer_min': 60, 'betrag': 100, 'ust': 0, 'gruppe': None},
        ]
        db.session.add_all(Leistung(**leistung) for leistung in standard_leistungen)

    # Standard-Druckvorlage anlegen, falls keine existiert
    if not Druckvorlage.query.first():
        standardvorlage = Druckvorlage(
            name='Standard',
            pfad='',
            kuerzel='STD',
            timestamp=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        )
        db.session.add(standardvorlage)
    
    db.session.commit()
    
    # Initialisiere WebDAV-Konfiguration
    from config import init_webdav_config
    init_webdav_config()



seiten_bp = Blueprint("seiten", __name__)


@app.route("/unlock", methods=["GET", "POST"])
def unlock():
    setup_mode = not is_passphrase_initialized()
    if request.method == "POST":
        passphrase = request.form.get("passphrase", "")
        confirm = request.form.get("passphrase_confirm", "")
        if setup_mode:
            if not passphrase:
                return render_template("unlock.html", error="Passwort erforderlich", setup_mode=setup_mode)
            if passphrase != confirm:
                return render_template("unlock.html", error="Passwörter stimmen nicht überein", setup_mode=setup_mode)
            set_new_passphrase(passphrase)
            _touch_passphrase_activity()
            next_url = request.args.get("next") or url_for("seiten.kunden_seite")
            return redirect(_mark_redirect_as_unlocked(next_url))
        if passphrase and verify_passphrase(passphrase):
            mark_passphrase_prompt_done()
            _touch_passphrase_activity()
            next_url = request.args.get("next") or url_for("seiten.kunden_seite")
            return redirect(_mark_redirect_as_unlocked(next_url))
        return render_template("unlock.html", error="Passwort falsch", setup_mode=setup_mode)
    return render_template("unlock.html", setup_mode=setup_mode)


@app.post("/api/activity")
def record_activity():
    if not use_passphrase_mode():
        return jsonify({"ok": True})
    if not is_passphrase_initialized():
        return jsonify({"ok": True})
    if is_encryption_ready() and not should_force_passphrase_prompt() and not _passphrase_activity_expired():
        _touch_passphrase_activity()
        return jsonify({"ok": True})
    return jsonify({"error": "Passwort abgelaufen"}), 401

@app.get("/psyDB.ico")
def psydb_favicon():
    return send_from_directory(app.root_path, "psyDB.ico", mimetype="image/x-icon")

@app.get("/favicon.ico")
def favicon():
    return send_from_directory(app.root_path, "psyDB.ico", mimetype="image/x-icon")

@seiten_bp.get("/kunden")
def kunden_seite():
    return render_template("kunden.html")


@seiten_bp.get("/termine")
def termine_seite():
    return render_template("termine.html")

@seiten_bp.get("/rechnungen")
def rechnungen_seite():
    return render_template("rechnungen.html")

@seiten_bp.get("/kalender")
def kalender_seite():
    return render_template("kalender.html")

@seiten_bp.get("/einstellungen")
def einstellungen_seite():
    return render_template("einstellungen.html")

@seiten_bp.get("/dokumentation")
def dokumentation_seite():
    return render_template("dokumentation.html")    


@seiten_bp.get("/gruppen")
def gruppen_seite():
    return render_template("gruppen.html")

# Auswertungsseite
@seiten_bp.get("/auswertung")
def auswertung_seite():
    return render_template("auswertung.html")

@seiten_bp.get("/mahnungen")
def mahnungen_seite():
    return render_template("mahnungen.html")

# Hilfeseite
@seiten_bp.get("/hilfe")
def hilfe_seite():
    return render_template("hilfe.html")

# ✅ Blueprints registrieren
app.register_blueprint(kunden_bp, url_prefix="/api")  # API-Routen
app.register_blueprint(standorte_bp, url_prefix="/api")
app.register_blueprint(termine_bp, url_prefix="/api")
app.register_blueprint(rechnungen_bp, url_prefix="/api")
app.register_blueprint(kalender_bp, url_prefix="/api")
app.register_blueprint(gruppen_bp, url_prefix="/api")  # Gruppen-Routen
app.register_blueprint(gruppenkunden_bp, url_prefix="/api")  # Gruppen-Kunden-Routen
app.register_blueprint(gruppentermine_bp, url_prefix="/api")  # Gruppentermine-Routen
app.register_blueprint(mahnungen_bp, url_prefix="/api")      # Mahnungen Seite
app.register_blueprint(programmvariablen_bp, url_prefix="/api")  # Programmvariablen
app.register_blueprint(druckvorlagen_bp, url_prefix="/api")  # Druckvorlagen
app.register_blueprint(leistungen_bp, url_prefix="/api")  # Leistungen API
app.register_blueprint(doku_bp, url_prefix="/api")   # Doku-API
app.register_blueprint(dashboard_bp)                   # Dashboard
app.register_blueprint(auswertung_bp)                 # Auswertungs-API
app.register_blueprint(seiten_bp)                    # HTML-Seiten




# Funktion zum Browser öffnen
def open_browser():
    url = "http://127.0.0.1:5000/"
    if sys.platform.startswith('linux'):
        subprocess.Popen(['xdg-open', url])
    elif sys.platform.startswith('win'):
        subprocess.Popen(['start', url], shell=True)
    elif sys.platform.startswith('darwin'):
        subprocess.Popen(['open', url])


@app.route("/shutdown")
def shutdown():
    def stop_server():
        import time
        time.sleep(1)  # gibt dem Browser Zeit, die Seite anzuzeigen
        os.kill(os.getpid(), signal.SIGINT)

    threading.Thread(target=stop_server).start()
    return "<h1>Datenbank beendet</h1>"

if __name__ == "__main__":
    # Backup erstellen
    backup_sqlite_db(DB_FILE, MAX_BACKUPS)

    # Browser nur im Hauptprozess öffnen
    if not os.environ.get("WERKZEUG_RUN_MAIN"):
        threading.Timer(1.0, open_browser).start()

    # Flask starten
    app.run(debug=True, use_reloader=True)




