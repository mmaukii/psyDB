from flask import Blueprint, request, jsonify
from database import db
from models import Gruppentermin, Gruppe, Termin, GruppenKunde, Kunde
from datetime import datetime, timezone
from sqlalchemy import text
from routes.kalender_routes import push_termin

gruppentermine_bp = Blueprint("gruppentermine", __name__)

# --- Alle Gruppentermine die nicht nur offline gelöscht wurden ---
@gruppentermine_bp.get("/gruppentermine")
def get_all_gruppentermine():
    gs_list = Gruppentermin.query.filter(Gruppentermin.nur_offline_geloescht == 0).order_by(Gruppentermin.datum, Gruppentermin.startzeit).all()
    return jsonify([{
        "id": gs.id,
        "gruppe_id": gs.gruppe_id,
        "datum": gs.datum,
        "startzeit": gs.startzeit,
        "endzeit": gs.endzeit,
        "beschreibung": gs.beschreibung,
        "kommentar": gs.kommentar,
        "betrag": gs.betrag,
        "entfallen": gs.entfallen,
        "timestamp": gs.timestamp,
        "changestamp": gs.changestamp,
        "doku": gs.doku,
        "therapieform": gs.therapieform,
        "ust": gs.gruppe.ust if hasattr(gs, 'gruppe') and gs.gruppe else None,
        "nur_offline_veraendert": getattr(gs, 'nur_offline_veraendert', 0)
    } for gs in gs_list])

# --- Alle termine einer bestimmten Gruppe die nicht nur offline gelöscht wurden ---
@gruppentermine_bp.get("/gruppen/<int:gruppe_id>/termine")
def get_termine_fuer_gruppe(gruppe_id):
    termine = Gruppentermin.query.filter_by(gruppe_id=gruppe_id)\
        .filter(Gruppentermin.nur_offline_geloescht == 0)\
        .order_by(Gruppentermin.datum, Gruppentermin.startzeit)\
        .all()

    return jsonify([{
        "id": gs.id,
        "gruppe_id": gs.gruppe_id,
        "datum": gs.datum,
        "startzeit": gs.startzeit,
        "endzeit": gs.endzeit,
        "beschreibung": gs.beschreibung,
        "kommentar": gs.kommentar,
        "betrag": gs.betrag,
        "entfallen": gs.entfallen,
        "timestamp": gs.timestamp,
        "changestamp": gs.changestamp,
        "doku": gs.doku,
        "pers_doku": gs.pers_doku,
        "therapieform": gs.therapieform,
        "ust": gs.gruppe.ust if hasattr(gs, 'gruppe') and gs.gruppe else None,
        "nur_offline_veraendert": getattr(gs, 'nur_offline_veraendert', 0)
    } for gs in termine])

# --- Einzelne Gruppentermin ---
@gruppentermine_bp.get("/gruppentermine/<int:id>")
def get_gruppenstunde(id):
    gs = Gruppentermin.query.get_or_404(id)
    return jsonify({
        "id": gs.id,
        "gruppe_id": gs.gruppe_id,
        "datum": gs.datum,
        "startzeit": gs.startzeit,
        "endzeit": gs.endzeit,
        "beschreibung": gs.beschreibung,
        "kommentar": gs.kommentar,
        "betrag": gs.betrag,
        "entfallen": gs.entfallen,
        "timestamp": gs.timestamp,
        "changestamp": gs.changestamp,
        "doku": gs.doku,
        "pers_doku": gs.pers_doku,
        "therapieform": gs.therapieform,
        "ust": gs.gruppe.ust if hasattr(gs, 'gruppe') and gs.gruppe else None,
        "nur_offline_veraendert": getattr(gs, 'nur_offline_veraendert', 0)
    })

#--- Gruppentermin löschen -----
@gruppentermine_bp.delete("/gruppentermine/<int:id>")
def delete_gruppenstunde(id):
    gs = Gruppentermin.query.get_or_404(id)

    # Event im Kalender löschen, falls vorhanden
    online_delete_ok = True
    if gs.caldav_uid:
        try:
            from routes.kalender_routes import get_termin_calendar
            cal = get_termin_calendar()
            event = cal.event_by_uid(gs.caldav_uid)
            event.delete()
            print(f"✅ Event {gs.caldav_uid} aus WebDAV gelöscht")
        except Exception as e:
            print(f"⚠️ Event {gs.caldav_uid} nicht im WebDAV gefunden (oder Fehler beim Löschen): {str(e)}")
            online_delete_ok = False

    if online_delete_ok:
        try:
            db.session.delete(gs)
            db.session.commit()
            return jsonify({"success": True, "deleted_id": id})
        except Exception as e:
            db.session.rollback()
            return jsonify({"success": False, "error": str(e)}), 500
    else:
        gs.nur_offline_geloescht = 1
        db.session.commit()
        return jsonify({"success": False, "error": "Konnte online nicht gelöscht werden, nur_offline_geloescht=1"})


# --- Neue Gruppentermin ---
@gruppentermine_bp.post("/gruppentermine/<int:gruppe_id>")
def add_gruppenstunde(gruppe_id):
    data = request.get_json()
    
    gs = Gruppentermin(
        gruppe_id=gruppe_id,
        datum=data["datum"],
        startzeit=data["startzeit"],
        endzeit=data["endzeit"],
        beschreibung=data.get("beschreibung"),
        kommentar=data.get("kommentar"),
        betrag=data["betrag"],
        therapieform=data.get("therapieform"),
        timestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        nur_offline_vorhanden=0,
        nur_offline_veraendert=0
    )
    db.session.add(gs)
    db.session.flush()  # ID erzeugen, bevor commit
    db.session.commit()

    print(f"Neue Termin ID {gs.id} to calendar")

    try:
        push_termin({
            "gruppentermin_id": gs.id,
            "datum": gs.datum,
            "startzeit": gs.startzeit,
            "endzeit": gs.endzeit,
            "beschreibung": gs.beschreibung,
            "kommentar": gs.kommentar,
            "caldav_uid": None,
            "kuerzel":gs.gruppe.gruppenkuerzel
        })
    except Exception as e:
        print(f"Push Gruppentermin fehlgeschlagen, nur_offline_vorhanden und nur_offline_veraendert werden auf 1 gesetzt: {e}")
        gs.nur_offline_vorhanden = 1
        db.session.commit()

    return jsonify({"success": True, "id": gs.id}), 201


# --- Gruppentermin ändern ---
@gruppentermine_bp.put("/gruppentermine/<int:id>")
def update_gruppenstunde(id):
    """
    Gruppentermin aktualisieren und alle zugehörigen Kundentermine synchronisieren
    """
    gs = Gruppentermin.query.get_or_404(id)
    data = request.get_json()

    # 1️⃣ Gruppentermin aktualisieren
    for field in ["datum", "startzeit", "endzeit", "beschreibung", "kommentar", "betrag", "entfallen", "doku", "pers_doku","therapieform"]:
        if field in data:
            setattr(gs, field, data[field])
    gs.changestamp = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    db.session.commit()

    # 🔄 Push nur, wenn data.push_termin vorhanden und == 1
    if data.get("push_termin") == 1:
        print(f"Neue Termin ID {gs.id} to calendar")
        try:
            push_termin({
                "gruppentermin_id": gs.id,
                "datum": gs.datum,
                "startzeit": gs.startzeit,
                "endzeit": gs.endzeit,
                "beschreibung": gs.beschreibung,
                "kommentar": gs.kommentar,
                "caldav_uid": None,
                "kuerzel": gs.gruppe.gruppenkuerzel
            })
        except Exception as e:
            print(f"❌ Fehler beim Pushen des Gruppentermins in den Kalender: {e}")
            gs.nur_offline_veraendert = 1
            db.session.commit()
    return jsonify({"success": True, "id": gs.id, "doku": gs.doku, "pers_doku": gs.pers_doku, "nur_offline_veraendert": getattr(gs, 'nur_offline_veraendert', 0)})

# --- Gruppenteremine mit terminen nur nicht offline gelöscht ---
@gruppentermine_bp.get("/gruppentermine/<int:gruppe_id>/termine")
def get_gruppentermine(gruppe_id):
            termine = Gruppentermin.query.filter_by(gruppe_id=gruppe_id)\
                .filter(Gruppentermin.nur_offline_geloescht == 0)\
                .order_by(Gruppentermin.datum, Gruppentermin.startzeit)\
                .all()

            result = []
            for gs in termine:

                # Teilnehmer je nach Gruppentyp:
                # - normale Gruppe: feste GruppenKunde-Zuordnungen
                # - offene Gruppe: alle aktiven Kunden
                teilnehmer = []
                kunden = Kunde.query.all()
                kunden_ids = [k.id for k in kunden]
                kunden_map = {k.id: k for k in kunden}
                aktive_kunden_ids = {k.id for k in kunden if getattr(k, "aktiv", 0) == 1}
                is_offene_gruppe = getattr(gs.gruppe, "offene_gruppe", 0) == 1

                if is_offene_gruppe:
                    # Bei offenen Gruppen werden Teilnehmer pro Termin individuell gesetzt.
                    # Deshalb hier NICHT alle aktiven Kunden vorab einblenden.
                    pass
                else:
                    gruppenkunden = GruppenKunde.query.filter_by(gruppe_id=gs.gruppe_id).all()
                    for gk in gruppenkunden:
                        if gk.kunde_id in kunden_ids:
                            teilnehmer.append({
                                "kunde_id": gk.kunde_id,
                                "kuerzel": kunden_map[gk.kunde_id].kuerzel,
                                "vorname": kunden_map[gk.kunde_id].vorname,
                                "nachname": kunden_map[gk.kunde_id].nachname
                            })

                # Zusätzlich: alle Termine mit gleichem gruppentermin_id (gs.id)
                termine = Termin.query.filter_by(gruppentermin_id=gs.id).all()
                vorhandene_ids = {tn["kunde_id"] for tn in teilnehmer}
                for t in termine:
                    if t.kunde_id in kunden_ids and t.kunde_id not in vorhandene_ids:
                        teilnehmer.append({
                            "kunde_id": t.kunde_id,
                            "kuerzel": kunden_map[t.kunde_id].kuerzel,
                            "vorname": kunden_map[t.kunde_id].vorname,
                            "nachname": kunden_map[t.kunde_id].nachname
                        })
                        vorhandene_ids.add(t.kunde_id)

                teilnehmer.sort(key=lambda t: (t.get("kuerzel") or "").lower())

                

                result.append({
                    "id": gs.id,
                    "gruppe_id": gs.gruppe_id,
                    "datum": gs.datum,
                    "startzeit": gs.startzeit,
                    "endzeit": gs.endzeit,
                    "beschreibung": gs.beschreibung,
                    "kommentar": gs.kommentar,
                    "betrag": gs.betrag,
                    "entfallen": gs.entfallen,
                    "timestamp": gs.timestamp,
                    "changestamp": gs.changestamp,
                    "doku": gs.doku,
                    "pers_doku": gs.pers_doku,
                    "teilnehmer": teilnehmer,  # hier die Liste der Teilnehmer
                    "offene_gruppe": is_offene_gruppe,
                    "therapieform": gs.therapieform,
                    "ust": gs.gruppe.ust
                })

            return jsonify(result)

@gruppentermine_bp.get("/gruppentermine/<int:gruppentermin_id>/kunden_mit_rechnung")
def get_kunden_ids_mit_rechnung(gruppentermin_id):
    """
    Gibt alle Kunden-IDs zurück, die über einen Termin mit dieser gruppentermin_id verfügen
    und deren Termin bereits in einer Rechnung verwendet wurde.
    """
    from models import Termin, TermineRechnung
    # Alle Termine mit dieser gruppentermin_id
    termine = Termin.query.filter_by(gruppentermin_id=gruppentermin_id).all()
    kunden_ids = set()
    for termin in termine:
        # Prüfen, ob Termin in TermineRechnung verwendet wurde
        termin_rechnung = TermineRechnung.query.filter_by(termin_id=termin.id).first()
        if termin_rechnung:
            kunden_ids.add(termin.kunde_id)
    return jsonify(sorted(list(kunden_ids)))