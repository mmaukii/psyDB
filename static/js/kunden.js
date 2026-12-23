// === LEISTUNGEN/THERAPIEFORMEN DYNAMISCH LADEN ===
async function ladeTherapieformenKunden() {
    const select = document.getElementById("therapieform");
    if (!select) return;
    select.innerHTML = '<option value="">– bitte wählen –</option>';
    try {
        const res = await fetch("/api/leistungen");
        if (!res.ok) throw new Error("Fehler beim Laden der Leistungen");
        const leistungen = await res.json();
        leistungen.filter(l => !l.gruppe).forEach(l => {
            // value: l.value, text: l.bezeichnung
            const opt = document.createElement("option");
            opt.value = l.value;
            opt.textContent = l.bezeichnung;
            select.appendChild(opt);
        });
    } catch (err) {
        console.error("Fehler beim Laden der Leistungen:", err);
        // Fallback: Option anzeigen
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "(Leistungen nicht ladbar)";
        select.appendChild(opt);
    }
}

document.addEventListener('DOMContentLoaded', ladeTherapieformenKunden);
let selectedKundeId = localStorage.getItem("selectedKundeId");
let isInitialLoad = true; //damit neu laden Kunde erkannt wird und dann nicht autoamatisch regeloadet
const KUNDEN_AKTIV_FILTER_KEY = "kundenAktivFilterState";
const KUNDEN_SORT_MODE_KEY = "kundenSortMode";

const kundentabelle = document.getElementById("kundentabelle");
const termineProKundeListe = document.getElementById("termineProKundeListe");
const form = document.getElementById("kundenForm");
const search = document.getElementById("search");
const kundenDokuText = document.getElementById("kundenDokuText");
const kundenDokuSaveBtn = document.getElementById("kundenDokuSaveBtn");
const mailKundeBtn = document.getElementById("mailKundeBtn");
const kuerzelInput = document.getElementById("kuerzel");
const kundenSortModeBtn = document.getElementById("kundenSortModeBtn");
const kundenSortOrderBtn = document.getElementById("kundenSortOrderBtn");
let kuerzelInvalid = false;
let kuerzelInvalidValue = "";

let kundenSortMode = localStorage.getItem(KUNDEN_SORT_MODE_KEY) === "termin" ? "termin" : "alphabetisch";
const kundenSortAscStored = localStorage.getItem("kundenSortAsc");
let kundenSortAsc = kundenSortAscStored === null ? true : kundenSortAscStored === "1";

function renderKundenSortLabel() {
    if (kundenSortModeBtn) {
        kundenSortModeBtn.textContent = kundenSortMode === "termin" ? "Termin" : "A-Z";
    }
    if (kundenSortOrderBtn) {
        kundenSortOrderBtn.textContent = kundenSortAsc ? "▲" : "▼";
    }
}

if (kundenSortModeBtn) {
    kundenSortModeBtn.addEventListener("click", () => {
        kundenSortMode = kundenSortMode === "alphabetisch" ? "termin" : "alphabetisch";
        localStorage.setItem(KUNDEN_SORT_MODE_KEY, kundenSortMode);
        renderKundenSortLabel();
        reloadKundenTabelle();
    });
}

if (kundenSortOrderBtn) {
    kundenSortOrderBtn.addEventListener("click", () => {
        kundenSortAsc = !kundenSortAsc;
        localStorage.setItem("kundenSortAsc", kundenSortAsc ? "1" : "0");
        renderKundenSortLabel();
        reloadKundenTabelle();
    });
}

const PDF_PASSWORT_CONFIG = {
    dummyValue: "dummy",
    messages: {
        empty: "PDF Passwort und PDF Passwort Hinweis duerfen nicht leer sein.",
        dummyDetected: "PDF Passwort oder Hinweis steht auf 'dummy'.",
        chooseAutoFill: "Soll der erste Vorschlag automatisch uebernommen werden?",
        keepDummy: "Mit 'dummy' speichern?"
    },
    hints: {
        fromSvnr: (value) => `ersten 4 Ziffern der SVNR`,
        fromTelefon: (value) => `letzten 4 Stellen der Telefonnummer`,
        fromPlz: (value) => `PLZ:`,
        fallback: (value) => `Passworthinweis automatisch gesetzt. Passwort: ${value}`,
        dummy: "dummy"
    }
};

function _trimmedValue(value) {
    return String(value || "").trim();
}

function _digitsOnly(value) {
    return String(value || "").replace(/\D/g, "");
}

function _getPdfFieldRefs(formElement) {
    return {
        passInput: formElement.querySelector('[name="pdf_passwort"]'),
        hintInput: formElement.querySelector('[name="pdf_passwort_hinweis"]')
    };
}

function _setPdfValues(formElement, password, hintText) {
    const { passInput, hintInput } = _getPdfFieldRefs(formElement);
    if (passInput) passInput.value = _trimmedValue(password);
    if (hintInput) hintInput.value = _trimmedValue(hintText);
}

function _getPdfSuggestions(formElement) {
    const candidates = [];
    const svnr = _digitsOnly(formElement.querySelector('[name="svnr"]')?.value);
    const tel = _digitsOnly(formElement.querySelector('[name="tel"]')?.value);
    const plz = _digitsOnly(formElement.querySelector('[name="plz"]')?.value);

    if (svnr.length >= 4) {
        candidates.push({
            source: "svnr",
            value: svnr.slice(0, 4),
            hint: PDF_PASSWORT_CONFIG.hints.fromSvnr(svnr.slice(0, 4))
        });
    }
    if (tel.length >= 4) {
        candidates.push({
            source: "telefon",
            value: tel.slice(-4),
            hint: PDF_PASSWORT_CONFIG.hints.fromTelefon(tel.slice(-4))
        });
    }
    if (plz.length >= 4) {
        candidates.push({
            source: "plz",
            value: plz.slice(0, 4),
            hint: PDF_PASSWORT_CONFIG.hints.fromPlz(plz.slice(0, 4))
        });
    }

    const seen = new Set();
    return candidates.filter(c => {
        const key = `${c.source}:${c.value}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function _autoFillPdfBySvnrIfBothEmpty(formElement) {
    const { passInput, hintInput } = _getPdfFieldRefs(formElement);
    if (!passInput || !hintInput) return false;

    const currentPass = _trimmedValue(passInput.value);
    const currentHint = _trimmedValue(hintInput.value);
    if (currentPass || currentHint) return false;

    const svnr = _digitsOnly(formElement.querySelector('[name="svnr"]')?.value);
    if (svnr.length < 4) return false;

    const pwd = svnr.slice(0, 4);
    _setPdfValues(formElement, pwd, PDF_PASSWORT_CONFIG.hints.fromSvnr(pwd));
    return true;
}

function ensurePdfPasswortFields(formElement) {
    const { passInput, hintInput } = _getPdfFieldRefs(formElement);
    if (!passInput || !hintInput) return true;

    _autoFillPdfBySvnrIfBothEmpty(formElement);

    let password = _trimmedValue(passInput.value);
    let hintText = _trimmedValue(hintInput.value);
    const initialSuggestions = _getPdfSuggestions(formElement);

    if (password && !hintText) {
        hintText = PDF_PASSWORT_CONFIG.hints.fallback(password);
        _setPdfValues(formElement, password, hintText);
    }

    if (!password && hintText) {
        if (initialSuggestions.length > 0) {
            _setPdfValues(formElement, initialSuggestions[0].value, initialSuggestions[0].hint);
        } else {
            _setPdfValues(formElement, PDF_PASSWORT_CONFIG.dummyValue, hintText);
        }
        password = _trimmedValue(passInput.value);
        hintText = _trimmedValue(hintInput.value);
    }

    if (!password && !hintText) {
        _setPdfValues(formElement, PDF_PASSWORT_CONFIG.dummyValue, PDF_PASSWORT_CONFIG.dummyValue);
        password = PDF_PASSWORT_CONFIG.dummyValue;
        hintText = PDF_PASSWORT_CONFIG.dummyValue;
        showToast("PDF Passwort/Hinweis wurden auf 'dummy' gesetzt (keine Quelle vorhanden).", null, "warn");
    }

    const isDummy = (value) => _trimmedValue(value).toLowerCase() === PDF_PASSWORT_CONFIG.dummyValue;
    const hasEmpty = !password || !hintText;
    const hasDummy = isDummy(password) || isDummy(hintText);

    if (!hasEmpty && !hasDummy) {
        return true;
    }

    const suggestions = _getPdfSuggestions(formElement);
    let msg = hasEmpty ? PDF_PASSWORT_CONFIG.messages.empty : PDF_PASSWORT_CONFIG.messages.dummyDetected;

    if (suggestions.length > 0) {
        msg += "\n\nVorschlaege fuer automatisches Ausfuellen:";
        msg += `\n- SVNR (erste 4) / Telefonnummer (letzte 4) / PLZ`;
        msg += `\n- Erster Vorschlag jetzt: ${suggestions[0].value}`;
        msg += `\n\n${PDF_PASSWORT_CONFIG.messages.chooseAutoFill}`;

        if (confirm(msg)) {
            _setPdfValues(formElement, suggestions[0].value, suggestions[0].hint);
            return true;
        }
    }

    if (hasEmpty) {
        showToast("Speichern abgebrochen: PDF Passwort und Hinweis bitte ausfuellen.", null, "warn");
        return false;
    }

    return confirm(`${msg}\n\n${PDF_PASSWORT_CONFIG.messages.keepDummy}`);
}

if (mailKundeBtn) {
    mailKundeBtn.addEventListener("click", () => {
        const email = (form.email.value || "").trim();
        if (!email) {
            alert("Mailversand nicht möglich: Für diesen Kunden ist keine E-Mail-Adresse hinterlegt.");
            return;
        }

        const subject = "Info";
        const body = "Guten Tag!\n\n";
        const mailto = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        window.location.href = mailto;
    });
}

if (kuerzelInput) {
    kuerzelInput.addEventListener("input", () => {
        kuerzelInvalid = false;
        kuerzelInvalidValue = "";
    });

    kuerzelInput.addEventListener("focus", async () => {
        console.log("Kürzel Input Fokus - automatische Generierung prüfen");
        if (kuerzelInput.value.trim() !== "") return;
        // Prüfe Programmvariable
        let autoKuerzel = await ladeProgrammvariableNachName("auto_kuerzel_kunden");
        if (String(autoKuerzel) !== "1") return;

        // Hole Vorname und Nachname
        const vorname = (form.vorname.value || "").trim();
        const nachname = (form.nachname.value || "").trim();
        if (!vorname || !nachname) return;

        // Hilfsfunktion: ersten Konsonanten nach dem 1. Buchstaben
        function ersterKonsonant(str) {
            const VOKALE = "aeiouäöüAEIOUÄÖÜ";
            for (let i = 1; i < str.length; i++) {
                if (VOKALE.indexOf(str[i]) === -1 && /[a-zA-ZäöüÄÖÜ]/.test(str[i])) {
                    return str[i];
                }
            }
            return "";
        }
        let k = "";
        k += vorname[0] || "";
        k += ersterKonsonant(vorname) || "";
        k += nachname[0] || "";
        k += ersterKonsonant(nachname) || "";
        k = k.toUpperCase();

        // Hole alle bestehenden Kürzel aus der Kundentabelle
        const alleKuerzel = Array.from(document.querySelectorAll("#kundentabelle tbody tr"))
            .map(row => (row.dataset.kuerzel || "").toUpperCase());

        let kandidat = k;
        let nummer = 1;
        while (alleKuerzel.includes(kandidat)) {
            kandidat = k + nummer;
            nummer++;
        }
        kuerzelInput.value = kandidat;
    });

    kuerzelInput.addEventListener("blur", async () => {
        const kuerzel = (kuerzelInput.value || "").trim();
        if (!kuerzel) return;
        const original = (kuerzelInput.dataset.original || "").toLowerCase();
        if (kuerzel.toLowerCase() === original) return;
        if (kuerzelInvalid && kuerzel.toLowerCase() === kuerzelInvalidValue) {
            return;
        }

        try {
            const res = await fetch("/api/kunden");
            if (!res.ok) throw new Error("Fehler beim Laden der Kunden");
            const kunden = await res.json();
            const currentId = form.id.value ? String(form.id.value) : "";
            const kuerzelLower = kuerzel.toLowerCase();
            const exists = kunden.find(k => String(k.kuerzel || "").toLowerCase() === kuerzelLower && String(k.id) !== currentId);
            if (exists) {
                alert("Kürzel ist bereits vergeben!");
                kuerzelInvalid = true;
                kuerzelInvalidValue = kuerzelLower;
                kuerzelInput.focus();
                kuerzelInput.select();
            }
        } catch (err) {
            console.error(err);
        }
    });
}

///Bereich Kunden über filter Auswählen und Formualr verwalten
// Filterfunktion
search.addEventListener("input", () => {
    const term = search.value.toLowerCase();
    kundentabelle.querySelectorAll("tbody tr").forEach(row => {
        const kuerzel = row.dataset.kuerzel.toLowerCase();
        const nachname = row.dataset.nachname.toLowerCase(); // dataset muss vorhanden sein
        row.style.display = (kuerzel.includes(term) || nachname.includes(term)) ? "" : "none";
    });
});

// Klick auf Kundenzeile
kundentabelle.addEventListener("click", async (e) => {
    const row = e.target.closest("tr[data-id]");
    if (!row) return;
    
    const kundeId = row.dataset.id;

     // ✅ Gruppen des Kunden laden
    await ladeGruppenDesKunden(kundeId);

    // ✅ dauerhaft speichern
    localStorage.setItem("selectedKundeId", kundeId);
    console.log("Selected Kunde ID gespeichert:", kundeId);

    // Standort laden und Wert setzen
    const standortId = row.dataset.standort_id || "";
    await loadStandorteDropdown(standortId);

    // Druckvorlage laden und Wert setzen
    const druckvorlageId = row.dataset.druckvorlage_id || "";
    await loadDruckvorlagenDropdown(druckvorlageId);


    // Visuelle Markierung
    kundentabelle.querySelectorAll("tr").forEach(r => r.classList.remove("selected"));
    row.classList.add("selected");
    console.log("Kunde ausgewählt:", row.dataset.id);
    console.log("Kundendaten:", row.dataset);

    // Formular füllen
    form.id.value = row.dataset.id || "";
    form.nachname.value = row.dataset.nachname || "";
    form.vorname.value = row.dataset.vorname || "";
    form.email.value = row.dataset.email || "";
    form.adresse.value = row.dataset.adresse || "";
    form.plz.value = row.dataset.plz || "";
    form.ort.value = row.dataset.ort || "";
    form.tel.value = row.dataset.tel || "";
    form.kuerzel.value = row.dataset.kuerzel || "";
    if (kuerzelInput) {
        kuerzelInput.dataset.original = (row.dataset.kuerzel || "").toLowerCase();
    }
    form.stundensatz.value = row.dataset.stundensatz || "";
    form.dauer_min.value = row.dataset.dauer_min || "";
    form.standardtermintext.value = row.dataset.standardtermintext || "";
    form.standortKuerzel.value = standortId;
    form.druckvorlageId.value = druckvorlageId;
    form.geschlecht.value = row.dataset.geschlecht || "";
    form.therapieform.value = row.dataset.therapieform || "";
    form.gebdatum.value = row.dataset.gebdatum || "";
    form.ust.checked = row.dataset.ust === "1" || row.dataset.ust === "true";
    if (kundenDokuText) {
        kundenDokuText.value = row.dataset.doku || "";
    }
    form.rechnungTextObenVorgabe.value = row.dataset.rechnungtextobenvorgabe || "";
    form.rechnungTextUntenVorgabe.value = row.dataset.rechnungtextuntenvorgabe || "";
    form.aktiv.checked = row.dataset.aktiv === "1" || row.dataset.aktiv === "true";
    form.svnr.value = row.dataset.svnr || "";
    form.krankenkasse.value = row.dataset.krankenkasse || "";
    form.diagnose.value = row.dataset.diagnose || "";
    form.pdf_passwort.value = row.dataset.pdf_passwort || "";
    form.pdf_passwort_hinweis.value = row.dataset.pdf_passwort_hinweis || "";
    
    
    // Termine laden
    await reloadTermineFuerKunde(row.dataset.id);

});

//laden der Terminetabelle
async function reloadTermineFuerKunde(kundeId) {
    try {
        const response = await fetch(`/api/termine/kunde_rnr/${kundeId}`);
        if (!response.ok) throw new Error("Fehler beim Laden der Termine");
        
        const termine = await response.json();
        console.log("Geladene Termine für Kunde", kundeId, termine);

        // Statistik: aufgeteilt nach Einzel- und Gruppenterminen
        const heute = new Date().toISOString().slice(0, 10);
        const istGruppentermin = (st) => Boolean(st.gruppentermin_id) || Boolean(st.nur_gruppentermin);

        const einzel = termine.filter(st => !istGruppentermin(st));
        const gruppe = termine.filter(st => istGruppentermin(st));

        const einzelVergangen = einzel.filter(st => !st.abgesagt && st.datum < heute).length;
        const einzelGeplant = einzel.filter(st => !st.abgesagt && st.datum >= heute).length;
        const einzelAbgesagt = einzel.filter(st => !!st.abgesagt).length;

        const gruppeVergangen = gruppe.filter(st => !st.abgesagt && st.datum < heute).length;
        const gruppeGeplant = gruppe.filter(st => !st.abgesagt && st.datum >= heute).length;
        const gruppeAbgesagt = gruppe.filter(st => !!st.abgesagt).length;
        const gruppeGefehl = gruppe.filter(st => Boolean(st.nur_gruppentermin) && !st.abgesagt && st.datum < heute).length;

        const statsEl = document.getElementById("kundeTermineStats");
        if (statsEl) {
            const baueStatsText = (titel, werte) => {
                const teile = [];
                if (Number(werte.abgeh) > 0) teile.push(`Abgeh:${werte.abgeh}`);
                if (Number(werte.gepl) > 0) teile.push(`Gepl:${werte.gepl}`);
                if (Number(werte.abges) > 0) teile.push(`Abges:${werte.abges}`);
                if (Number(werte.gefehl) > 0) teile.push(`Gefehl.:${werte.gefehl}`);
                return teile.length ? `${titel} (${teile.join(" ")})` : "";
            };

            statsEl.textContent = [
                baueStatsText("Einzel", { abgeh: einzelVergangen, gepl: einzelGeplant, abges: einzelAbgesagt }),
                baueStatsText("Gruppe", { abgeh: gruppeVergangen, gepl: gruppeGeplant, abges: gruppeAbgesagt, gefehl: gruppeGefehl })
            ].filter(Boolean).join(" | ");
        }

        if (termine.length === 0) {
            termineProKundeListe.innerHTML =
                `<tr><td colspan="6">Keine Termine vorhanden.</td></tr>`;
            return;
        }



        // Sortierbare Spalten definieren
        const columns = [
            { key: 'datum', label: 'Datum' },
            { key: 'startzeit', label: 'Startzeit' },
            { key: 'endzeit', label: 'Endzeit' },
            { key: 'beschreibung', label: 'Beschreibung' },
            { key: 'gruppenkuerzel', label: 'Gruppe', dynamic: true },
            { key: 'betrag', label: 'Betrag' },
            { key: null, label: 'Aktion', isAction: true }
        ];
        if (!window.termineKundeSort) window.termineKundeSort = { col: null, asc: true };
        // Prüfen, ob mindestens ein Termin ein Gruppenkürzel hat
        const hatGruppenkuerzel = termine.some(st => st.gruppenkuerzel && st.gruppenkuerzel !== "");
        // Tabellenkopf dynamisch erzeugen (mit Sortiericons)
        const thead = document.getElementById("termineproKundeTabelle").querySelector("thead tr");
        if (thead) {
            thead.innerHTML = columns.map((col, idx) => {
                if (col.dynamic && !hatGruppenkuerzel) return `<th id=\"thGruppenkuerzel\" style=\"display:none;\"></th>`;
                if (col.dynamic && hatGruppenkuerzel) return `<th id=\"thGruppenkuerzel\" style=\"cursor:pointer;user-select:none;\" onclick=\"window.termineKundeSortCol && window.termineKundeSortCol('${col.key}')\">${col.label} <span style='font-size:0.8em;'>${window.termineKundeSort.col===col.key?(window.termineKundeSort.asc?'▲':'▼'):'↕'}</span></th>`;
                if (!col.key) return `<th>${col.label}</th>`;
                return `<th style=\"cursor:pointer;user-select:none;\" onclick=\"window.termineKundeSortCol && window.termineKundeSortCol('${col.key}')\">${col.label} <span style='font-size:0.8em;'>${window.termineKundeSort.col===col.key?(window.termineKundeSort.asc?'▲':'▼'):'↕'}</span></th>`;
            }).join("");
        }
        // Sortierung anwenden
        let termineSorted = [...termine];
        if (window.termineKundeSort.col) {
            termineSorted.sort((a, b) => {
                let va = a[window.termineKundeSort.col] || '';
                let vb = b[window.termineKundeSort.col] || '';
                // Spezialfall: Datum
                if (window.termineKundeSort.col === 'datum') {
                    va = va || '';
                    vb = vb || '';
                    return window.termineKundeSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
                }
                // Betrag als Zahl
                if (window.termineKundeSort.col === 'betrag') {
                    va = parseFloat(va) || 0;
                    vb = parseFloat(vb) || 0;
                    return window.termineKundeSort.asc ? va - vb : vb - va;
                }
                // Standard: Stringvergleich
                if (typeof va === 'string' && typeof vb === 'string') {
                    return window.termineKundeSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
                } else {
                    return window.termineKundeSort.asc ? va - vb : vb - va;
                }
            });
        }
        termineProKundeListe.innerHTML = termineSorted.map(st => {
        // Globale Sortierfunktion für OnClick
        window.termineKundeSortCol = function(colKey) {
            if (window.termineKundeSort.col === colKey) {
                window.termineKundeSort.asc = !window.termineKundeSort.asc;
            } else {
                window.termineKundeSort.col = colKey;
                window.termineKundeSort.asc = true;
            }
            reloadTermineFuerKunde(kundeId);
        };

            // Datum formatieren inkl. Wochentag
            const datumParts = st.datum.split("-");
            const datumObj = new Date(Number(datumParts[0]), Number(datumParts[1]) - 1, Number(datumParts[2]));
            const wochentage = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."];
            const wochentag = wochentage[datumObj.getDay()];
            const datumDeutsch = `${wochentag} ${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(2)}`;

            // Betrag formatieren
            let betragNum = parseFloat(st.betrag);
            let betragFormatted = isNaN(betragNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(betragNum);

            // Zeitfelder in lokale Zeit umwandeln (Datum für Zeitzonen-Korrektheit berücksichtigen)
            function utcToLocalTime(dateStr, utcTime) {
                if (!dateStr || !utcTime) return "";
                const [h, m, s] = utcTime.split(":");
                const date = new Date(Date.UTC(
                    parseInt(dateStr.slice(0, 4)),
                    parseInt(dateStr.slice(5, 7)) - 1,
                    parseInt(dateStr.slice(8, 10)),
                    h, m, s || 0
                ));
                return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            }
            const localStart = st.startzeit;
            const localEnd = st.endzeit;

            const istNurGruppentermin = Boolean(st.nur_gruppentermin);

            // Doku-Status für Button-Rahmen:
            // - Blau: nur allgemeine Doku
            // - Grün: persönliche Doku vorhanden (oder Legacy-Trenner "***" in doku)
            const dokuRaw = (st.doku || "").trim();
            const persDokuRaw = (st.pers_doku || "").trim();
            const hasAnyDoku = dokuRaw.length > 0 || persDokuRaw.length > 0;
            const hasPersDoku = persDokuRaw.length > 0 || dokuRaw.includes("***");
            const dokuBorderStyle = hasPersDoku
                ? "border:4px solid #2e7d32;"
                : (hasAnyDoku ? "border:4px solid #4c86ddff;" : "");
            const dokuButton = `<button class="dokuBtntermineproKunde table-btn" data-id="${st.id}" title="Doku Eintrag erstellen/bearbeiten" style="${dokuBorderStyle}pointer-events:auto;position:relative;z-index:2;cursor:pointer;">📚</button>`;

            // Buttons: je nach Status
            let buttons = "";
            if (istNurGruppentermin) {
                buttons = `<span style="color:#666;">aus Gruppe</span>`;
            } else if (st.abgesagt) {
                buttons = `<button class="restoreBtntermineproKunde table-btn" data-id="${st.id}" title="Termin wiederherstellen">📅↩️</button>`;
                buttons += `<button class="deleteBtntermineproKunde table-btn" data-id="${st.id}" title="Datensatz löschen">🗑️</button>`;
                buttons += dokuButton;
            } else {
                if (st.rechnungsnr) {
                    buttons = `
                        ${dokuButton}
                        <span style="margin-right: 0.5em; ">ReNr ${st.rechnungsnr}</span>
                    `;
                } else {
                    buttons = `
                        <button class="editBtntermineproKunde table-btn" data-id="${st.id}" title="Datensatz editieren">🛠️</button>
                        ${dokuButton}
                        <button class="absageBtntermineproKunde table-btn" data-id="${st.id}" title="Ereignis absagen">🚫</button>
                        <button class="deleteBtntermineproKunde table-btn" data-id="${st.id}" title="Datensatz löschen">🗑️</button>
                    `;
                }
            }

            // Zeile zurückgeben, Klasse "abgesagt" setzen, optional display:none wenn Toggle aktiv
            const rowStyles = [];
            if (st.abgesagt && toggleAbgesagtBtn.dataset.show === "false") rowStyles.push("display:none;");
            if (istNurGruppentermin) rowStyles.push("opacity:0.55;color:#666;");
            const rowStyle = rowStyles.join(" ");

            // Gruppenkürzel anzeigen (wie in termine.js)
            const gruppenkuerzel = st.gruppenkuerzel || "";
            const istNichtVerrechnet = Number(st.nicht_verrechnet) === 1;
            const beschreibungAnzeige = st.beschreibung || "";
            const betragAnzeige = istNichtVerrechnet
                ? `<span title="Nicht verrechnet">N.V.</span>`
                : `${betragFormatted} €`;

            // Gruppenspalte in Zeile ggf. ausblenden
            const gruppenTd = hatGruppenkuerzel ? `<td align="center">${gruppenkuerzel}</td>` : "";

            return `
                <tr data-id="${st.id || ''}" class="${st.abgesagt ? 'abgesagt' : ''}${istNurGruppentermin ? ' nur-gruppentermin' : ''}" style="${rowStyle}" title="${istNurGruppentermin ? 'Gruppentermin aus Gruppenzugehoerigkeit ohne angelegten Kundentermin' : ''}">
                    <th align="center">${datumDeutsch}</th>
                    <td align="center">${localStart}</td>
                    <td align="center">${localEnd}</td>
                    <td>${beschreibungAnzeige}</td>
                     ${gruppenTd}
                    <td align="right">${betragAnzeige}</td>
                    <td>${buttons}</td>
                </tr>
            `;
        }).join("");

        hideAbgesagteRows(); // falls Toggle aktiv
    } catch (err) {
        console.error(err);
        termineProKundeListe.innerHTML =
            `<tr><td colspan="6">Fehler beim Laden der Termine.</td></tr>`;
    }
}

//zeilen ein ausblenden
const toggleButton = document.getElementById("toggleButton");
const kundenBereich = document.getElementById("kundenBereich");

function setDetailsVisibility(isVisible) {
    kundenBereich.style.display = isVisible ? "grid" : "none";
    toggleButton.textContent = isVisible ? "Details ausblenden" : "Details einblenden";
    toggleButton.classList.toggle("active", isVisible);
}

toggleButton.addEventListener("click", () => {
    const isHidden = kundenBereich.style.display === "none" || kundenBereich.style.display === "";

    setDetailsVisibility(isHidden);
});

// Neuer Kunde
document.getElementById("neuBtn").addEventListener("click", () => {
    localStorage.removeItem("selectedKundeId");

    form.reset();
    form.id.value = "";
    form.aktiv.checked = true;  // ⭐ aktiv standardmäßig anhaken
    // Gruppen-Auswahl zurücksetzen (kein vorausgewählter Eintrag bei neuem Klienten)
    ausgewaehlteGruppen = [];
    const gruppenTags = document.getElementById("gruppenTags");
    if (gruppenTags) gruppenTags.innerHTML = "";
    if (input) input.value = "";
    if (suggestions) suggestions.innerHTML = "";
    document.querySelectorAll("#gruppenHidden").forEach(el => el.value = "");
    if (kundenDokuText) {
        kundenDokuText.value = "";
    }
    if (kuerzelInput) {
        kuerzelInput.dataset.original = "";
    }

    // Standard-Standort automatisch vorwählen
    fetch('/api/standorte')
        .then(res => res.json())
        .then(standorte => {
            const standardStandort = standorte.find(s => s.standard);
            if (standardStandort) {
                const standortSelect = document.getElementById('standortKuerzel');
                if (standortSelect) standortSelect.value = standardStandort.id;
            }
        });

    // Standardtexte für Rechnung oben/unten aus Programmvariablen laden
    Promise.all([
        fetch('/api/programmvariablen/by-name/rechnung_text_oben').then(r => r.ok ? r.json() : {wert: ""}).catch(() => ({wert: ""})),
        fetch('/api/programmvariablen/by-name/rechnung_text_unten').then(r => r.ok ? r.json() : {wert: ""}).catch(() => ({wert: ""}))
    ]).then(([oben, unten]) => {
        if (form.rechnungTextObenVorgabe) form.rechnungTextObenVorgabe.value = oben.wert || "";
        if (form.rechnungTextUntenVorgabe) form.rechnungTextUntenVorgabe.value = unten.wert || "";
    });

    kundentabelle.querySelectorAll("tr").forEach(r => r.classList.remove("selected"));
    termineProKundeListe.innerHTML = "";
    const kundeStatsEl = document.getElementById("kundeTermineStats");
    if (kundeStatsEl) kundeStatsEl.textContent = "";

    // ✅ Kundenbereich einblenden
    setDetailsVisibility(true);

    reloadKundenTabelle();
});


// Kunde löschen
document.getElementById("loeschenBtn").addEventListener("click", async () => {
    const id = form.id.value;
    if (!id) return alert("Kein Kunde ausgewählt.");

    // Auswahl-Dialog: Nur Kunde löschen oder auch alle Termine?
    // Dialog mit Buttons statt prompt
    const dialog = document.createElement("div");
    dialog.style.position = "fixed";
    dialog.style.left = "0";
    dialog.style.top = "0";
    dialog.style.width = "100vw";
    dialog.style.height = "100vh";
    dialog.style.background = "rgba(0,0,0,0.3)";
    dialog.style.display = "flex";
    dialog.style.alignItems = "center";
    dialog.style.justifyContent = "center";
    dialog.style.zIndex = 9999;

    dialog.innerHTML = `
        <div style="background:#fff;padding:2em;border-radius:8px;box-shadow:0 2px 12px #0002;max-width:90vw;">
            <div style="margin-bottom:1em;">
                <b>Wie möchten Sie fortfahren?</b><br>
                <small>Termine mitlöschen um auch Doku mitzulöschen. Wählen Sie eine Option</small>
            </div>
            <button id="kundeNurLoeschenBtn" style="margin-right:1em;">Nur Kunde löschen</button>
            <button id="kundeUndTermineLoeschenBtn" style="margin-right:1em;">Kunde und ALLE Termine löschen</button>
            <button id="abbrechenBtn">Abbrechen</button>
        </div>
    `;
    document.body.appendChild(dialog);

    // Promise für Auswahl
    const auswahl = await new Promise(resolve => {
        dialog.querySelector("#kundeNurLoeschenBtn").onclick = () => resolve("1");
        dialog.querySelector("#kundeUndTermineLoeschenBtn").onclick = () => resolve("2");
        dialog.querySelector("#abbrechenBtn").onclick = () => resolve(null);
    });

    dialog.remove();

    if (!auswahl) return; // Abbruch
    if (auswahl !== "1" && auswahl !== "2") {
        alert("Ungültige Eingabe. Vorgang abgebrochen.");
        return;
    }

    if (auswahl === "2") {
        // Alle Termine des Kunden löschen
        try {
            // Hole alle Termine für den Kunden
            const termineRes = await fetch(`/api/termine/kunde_rnr/${id}`);
            if (!termineRes.ok) throw new Error("Fehler beim Laden der Termine");
            const termine = await termineRes.json();
            showToast("Termin wird gelöscht", null );
            for (const termin of termine) {
                // Einzelnen Termin löschen
                
                await fetch(`/api/termine/${termin.id}`, { method: "DELETE" });
            }
        } catch (err) {
            showToast("Fehler beim Löschen der Termine: " + err.message, null, "warn");
            return;
        }
    }

    
    showToast("Klient wird gelöscht", null );
    const response = await fetch(`/api/kunden/${id}`, { method: "DELETE" });

    if (!response.ok) {
        showToast("Klient konnte nicht gelöscht werden.", null, "warn");
        return;
    }
    //ui anpassen
    const row = kundentabelle.querySelector(`tr[data-id='${id}']`);
    if (row) row.remove();
    form.reset();
});



//Termine löschen mit button aus Tabelle Termine
const termineProKundeListeElement = document.getElementById("termineProKundeListe");
termineProKundeListeElement.addEventListener("click", async (e) => {
    //lösch Buttone gedrückt
    if (e.target.classList.contains("deleteBtntermineproKunde")) {
        const id = e.target.dataset.id;
        // Optional: Rückfrage zur Sicherheit
        if (!confirm("Soll dieser Eintrag wirklich gelöscht werden?")) return;

        try {
            const res =  await fetch(`api/termine/${id}`, { method: "DELETE" });
            if (res.ok) {
                console.log(`🗑️ Termin ${id} gelöscht`);
                const kundeId = form?.querySelector('[name="id"]')?.value || localStorage.getItem("selectedKundeId");
                if (kundeId) {
                    await reloadTermineFuerKunde(kundeId);
                }
            } else {
                alert("Fehler beim Löschen!");
            }
        } catch (err) {
            console.error("Fehler:", err);
            alert("Verbindung fehlgeschlagen.");
        }
    }
    //ändern Buttone gedrückt
    if (e.target.classList.contains("editBtntermineproKunde")) {
        //das skript sollte nach termineModal.js verschoben werden
        const id = e.target.dataset.id;
        console.log("Termin bearbeiten, ID:", id);
     
        const response = await fetch(`/api/termine/${id}`);
		if (!response.ok) throw new Error("Fehler beim Laden der Termine");
		const stunde = await response.json();
        console.log("Geladene Termin:", stunde);
        openfensterTerminAnpassen({
            stundensatz: stunde.betrag || "",
            beschreibung: stunde.beschreibung || "",
            datum: stunde.datum || "",
            startzeit: stunde.startzeit || "",
            endzeit: stunde.endzeit || "",
            stundeId: stunde.id || "",
            kundeId: id || "",
            therapieform: stunde.therapieform || "",
            ust: stunde.ust || "0",
            push_termin: 1,  // ✅ Push-Flag für das Backend
        });
        
        
    }


    if (e.target.classList.contains("absageBtntermineproKunde")) {
        const stundeId = e.target.dataset.id;
        // --- Doku-Eintrag abfragen ---
        let dokuText = prompt("Optional: Doku-Eintrag zur Absage hinzufügen (leer lassen für keinen Eintrag):", "");
        if (dokuText === null) return; // Abbruch

        // --- Fetch im Hintergrund ---
        fetch(`/api/termine/${stundeId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ abgesagt: 1, doku: dokuText })
        })
        .then(res => {
            if (!res.ok) throw new Error("Fehler beim Absagen");
            return res.text();
        })
        .then(result => {
            // Nach erfolgreicher Absage Tabelle neu laden, damit die Button-Logik korrekt ist
            const kundeId = document.getElementById("kundenForm").id.value;
            reloadTermineFuerKunde(kundeId);
        })
        .catch(err => {
            console.error(err);
            alert("Absage konnte nicht gespeichert werden!");
        });
    }
    // ===============================
    // 📚 DOKU BUTTON GEDRÜCKT
    // ===============================
    const dokuBtn = e.target.closest ? e.target.closest(".dokuBtntermineproKunde") : null;
    if (dokuBtn) {
        const termineId = dokuBtn.dataset.id;
        console.log("Doku Button gedrückt für Termin ID:", termineId);
        const res = await fetch(`/api/termine/${termineId}`);
        if (!res.ok) {
            alert("Fehler beim Laden der Doku!");
            return;
        }
         const stunde = await res.json();

        console.log("📚 Doku öffnen für Termin:", termineId);

        // Datum formatieren für Titelanzeige
        const datumParts = (stunde.datum || "").split("-");
        const datumDoku = datumParts.length === 3
            ? `${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(2)}`
            : (stunde.datum || "");
        const kuerzelDoku = stunde.kuerzel || form?.kuerzel?.value || "";

        openFensterDoku({
            termineId,
            doku : stunde.doku || "",
            pers_doku: stunde.pers_doku || "",
            datum: datumDoku,
            kuerzel: kuerzelDoku
        });
    }


        // Wiederherstellen-Button gedrückt
        if (e.target.classList.contains("restoreBtntermineproKunde")) {
            console.log("Termin wiederherstellen, ID:", e.target.dataset.id);
            const stundeId = e.target.dataset.id;
            if (!confirm("Soll dieser Termin wirklich wiederhergestellt werden?")) return;
            const row = e.target.closest("tr");
            // UI sofort anpassen
            row.classList.remove("abgesagt");
            // Fetch im Hintergrund
            try {
                const res = await fetch(`/api/termine/${stundeId}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ abgesagt: null })
                });
                if (!res.ok) throw new Error("Fehler beim Wiederherstellen");
                // Toggle-Status für abgesagte Zeilen merken
                const showAbgesagte = toggleAbgesagtBtn.dataset.show;
                // Tabelle neu laden, damit Buttons und Status stimmen
                const kundeId = document.getElementById("kundenForm").id.value;
                await reloadTermineFuerKunde(kundeId);
                // Toggle-Status wiederherstellen
                toggleAbgesagtBtn.dataset.show = showAbgesagte;
                if (showAbgesagte === "true") {
                    toggleAbgesagtBtn.textContent = "Abgesagte ausblenden";
                    // Alle abgesagten Zeilen einblenden
                    document.querySelectorAll("#termineProKundeListe tr.abgesagt").forEach(row => {
                        row.style.display = "";
                    });
                } else {
                    toggleAbgesagtBtn.textContent = "Abgesagte anzeigen";
                    hideAbgesagteRows();
                }
            } catch (err) {
                alert("Fehler beim Wiederherstellen: " + err.message);
            }
        }
});

document.addEventListener("kalenderTermineAnpassung", function (e) {
    console.log("📅 Termin gespeichert, Kalender aktualisieren", e.detail);

    reloadTermineFuerKunde(document.getElementById("kundenForm").id.value); // einfach, zuverlässig
});

// Doku-Änderung sofort in der Anzeige übernehmen (z. B. Rahmenfarbe am Doku-Button)
document.addEventListener("dokuGespeichert", function () {
    const kundeId = form?.querySelector('[name="id"]')?.value || localStorage.getItem("selectedKundeId");
    if (!kundeId) return;
    reloadTermineFuerKunde(kundeId);
});


// Referenz auf Button holen
const toggleAbgesagtBtn = document.getElementById("toggleAbgesagtBtn");

// Startzustand: abgesagte Zeilen verstecken (auch bei dynamisch geladenen)
function hideAbgesagteRows() {
  document.querySelectorAll("#termineProKundeListe tr.abgesagt").forEach(row => {
    row.style.display = "none";
  });
  console.log("Abgesagte Zeilen ausgeblendet");
}
hideAbgesagteRows();

// Klick-Event für Toggle-Button
toggleAbgesagtBtn.addEventListener("click", () => {
  const currentlyShown = toggleAbgesagtBtn.dataset.show === "true";
  const rows = document.querySelectorAll("#termineProKundeListe tr.abgesagt");

  rows.forEach(row => {
    row.style.display = currentlyShown ? "none" : "";
  });

  toggleAbgesagtBtn.dataset.show = (!currentlyShown).toString();
  toggleAbgesagtBtn.textContent = currentlyShown
    ? "Abgesagte anzeigen"
    : "Abgesagte ausblenden";
});

// Falls Zeilen später dynamisch eingefügt werden → MutationObserver nutzen
const observer = new MutationObserver(() => {
  if (toggleAbgesagtBtn.dataset.show === "false") {
    hideAbgesagteRows();
  }
});
observer.observe(document.getElementById("termineProKundeListe"), { childList: true });

// Tab Umschalten im Kundenbereich
document.addEventListener("DOMContentLoaded", () => {
    const tabs = document.querySelectorAll(".tab");
    const contents = document.querySelectorAll(".tab-content");

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            contents.forEach(c => c.classList.remove("active"));

            tab.classList.add("active");
            document.getElementById(tab.dataset.tab).classList.add("active");

            if (toggleAbgesagtBtn) {
                toggleAbgesagtBtn.style.display = tab.dataset.tab === "kunden-termine" ? "" : "none";
            }
        });
    });
});

// Kunden-Doku speichern
if (kundenDokuSaveBtn) {
    kundenDokuSaveBtn.addEventListener("click", async () => {
        const id = form.id.value;
        if (!id) {
            alert("Bitte zuerst einen Kunden auswählen!");
            return;
        }
        const doku = kundenDokuText ? kundenDokuText.value : "";

        try {
            const response = await fetch(`/api/kunden/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ doku })
            });
            const data = await response.json();

            if (!data.success) {
                showToast(data.error || "Fehler beim Speichern", null, "warn");
                return;
            }

            const row = kundentabelle.querySelector(`tr[data-id='${id}']`);
            if (row) {
                row.dataset.doku = doku;
            }
            showToast("Gespeichert!");
        } catch (err) {
            console.error("Fehler beim Speichern:", err);
            showToast("Fehler beim Speichern. Siehe Konsole für Details.", null, "warn");
        }
    });
}

function loadStandorteDropdown(selectedId = null) {
    const select = document.getElementById('standortKuerzel');
    select.innerHTML = '<option value="">-- bitte wählen --</option>';

    return fetch('/api/standorte')
        .then(res => res.json())
        .then(data => {
            data.forEach(s => {
                const option = document.createElement('option');
                option.value = s.id;       // ID speichern
                option.textContent = s.kuerzel; 
                select.appendChild(option);
            });

            if (selectedId) {
                select.value = selectedId; // Wert direkt setzen
            }
        })
        .catch(err => console.error('Fehler beim Laden der Standorte:', err));
}

function loadDruckvorlagenDropdown(selectedId = null) {
    const select = document.getElementById('druckvorlageId');
    if (!select) return Promise.resolve();

    select.innerHTML = '<option value="">-- bitte wählen --</option>';

    // IDs: 1 = Therapie, 2 = Therapie-KKasse, 3 = Unternehmerisch
    const erlaubteDruckvorlagen = [
        { id: 1, name: "Therapie" },
        { id: 2, name: "Therapie-KKasse" },
        { id: 3, name: "Unternehmerisch" },
    ];

    erlaubteDruckvorlagen.forEach(vorlage => {
        const option = document.createElement('option');
        option.value = vorlage.id;
        option.textContent = vorlage.name;
        select.appendChild(option);
    });

    if (selectedId) {
        select.value = selectedId;
    }
    return Promise.resolve();
}
const kundenForm = document.getElementById("kundenForm");
const saveBtn = document.getElementById("saveBtn");

function getMissingRequiredFieldNames(formElement) {
    if (!formElement) return [];

    return Array.from(formElement.querySelectorAll("[required]"))
        .filter(field => !field.checkValidity())
        .map(field => {
            const label = formElement.querySelector(`label[for="${field.id}"]`);
            return (label ? label.textContent : field.name || field.id || "Pflichtfeld")
                .replace(/\*/g, "")
                .replace(/\s+/g, " ")
                .replace(/:$/g, "")
                .trim();
        });
}

if (saveBtn) {
    saveBtn.addEventListener("click", (e) => {
        e.preventDefault();
        if (kundenForm) {
            const missingFields = getMissingRequiredFieldNames(kundenForm);
            if (missingFields.length > 0) {
                showToast(`Speichern nicht möglich. Bitte Pflichtfelder ausfüllen: ${missingFields.join(", ")}`, null, "warn");
                kundenForm.reportValidity();
                return;
            }
            if (!ensurePdfPasswortFields(kundenForm)) {
                return;
            }
            kundenForm.requestSubmit();
        }
    });
}

const svnrInput = document.getElementById("svnr");
if (svnrInput && kundenForm) {
    svnrInput.addEventListener("blur", () => {
        const changed = _autoFillPdfBySvnrIfBothEmpty(kundenForm);
        if (changed) {
            showToast("PDF Passwort aus SVNR automatisch gesetzt.");
        }
    });
}

kundenForm.addEventListener("submit", async (e) => {
    e.preventDefault(); // Page reload verhindern

    if (!ensurePdfPasswortFields(kundenForm)) {
        return;
    }

    const formData = new FormData(kundenForm);
    const jsonData = Object.fromEntries(formData.entries());
    // Zusätzliche Felder explizit übernehmen (falls nicht automatisch enthalten)
    jsonData.svnr = kundenForm.querySelector('[name="svnr"]').value || "";
    jsonData.krankenkasse = kundenForm.querySelector('[name="krankenkasse"]').value || "";
    jsonData.diagnose = kundenForm.querySelector('[name="diagnose"]').value || "";
    jsonData.pdf_passwort = _trimmedValue(kundenForm.querySelector('[name="pdf_passwort"]')?.value);
    jsonData.pdf_passwort_hinweis = _trimmedValue(kundenForm.querySelector('[name="pdf_passwort_hinweis"]')?.value);

    // Checkbox-Felder prüfen
    jsonData.aktiv = kundenForm.querySelector('[name="aktiv"]').checked ? "1" : "0";
    jsonData.ust = kundenForm.querySelector('[name="ust"]').checked ? "1" : "0";

   
    // Gruppen übernehmen
    const ausgewaehlteGruppenIds = ausgewaehlteGruppen.map(g => g.id);

    // Prüfen, ob es ein bestehender Kunde ist
    const id = formData.get("id");
    const method = id ? "PUT" : "POST";
    const url = id ? `/api/kunden/${id}` : "/api/kunden";

    // stundensatz formatieren
    if (jsonData.stundensatz) {
        jsonData.stundensatz = parseFloat(jsonData.stundensatz.replace(/\./g, "").replace(",", "."));
    }

    try {
        // 1️⃣ Kunde speichern / anlegen

        // Wiederherstellen-Button gedrückt
        if (e.target.classList.contains("restoreBtntermineproKunde")) {
            console.log("Termin wiederherstellen, ID:", e.target.dataset.id);
            const stundeId = e.target.dataset.id;
            if (!confirm("Soll dieser Termin wirklich wiederhergestellt werden?")) return;
            const row = e.target.closest("tr");
            // UI sofort anpassen
            row.classList.remove("abgesagt");
            // Fetch im Hintergrund
            try {
                const res = await fetch(`/api/termine/${stundeId}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ abgesagt: null })
                });
                if (!res.ok) throw new Error("Fehler beim Wiederherstellen");
                // Tabelle neu laden, damit Buttons und Status stimmen
                const kundeId = document.getElementById("kundenForm").id.value;
                await reloadTermineFuerKunde(kundeId);
            } catch (err) {
                alert("Fehler beim Wiederherstellen: " + err.message);
            }
        }
        const response = await fetch(url, {
            method,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(jsonData)
        });
        const data = await response.json();

        if (!data.success) {
            showToast(data.error || "Fehler beim Speichern", null, "warn");
            return;
        }

        const kundeId = id || data.id; // Wenn neu angelegt, ID aus Antwort

        // 2️⃣ Gruppen aktualisieren (nur wenn Kunde existiert)
        console.log("Ausgewählte Gruppen IDs:", ausgewaehlteGruppenIds);
        //if (ausgewaehlteGruppenIds.length > 0) {
            await fetch(`/api/kunden/${kundeId}/gruppen`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gruppen_ids: ausgewaehlteGruppenIds })
            });
        //}

        await reloadKundenTabelle();
        showToast("Gespeichert!");
    } catch (err) {
        console.error("Fehler beim Speichern:", err);
        showToast("Fehler beim Speichern. Siehe Konsole für Details.", null, "warn");
    }
});




document.getElementById("kundenAktivFilter").addEventListener("change", () => {
    localStorage.setItem(KUNDEN_AKTIV_FILTER_KEY, document.getElementById("kundenAktivFilter").value);
    ersteZeileAusgewaehlt = false; // optional
    reloadKundenTabelle();
});

let ersteZeileAusgewaehlt = false; // Flag, um nur einmal auszuwählen

function ermittleTerminSortDatum(termine, heuteIso) {
    const zukunft = [];
    const vergangenheit = [];

    for (const t of termine) {
        if (!t || !t.datum) continue;
        if (t.datum >= heuteIso) {
            zukunft.push(t.datum);
        } else {
            vergangenheit.push(t.datum);
        }
    }

    if (zukunft.length > 0) {
        zukunft.sort();
        return { datum: zukunft[0], hatZukunft: true };
    }

    if (vergangenheit.length > 0) {
        vergangenheit.sort();
        return { datum: vergangenheit[vergangenheit.length - 1], hatZukunft: false };
    }

    return { datum: "", hatZukunft: false };
}

async function baueTerminSortMap() {
    const res = await fetch("/api/termine");
    if (!res.ok) throw new Error("Termine konnten nicht geladen werden");

    const termine = await res.json();
    const heuteIso = new Date().toISOString().slice(0, 10);
    const map = new Map();

    for (const t of termine) {
        if (!t || !t.kunde_id || !t.datum) continue;
        if (t.abgesagt) continue;

        const key = String(t.kunde_id);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(t);
    }

    const result = new Map();
    for (const [kundeId, termineListe] of map.entries()) {
        result.set(kundeId, ermittleTerminSortDatum(termineListe, heuteIso));
    }
    return result;
}

async function reloadKundenTabelle() {
    const filter = document.getElementById("kundenAktivFilter").value;

    let url;
    switch (filter) {
        case "aktiv":
        case "inaktiv":
        case "in_gruppe":
        case "ohne_gruppe":
        case "aktiv_in_gruppe":
        case "aktiv_ohne_gruppe":
        case "inaktiv_in_gruppe":
        case "inaktiv_ohne_gruppe":
            url = "/api/kunden";
            break;
        case "alle":
        default:
            url = "/api/kunden";
    }

    const res = await fetch(url);
    let kunden = await res.json();
    console.log("Geladene Kunden:", kunden);

    const isInGruppe = (k) => Boolean(k.in_gruppe);
    const isAktiv = (k) => Number(k.aktiv) === 1;

    switch (filter) {
        case "aktiv":
            kunden = kunden.filter(k => isAktiv(k));
            break;
        case "inaktiv":
            kunden = kunden.filter(k => !isAktiv(k));
            break;
        case "in_gruppe":
            kunden = kunden.filter(k => isInGruppe(k));
            break;
        case "ohne_gruppe":
            kunden = kunden.filter(k => !isInGruppe(k));
            break;
        case "aktiv_in_gruppe":
            kunden = kunden.filter(k => isAktiv(k) && isInGruppe(k));
            break;
        case "aktiv_ohne_gruppe":
            kunden = kunden.filter(k => isAktiv(k) && !isInGruppe(k));
            break;
        case "inaktiv_in_gruppe":
            kunden = kunden.filter(k => !isAktiv(k) && isInGruppe(k));
            break;
        case "inaktiv_ohne_gruppe":
            kunden = kunden.filter(k => !isAktiv(k) && !isInGruppe(k));
            break;
        default:
            break;
    }

    let terminSortMap = null;
    if (kundenSortMode === "termin") {
        try {
            terminSortMap = await baueTerminSortMap();
        } catch (err) {
            console.error("Fehler beim Laden der Termine fuer Sortierung:", err);
            showToast("Termin-Sortierung nicht verfuegbar. Es wird alphabetisch sortiert.", null, "warn");
        }
    }

    if (kundenSortMode === "termin" && terminSortMap) {
        kunden.sort((a, b) => {
            const ta = terminSortMap.get(String(a.id)) || { datum: "", hatZukunft: false };
            const tb = terminSortMap.get(String(b.id)) || { datum: "", hatZukunft: false };

            // Kunden mit Zukunftstermin zuerst, danach nur Vergangenheit, zuletzt ohne Termin.
            const aHatDatum = Boolean(ta.datum);
            const bHatDatum = Boolean(tb.datum);
            if (aHatDatum !== bHatDatum) return aHatDatum ? -1 : 1;
            if (!aHatDatum && !bHatDatum) {
                const kuerzelA = (a.kuerzel || "").toLowerCase();
                const kuerzelB = (b.kuerzel || "").toLowerCase();
                return kuerzelA.localeCompare(kuerzelB);
            }

            if (ta.hatZukunft !== tb.hatZukunft) return ta.hatZukunft ? -1 : 1;

            if (ta.hatZukunft && tb.hatZukunft) {
                // Naechster Zukunftstermin zuerst (naehestes Datum oben).
                if (ta.datum !== tb.datum) return ta.datum.localeCompare(tb.datum);
            } else {
                // Bei nur Vergangenheits-Terminen den juengsten zuerst (hoechstes Datum oben).
                if (ta.datum !== tb.datum) return tb.datum.localeCompare(ta.datum);
            }

            const kuerzelA = (a.kuerzel || "").toLowerCase();
            const kuerzelB = (b.kuerzel || "").toLowerCase();
            return kuerzelA.localeCompare(kuerzelB);
        });

        if (kundenSortAsc) {
            kunden.reverse();
        }
    } else {
        // Sortieren nach Kürzel alphabetisch
        kunden.sort((a, b) => {
            const kuerzelA = (a.kuerzel || "").toLowerCase();
            const kuerzelB = (b.kuerzel || "").toLowerCase();
            if (kuerzelA < kuerzelB) return -1;
            if (kuerzelA > kuerzelB) return 1;
            return 0;
        });

        if (!kundenSortAsc) {
            kunden.reverse();
        }
    }

    const tbody = document.querySelector("#kundentabelle tbody");
    tbody.innerHTML = kunden.map(k => {
    // stundensatz formatieren
    let stundensatzNum = parseFloat(k.stundensatz);
    let stundensatzFormatted = isNaN(stundensatzNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(stundensatzNum);
    const rowStyle = Number(k.aktiv) === 0 ? "color:#7a7a7a; opacity:0.75;" : "";

    return `
        <tr
            data-id="${k.id}"
            data-nachname="${k.nachname}"
            data-vorname="${k.vorname}"
            data-email="${k.email}"
            data-adresse="${k.adresse}"
            data-plz="${k.plz}"
            data-ort="${k.ort}"
            data-tel="${k.tel || ''}"
            data-stundensatz="${stundensatzFormatted}"
            data-dauer_min="${k.dauer_min || ''}"
            data-standardtermintext="${k.standardtermintext || ''}"
            data-kuerzel="${k.kuerzel}"
            data-geschlecht="${k.geschlecht}"
            data-therapieform="${k.therapieform}"
            data-gebdatum="${k.gebdatum}"
            data-ust="${k.ust}"
            data-standort_id="${k.standort_id}"
            data-doku="${k.doku}"
            data-rechnungTextObenVorgabe="${k.rechnungTextObenVorgabe}"
            data-rechnungTextUntenVorgabe="${k.rechnungTextUntenVorgabe}"
            data-aktiv="${k.aktiv}"
            data-in-gruppe="${Boolean(k.in_gruppe)}"
            data-druckvorlage_id="${k.druckvorlage_id || ''}"
            data-svnr="${k.svnr || ''}"
            data-krankenkasse="${k.krankenkasse || ''}"
            data-pdf_passwort="${k.pdf_passwort || ''}"
            data-pdf_passwort_hinweis="${k.pdf_passwort_hinweis || ''}"
            data-diagnose="${k.diagnose || ''}"
            style="${rowStyle}">  
            <td>${k.kuerzel}</td>
        </tr>
    `}).join("");

    // --- Kunde nach Reload automatisch auswählen ---
    const selectedKundeId = localStorage.getItem("selectedKundeId");

    let rowToSelect = null;

    // Nur wenn gespeicherte ID existiert
    if (selectedKundeId) {
        rowToSelect = tbody.querySelector(`tr[data-id="${selectedKundeId}"]`);
    }

    // Fallback NUR beim ersten Laden der Seite
    if (!rowToSelect && isInitialLoad) {
        rowToSelect = tbody.querySelector("tr[data-id]");
    }

    // Klick nur wenn wir wirklich was haben
    if (rowToSelect) {
        rowToSelect.click();
    }

    // nach erstem Durchlauf: kein Initial Load mehr
    isInitialLoad = false;

    }

// Aufruf beim initialen Laden
document.addEventListener('DOMContentLoaded', () => {
    kundenBereich.style.display = "none";
    renderKundenSortLabel();
    const kundenAktivFilter = document.getElementById("kundenAktivFilter");
    if (kundenAktivFilter) {
        const savedFilter = localStorage.getItem(KUNDEN_AKTIV_FILTER_KEY);
        if (savedFilter) {
            kundenAktivFilter.value = savedFilter;
        } else {
            kundenAktivFilter.value = "aktiv";
            localStorage.setItem(KUNDEN_AKTIV_FILTER_KEY, "aktiv");
        }
    }
    loadStandorteDropdown();
    loadDruckvorlagenDropdown();
    reloadKundenTabelle();
});

async function ladeKunde(id) {
    const response = await fetch(`/api/kunden/${id}`);
    const k = await response.json();
    console.log("Geladener Kunde:", k);


    kundenForm.nachname.value = k.nachname || "";
    kundenForm.vorname.value = k.vorname || "";
    kundenForm.email.value = k.email || "";
    form.rechnungTextObenVorgabe.value = row.dataset.rechnungtextobenvorgabe || "";
    form.rechnungTextUntenVorgabe.value = row.dataset.rechnungtextuntenvorgabe || "";
    if (kundenDokuText) {
        kundenDokuText.value = k.doku || "";
    }
}



function showToast(text = "Gespeichert!", anchorElement = null, type = "info") {
    const toast = document.getElementById("toast");
    toast.textContent = text;
    toast.classList.remove("toast-warn");
    if (type === "warn") {
        toast.classList.add("toast-warn");
    }
    toast.classList.add("show");

    // Positionieren, falls ein Anker-Element übergeben wurde
    if (anchorElement) {
        const rect = anchorElement.getBoundingClientRect();
        toast.style.position = "fixed";
        toast.style.left = `${rect.left + window.scrollX}px`;
        toast.style.top = `${rect.top + window.scrollY - toast.offsetHeight - 8}px`;
        toast.style.zIndex = 2000;
    } else {
        toast.style.position = "";
        toast.style.left = "";
        toast.style.top = "";
        toast.style.zIndex = "";
    }

    const duration = type === "warn" ? 4000 : 2000;
    setTimeout(() => {
        toast.classList.remove("show");
        // Nach Ausblenden zurücksetzen
        setTimeout(() => {
            if (anchorElement) {
                toast.style.position = "";
                toast.style.left = "";
                toast.style.top = "";
                toast.style.zIndex = "";
            }
            toast.classList.remove("toast-warn");
        }, 300);
    }, duration);
}


async function ladeProgrammvariableNachName(name) {
    const res = await fetch(`api/programmvariablen/by-name/${name}`);
    const data = await res.json();
    return data.wert;
}

// Neuer Termin Button
neuTerminBtn.addEventListener("click", async () => {
    if (!form.id.value) {
        alert("Bitte zuerst einen Kunden auswählen!");
        return;
    }

    const id = form.id.value;
    const res = await fetch(`/api/kunden/${id}`);
    const kunde = await res.json();

    let beschreibung = "";
    // Beachte: kunde.therapieform kann als String ("1") oder Zahl (1) kommen
    const res1 = await fetch(`/api/leistungen/${1}`);
    const leistung = await res1.json();
    console.log("Geladene Leistung für Einzeltherapie:", leistung);
    const standardtermintext = (kunde.standardtermintext || "").trim();
    beschreibung = standardtermintext || (leistung.bezeichnung +" á " + kunde.dauer_min + " min");
    
    

    openfensterTerminAnpassen({
        kundeId: id,
        stundensatz: kunde.stundensatz || "",
        beschreibung,
        therapieform: kunde.therapieform || "",
        ust: kunde.ust || "0",
        dauer_min: kunde.dauer_min || ""
    });
});

// ===============================
// === HELFER: TABELLE ===
// ===============================
function renderOderUpdateZeile(stunde) {
    if (!termineListe) return;
    console.log("renderOderUpdateZeile für Termin:", stunde.id);
    console.log(termineListe);

    const istNichtVerrechnet = Number(stunde.nicht_verrechnet) === 1;
    const beschreibungAnzeige = stunde.beschreibung || "";
    const betragAnzeige = istNichtVerrechnet
        ? `<span title="Nicht verrechnet">N.V.</span>`
        : (stunde.betrag || "");

    const html = `
        <tr data-id="${stunde.id}">
            <td>${stunde.datum || ""}</td>
            <td>${stunde.startzeit || ""}</td>
            <td>${stunde.endzeit || ""}</td>
            <td>${beschreibungAnzeige}</td>
            <td>${betragAnzeige}</td>
            <td>
                <button class="editBtntermineproKunde table-btn" data-id="${stunde.id}" title="Datensatz editieren">🛠️</button>
                <button class="deleteBtntermineproKunde table-btn" data-id="${stunde.id}" title="Datensatz löschen">🗑️</button>
                <button class="absageBtntermineproKunde table-btn" data-id="${stunde.id}" title="Ereignis absagen">🚫</button>
                <button class="dokuBtntermineproKunde table-btn" data-id="${st.id}" title="Doku Eintrag erstellen/bearbeiten">📚</button>
            </td>
        </tr>
    `;

    const row = termineListe.querySelector(`tr[data-id="${stunde.id}"]`);
    row ? row.outerHTML = html : termineListe.insertAdjacentHTML("beforeend", html);
}

async function ladeGruppenDesKunden(kundeId) {
	const res = await fetch(`api/kunden/${kundeId}/gruppen`);
	const gruppen = await res.json();

	document.getElementById("gruppenTags").innerHTML = "";
	ausgewaehlteGruppen = [];

	gruppen.forEach(addGruppe);
}

let ausgewaehlteGruppen = [];
let alleGruppen = []; // alle Gruppen aus Backend

// Tags anzeigen
function addGruppe(gruppe) {
	if (ausgewaehlteGruppen.some(g => g.id === gruppe.id)) return;

	ausgewaehlteGruppen.push(gruppe);

	const tag = document.createElement("span");
	tag.className = "tag";

	// Tag-Content mit optionalem Betrag
	tag.innerHTML = `
		${gruppe.gruppenkuerzel}<button type="button">✕</button>
	`;

	// ❌ Button
	tag.querySelector("button").onclick = () => {
		ausgewaehlteGruppen = ausgewaehlteGruppen.filter(g => g.id !== gruppe.id);
		tag.remove();
	};

	// Betrag editierbar
	const betragInput = tag.querySelector(".tag-betrag");
	if (betragInput) {
		betragInput.addEventListener("input", (e) => {
			gruppe.betrag = parseFloat(e.target.value) || 0;
		});
	}

	document.getElementById("gruppenTags").appendChild(tag);
}

// Autovervollständigung
const input = document.getElementById("gruppenInput");
const suggestions = document.getElementById("gruppenSuggestions");

let selectedIndex = -1; // für Keyboard Navigation

// Input Event
input.addEventListener("input", () => {
	const value = input.value.toLowerCase().trim();
	suggestions.innerHTML = "";
	selectedIndex = -1;

	if (!value) return;

	// Filter passende Gruppen
	const matches = alleGruppen.filter(g =>
		g.gruppenname.toLowerCase().includes(value) ||
		g.gruppenkuerzel.toLowerCase().includes(value)
	);

	// Liste erstellen
	matches.forEach((g, i) => {
		const li = document.createElement("li");
		li.textContent = `${g.gruppenname} (${g.gruppenkuerzel})`;
		li.dataset.id = g.id;

		li.addEventListener("click", () => {
			addGruppe(g);
			input.value = "";
			suggestions.innerHTML = "";
		});

		suggestions.appendChild(li);
	});
});

// Keyboard Navigation
input.addEventListener("keydown", (e) => {
	const items = suggestions.querySelectorAll("li");
	if (!items.length) return;

	if (e.key === "ArrowDown") {
		selectedIndex = (selectedIndex + 1) % items.length;
		updateActive(items);
		e.preventDefault();
	} else if (e.key === "ArrowUp") {
		selectedIndex = (selectedIndex - 1 + items.length) % items.length;
		updateActive(items);
		e.preventDefault();
	} else if (e.key === "Enter") {
		if (selectedIndex >= 0) {
			const g = alleGruppen.find(g => g.id == items[selectedIndex].dataset.id);
			addGruppe(g);
			input.value = "";
			suggestions.innerHTML = "";
			e.preventDefault();
		}
	}
});

function updateActive(items) {
	items.forEach((li, i) => li.classList.toggle("active", i === selectedIndex));
}

// Click außerhalb schließt Dropdown
document.addEventListener("click", (e) => {
	if (!input.contains(e.target) && !suggestions.contains(e.target)) {
		suggestions.innerHTML = "";
	}
});

// Gruppen vom Backend laden (Autocomplete)
async function ladeAlleGruppen() {
	const res = await fetch("api/gruppen"); // dein Endpoint
	alleGruppen = await res.json();
}
ladeAlleGruppen();

// Gruppen eines Kunden laden
async function ladeGruppenDesKunden(kundeId) {
	const res = await fetch(`api/kunden/${kundeId}/gruppen`);
	const gruppen = await res.json();

	document.getElementById("gruppenTags").innerHTML = "";
	ausgewaehlteGruppen = [];

	gruppen.forEach(addGruppe);
}

//Stundensatz bei neue Kunden nach Auswahl therapieform automatisch befüllen
async function ladeProgrammvariableNachName(name) {
    const res = await fetch(`api/programmvariablen/by-name/${name}`);
    const data = await res.json();
    return data.wert;
}

document.addEventListener("change", async function (e) {
    if (e.target.id === "therapieform") {
        const stundensatzInput = document.getElementById("stundensatz");
        const dauerInput = document.getElementById("dauer_min");
        const ustInput = document.getElementById("ust");
        if (!stundensatzInput && !dauerInput && !ustInput) return;

        // Hole die Leistungen und suche die passende
        try {
            const res = await fetch("/api/leistungen");
            if (!res.ok) throw new Error("Fehler beim Laden der Leistungen");
            const leistungen = await res.json();
            const leistung = leistungen.find(l => String(l.value) === String(e.target.value));
            if (!leistung) return;
            const standardWert = leistung.betrag;
            const standardDauer = leistung.dauer_min;
            console.log(leistungen)
            console.log("Standardwert für ausgewählte Therapieform:", standardWert);
            console.log("Standarddauer für ausgewählte Therapieform:", standardDauer);

            // === Stundensatz ===
            if (stundensatzInput) {
                const currentValue = (stundensatzInput.value || "").trim();
                if (!currentValue) {
                    stundensatzInput.value = standardWert;
                } else {
                    const normalizeNumber = (val) => {
                        const n = parseFloat(String(val).replace(",", "."));
                        return Number.isFinite(n) ? n : null;
                    };
                    const currentNum = normalizeNumber(currentValue);
                    const standardNum = normalizeNumber(standardWert);
                    const isDifferent = (currentNum !== null && standardNum !== null)
                        ? currentNum !== standardNum
                        : currentValue !== String(standardWert);
                    if (isDifferent) {
                        let therapieText = leistung.bezeichnung || "dieser";
                        if (confirm(`Umstellung Betrag von ${currentValue} auf ${standardWert} für ${therapieText}?`)) {
                            stundensatzInput.value = standardWert;
                        }
                    }
                }
            }

            // === Dauer ===
            if (dauerInput) {
                const currentDauer = (dauerInput.value || "").trim();
                if (!currentDauer) {
                    dauerInput.value = standardDauer;
                } else {
                    const normalizeNumber = (val) => {
                        const n = parseInt(String(val).replace(/\D/g, ""), 10);
                        return Number.isFinite(n) ? n : null;
                    };
                    const currentNum = normalizeNumber(currentDauer);
                    const standardNum = normalizeNumber(standardDauer);
                    const isDifferent = (currentNum !== null && standardNum !== null)
                        ? currentNum !== standardNum
                        : currentDauer !== String(standardDauer);
                    if (isDifferent) {
                        let therapieText = leistung.bezeichnung || "dieser";
                        if (confirm(`Umstellung Dauer von ${currentDauer} auf ${standardDauer} für ${therapieText}?`)) {
                            dauerInput.value = standardDauer;
                        }
                    }
                }
            }

            // === USt ===
            if (ustInput) {
                const currentUst = ustInput.checked ? 1 : 0;
                const standardUst = parseInt(leistung.ust) || 0;
                if (currentUst !== standardUst) {
                    const therapieText = leistung.bezeichnung || "dieser";
                    const vonText = currentUst === 1 ? "mit USt" : "ohne USt";
                    const nachText = standardUst === 1 ? "mit USt" : "ohne USt";
                    if (confirm(`Umstellung USt von ${vonText} auf ${nachText} für ${therapieText}?`)) {
                        ustInput.checked = standardUst === 1;
                    }
                }
            }
        } catch (err) {
            console.error("Fehler beim Laden der Leistungen für Standardbetrag und Dauer:", err);
        }
    }
});
