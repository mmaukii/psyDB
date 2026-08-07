from flask import Blueprint, render_template, jsonify, request, current_app as app
from models import Rechnung, Termin, Gruppentermin, Kunde, Gruppe, Mahnung
from sqlalchemy import extract, func
from datetime import datetime
import os

auswertung_bp = Blueprint("auswertung", __name__)


def _parse_date_or_none(value):
    if not value:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return datetime.strptime(text[:10], "%Y-%m-%d").date()
    except Exception:
        return None


def _date_in_range(value, start_date, end_date):
    parsed = _parse_date_or_none(value)
    if not parsed:
        return False
    return start_date <= parsed <= end_date




@auswertung_bp.route("/auswertung")
def auswertung_page():
    return render_template("auswertung.html")

@auswertung_bp.route("/api/auswertung/jahre")
def auswertung_jahre():
    # Alle Jahre, die in Rechnungen vorkommen
    jahre = (
        Rechnung.query.with_entities(extract('year', Rechnung.datum).label('jahr'))
        .distinct().order_by('jahr').all()
    )
    return jsonify([int(j.jahr) for j in jahre if j.jahr])

@auswertung_bp.route("/api/auswertung/jahrestabelle")
def auswertung_jahrestabelle():
    # Für jedes Jahr: Einnahmen gesamt, umsatzsteuerpflichtig, nicht umsatzsteuerpflichtig, Termine, Zeit, abgesagte Termine, analog für Gruppen
    jahre = (
        Rechnung.query.with_entities(extract('year', Rechnung.datum).label('jahr'))
        .distinct().order_by('jahr').all()
    )
    result = []
    for j in jahre:
        jahr = int(j.jahr)
        rechnungen = Rechnung.query.filter(extract('year', Rechnung.datum) == jahr).all()
        einnahmen_gesamt = sum(r.betrag for r in rechnungen)
        einnahmen_umsatz = 0
        einnahmen_nicht_umsatz = 0
        for r in rechnungen:
            # Umsatzsteuerpflichtig jetzt über alle zugeordneten termine_rechnungen prüfen
            ust_anteil = 0.0
            nicht_ust_anteil = 0.0
            if r.termine_rechnungen:
                for tr in r.termine_rechnungen:
                    if tr.termin and hasattr(tr.termin, 'betrag') and tr.termin.betrag is not None:
                        betrag = tr.termin.betrag
                    else:
                        betrag = 0.0
                    if tr.termin and hasattr(tr.termin, 'ust') and tr.termin.ust == 1:
                        ust_anteil += betrag
                    else:
                        nicht_ust_anteil += betrag
            else:
                nicht_ust_anteil += r.betrag
            einnahmen_umsatz += ust_anteil
            einnahmen_nicht_umsatz += nicht_ust_anteil
        # Einzeltermine
        from datetime import datetime
        def calc_min(start, end):
            try:
                if start and end and isinstance(start, str) and isinstance(end, str):
                    for fmt in ("%Y-%m-%dT%H:%M:%S", "%H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
                        try:
                            s = datetime.strptime(start, fmt)
                            e = datetime.strptime(end, fmt)
                            return int((e-s).total_seconds()//60)
                        except Exception:
                            continue
            except Exception as ex:
                print(f"Fehler bei Zeitberechnung: {start} - {end}: {ex}")
            return 0

        termine = Termin.query.filter(extract('year', Termin.datum) == jahr).all()
        # Nur Termine, die einer Rechnung und termine_rechnungen zugeordnet sind
        termine_ids_mit_rechnung = set()
        for r in rechnungen:
            for tr in r.termine_rechnungen:
                if tr.termin_id:
                    termine_ids_mit_rechnung.add(tr.termin_id)
        abgehalten = len([t for t in termine if not t.abgesagt and t.id in termine_ids_mit_rechnung])
        abgesagt = len([t for t in termine if t.abgesagt])
        minuten = sum([calc_min(t.startzeit, t.endzeit) for t in termine if not t.abgesagt and t.id in termine_ids_mit_rechnung])
        # Gruppentermine
        gruppentermine = Gruppentermin.query.filter(extract('year', Gruppentermin.datum) == jahr).all()
        # Nur Gruppentermine, die in mindestens einem Termin als gruppentermin_id referenziert werden
        gruppentermin_ids_in_termine = set([t.gruppentermin_id for t in Termin.query.filter(Termin.gruppentermin_id.isnot(None)).all()])
        gruppen_abgehalten = len([g for g in gruppentermine if not g.entfallen and g.id in gruppentermin_ids_in_termine])
        gruppen_abgesagt = len([g for g in gruppentermine if g.entfallen])
        gruppen_minuten = sum([calc_min(g.startzeit, g.endzeit) for g in gruppentermine if not g.entfallen and g.id in gruppentermin_ids_in_termine])
        result.append({
            'jahr': jahr,
            'einnahmen_gesamt': float(einnahmen_gesamt),
            'einnahmen_umsatzsteuerpflichtig': float(einnahmen_umsatz),
            'einnahmen_nicht_umsatzsteuerpflichtig': float(einnahmen_nicht_umsatz),
            'abgehaltene_termine': abgehalten,
            'abgehaltene_termine_min': minuten,
            'abgesagte_termine': abgesagt,
            'abgehaltene_gruppentermine': gruppen_abgehalten,
            'abgehaltene_gruppentermine_min': gruppen_minuten,
            'abgesagte_gruppentermine': gruppen_abgesagt
        })
    return jsonify(result)

@auswertung_bp.route("/api/auswertung/kunden", methods=["GET"])
def auswertung_kunden():
    jahr = request.args.get("jahr", type=int)
    kunden = Kunde.query.all()
    result = []
    for k in kunden:
        # Einnahmen für diesen Kunden im Jahr: alle Rechnungen, die über einen Termin mit diesem Kunden verknüpft sind
        rechnungen = []
        for r in Rechnung.query.all():
            for tr in r.termine_rechnungen:
                if tr.termin and tr.termin.kunde_id == k.id:
                    if not jahr or (r.datum and r.datum.startswith(str(jahr))):
                        rechnungen.append(r)
                        break
        einnahmen_gesamt = sum([r.betrag for r in rechnungen])
        # Umsatzsteuerpflichtig jetzt über termine_rechnungen prüfen
        einnahmen_umsatz = 0.0
        einnahmen_nicht_umsatz = 0.0
        for r in rechnungen:
            if r.termine_rechnungen:
                for tr in r.termine_rechnungen:
                    if tr.termin and hasattr(tr.termin, 'betrag') and tr.termin.betrag is not None:
                        betrag = tr.termin.betrag
                    else:
                        betrag = 0.0
                    if tr.termin and hasattr(tr.termin, 'ust') and tr.termin.ust == 1:
                        einnahmen_umsatz += betrag
                    else:
                        einnahmen_nicht_umsatz += betrag
            else:
                einnahmen_nicht_umsatz += r.betrag
        from datetime import datetime
        def calc_min(start, end):
            try:
                if start and end and isinstance(start, str) and isinstance(end, str):
                    #print(f"Berechnung Minuten: Start {start} - End {end}")
                    for fmt in ("%Y-%m-%dT%H:%M:%S",  "%H:%M","%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
                        try:
                            s = datetime.strptime(start, fmt)
                            e = datetime.strptime(end, fmt)
                            #print(f"Berechnung11 Minuten: Start {s} - End {e} => {(e-s).total_seconds()//60} Minuten")
                            return int((e-s).total_seconds()//60)
                        except Exception:
                            continue
            except Exception as ex:
                print(f"Fehler bei Zeitberechnung: {start} - {end}: {ex}")
            return 0

        termine = Termin.query.filter(Termin.kunde_id == k.id)
        if jahr:
            termine = termine.filter(extract('year', Termin.datum) == jahr)
        termine = list(termine)
        abgehalten = len([t for t in termine if not t.abgesagt])
        abgesagt = len([t for t in termine if t.abgesagt])
        #print("Zeiten Kunde", k.kuerzel, [(t.startzeit, t.endzeit) for t in termine])
        minuten = sum([calc_min(t.startzeit, t.endzeit) for t in termine if not t.abgesagt])
        stunden = minuten / 60
        if einnahmen_gesamt > 0:
            result.append({
                'kuerzel': k.kuerzel,
                'einnahmen_gesamt': float(einnahmen_gesamt),
                'einnahmen_umsatzsteuerpflichtig': float(einnahmen_umsatz),
                'einnahmen_nicht_umsatzsteuerpflichtig': float(einnahmen_nicht_umsatz),
                'abgehaltene_termine': abgehalten,
                'abgehaltene_termine_min': minuten,
                'abgesagte_termine': abgesagt
            })
    return jsonify(result)

@auswertung_bp.route("/api/auswertung/gruppen", methods=["GET"])
def auswertung_gruppen():
    jahr = request.args.get("jahr", type=int)
    gruppen = Gruppe.query.all()
    result = []
    for g in gruppen:
        # Einnahmen für diese Gruppe: alle Termine mit gruppentermin_id, die zu dieser Gruppe gehören und in einer Rechnung vorkommen
        from datetime import datetime
        def calc_min(start, end):
            try:
                if start and end and isinstance(start, str) and isinstance(end, str):
                    for fmt in ("%Y-%m-%dT%H:%M:%S", "%H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
                        try:
                            s = datetime.strptime(start, fmt)
                            e = datetime.strptime(end, fmt)
                            return int((e-s).total_seconds()//60)
                        except Exception:
                            continue
            except Exception as ex:
                print(f"Fehler bei Zeitberechnung: {start} - {end}: {ex}")
            return 0

        # Alle Gruppentermine dieser Gruppe im Jahr
        gruppentermine = Gruppentermin.query.filter(Gruppentermin.gruppe_id == g.id)
        if jahr:
            gruppentermine = gruppentermine.filter(extract('year', Gruppentermin.datum) == jahr)
        gruppentermine = list(gruppentermine)
        gruppentermin_ids = [gt.id for gt in gruppentermine]

        # Alle Termine mit gruppentermin_id dieser Gruppe
        termine = Termin.query.filter(Termin.gruppentermin_id.in_(gruppentermin_ids)).all() if gruppentermin_ids else []

        # Einnahmen: nur Termine, die in einer Rechnung vorkommen
        termin_ids = [t.id for t in termine]
        einnahmen_umsatz = 0.0
        einnahmen_nicht_umsatz = 0.0
        if termin_ids:
            for r in Rechnung.query.all():
                for tr in r.termine_rechnungen:
                    if tr.termin_id in termin_ids:
                        if not jahr or (r.datum and r.datum.startswith(str(jahr))):
                            if tr.termin and hasattr(tr.termin, 'betrag') and tr.termin.betrag is not None:
                                betrag = tr.termin.betrag
                            else:
                                betrag = 0.0
                            if tr.termin and hasattr(tr.termin, 'ust') and tr.termin.ust == 1:
                                einnahmen_umsatz += betrag
                            else:
                                einnahmen_nicht_umsatz += betrag
        einnahmen_gesamt = einnahmen_umsatz + einnahmen_nicht_umsatz

        abgehalten = len([gt for gt in gruppentermine if not gt.entfallen])
        abgesagt = len([gt for gt in gruppentermine if gt.entfallen])
        minuten = sum([calc_min(gt.startzeit, gt.endzeit) for gt in gruppentermine if not gt.entfallen])
        if einnahmen_gesamt > 0 or abgehalten > 0 or abgesagt > 0:
            result.append({
                'kuerzel': g.gruppenkuerzel,
                'einnahmen_gesamt': float(einnahmen_gesamt),
                'einnahmen_umsatzsteuerpflichtig': float(einnahmen_umsatz),
                'einnahmen_nicht_umsatzsteuerpflichtig': float(einnahmen_nicht_umsatz),
                'abgehaltene_termine': abgehalten,
                'abgehaltene_termine_min': minuten,
                'abgesagte_termine': abgesagt
            })
    return jsonify(result)

@auswertung_bp.route("/api/auswertung/therapieformen", methods=["GET"])
def auswertung_therapieformen():
    jahr = request.args.get("jahr", type=int)
    # Mapping für Anzeige
    therapieform_map = {
        1: "Einzeltherapie",
        2: "Paartherapie",
        3: "Familientherapie",
        4: "Gruppentherapie",
        5: "Einzelsupervision",
        6: "Gruppensupervision",
        7: "Einzelselbsterfahrung",
        8: "Gruppenselbsterfahrung",
        9: "Coaching",
        10: "Vortrag/Seminar/Workshop"
    }
    from datetime import datetime
    def calc_min(start, end):
        try:
            if start and end and isinstance(start, str) and isinstance(end, str):
                for fmt in ("%Y-%m-%dT%H:%M:%S", "%H:%M", "%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S.%f", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S"):
                    try:
                        s = datetime.strptime(start, fmt)
                        e = datetime.strptime(end, fmt)
                        return int((e-s).total_seconds()//60)
                    except Exception:
                        continue
        except Exception as ex:
            print(f"Fehler bei Zeitberechnung: {start} - {end}: {ex}")
        return 0

    # Alle Termine im Jahr, gruppiert nach therapieform
    query = Termin.query
    if jahr:
        query = query.filter(extract('year', Termin.datum) == jahr)
    termine = query.all()
    therapieform_dict = {}
    for t in termine:
        tf = t.therapieform or 0
        if tf not in therapieform_dict:
            therapieform_dict[tf] = {
                'therapieform': tf,
                'therapieform_bezeichnung': therapieform_map.get(tf, str(tf)),
                'einnahmen_gesamt': 0.0,
                'einnahmen_umsatzsteuerpflichtig': 0.0,
                'einnahmen_nicht_umsatzsteuerpflichtig': 0.0,
                'abgehaltene_termine': 0,
                'abgehaltene_termine_min': 0,
                'abgesagte_termine': 0
            }
        # Nur Termine, die einer Rechnung zugeordnet sind, zählen
        # Einnahmen für diesen Termin im Jahr: t.betrag, wenn eine zugeordnete Rechnung im Jahr existiert
        hat_rechnung = any(
            tr.rechnung and (not jahr or (tr.rechnung.datum and tr.rechnung.datum.startswith(str(jahr))))
            for tr in t.termine_rechnungen
        )
        if hat_rechnung and not t.abgesagt:
            therapieform_dict[tf]['abgehaltene_termine'] += 1
            therapieform_dict[tf]['abgehaltene_termine_min'] += calc_min(t.startzeit, t.endzeit)
            therapieform_dict[tf]['einnahmen_gesamt'] += t.betrag or 0.0
            # USt-pflichtig: jetzt über alle termine_rechnungen prüfen
            ust_anteil = 0.0
            nicht_ust_anteil = 0.0
            if t.termine_rechnungen:
                for tr in t.termine_rechnungen:
                    if tr.termin and hasattr(tr.termin, 'betrag') and tr.termin.betrag is not None:
                        betrag = tr.termin.betrag
                    else:
                        betrag = 0.0
                    if tr.termin and hasattr(tr.termin, 'ust') and tr.termin.ust == 1:
                        ust_anteil += betrag
                    else:
                        nicht_ust_anteil += betrag
            else:
                nicht_ust_anteil += t.betrag or 0.0
            therapieform_dict[tf]['einnahmen_umsatzsteuerpflichtig'] += ust_anteil
            therapieform_dict[tf]['einnahmen_nicht_umsatzsteuerpflichtig'] += nicht_ust_anteil
        elif t.abgesagt:
            therapieform_dict[tf]['abgesagte_termine'] += 1
    # Ausgabe als Liste, aber nur Therapieformen mit echten Werten
    result = [x for x in therapieform_dict.values() if (
        x['einnahmen_gesamt'] > 0 or x['abgehaltene_termine'] > 0 or x['abgehaltene_termine_min'] > 0 or x['abgesagte_termine'] > 0
    )]
    # Nach Einnahmen sortieren (optional)
    result.sort(key=lambda x: x['einnahmen_gesamt'], reverse=True)
    return jsonify(result)


@auswertung_bp.post("/api/auswertung/anonym-export")
def auswertung_anonym_export():
    data = request.get_json() or {}
    start_date = _parse_date_or_none(data.get("start_date"))
    end_date = _parse_date_or_none(data.get("end_date"))
    reminders_only_for_invoices = bool(data.get("reminders_only_for_invoices", True))

    if not start_date or not end_date:
        return jsonify({"success": False, "error": "Start- und Enddatum sind erforderlich (YYYY-MM-DD)."}), 400
    if end_date < start_date:
        return jsonify({"success": False, "error": "Enddatum darf nicht vor dem Startdatum liegen."}), 400

    export_stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    period_label = f"{start_date.strftime('%Y%m%d')}_{end_date.strftime('%Y%m%d')}"
    export_base = os.path.join(app.root_path, "Exportordner")
    export_root = os.path.join(export_base, f"Anonymer_Export_{period_label}_{export_stamp}")
    rechnungen_dir = os.path.join(export_root, "Rechnungen")
    mahnungen_dir = os.path.join(export_root, "Mahnungen")
    os.makedirs(rechnungen_dir, exist_ok=True)
    os.makedirs(mahnungen_dir, exist_ok=True)

    rechnungen = [
        r for r in Rechnung.query.order_by(Rechnung.datum.asc(), Rechnung.rechnungsnr.asc()).all()
        if _date_in_range(r.datum, start_date, end_date)
    ]
    rechnung_ids_im_zeitraum = {r.id for r in rechnungen}
    mahnungen = [
        m for m in Mahnung.query.order_by(Mahnung.datum.asc(), Mahnung.mahnungsnr.asc()).all()
        if _date_in_range(m.datum, start_date, end_date)
        and (not reminders_only_for_invoices or m.rechnung_id in rechnung_ids_im_zeitraum)
    ]

    from routes.rechnungen_routes import generate_rechnung_pdf
    from routes.mahnungen_routes import generate_mahnung_pdf

    errors = []
    exported_rechnungen = 0
    exported_mahnungen = 0

    for rechnung in rechnungen:
        try:
            generate_rechnung_pdf(
                rechnung.id,
                save_to_disk=True,
                anonymize=True,
                output_dir=rechnungen_dir,
            )
            exported_rechnungen += 1
        except Exception as exc:
            errors.append(f"Rechnung {rechnung.rechnungsnr or rechnung.id}: {str(exc)}")

    for mahnung in sorted(mahnungen, key=lambda m: (str(m.datum or ""), int(m.mahnungsnr or 0), int(m.id or 0))):
        try:
            generate_mahnung_pdf(
                mahnung.id,
                save_to_disk=True,
                anonymize=True,
                output_dir=mahnungen_dir,
            )
            exported_mahnungen += 1
        except Exception as exc:
            errors.append(f"Mahnung {mahnung.mahnungsnr or mahnung.id}: {str(exc)}")

    return jsonify({
        "success": True,
        "export_folder": export_root,
        "rechnungen_count": exported_rechnungen,
        "mahnungen_count": exported_mahnungen,
        "errors": errors,
    })
