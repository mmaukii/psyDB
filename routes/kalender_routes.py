from datetime import datetime, timezone
from flask import Blueprint, request, jsonify
from database import db
from models import Termin, Gruppentermin, Kunde, Gruppe,Programmvariable
from sqlalchemy import union_all, literal, or_
from caldav import DAVClient
from caldav.elements import dav
from datetime import datetime, timedelta
import time
from config import get_webdav_config
from sqlalchemy import text
from urllib.parse import urlparse


def _create_webdav_client():
    config = get_webdav_config()
    url = config.get('url', '')
    parsed_url = urlparse(url)

    if not url:
        raise ValueError("WebDAV-URL fehlt. Bitte in den Einstellungen hinterlegen.")

    if parsed_url.scheme not in {"http", "https"} or not parsed_url.netloc:
        raise ValueError(
            f"WebDAV-URL ist ungültig: '{url}'. Bitte eine vollständige URL mit Host angeben."
        )

    return DAVClient(
        url=url,
        username=config['user'],
        password=config['password']
    )


def _put_caldav_event_raw(cal, uid, ics_payload, overwrite=False):
    """Write an event resource via raw PUT (works around add_event parser issues)."""
    cal_url = str(cal.url)
    if not cal_url.endswith("/"):
        cal_url += "/"
    resource_url = f"{cal_url}{uid}.ics"

    headers = {"Content-Type": "text/calendar; charset=utf-8"}
    if not overwrite:
        headers["If-None-Match"] = "*"

    response = cal.client.session.request(
        "PUT",
        resource_url,
        data=(ics_payload or "").encode("utf-8"),
        headers=headers,
    )

    if response.status_code not in {200, 201, 204}:
        body = (response.text or "")[:1500]
        raise Exception(
            f"Raw PUT fehlgeschlagen ({response.status_code}) URL={resource_url}\n{body}"
        )

    etag = response.headers.get("ETag")
    return resource_url, etag

def cleanup_offline_changed_termine_und_abgesagte_und_entfallenen():


    from models import Termin, Gruppentermin
    from routes.kalender_routes import push_termin, get_termin_calendar

    # Teste Verbindung zum CalDAV-Server
    try:
        cal = get_termin_calendar()
    except Exception as e:
        print(f"❌ Keine Verbindung zum Kalender möglich, cleanup wird abgebrochen: {e}")
        return

    # Alle Termine mit nur_offline_veraendert=1 in den Kalender pushen
    for t in Termin.query.filter_by(nur_offline_veraendert=1).all():
        try:
            push_termin({
                "termin_id": t.id,
                "datum": t.datum,
                "startzeit": t.startzeit,
                "endzeit": t.endzeit,
                "beschreibung": t.beschreibung,
                "kommentar": t.kommentar,
                "abgesagt": t.abgesagt,
                "caldav_uid": t.caldav_uid,
                "kuerzel": t.kunde.kuerzel if t.kunde else None
            })
            t.nur_offline_veraendert = 0
            db.session.commit()
            print(f"✅ Termin ID {t.id} mit nur_offline_veraendert=1 erfolgreich gepusht und zurückgesetzt.")
        except Exception as e:
            print(f"❌ Fehler beim Pushen von Termin ID {t.id} mit nur_offline_veraendert=1: {e}")

    """
    Löscht alle Termine und Gruppentermine mit nur_offline_geloescht=1 sowohl online (CalDAV) als auch offline (DB).
    Sollte aufgerufen werden, wenn wieder eine Verbindung zum Kalender besteht.
    """
    deleted_count = 0
    # Einzeltermine (offline gelöscht ODER abgesagt)
    for t in Termin.query.filter((Termin.nur_offline_geloescht==1) | (Termin.abgesagt.isnot(None))).all():
        if t.caldav_uid:
            try:
                event = cal.event_by_uid(t.caldav_uid)
                event.delete()
                print(f"✅ Event {t.caldav_uid} aus WebDAV gelöscht (cleanup)")
            except Exception as e:
                print(f"⚠️ Event {t.caldav_uid} nicht im WebDAV gefunden (cleanup): {str(e)}")
        db.session.delete(t)
        deleted_count += 1
    # Gruppentermine (offline gelöscht ODER entfallen)
    for g in Gruppentermin.query.filter((Gruppentermin.nur_offline_geloescht==1) | (Gruppentermin.entfallen.isnot(None))).all():
        if g.caldav_uid:
            try:
                event = cal.event_by_uid(g.caldav_uid)
                event.delete()
                print(f"✅ Event {g.caldav_uid} aus WebDAV gelöscht (cleanup)")
            except Exception as e:
                print(f"⚠️ Event {g.caldav_uid} nicht im WebDAV gefunden (cleanup): {str(e)}")
        db.session.delete(g)
        deleted_count += 1
    db.session.commit()
    print(f"🧹 {deleted_count} nur_offline_geloescht-Termine/Gruppentermine endgültig gelöscht.")


def sync_offline_termine_und_gruppentermine():
    """
    Synchronisiert alle Termine und Gruppentermine, die nur offline vorhanden sind (nur_offline_vorhanden=1).
    """
    from models import Termin, Gruppentermin
    from routes.kalender_routes import push_termin
    synced = 0
    # Einzeltermine
    for t in Termin.query.filter_by(nur_offline_vorhanden=1).all():
        try:
            push_termin({
                "termin_id": t.id,
                "datum": t.datum,
                "startzeit": t.startzeit,
                "endzeit": t.endzeit,
                "beschreibung": t.beschreibung,
                "kommentar": t.kommentar,
                "abgesagt": t.abgesagt,
                "caldav_uid": t.caldav_uid,
                "kuerzel": t.kunde.kuerzel if t.kunde else None
            })
            t.nur_offline_vorhanden = 0
            db.session.commit()
            synced += 1
        except Exception as e:
            print(f"❗️Push Termin ID {t.id} fehlgeschlagen: {e}")
    # Gruppentermine
    for g in Gruppentermin.query.filter_by(nur_offline_vorhanden=1).all():
        try:
            push_termin({
                "gruppentermin_id": g.id,
                "datum": g.datum,
                "startzeit": g.startzeit,
                "endzeit": g.endzeit,
                "beschreibung": g.beschreibung,
                "kommentar": g.kommentar,
                "caldav_uid": g.caldav_uid,
                "kuerzel": g.gruppe.gruppenkuerzel if g.gruppe else None
            })
            g.nur_offline_vorhanden = 0
            db.session.commit()
            synced += 1
        except Exception as e:
            print(f"❗️Push Gruppentermin ID {g.id} fehlgeschlagen: {e}")
    print(f"🔄 {synced} offline-Termine/Gruppentermine synchronisiert.")


def sync_termine_und_gruppentermine_ohne_caldav_uid():
    """
    Synchronisiert alle aktiven Termine und Gruppentermine in den Kalender,
    deren `caldav_uid` noch leer ist.
    """
    from models import Termin, Gruppentermin
    from routes.kalender_routes import push_termin, get_termin_calendar

    try:
        get_termin_calendar()
    except Exception as e:
        print(f"❌ Keine Verbindung zum Kalender möglich, sync ohne caldav_uid wird abgebrochen: {e}")
        return

    synced = 0

    termine_ohne_caldav = (
        Termin.query
        .filter(
            or_(Termin.caldav_uid.is_(None), Termin.caldav_uid == ""),
            Termin.gruppentermin_id.is_(None),
            Termin.nur_offline_geloescht == 0,
            or_(Termin.abgesagt == 0, Termin.abgesagt.is_(None))
        )
        .all()
    )

    for t in termine_ohne_caldav:
        try:
            push_termin({
                "termin_id": t.id,
                "datum": t.datum,
                "startzeit": t.startzeit,
                "endzeit": t.endzeit,
                "beschreibung": t.beschreibung,
                "kommentar": t.kommentar,
                "abgesagt": t.abgesagt,
                "caldav_uid": t.caldav_uid,
                "kuerzel": t.kunde.kuerzel if t.kunde else None
            })
            db.session.refresh(t)
            if t.caldav_uid:
                synced += 1
                print(f"✅ Termin ID {t.id} ohne caldav_uid erfolgreich in den Kalender geschrieben.")
        except Exception as e:
            print(f"❌ Fehler beim Pushen von Termin ID {t.id} ohne caldav_uid: {e}")

    gruppentermine_ohne_caldav = (
        Gruppentermin.query
        .filter(
            or_(Gruppentermin.caldav_uid.is_(None), Gruppentermin.caldav_uid == ""),
            Gruppentermin.nur_offline_geloescht == 0,
            or_(Gruppentermin.entfallen == 0, Gruppentermin.entfallen.is_(None))
        )
        .all()
    )

    for g in gruppentermine_ohne_caldav:
        try:
            push_termin({
                "gruppentermin_id": g.id,
                "datum": g.datum,
                "startzeit": g.startzeit,
                "endzeit": g.endzeit,
                "beschreibung": g.beschreibung,
                "kommentar": g.kommentar,
                "caldav_uid": g.caldav_uid,
                "kuerzel": g.gruppe.gruppenkuerzel if g.gruppe else None
            })
            db.session.refresh(g)
            if g.caldav_uid:
                synced += 1
                print(f"✅ Gruppentermin ID {g.id} ohne caldav_uid erfolgreich in den Kalender geschrieben.")
        except Exception as e:
            print(f"❌ Fehler beim Pushen von Gruppentermin ID {g.id} ohne caldav_uid: {e}")

    print(f"🔄 {synced} Termine/Gruppentermine ohne caldav_uid synchronisiert.")





kalender_bp = Blueprint("kalender", __name__)

# Route: Schreibe alle Termine und Gruppentermine neu in den Kalender (ohne Prüfung)
@kalender_bp.post("/kalender/force_rewrite_all")
def force_rewrite_all_termine():
    from models import Termin, Gruppentermin
    from routes.kalender_routes import push_termin
    logs = []
    # Einzeltermine
    termine = Termin.query.filter((Termin.abgesagt == None) | (Termin.abgesagt == 0)).all()
    for t in termine:
        try:
            push_termin({
                "termin_id": t.id,
                "datum": t.datum,
                "startzeit": t.startzeit,
                "endzeit": t.endzeit,
                "beschreibung": t.beschreibung,
                "kommentar": t.kommentar,
                "abgesagt": t.abgesagt,
                "caldav_uid": "",  # Erzwinge Neuanlage im Kalender
                "kuerzel": t.kunde.kuerzel if t.kunde else None
            })
            logs.append(f"Termin ID {t.id} geschrieben.")
        except Exception as e:
            logs.append(f"Fehler bei Termin ID {t.id}: {e}")
    # Gruppentermine
    gruppentermine = Gruppentermin.query.filter((Gruppentermin.entfallen == None) | (Gruppentermin.entfallen == 0)).all()
    for g in gruppentermine:
        try:
            push_termin({
                "gruppentermin_id": g.id,
                "datum": g.datum,
                "startzeit": g.startzeit,
                "endzeit": g.endzeit,
                "beschreibung": g.beschreibung,
                "kommentar": g.kommentar,
                "caldav_uid": "",  # Erzwinge Neuanlage im Kalender
                "kuerzel": g.gruppe.gruppenkuerzel if g.gruppe else None
            })
            logs.append(f"Gruppentermin ID {g.id} geschrieben.")
        except Exception as e:
            logs.append(f"Fehler bei Gruppentermin ID {g.id}: {e}")
    return jsonify({"success": True, "logs": logs})

# --- termine mit aktivem Kunden, nicht abgesagt und nicht in Rechnung ---
@kalender_bp.get("/kalender/termine_anzuzeigen")
def get_kalender_termine_anzuzueigen():
    # Vor dem Anzeigen: Offline-Termine/Gruppentermine synchronisieren
    sync_termine_und_gruppentermine_ohne_caldav_uid()
    sync_offline_termine_und_gruppentermine()
    cleanup_offline_changed_termine_und_abgesagte_und_entfallenen()

    # Einzeltermine (kundenbezogen): nur anzeigen, wenn nicht offline gelöscht und nicht abgesagt
    termine = (
        db.session.query(
            Termin.id,
            Termin.datum,
            Termin.startzeit,
            Termin.endzeit,
            Termin.betrag,
            Termin.beschreibung,
            Termin.kunde_id,
            Termin.gruppentermin_id,
            Termin.caldav_uid,
            Kunde.kuerzel.label("kunde_kuerzel")
        )
        .join(Kunde, Termin.kunde_id == Kunde.id)
        .filter(
            ((Termin.abgesagt == 0) | (Termin.abgesagt.is_(None))) &
            (Termin.nur_offline_geloescht == 0) &
            (Termin.gruppentermin_id.is_(None))
        )
        .all()
    )

    # Gruppentermine
    gruppen = (
        db.session.query(
            Gruppentermin.id,
            Gruppentermin.datum,
            Gruppentermin.startzeit,
            Gruppentermin.endzeit,
            Gruppentermin.betrag,
            Gruppentermin.beschreibung,
            Gruppentermin.gruppe_id,
            Gruppentermin.caldav_uid,
            Gruppe.gruppenkuerzel
        )
        .join(Gruppe, Gruppentermin.gruppe_id == Gruppe.id)
        .filter((Gruppentermin.entfallen == 0) | (Gruppentermin.entfallen.is_(None))&
            (Gruppentermin.nur_offline_geloescht == 0))
        .all()
    )

    # Beide Listen zusammenführen
    result = [
        {
            "id": r.id,
            "datum": r.datum,
            "startzeit": r.startzeit,
            "endzeit": r.endzeit,
            "betrag": r.betrag,
            "kunde_id": getattr(r, "kunde_id", None),
            "kunde_kuerzel": getattr(r, "kunde_kuerzel", None),
            "gruppe_id": getattr(r, "gruppe_id", None),
            "gruppen_kuerzel": getattr(r, "gruppenkuerzel", None),
            "caldav_uid": getattr(r, "caldav_uid", None) if hasattr(r, "caldav_uid") else None
        }
        for r in termine + gruppen
    ]

    return jsonify(result)

# --- Externe Kalenderdaten via WebDAV / CalDAV abrufen ---

caldav_bp = Blueprint("caldav", __name__)

@kalender_bp.route("/kalender/extern")
def kalender_extern():
    kalender_sync = Programmvariable.query.filter_by(name="kalender_sync").first()
    if not (kalender_sync and kalender_sync.wert == "1"):
        return jsonify([])

    try:
        client = _create_webdav_client()
        principal = client.principal()
    except Exception as e:
        print(f"⚠ Externer Kalender konnte nicht geladen werden: {e}")
        return jsonify([])

    calendars = principal.calendars()

    events_json = []

    # Zeitraum: letzter Monat bis +3 Monate

    andere_kalender_var = Programmvariable.query.filter_by(name='andere_kalender').first()
    andere_kalender_namen = (andere_kalender_var.wert or "").lower()
    terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name =terminkalender_var.wert
    kunden_kuerzel_low = {k.kuerzel.lower() for k in Kunde.query.all()}
    gruppen_kuerzel_low = {g.gruppenkuerzel.lower() for g in Gruppe.query.all()}

    # String → Liste machen
    erlaubte_kalender = [name.strip() for name in andere_kalender_namen.split(";") if name.strip()]+[terminkalender_name.lower()]
    print("Erlaubte Kalender für Extern: " + ", ".join(erlaubte_kalender))
    for cal in calendars:
        cal_name = (cal.name or "").lower()
        # ❗ Nur weitermachen, wenn im andere_kalender enthalten
        if cal_name not in erlaubte_kalender:
            continue
        print("Daten holen von Kalender:" + cal_name)
        

        try:
            # 1️⃣ Events für diesen Kalender
            events = cal.events()
        except Exception as e:
            print(f"Kalender-Fehler: {cal_name} → {e}")
            continue
        

        # 2️⃣ Alle Events des Kalenders verarbeiten
        kalender_events = []
        for ev in events:
            try:
                vevent = ev.vobject_instance.vevent
            except Exception as e:
                print(f"VEVENT-Parsing-Fehler ({cal_name}): {e}")
                continue

            uid = vevent.uid.value
            title = getattr(vevent, "summary", None)
            title = title.value if title else "📅 Externer Termin"



            # ❗ Prüfen, ob Titel exakt Kunde-Kürzel oder Terminkalender ist
            if (title.lower() in kunden_kuerzel_low or title.lower() in gruppen_kuerzel_low) and cal_name == terminkalender_name.lower():
                # print(f"Event übersprungen (Titel im Kürzel oder Terminkalender): {title}")
                continue

            dtstart = vevent.dtstart.value
            dtend = getattr(vevent, "dtend", None)
            dtend = dtend.value if dtend else None

            # Ausgabe für alle Events (online) - jetzt nach Initialisierung von dtstart
            #print(f"[ONLINE] UID={uid}, Summary='{title}', Start={dtstart}, Calendar={cal_name}")

            # DATE → DATETIME
            if not hasattr(dtstart, "hour"):
                dtstart = datetime.combine(dtstart, datetime.min.time())
            if dtend and not hasattr(dtend, "hour"):
                dtend = datetime.combine(dtend, datetime.min.time())

            # ⏰ Prüfen auf Serientermine (RRULE direkt auslesen)
            has_rrule = hasattr(vevent, 'rrule') and vevent.rrule is not None
            #print(f"Event: {title}, UID: {uid}, hasRRULE: {has_rrule}")
            #print(f"  Attributes: {[str(x) for x in vevent.contents.keys()]}")
            #print(vevent)
            
            if has_rrule:
                # Serientermin → in Einzeltermine expandieren
                #print(f"📅 Serientermin erkannt: {title} (UID: {uid})")
                
                try:
                    rruleset = vevent.getrruleset()
                    if not rruleset:
                        rruleset = vevent.rrule.value if hasattr(vevent.rrule, 'value') else []
                    
                    duration = dtend - dtstart if dtend else timedelta(hours=1)

                    for occurrence_start in rruleset:
                        # Occurrence timezone-naive machen für Vergleich
                        if occurrence_start.tzinfo:
                            occurrence_start = occurrence_start.replace(tzinfo=None)
                        
                        occurrence_end = occurrence_start + duration

                        kalender_events.append({
                            "uid": f"{uid}-{occurrence_start.isoformat()}",
                            "title": title,
                            "start": occurrence_start.isoformat(),
                            "end": occurrence_end.isoformat() if occurrence_end else None,
                            "calendar": cal_name,
                            "is_recurring": True,
                            "parent_uid": uid
                        })
                except Exception as rrule_error:
                    print(f"⚠ Fehler beim Expandieren der RRULE: {rrule_error}")
                    # Fallback: als Einzeltermin hinzufügen
                   
                    kalender_events.append({
                        "uid": uid,
                        "title": title,
                        "start": dtstart.isoformat(),
                        "end": dtend.isoformat() if dtend else None,
                        "calendar": cal_name
                    })
            else:
                # Einzeltermin
                kalender_events.append({
                    "uid": uid,
                    "title": title,
                    "start": dtstart.isoformat(),
                    "end": dtend.isoformat() if dtend else None,
                    "calendar": cal_name
                })


        # 3️⃣ Alle Kalender-Events anhängen
        events_json.extend(kalender_events)

    return jsonify(events_json)

# -- für synchronisierung Pusch und pull des Kalenders ---
def get_termin_calendar():
    client = _create_webdav_client()

    terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name =terminkalender_var.wert
    principal = client.principal()
    for cal in principal.calendars():
        if cal.name.lower() == terminkalender_name.lower():
            print(cal.name)
            print (terminkalender_name + " zum synchronisieren geladen")
            return cal

    raise Exception("Kalender '"+terminkalender_name+"' nicht gefunden")

@kalender_bp.get("/kalender/test_webcal")
def test_webcal_connection():
    try:
        cal = get_termin_calendar()
        cal_name = cal.name if getattr(cal, "name", None) else "Unbekannt"
        return jsonify({"message": f"Verbindung erfolgreich. Kalender '{cal_name}' erreichbar."})
    except Exception as e:
        return jsonify({"error": f"Verbindung fehlgeschlagen: {str(e)}"}), 400

# services/sync_termine_push.py
def push_termin(termin: dict, delete_from_db=False):
    """
    Push einer Termin zu CalDAV.
    - Nur wenn Kürzel einem Kunden oder Gruppe entspricht
    - Abgesagte/entfallene Events werden online gelöscht
    - Optional aus DB löschen
    """

    

    # Nur ausführen, wenn kalender_sync == '1'
    kalender_sync = Programmvariable.query.filter_by(name="kalender_sync").first()
    if not (kalender_sync and kalender_sync.wert == "1"):
        print("push_termin übersprungen (kalender_sync != 1)")
        return

    # ...existing code (function body unchanged, just indented)...
    kunden = Kunde.query.all()
    gruppen = Gruppe.query.all()
    kunden_kuerzel = {k.kuerzel for k in kunden}
    gruppen_kuerzel = {g.gruppenkuerzel for g in gruppen}
    valid_kuerzel = kunden_kuerzel | gruppen_kuerzel
    kunden_by_kuerzel = {k.kuerzel: k for k in kunden}
    gruppen_by_kuerzel = {g.gruppenkuerzel: g for g in gruppen}
    print("Push Termin: " + termin.get("kuerzel", "") + ", ID: " + str(termin.get("termin_id") or termin.get("gruppentermin_id")))

    # Nur Einzeltermine pushen, wenn kein gruppentermin_id (aber erst prüfen, wenn es ein Termin ist)
    if "termin_id" in termin:
        # gruppentermin_id ggf. aus DB holen, falls nicht im dict
        #
        termin_obj = None
        try:
            termin_obj = Termin.query.get(termin["termin_id"])
        except Exception:
            pass
        if termin_obj is not None:
            gruppentermin_id = getattr(termin_obj, "gruppentermin_id", None)
        if gruppentermin_id is not None:
            print("→ Termin gehört zu Gruppentermin, Push wird übersprungen.")
            return

    title = termin.get("kuerzel", "")
    if title not in valid_kuerzel:
        print(f"⚠ Ignoriere Push für ungültiges Kürzel: {title}")
        return

    cal = get_termin_calendar()
    is_gruppe = bool(termin.get("gruppentermin_id"))
    id = termin.get("gruppentermin_id") if is_gruppe else termin.get("termin_id")
    table = "gruppentermine" if is_gruppe else "termine"

    uid = termin.get("caldav_uid") or f"{'grtermin' if is_gruppe else 'termin'}-{id}@praxis-psydb"

    # Prüfen ob Timestamp für abgesagt/entfallen gesetzt
    is_abgesagt = termin.get("abgesagt") or termin.get("entfallen")
    try:
        if is_abgesagt:
            # Event online löschen
            try:
                event = cal.event_by_uid(uid)
                event.delete()
                #print(f"🗑 Event online gelöscht: UID={uid}")
                print("Abgesagt ist der Termin mit ID " + str(id))
            except Exception as e:
                print(f"⚠ Event UID={uid} nicht gefunden online (vielleicht schon gelöscht)")

            # Optional: aus DB löschen
            if delete_from_db:
                try:
                    termin_obj = None
                    if is_gruppe:
                        termin_obj = Gruppentermin.query.get(termin.get("gruppentermin_id"))
                    else:
                        termin_obj = Termin.query.get(termin.get("termin_id"))
                    if termin_obj:
                        db.session.delete(termin_obj)
                        db.session.commit()
                        print(f"→ Event aus DB gelöscht: UID={uid}")
                except Exception as e:
                    print(f"⚠ Fehler beim Löschen aus DB: {e}")
            return  # Fertig, kein weiteres Update nötig

        # Wenn nicht abgesagt → normales Push/Update
        dtstart = datetime.fromisoformat(
            f"{termin['datum']}T{termin.get('startzeit') or '00:00'}")

        dtend = datetime.fromisoformat(
            f"{termin['datum']}T{termin.get('endzeit') or '00:00'}")

        terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
        terminkalender_name =terminkalender_var.wert

        print(f"Push Termin: {title}, Start: {dtstart}, End: {dtend}, UID: {uid}, Kalender: {terminkalender_name}")
        
        # Lokale Zeit für DTSTART und DTEND verwenden (ohne Zeitzonenangabe)
        vevent = "\r\n".join([
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            f"PRODID:-//{terminkalender_name}//termine Sync//DE",
            "CALSCALE:GREGORIAN",
            "BEGIN:VEVENT",
            f"UID:{uid}",
            f"DTSTAMP:{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}",
            f"DTSTART:{dtstart:%Y%m%dT%H%M%S}",
            f"DTEND:{dtend:%Y%m%dT%H%M%S}",
            f"SUMMARY:{title}",
            f"DESCRIPTION:{'Test'}",
            f"LAST-MODIFIED:{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}",
            "END:VEVENT",
            "END:VCALENDAR",
            ""
        ])
        event = None
        if termin.get("caldav_uid"):
            try:
                event = cal.event_by_uid(uid)
            except Exception as e:
                print(f"⚠ Event UID={uid} nicht im Kalender gefunden, wird neu angelegt: {e}")

        if event:
            if termin.get("force_calendar_update"):
                print("Erzwinge Kalender-Update aus Datenbank")
                event.data = vevent
                event.save()
                etag = get_event_etag(event)
                db.session.execute(
                    text(f"UPDATE {table} SET caldav_etag=:etag WHERE id=:id"),
                    {"etag": etag, "id": id}
                )
                db.session.commit()
                return

            # Update: Vergleiche Timestamps
            print("Vergleiche Timestamps für Update")
            # Hole changestamp (DB) und modified (Kalender)
            db_changestamp = None
            caldav_modified = None
            try:
                if is_gruppe:
                    db_changestamp = db.session.execute(text(f"SELECT changestamp FROM gruppentermine WHERE id=:id"), {"id": id}).scalar()
                    if not db_changestamp:
                        db_changestamp = db.session.execute(text(f"SELECT timestamp FROM gruppentermine WHERE id=:id"), {"id": id}).scalar()
                       
                else:
                    db_changestamp = db.session.execute(text(f"SELECT changestamp FROM termine WHERE id=:id"), {"id": id}).scalar()
                    if not db_changestamp:
                        db_changestamp = db.session.execute(text(f"SELECT timestamp FROM termine WHERE id=:id"), {"id": id}).scalar()
                       
            
            
            except Exception as e:
                print(f"⚠ Fehler beim Lesen des DB-changestamp: {e}")
            try:
                # modified (Kalender) direkt aus event.data als Text extrahieren
                caldav_modified = None
                lines = event.data.splitlines()
                for line in lines:
                    if line.startswith('LAST-MODIFIED:'):
                        caldav_modified = line.replace('LAST-MODIFIED:', '').strip()
                        break
                if not caldav_modified:
                    for line in lines:
                        if line.startswith('DTSTAMP:'):
                            caldav_modified = line.replace('DTSTAMP:', '').strip()
                            break
            except Exception as e:
                print(f"⚠ Fehler beim Lesen des Kalender-modified: {e}")
            # Vergleiche changestamp (DB) und modified (Kalender) als Strings (ISO-Format bevorzugt)
            db_dt = db_changestamp
            cal_dt = caldav_modified
            print(f"DEBUG: db_dt={db_dt} (type={type(db_dt)}), cal_dt={cal_dt} (type={type(cal_dt)})")
            update_calendar = False
            update_db = False
            if db_dt and cal_dt:
                # Versuche als ISO-Strings zu vergleichen, ansonsten als Text
                try:
                    db_dt_cmp = db_dt.replace('Z','').replace('T','').replace(':','').replace('-','') if isinstance(db_dt, str) else str(db_dt)
                    cal_dt_cmp = cal_dt.replace('Z','').replace('T','').replace(':','').replace('-','') if isinstance(cal_dt, str) else str(cal_dt)
                    if db_dt_cmp > cal_dt_cmp:
                        update_calendar = True
                    elif cal_dt_cmp > db_dt_cmp:
                        update_db = True
                    else:
                        update_calendar = True  # Gleichstand: DB gewinnt
                except Exception as e:
                    print(f"⚠ Fehler beim String-Vergleich changestamp/modified: {e}")
                    update_calendar = True
            elif db_dt and not cal_dt:
                update_calendar = True
            elif cal_dt and not db_dt:
                update_db = True
            else:
                # Wenn beide None, DB gewinnt
                update_calendar = True
            if update_calendar:
                print("changestamp (DB) ist neuer oder nur changestamp vorhanden → Kalender aktualisieren")
                event.data = vevent
                event.save()
                etag = get_event_etag(event)
                db.session.execute(
                    text(f"UPDATE {table} SET caldav_etag=:etag WHERE id=:id"),
                    {"etag": etag, "id": id}
                )
                db.session.commit()
            elif update_db:
                print("modified (Kalender) ist neuer oder nur modified vorhanden → DB aktualisieren")
                try:
                    # Felder aus event.data extrahieren (vereinfachte Variante)
                    new_datum = None
                    new_startzeit = None
                    new_endzeit = None
                    for line in lines:
                        if line.startswith('DTSTART;TZID=UTC:'):
                            dt = line.replace('DTSTART;TZID=UTC:', '').strip()
                            if len(dt) >= 15:
                                new_datum = f"{dt[0:4]}-{dt[4:6]}-{dt[6:8]}"
                                new_startzeit = f"{dt[9:11]}:{dt[11:13]}"
                        if line.startswith('DTEND;TZID=UTC:'):
                            dt = line.replace('DTEND;TZID=UTC:', '').strip()
                            if len(dt) >= 15:
                                new_endzeit = f"{dt[9:11]}:{dt[11:13]}"
                    db.session.execute(
                        text(f"UPDATE {table} SET datum=:datum, startzeit=:start, endzeit=:end, caldav_etag=:etag WHERE id=:id"),
                        {"datum": new_datum, "start": new_startzeit, "end": new_endzeit, "etag": get_event_etag(event), "id": id}
                    )
                    db.session.commit()
                except Exception as e:
                    print(f"⚠ Fehler beim DB-Update aus Kalender: {e}")
            else:
                print("Keine Änderung nötig (changestamp/modified identisch oder nicht lesbar)")
        else:
            # Neues Event anlegen
            print("neuen Event anlegen")
            print("URL:", cal.url)
            print("VEVENT:", repr(vevent))
            print(f"DEBUG: vevent={vevent}")
            _, etag = _put_caldav_event_raw(cal, uid, vevent, overwrite=False)

            # Falls kein ETag im PUT-Response enthalten ist, versuchen wir ihn direkt vom Event zu lesen.
            if not etag:
                try:
                    created_event = cal.event_by_uid(uid)
                    etag = get_event_etag(created_event)
                except Exception as e:
                    print(f"⚠ Konnte ETag nach Raw PUT nicht laden: {e}")

            db.session.execute(
                text(f"UPDATE {table} SET caldav_uid=:uid, caldav_etag=:etag WHERE id=:id"),
                {"uid": uid, "etag": etag, "id": id}
            )
            db.session.commit()

    except Exception as e:
        print("⚠ Fehler beim push_termin")
        print("Typ:", type(e))
        print("Fehler:", e)
        if hasattr(e, "reason"):
            print("Reason:", e.reason)



# --- Route zum Pull der termine ---
def pull_termine_from_caldav(delete_action="abgesagt", missing_event_actions=None, changed_event_actions=None, new_event_actions=None, log=None):
    def log_msg(msg):
        print(msg)
        if log is not None:
            log.append(msg)
    """
    Pull von CalDAV-Events in die DB.
    Nur Events mit Summary = Kunden- oder Gruppenkuerzel werden bearbeitet.
    delete_action: Standardaktion: "abgesagt", "löschen", "restore" oder "ignore" für online gelöschte Termine
    """
    delete_action = normalize_missing_event_action(delete_action)
    missing_event_actions = missing_event_actions or {}
    changed_event_actions = changed_event_actions or {}
    new_event_actions = new_event_actions or {}
    client = _create_webdav_client()

    principal = client.principal()
    calendars = principal.calendars()

    # Praxis-Kalender finden
    terminkalender_var  = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name =terminkalender_var.wert
    log_msg("kalender " + terminkalender_name)
    cal = next((c for c in calendars if terminkalender_name in str(c.url)), None)
    
    terminkalender_name = terminkalender_var.wert.lower()

    cal = next(
        (c for c in calendars
        if terminkalender_name in (c.name or "").lower()
        or terminkalender_name in str(c.url).lower()),
        None
    )

    if not cal:
        log_msg(f"❌ {terminkalender_name}-Kalender nicht gefunden")
        return

    log_msg("🔄 CalDAV Pull von Kalender" + str(cal))
    events = cal.events()

    # Alle gültigen Kürzel aus DB
    kunden = Kunde.query.all()
    gruppen = Gruppe.query.all()
    kunden_kuerzel = {k.kuerzel for k in kunden}
    gruppen_kuerzel = {g.gruppenkuerzel for g in gruppen}
    valid_kuerzel = kunden_kuerzel | gruppen_kuerzel
    valid_kuerzel_low = {k.lower() for k in valid_kuerzel}
    kunden_by_kuerzel = {k.kuerzel: k for k in kunden}
    kunden_by_kuerzel_low = {k.kuerzel.lower(): k for k in kunden}
    gruppen_by_kuerzel = {g.gruppenkuerzel: g for g in gruppen}
    gruppen_by_kuerzel_low = {g.gruppenkuerzel.lower(): g for g in gruppen}

    einzel_var = Programmvariable.query.filter_by(name='einzel_zeit').first()
    paar_var = Programmvariable.query.filter_by(name='paar_zeit').first()
  

    # Online-UIDs sammeln (robust gegen fehlerhafte Events)
    online_uids = set()
    for ev in events:
        try:
            uid_value = ev.vobject_instance.vevent.uid.value
            if uid_value:
                online_uids.add(uid_value)
        except Exception as e:
            log_msg(f"⚠ Überspringe Event ohne UID: {e}")
            

    
    # DB-Events mit caldav_uid
    db_termine = Termin.query.filter(Termin.caldav_uid.isnot(None)).all()
    db_gruppen = Gruppentermin.query.filter(Gruppentermin.caldav_uid.isnot(None)).all()
    db_uids = {s.caldav_uid: s for s in db_termine + db_gruppen}

    # 1️⃣ Online gelöschte Events erkennen
    for uid, termin in db_uids.items():
        if uid not in online_uids:
            log_msg(f"🗑 Online gelöscht: UID={uid}, Titel={getattr(termin, 'beschreibung', '')}")
            # Prüfen ob Einzel- oder Gruppentermin
            timestamp = datetime.now()
            db_changed = False
            event_action = normalize_missing_event_action(missing_event_actions.get(uid, delete_action))

            if isinstance(termin, Gruppentermin):
                if event_action == "abgesagt":
                    if not termin.entfallen:
                        termin.entfallen = timestamp
                        log_msg("→ Gruppentermin als entfallen markiert (Timestamp gesetzt)")
                        db_changed = True
                    else:
                        log_msg("→ Gruppentermin bereits entfallen, Timestamp bleibt")
                elif event_action == "löschen":
                    db.session.delete(termin)
                    log_msg("→ Gruppentermin aus DB gelöscht")
                    db_changed = True
                elif event_action == "restore":
                    try:
                        push_termin(build_missing_event_payload(termin))
                        log_msg("→ Gruppentermin online wiederhergestellt")
                    except Exception as e:
                        log_msg(f"⚠ Fehler beim Wiederherstellen des Gruppentermins: {e}")
                elif event_action == "ignore":
                    log_msg("→ Gruppentermin bleibt unverändert")
            else:
                # Einzeltermin
                if event_action == "abgesagt":
                    if not termin.abgesagt:
                        termin.abgesagt = timestamp
                        log_msg("→ Einzeltermin als abgesagt markiert (Timestamp gesetzt)")
                        db_changed = True
                elif event_action == "löschen":
                    db.session.delete(termin)
                    log_msg("→ Einzeltermin aus DB gelöscht")
                    db_changed = True
                elif event_action == "restore":
                    try:
                        push_termin(build_missing_event_payload(termin))
                        log_msg("→ Einzeltermin online wiederhergestellt")
                    except Exception as e:
                        log_msg(f"⚠ Fehler beim Wiederherstellen des Einzeltermins: {e}")
                elif event_action == "ignore":
                    log_msg("→ Einzeltermin bleibt unverändert")

            if db_changed:
                db.session.commit()

    # 2️⃣ Events pullen
    for event in events:
        try:
            ve = event.vobject_instance.vevent
            print(f"DEBUG: ve={ve}")
            uid = ve.uid.value
        except Exception as e:
            log_msg(f"⚠ Überspringe fehlerhaftes Event (kein VEVENT/UID): {e}")
            continue

        

        etag = get_event_etag(event)
        summary = getattr(ve.summary, "value", "").strip()

        # Nur Events mit gültigem Kürzel bearbeiten
        if summary.lower() not in valid_kuerzel_low:
            #log_msg(f"⚠ Ignoriere Event UID={uid}, Summary='{summary}'")
            continue
        #log_msg(f"   Bearbeiteter Event UID={uid}, Summary='{summary}'")
        # Prüfen, ob Event in DB existiert
        termin = db_uids.get(uid)

        if not termin:
            new_event_action = normalize_new_event_action(new_event_actions.get(uid))

            if new_event_action == "ignore":
                log_msg(f"→ Neuer Online-Termin bleibt unverändert: UID={uid}")
                continue

            if new_event_action == "delete":
                try:
                    event.delete()
                    log_msg(f"🗑 Neuer Online-Termin gelöscht: UID={uid}")
                except Exception as e:
                    log_msg(f"⚠ Fehler beim Löschen des neuen Online-Termins: {e}")
                continue

            # Neues Online-Event mit gültigem Kürzel → minimal in DB anlegen
            #print(f"Neues Event UID={uid}, Summary='{summary}'")
            start = ve.dtstart.value
            print("ve" + str(ve))
            if not hasattr(start, "hour"):
                start = datetime.combine(start, datetime.min.time())
           

            # end wird für Kunden-Termine ausschließlich über die Dauer aus der Kundentabelle berechnet
            # (siehe unten)

            if summary.lower() in kunden_by_kuerzel_low:
                kunde = kunden_by_kuerzel_low[summary.lower()]
                # Dauer individuell vom Kunden, sonst Standard
                dauer_min = getattr(kunde, "dauer_min", None)
                if not dauer_min:
                    dauer_min = ""

                # Therapieform/Bezeichnung aus Leistung holen
                leistung_bezeichnung = None
                try:
                    from models import Leistung
                    if hasattr(kunde, "therapieform") and kunde.therapieform:
                        leistung = Leistung.query.get(kunde.therapieform)
                        if leistung:
                            leistung_bezeichnung = leistung.bezeichnung
        
                except Exception as e:
                    log_msg(f"⚠ Fehler beim Laden der Leistung: {e}")

                if leistung_bezeichnung:
                    beschreibung = f"{leistung_bezeichnung} á {dauer_min} min"
                else:
                    beschreibung = f"Leistung á {dauer_min} min"
                end = start + timedelta(minutes=dauer_min)
                print("termin" +start.time().strftime("%H:%M"))
                neu = Termin(
                    kunde_id=kunde.id,
                    datum=start.date().isoformat(),
                    startzeit=start.time().strftime("%H:%M"),
                    endzeit=end.time().strftime("%H:%M"),
                    beschreibung=beschreibung,
                    kommentar="",
                    betrag=float(kunde.stundensatz) if kunde.stundensatz is not None else 0,
                    timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    caldav_uid=uid,
                    caldav_etag=etag,
                    therapieform=getattr(kunde, "therapieform", None),
                    ust=getattr(kunde, "ust", None)
                )
                db.session.add(neu)
                db.session.commit()
                db_uids[uid] = neu
                log_msg(f"✅ Neuer Einzeltermin übernommen: UID={uid}")
                # Nach dem Anlegen Werte in Kalender schreiben
                push_termin({
                    "termin_id": neu.id,
                    "kuerzel": kunde.kuerzel,
                    "datum": neu.datum,
                    "startzeit": neu.startzeit,
                    "endzeit": neu.endzeit,
                    "beschreibung": neu.beschreibung,
                    "caldav_uid": neu.caldav_uid,
                    "caldav_etag": neu.caldav_etag,
                    "abgesagt": None
                })
            elif summary.lower() in gruppen_by_kuerzel_low:
                gruppe = gruppen_by_kuerzel_low[summary.lower()]
                # Dauer individuell vom Kunden, sonst Standard
                dauer_min = getattr(gruppe, "dauer_min", None)
                if not dauer_min:
                    dauer_min = ""

                 # Therapieform/Bezeichnung aus Leistung holen
                leistung_bezeichnung = None
                try:
                    from models import Leistung
                    if hasattr(gruppe, "therapieform") and gruppe.therapieform:
                        leistung = Leistung.query.get(gruppe.therapieform)
                        if leistung:
                            leistung_bezeichnung = leistung.bezeichnung
                except Exception as e:
                    log_msg(f"⚠ Fehler beim Laden der Leistung: {e}")

                if leistung_bezeichnung:
                    beschreibung = f"{leistung_bezeichnung} á {dauer_min} min"
                else:
                    beschreibung = f"Leistung á {dauer_min} min"
                end = start + timedelta(minutes=dauer_min)

                neu = Gruppentermin(
                    gruppe_id=gruppe.id,
                    datum=start.date().isoformat(),
                    startzeit=start.time().strftime("%H:%M"),
                    endzeit=end.time().strftime("%H:%M") if end else None,
                    beschreibung=beschreibung,
                    kommentar="",
                    betrag=float(gruppe.standardbetrag) if gruppe.standardbetrag is not None else 0,
                    timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                    caldav_uid=uid,
                    caldav_etag=etag,
                    therapieform=getattr(gruppe, "therapieform", None)
                )
                db.session.add(neu)
                db.session.commit()
                db_uids[uid] = neu
                log_msg(f"✅ Neuer Gruppentermin übernommen: UID={uid}")
                # Nach dem Anlegen Werte in Kalender schreiben
                push_termin({
                    "gruppentermin_id": neu.id,
                    "kuerzel": gruppe.gruppenkuerzel,
                    "datum": neu.datum,
                    "startzeit": neu.startzeit,
                    "endzeit": neu.endzeit,
                    "beschreibung": neu.beschreibung,
                    "caldav_uid": neu.caldav_uid,
                    "caldav_etag": neu.caldav_etag,
                    "entfallen": None
                    })
            continue

        # Datum & Uhrzeit
        online_start = ve.dtstart.value
        online_end = ve.dtend.value
        print(f"Original Start: {online_start}, End: {online_end}")
     
        if not hasattr(online_end, "hour"):
            online_end = datetime.combine(online_end, datetime.min.time())
        if not hasattr(online_start, "hour"):
            online_start = datetime.combine(online_start, datetime.min.time())

        # 🔁 Bestehendes Event aktualisieren (auch wenn ETag fehlt)
        # Debug-Ausgabe: Online-Event vs. DB-Event
        #
        try:
            #log_msg(f"[DEBUG] Werte vor Assignment: start={start}, end={end}, summary={summary}, ve={ve}")
            online_datum = online_start.date().isoformat()
            online_start = online_start.time().strftime("%H:%M")
            online_end = online_end.time().strftime("%H:%M")
            #new_beschreibung = summary
            #new_kommentar = str(getattr(ve.description, "value", "")) if hasattr(ve, "description") else ""
            
        except Exception as e:
            log_msg(f"[ERROR] Exception bei Assignment: {e}")
            raise
        etag_changed = etag and termin.caldav_etag != etag
       

        fields_changed = (
            termin.datum != online_datum
            or termin.startzeit != online_start
            or termin.endzeit != online_end
            #or termin.beschreibung != new_beschreibung
            #or (termin.kommentar or "") != new_kommentar
        )
        
        #log_msg(f"etag_changed: {etag_changed}, fields_changed: {fields_changed}, etag in DB: {termin.caldav_etag}, etag online: {etag}")   
        if etag_changed or fields_changed or not etag:
            changed_action = normalize_changed_event_action(changed_event_actions.get(uid))

            if fields_changed and changed_action == "database":
                try:
                    push_termin(build_missing_event_payload(termin, force_calendar_update=True))
                    log_msg(f"↩ Datenbanktermin zurück in den Kalender geschrieben: UID={uid}")
                except Exception as e:
                    log_msg(f"⚠ Fehler beim Zurückschreiben des Datenbanktermins: {e}")
                continue

            if fields_changed and changed_action == "ignore":
                log_msg(f"→ Verschobener Termin bleibt unverändert: UID={uid}")
                continue

            termin.datum = online_datum
            termin.startzeit = online_start
            termin.endzeit = online_end
            #termin.beschreibung = new_beschreibung
            #termin.kommentar = new_kommentar
            termin.caldav_etag = etag or termin.caldav_etag
            db.session.commit()

    log_msg("✅ CalDAV Pull abgeschlossen")


def get_event_etag(event):
    """
    Holt den ETag einer CalDAV-Event-Ressource
    Funktioniert mit allen python-caldav Versionen
    """
    href = event.url              # URL der .ics-Datei
    client = event.client         # DAVClient
    session = client.session      # requests.Session

    try:
        response = session.head(href)
        return response.headers.get("ETag")
    except Exception as e:
        print(f"⚠ Konnte ETag nicht laden: {e}")
        return None


def normalize_missing_event_action(delete_action):
    action = (delete_action or "").strip().lower()
    if action in {"delete", "löschen", "loeschen"}:
        return "löschen"
    if action in {"restore", "wiederherstellen", "wiederhergestellt"}:
        return "restore"
    if action in {"ignore", "nichts", "nichts_tun", "nichts tun"}:
        return "ignore"
    if action in {"entfallen", "abgesagt"}:
        return "abgesagt"
    return "abgesagt"


def normalize_changed_event_action(action):
    value = (action or "").strip().lower()
    if value in {"database", "db", "datenbank"}:
        return "database"
    if value in {"ignore", "nichts", "nichts_tun", "nichts tun"}:
        return "ignore"
    return "online"


def normalize_new_event_action(action):
    value = (action or "").strip().lower()
    if value in {"delete", "löschen", "loeschen"}:
        return "delete"
    if value in {"ignore", "nichts", "nichts_tun", "nichts tun"}:
        return "ignore"
    return "take"


def build_missing_event_payload(termin, force_calendar_update=False):
    if isinstance(termin, Gruppentermin):
        payload = {
            "gruppentermin_id": termin.id,
            "datum": termin.datum,
            "startzeit": termin.startzeit,
            "endzeit": termin.endzeit,
            "beschreibung": termin.beschreibung,
            "kommentar": termin.kommentar,
            "betrag": termin.betrag,
            "caldav_uid": termin.caldav_uid,
            "caldav_etag": termin.caldav_etag,
            "entfallen": termin.entfallen,
            "kuerzel": termin.gruppe.gruppenkuerzel if getattr(termin, "gruppe", None) else None,
        }
        if force_calendar_update:
            payload["force_calendar_update"] = 1
        return payload

    payload = {
        "termin_id": termin.id,
        "datum": termin.datum,
        "startzeit": termin.startzeit,
        "endzeit": termin.endzeit,
        "beschreibung": termin.beschreibung,
        "kommentar": termin.kommentar,
        "betrag": termin.betrag,
        "caldav_uid": termin.caldav_uid,
        "caldav_etag": termin.caldav_etag,
        "abgesagt": termin.abgesagt,
        "kuerzel": termin.kunde.kuerzel if getattr(termin, "kunde", None) else None,
    }
    if force_calendar_update:
        payload["force_calendar_update"] = 1
    return payload


def serialize_missing_online_event(termin):
    is_gruppe = isinstance(termin, Gruppentermin)
    if is_gruppe:
        kuerzel = termin.gruppe.gruppenkuerzel if getattr(termin, "gruppe", None) else ""
        name = termin.gruppe.gruppenname if getattr(termin, "gruppe", None) else ""
        typ = "gruppe"
    else:
        kuerzel = termin.kunde.kuerzel if getattr(termin, "kunde", None) else ""
        kunde = getattr(termin, "kunde", None)
        name = f"{getattr(kunde, 'vorname', '')} {getattr(kunde, 'nachname', '')}".strip()
        typ = "kunde"

    return {
        "typ": typ,
        "id": termin.id,
        "uid": termin.caldav_uid,
        "kuerzel": kuerzel,
        "name": name,
        "datum": termin.datum,
        "startzeit": termin.startzeit,
        "endzeit": termin.endzeit,
        "beschreibung": termin.beschreibung,
    }


def serialize_changed_online_event(termin, online_datum, online_startzeit, online_endzeit):
    is_gruppe = isinstance(termin, Gruppentermin)
    if is_gruppe:
        name = termin.gruppe.gruppenname if getattr(termin, "gruppe", None) else ""
        typ = "gruppe"
    else:
        kunde = getattr(termin, "kunde", None)
        name = f"{getattr(kunde, 'vorname', '')} {getattr(kunde, 'nachname', '')}".strip()
        typ = "kunde"

    return {
        "typ": typ,
        "id": termin.id,
        "uid": termin.caldav_uid,
        "name": name,
        "beschreibung": termin.beschreibung,
        "db_datum": termin.datum,
        "db_startzeit": termin.startzeit,
        "db_endzeit": termin.endzeit,
        "online_datum": online_datum,
        "online_startzeit": online_startzeit,
        "online_endzeit": online_endzeit,
    }


def serialize_new_online_event(uid, typ, name, datum, startzeit, endzeit, beschreibung):
    return {
        "uid": uid,
        "typ": typ,
        "name": name,
        "datum": datum,
        "startzeit": startzeit,
        "endzeit": endzeit,
        "beschreibung": beschreibung,
    }


def find_missing_online_events(log=None):
    def log_msg(msg):
        print(msg)
        if log is not None:
            log.append(msg)

    client = _create_webdav_client()
    principal = client.principal()
    calendars = principal.calendars()

    terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name = (terminkalender_var.wert if terminkalender_var else "").lower()

    cal = next(
        (
            c for c in calendars
            if terminkalender_name in (c.name or "").lower()
            or terminkalender_name in str(c.url).lower()
        ),
        None
    )

    if not cal:
        log_msg(f"❌ {terminkalender_name}-Kalender nicht gefunden")
        return []

    events = cal.events()
    online_uids = set()
    for ev in events:
        try:
            uid_value = ev.vobject_instance.vevent.uid.value
            if uid_value:
                online_uids.add(uid_value)
        except Exception as e:
            log_msg(f"⚠ Überspringe Event ohne UID: {e}")

    db_termine = Termin.query.filter(Termin.caldav_uid.isnot(None)).all()
    db_gruppen = Gruppentermin.query.filter(Gruppentermin.caldav_uid.isnot(None)).all()

    missing_events = []
    for termin in db_termine + db_gruppen:
        if termin.caldav_uid and termin.caldav_uid not in online_uids:
            missing_events.append(serialize_missing_online_event(termin))

    return missing_events


def find_changed_online_events(log=None):
    def log_msg(msg):
        print(msg)
        if log is not None:
            log.append(msg)

    client = _create_webdav_client()
    principal = client.principal()
    calendars = principal.calendars()

    terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name = (terminkalender_var.wert if terminkalender_var else "").lower()

    cal = next(
        (
            c for c in calendars
            if terminkalender_name in (c.name or "").lower()
            or terminkalender_name in str(c.url).lower()
        ),
        None
    )

    if not cal:
        log_msg(f"❌ {terminkalender_name}-Kalender nicht gefunden")
        return []

    db_termine = Termin.query.filter(Termin.caldav_uid.isnot(None)).all()
    db_gruppen = Gruppentermin.query.filter(Gruppentermin.caldav_uid.isnot(None)).all()
    db_uids = {s.caldav_uid: s for s in db_termine + db_gruppen}

    changed_events = []
    for event in cal.events():
        try:
            ve = event.vobject_instance.vevent
            uid = ve.uid.value
        except Exception as e:
            log_msg(f"⚠ Überspringe fehlerhaftes Event (kein VEVENT/UID): {e}")
            continue

        termin = db_uids.get(uid)
        if not termin:
            continue

        try:
            online_start = ve.dtstart.value
            online_end = ve.dtend.value

            if not hasattr(online_end, "hour"):
                online_end = datetime.combine(online_end, datetime.min.time())
            if not hasattr(online_start, "hour"):
                online_start = datetime.combine(online_start, datetime.min.time())

            online_datum = online_start.date().isoformat()
            online_startzeit = online_start.time().strftime("%H:%M")
            online_endzeit = online_end.time().strftime("%H:%M")
        except Exception as e:
            log_msg(f"⚠ Fehler beim Lesen eines verschobenen Termins: {e}")
            continue

        fields_changed = (
            termin.datum != online_datum
            or termin.startzeit != online_startzeit
            or termin.endzeit != online_endzeit
        )

        if fields_changed:
            changed_events.append(
                serialize_changed_online_event(
                    termin,
                    online_datum,
                    online_startzeit,
                    online_endzeit,
                )
            )

    return changed_events


def find_new_online_events(log=None):
    def log_msg(msg):
        print(msg)
        if log is not None:
            log.append(msg)

    client = _create_webdav_client()
    principal = client.principal()
    calendars = principal.calendars()

    terminkalender_var = Programmvariable.query.filter_by(name='termine_kalender').first()
    terminkalender_name = (terminkalender_var.wert if terminkalender_var else "").lower()

    cal = next(
        (
            c for c in calendars
            if terminkalender_name in (c.name or "").lower()
            or terminkalender_name in str(c.url).lower()
        ),
        None
    )

    if not cal:
        log_msg(f"❌ {terminkalender_name}-Kalender nicht gefunden")
        return []

    kunden = Kunde.query.all()
    gruppen = Gruppe.query.all()
    kunden_by_kuerzel_low = {k.kuerzel.lower(): k for k in kunden}
    gruppen_by_kuerzel_low = {g.gruppenkuerzel.lower(): g for g in gruppen}
    valid_kuerzel_low = set(kunden_by_kuerzel_low) | set(gruppen_by_kuerzel_low)

    db_termine = Termin.query.filter(Termin.caldav_uid.isnot(None)).all()
    db_gruppen = Gruppentermin.query.filter(Gruppentermin.caldav_uid.isnot(None)).all()
    db_uids = {s.caldav_uid for s in db_termine + db_gruppen}

    new_events = []
    for event in cal.events():
        try:
            ve = event.vobject_instance.vevent
            uid = ve.uid.value
        except Exception as e:
            log_msg(f"⚠ Überspringe fehlerhaftes Event (kein VEVENT/UID): {e}")
            continue

        if uid in db_uids:
            continue

        summary = getattr(ve.summary, "value", "").strip()
        if summary.lower() not in valid_kuerzel_low:
            continue

        try:
            start = ve.dtstart.value
            end = ve.dtend.value
            if not hasattr(start, "hour"):
                start = datetime.combine(start, datetime.min.time())
            if not hasattr(end, "hour"):
                end = datetime.combine(end, datetime.min.time())
        except Exception as e:
            log_msg(f"⚠ Fehler beim Lesen eines neuen Online-Termins: {e}")
            continue

        if summary.lower() in kunden_by_kuerzel_low:
            kunde = kunden_by_kuerzel_low[summary.lower()]
            typ = "kunde"
            name = f"{getattr(kunde, 'vorname', '')} {getattr(kunde, 'nachname', '')}".strip()
        else:
            gruppe = gruppen_by_kuerzel_low[summary.lower()]
            typ = "gruppe"
            name = getattr(gruppe, "gruppenname", "")

        new_events.append(
            serialize_new_online_event(
                uid,
                typ,
                name,
                start.date().isoformat(),
                start.time().strftime("%H:%M"),
                end.time().strftime("%H:%M"),
                getattr(ve.description, "value", "") if hasattr(ve, "description") else "",
            )
        )

    return new_events


@kalender_bp.post("/calendar/sync")
def sync_calendar():
    logs = []
    print("🔄 Termin-Kalender-Synchronisation gestartet backend")
    try:
        payload = request.get_json(silent=True) or {}
        interactive = bool(payload.get("interactive"))
        selected_missing_event_action = payload.get("missing_event_action")
        selected_missing_event_actions = payload.get("missing_event_actions") or {}
        selected_changed_event_actions = payload.get("changed_event_actions") or {}
        selected_new_event_actions = payload.get("new_event_actions") or {}

        # Vor dem Sync: Offline-Termine/Gruppentermine synchronisieren, nur wenn kalender_sync == '1'
        kalender_sync = Programmvariable.query.filter_by(name="kalender_sync").first()
        if kalender_sync and kalender_sync.wert == "1":
            sync_termine_und_gruppentermine_ohne_caldav_uid()
            sync_offline_termine_und_gruppentermine()
            cleanup_offline_changed_termine_und_abgesagte_und_entfallenen()
        else:
            logs.append("sync_termine_und_gruppentermine_ohne_caldav_uid, sync_offline_termine_und_gruppentermine und cleanup_offline_changed_termine_und_abgesagte_und_entfallenen übersprungen (kalender_sync != 1)")
        # Nur ausführen, wenn kalender_sync und kalender_sync_nur_zum_server == '1'
        kalender_sync = Programmvariable.query.filter_by(name="kalender_sync").first()
        kalender_sync_nur_zum_server = Programmvariable.query.filter_by(name="kalender_sync_nur_zum_server").first()
        kalender_sync_abfragen = Programmvariable.query.filter_by(name="kalender_sync_abfragen").first()
        if (
            kalender_sync and kalender_sync.wert == "1" and
            kalender_sync_nur_zum_server and kalender_sync_nur_zum_server.wert == "1"
        ):
            if (
                interactive and
                kalender_sync_abfragen and kalender_sync_abfragen.wert == "1" and
                not selected_missing_event_action and
                not selected_missing_event_actions
            ):
                missing_events = find_missing_online_events(log=logs)
                if missing_events:
                    return jsonify({
                        "success": True,
                        "requires_missing_action": True,
                        "missing_events": missing_events,
                        "logs": logs,
                    })

            if (
                interactive and
                kalender_sync_abfragen and kalender_sync_abfragen.wert == "1" and
                not selected_changed_event_actions
            ):
                changed_events = find_changed_online_events(log=logs)
                if changed_events:
                    return jsonify({
                        "success": True,
                        "requires_changed_action": True,
                        "changed_events": changed_events,
                        "logs": logs,
                    })

            if (
                interactive and
                kalender_sync_abfragen and kalender_sync_abfragen.wert == "1" and
                not selected_new_event_actions
            ):
                new_events = find_new_online_events(log=logs)
                if new_events:
                    return jsonify({
                        "success": True,
                        "requires_new_action": True,
                        "new_events": new_events,
                        "logs": logs,
                    })

            pull_termine_from_caldav(
                delete_action=normalize_missing_event_action(selected_missing_event_action),
                missing_event_actions=selected_missing_event_actions,
                changed_event_actions=selected_changed_event_actions,
                new_event_actions=selected_new_event_actions,
                log=logs
            )
        else:
            logs.append("pull_termine_from_caldav übersprungen (kalender_sync oder kalender_sync_nur_zum_server != 1)")
        # Zeitstempel speichern
        pv = Programmvariable.query.filter_by(name="letzte_kalender_sync").first()
        now = datetime.now().isoformat(sep=" ", timespec="seconds")
        if not pv:
            pv = Programmvariable(name="letzte_kalender_sync", wert=now)
            db.session.add(pv)
        else:
            pv.wert = now
        db.session.commit()
        return jsonify({"success": True, "logs": logs})
    except BrokenPipeError:
        return jsonify({"success": True, "warning": "Broken pipe", "logs": logs})
    except Exception as e:
        return jsonify({"success": False, "error": str(e), "logs": logs}), 500
