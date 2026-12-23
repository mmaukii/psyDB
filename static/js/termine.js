const FILTER_STATE_KEY = "offeneTermineFilter";
const SELECTED_STUNDEN_KEY = "selectedTermineIds";

document.addEventListener("DOMContentLoaded", () => {
    restoreFilterState();
    setFirstOpenBisToToday();
    // Sortierstatus initialisieren
    if (!window.termineSort) window.termineSort = { col: null, asc: true };
    ladeTermine();
});

function setFirstOpenBisToToday() {
    const hasSavedFilter = !!localStorage.getItem(FILTER_STATE_KEY);
    if (hasSavedFilter) return;

    const bisInput = document.getElementById("RechnungsDatumBis");
    if (!bisInput) return;

    bisInput.value = new Date().toISOString().slice(0, 10);
    saveFilterState();
}

//offene Termine Tabelle
const offeneTermineTable = document.getElementById("offeneTermineTabelle");
const offeneTermineTabelle = offeneTermineTable.querySelector("tbody");



// Beispiel: Daten vom Server holen
async function ladeTermine() {
    const response = await fetch('/api/termine/aktive-kunde-nicht-in-rechnung'); // sollte JSON mit allen Termine + Kundendaten liefern
    const termine = await response.json();
    console.log("Geladene Termine:", termine);

    // Spalten-Definition für Sortierung und Header
    const columns = [
        { key: null, label: '<input type="checkbox" id="selectAllTermine">', isCheckbox: true },
        { key: 'datum', label: 'Datum' },
        { key: 'vorname', label: 'Vorname' },
        { key: 'nachname', label: 'Nachname' },
        { key: 'kuerzel', label: 'Kürzel' },
        { key: 'startzeit', label: 'Startzeit' },
        { key: 'endzeit', label: 'Endzeit' },
        { key: 'beschreibung', label: 'Beschreibung' },
        { key: 'gruppenkuerzel', label: 'Gruppe', dynamic: true },
        { key: 'betrag', label: 'Betrag' },
        { key: null, label: 'Aktionen', isAction: true }
    ];
    function parseGermanDateToISO(dateStr) {
        if (!dateStr) return null;
        const [d,m,y] = dateStr.split(".");
        return `${y}-${m.padStart(2,"0")}-${d.padStart(2,"0")}`;
    }
    const fVorname = document.getElementById("filterVorname").value.toLowerCase();
    const fNachname = document.getElementById("filterNachname").value.toLowerCase();
    const fKuerzel = document.getElementById("filterKuerzel").value.toLowerCase();
    const fGruppe = document.getElementById("filterGruppe").value.toLowerCase();
    const fStatusVal = document.getElementById("filterTermineStatus").value;
    const fStatus = fStatusVal === "" ? null : Number(fStatusVal);
    const fDateFromVal = document.getElementById("RechnungsDatumVon").value;
    const fDateToVal   = document.getElementById("RechnungsDatumBis").value;
    const fromDate = fDateFromVal ? new Date(fDateFromVal).toISOString().slice(0,10) : null;
    const toDate   = fDateToVal   ? new Date(fDateToVal).toISOString().slice(0,10) : null;

    // Filter anwenden wie in filterTabelle
    let gefilterteTermine = termine.filter(st => {
        // Datum
        const datumParts = st.datum.split("-");
        const datumDeutsch = `${datumParts[2]}.${datumParts[1]}.${datumParts[0]}`;
        const rowDate  = parseGermanDateToISO(datumDeutsch);
        const vorname  = (st.vorname || "").toLowerCase();
        const nachname = (st.nachname || "").toLowerCase();
        const kuerzel  = (st.kuerzel || "").toLowerCase();
        const gruppe   = (st.gruppenkuerzel || "").toLowerCase();
        const istNichtVerrechnet = Number(st.nicht_verrechnet) === 1;
        const abgesagtText = (st.abgesagt || "").toString().trim().toLowerCase();
        const istAbgesagt = abgesagtText !== "" && abgesagtText !== "null" && abgesagtText !== "0";
        // Datumsfilter
        let dateMatch = true;
        if (fromDate && toDate) dateMatch = rowDate >= fromDate && rowDate <= toDate;
        else if (fromDate)      dateMatch = rowDate >= fromDate;
        else if (toDate)        dateMatch = rowDate <= toDate;
        // Statusfilter
        let statusMatch = true;
        if (fStatus !== null) {
            statusMatch = fStatus === 1 ? istAbgesagt : !istAbgesagt;
        }
        return (
            vorname.includes(fVorname) &&
            nachname.includes(fNachname) &&
            kuerzel.includes(fKuerzel) &&
            gruppe.includes(fGruppe) &&
            !istNichtVerrechnet &&
            dateMatch &&
            statusMatch
        );
    });

    // Prüfen, ob mindestens ein gruppenkuerzel in den gefilterten Werten vorhanden ist
    const hatGruppenkuerzel = gefilterteTermine.some(st => st.gruppenkuerzel && st.gruppenkuerzel !== "");
    // Tabellenkopf dynamisch erzeugen (mit Sortiericons)
    const thead = offeneTermineTabelle.parentElement.querySelector("thead tr");
    if (thead) {
        thead.innerHTML = columns.map((col, idx) => {
            if (col.isCheckbox) return `<th><input type="checkbox" id="selectAllTermine"></th>`;
            if (col.dynamic && !hatGruppenkuerzel) return `<th id="thGruppenkuerzel" style="display:none;"></th>`;
            if (col.dynamic && hatGruppenkuerzel) return `<th id="thGruppenkuerzel" style="cursor:pointer;user-select:none;" onclick="window.termineSortCol && window.termineSortCol('${col.key}')">${col.label} <span style='font-size:0.8em;'>${window.termineSort.col===col.key?(window.termineSort.asc?'▲':'▼'):'↕'}</span></th>`;
            if (!col.key) return `<th>${col.label}</th>`;
            return `<th style="cursor:pointer;user-select:none;" onclick="window.termineSortCol && window.termineSortCol('${col.key}')">${col.label} <span style='font-size:0.8em;'>${window.termineSort.col===col.key?(window.termineSort.asc?'▲':'▼'):'↕'}</span></th>`;
        }).join("");
    }
    // Sortierung anwenden
    if (window.termineSort.col) {
        gefilterteTermine.sort((a, b) => {
            let va = a[window.termineSort.col] || '';
            let vb = b[window.termineSort.col] || '';
            // Spezialfall: Datum
            if (window.termineSort.col === 'datum') {
                va = va || '';
                vb = vb || '';
                // YYYY-MM-DD Vergleich
                return window.termineSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
            }
            // Betrag als Zahl
            if (window.termineSort.col === 'betrag') {
                va = parseFloat(va) || 0;
                vb = parseFloat(vb) || 0;
                return window.termineSort.asc ? va - vb : vb - va;
            }
            // Standard: Stringvergleich
            if (typeof va === 'string' && typeof vb === 'string') {
                return window.termineSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
            } else {
                return window.termineSort.asc ? va - vb : vb - va;
            }
        });
    }
    offeneTermineTabelle.innerHTML = gefilterteTermine.map(st => {
        // Datum umformatieren von YYYY-MM-DD → DD.MM.YYYY
        const datumParts = st.datum.split("-");
        const datumDeutsch = `${datumParts[2]}.${datumParts[1]}.${datumParts[0]}`;
        let betragNum = parseFloat(st.betrag);
        let betragFormatted = isNaN(betragNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(betragNum);

        const abgesagt = st.abgesagt && st.abgesagt !== "null" && st.abgesagt !== "0";

        // Wenn abgesagt, alles durchstreichen
        function sWrap(val) {
            return abgesagt ? `<s style=\"color:gray;\">${val}</s>` : val;
        }

        // Button-Logik: Wenn abgesagt, nur Delete und Wiederherstellen anzeigen
        let buttonHtml = "";
        if (abgesagt) {
            buttonHtml = `
                <button class=\"deleteBtn table-btn\" data-id=\"${st.id}\" title=\"Datensatz löschen\">🗑️</button>
                <button class=\"restoreBtn table-btn\" data-id=\"${st.id}\" title=\"Wiederherstellen\">📅↩️</button>
            `;
        } else {
            buttonHtml = `
                <button class=\"editBtn table-btn\" data-id=\"${st.id}\" title=\"Datensatz editieren\">🛠️</button>
                <button class=\"deleteBtn table-btn\" data-id=\"${st.id}\" title=\"Datensatz löschen\">🗑️</button>
            `;
        }

        // Heute und bereits vergangene Termine: Checkbox-Spalte hervorheben
        let checkboxTdStyle = "";
        try {
            const today = new Date();
            const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const [y, m, d] = (st.datum || "").split("-").map(Number);
            const terminDate = new Date(y || 0, (m || 1) - 1, d || 1);
            if (terminDate <= todayDate) {
                checkboxTdStyle = "background-color: #fff8c6;"; // sanftes Gelb
            }
        } catch (e) {}

        return `
        <tr data-termine-id="${st.id}">
            <td style="${checkboxTdStyle}">${abgesagt ? `<s style=\"color:gray;\"><input type=\"checkbox\" class=\"selectRow\" data-termine-id=\"${st.id}\"></s>` : `<input type=\"checkbox\" class=\"selectRow\" data-termine-id=\"${st.id}\">`}</td>
            <th align="center">${sWrap(datumDeutsch)}</th>            
            <td>${sWrap(st.vorname)}</td>
            <td>${sWrap(st.nachname)}</td>
            <td>${sWrap(st.kuerzel)}</td>
            <td align="center">${sWrap(st.startzeit)}</td>
            <td align="center">${sWrap(st.endzeit)}</td>
            <td>${sWrap(st.beschreibung || "")}</td>
            ${hatGruppenkuerzel ? `<td>${sWrap(st.gruppenkuerzel)}</td>` : ''}
            <td align="right">${sWrap(betragFormatted)}&nbsp;€</td>
            <td>
                ${buttonHtml}
            </td> 
            <td hidden>${st.abgesagt}</td> 
            <td hidden>${st.ust}</td> 
            <td hidden>${st.kundeId}</td>    
        </tr>
        `;
    }).join("");
    // filterTabelle() entfällt, da Filter hier angewendet
    // Globale Sortierfunktion für OnClick
    window.termineSortCol = function(colKey) {
        if (window.termineSort.col === colKey) {
            window.termineSort.asc = !window.termineSort.asc;
        } else {
            window.termineSort.col = colKey;
            window.termineSort.asc = true;
        }
        ladeTermine();
    };

}


//offene Termine Eventlistener für Lösch-Buttons (Event Delegation)
offeneTermineTabelle.addEventListener("click", async (e) => {

    if (e.target.classList.contains("deleteBtn")) {
        const id = e.target.dataset.id;
        if (!confirm("Soll dieser Eintrag wirklich gelöscht werden?")) return;

        try {
            const res = await fetch(`api/termine/${id}`, { method: "DELETE" });
            if (res.ok) {
                e.target.closest("tr").remove();
                console.log(`🗑️ Termin ${id} gelöscht`);
            } else {
                alert("Fehler beim Löschen!");
            }
        } catch (err) {
            console.error("Fehler:", err);
            alert("Verbindung fehlgeschlagen.");
        }
    }

    // Wiederherstellungsbutton (restoreBtn)
    if (e.target.classList.contains("restoreBtn")) {
        const id = e.target.dataset.id;
        if (!confirm("Soll dieser Termin wiederhergestellt werden?")) return;
        const row = e.target.closest("tr");
        // UI sofort anpassen: Zeile nicht mehr durchgestrichen/grau, Buttons wechseln
        if (row) {
            // Ersetze Zeile durch Lade-Spinner oder entferne Durchstreichung
            row.style.opacity = "0.5";
        }
        // Fetch im Hintergrund
        try {
            const res = await fetch(`/api/termine/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ abgesagt: 0, push_termin: 1 })
            });
            if (res.ok) {
                // Zeile sofort entfernen (optional) oder Tabelle neu laden
                if (row) row.style.opacity = "";
                ladeTermine();
                console.log(`↩️ Termin ${id} wiederhergestellt`);
            } else {
                if (row) row.style.opacity = "";
                alert("Fehler beim Wiederherstellen!");
            }
        } catch (err) {
            if (row) row.style.opacity = "";
            console.error("Fehler:", err);
            alert("Verbindung fehlgeschlagen.");
        }
    }

    //ändern Buttone gedrückt
    if (e.target.classList.contains("editBtn")) {
        const id = e.target.dataset.id;

        const response = await fetch(`/api/termine/${id}`);
        if (!response.ok) throw new Error("Fehler beim Laden der Termine");
        const stunde = await response.json();
        console.log("stunde", stunde)


        openfensterTerminAnpassen({
                stundensatz: stunde.betrag || "",
                beschreibung: stunde.beschreibung || "",
                datum: stunde.datum || "",
                startzeit: stunde.startzeit || "",
                endzeit: stunde.endzeit || "",
                stundeId: stunde.id || "",
                kundeId: stunde.kunde_id || ""
            });
    }

    if (e.target.classList.contains("absageBtn")) {
        const stundeId = e.target.dataset.id;

        try {
            const response = await fetch(`/api/termine/${stundeId}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ 
                    abgesagt: 1,
                    push_termin: 1  // ✅ Push-Flag für das Backend
                 }) // nur abgesagt setzen
            });

            if (!response.ok) {
                throw new Error("Fehler beim Absagen der Termin");
            }

            const result = await response.text();
            console.log(result);

            // Optional: Button deaktivieren oder UI aktualisieren
            e.target.disabled = true;
            e.target.textContent = "Abgesagt";
        } catch (error) {
            console.error(error);
            alert("Konnte die Termin nicht absagen.");
        }
    }

});

// Seite laden
ladeTermine();

// Filterauswahl speichern
function saveFilterState() {
    const state = {
        vorname: document.getElementById("filterVorname").value,
        nachname: document.getElementById("filterNachname").value,
        kuerzel: document.getElementById("filterKuerzel").value,
        gruppe: document.getElementById("filterGruppe").value,
        status: document.getElementById("filterTermineStatus").value,
        von: document.getElementById("RechnungsDatumVon").value,
        bis: document.getElementById("RechnungsDatumBis").value
    };
    localStorage.setItem(FILTER_STATE_KEY, JSON.stringify(state));
}

function restoreFilterState() {
    const raw = localStorage.getItem(FILTER_STATE_KEY);
    if (!raw) return;

    const state = JSON.parse(raw);
    document.getElementById("filterVorname").value = state.vorname || "";
    document.getElementById("filterNachname").value = state.nachname || "";
    document.getElementById("filterKuerzel").value = state.kuerzel || "";
    document.getElementById("filterGruppe").value = state.gruppe || "";
    document.getElementById("filterTermineStatus").value = state.status ?? "";
    document.getElementById("RechnungsDatumVon").value = state.von || "";
    document.getElementById("RechnungsDatumBis").value = state.bis || "";
}

//tabelle nach Änderung über festensterTermineanpassen neu lande
document.addEventListener("kalenderTermineAnpassung", function (e) {
    ladeTermine();
});

// Filterfunktionen
function filterTabelle() {
    const fVorname = document.getElementById("filterVorname").value.toLowerCase();
    const fNachname = document.getElementById("filterNachname").value.toLowerCase();
    const fKuerzel = document.getElementById("filterKuerzel").value.toLowerCase();
    const fGruppe = document.getElementById("filterGruppe").value.toLowerCase();

    const fStatusVal = document.getElementById("filterTermineStatus").value;
    const fStatus = fStatusVal === "" ? null : Number(fStatusVal);

    const fDateFromVal = document.getElementById("RechnungsDatumVon").value;
    const fDateToVal   = document.getElementById("RechnungsDatumBis").value;

    const fromDate = fDateFromVal ? new Date(fDateFromVal).toISOString().slice(0,10) : null;
    const toDate   = fDateToVal   ? new Date(fDateToVal).toISOString().slice(0,10) : null;

    function parseGermanDateToISO(dateStr) {
        if (!dateStr) return null;
        const [d,m,y] = dateStr.split(".");
        return `${y}-${m.padStart(2,"0")}-${d.padStart(2,"0")}`;
    }

    offeneTermineTabelle.querySelectorAll("tr").forEach(row => {
        const rowDate  = parseGermanDateToISO(row.cells[1].textContent.trim());
        const vorname  = row.cells[2].textContent.toLowerCase();
        const nachname = row.cells[3].textContent.toLowerCase();
        const kuerzel  = row.cells[4].textContent.toLowerCase();
        const gruppe   = row.cells[8].textContent.toLowerCase();

        // 👉 abgesagt-Spalte (Index ggf. anpassen!)
        const abgesagtText = row.cells[11].textContent.trim().toLowerCase();

        const istAbgesagt =
            abgesagtText !== "" &&
            abgesagtText !== "null" &&
            abgesagtText !== "0";


        // Datumsfilter
        let dateMatch = true;
        if (fromDate && toDate) dateMatch = rowDate >= fromDate && rowDate <= toDate;
        else if (fromDate)      dateMatch = rowDate >= fromDate;
        else if (toDate)        dateMatch = rowDate <= toDate;

        // Statusfilter
        let statusMatch = true;
        if (fStatus !== null) {
            statusMatch = fStatus === 1 ? istAbgesagt : !istAbgesagt;
        }

        const visible =
            vorname.includes(fVorname) &&
            nachname.includes(fNachname) &&
            kuerzel.includes(fKuerzel) &&
            gruppe.includes(fGruppe) &&
            dateMatch &&
            statusMatch;

        row.style.display = visible ? "" : "none";
        if (!visible) {
            const cb = row.querySelector(".selectRow");
            if (cb) cb.checked = false;
        }
    });
    saveSelectedTermine();
}


// Event Listener für Filter: Tabelle immer neu laden, Filterlogik ist in ladeTermine()
document.getElementById("filterVorname").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("filterNachname").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("filterKuerzel").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("filterGruppe").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("RechnungsDatumVon").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("RechnungsDatumBis").addEventListener("input", () => {
    saveFilterState();
    ladeTermine();
});
document.getElementById("filterTermineStatus").addEventListener("change", () => {
    saveFilterState();
    ladeTermine();
});



// Filterzustand beim Laden wiederherstellen
function saveSelectedTermine() {
    const ids = [];
    document.querySelectorAll('.selectRow:checked').forEach(cb => {
        ids.push(cb.dataset.termineId);
    });
    localStorage.setItem(SELECTED_STUNDEN_KEY, JSON.stringify(ids));
}

function restoreSelectedTermine() {
    const raw = localStorage.getItem(SELECTED_STUNDEN_KEY);
    if (!raw) return;

    const ids = JSON.parse(raw);
    document.querySelectorAll(".selectRow").forEach(cb => {
        cb.checked = ids.includes(cb.dataset.termineId);
    });
}

offeneTermineTabelle.addEventListener("click", (e) => {
    if (e.target.classList.contains("selectRow")) {
        saveSelectedTermine();
    }
});

function toggleAllVisibleTermineCheckboxes(checked) {
    offeneTermineTabelle.querySelectorAll("tr").forEach(row => {
        if (row.style.display === "none") return;
        const cb = row.querySelector(".selectRow");
        if (cb) cb.checked = checked;
    });
    saveSelectedTermine();
}

// Header-Checkbox wird dynamisch neu gerendert, daher Event-Delegation auf der Tabelle.
offeneTermineTable.addEventListener("change", (e) => {
    if (e.target && e.target.id === "selectAllTermine") {
        toggleAllVisibleTermineCheckboxes(e.target.checked);
    }
});



// Event Delegation für Checkboxen in der Tabelle
offeneTermineTabelle.addEventListener("click", (e) => {
    if (e.target.classList.contains("selectRow")) {
        console.log("Checkbox geändert:", e.target.dataset.termineId, e.target.checked);
    }
});

// Tabelle beim Laden füllen
ladeTermine();


// Funktion zum Sammeln aller ausgewählten Termine-IDs
function getSelectedTermineIds() {
    const selectedIds = [];
    document.querySelectorAll('#offeneTermineTabelle tbody input[type="checkbox"]:checked').forEach(cb => {
        const row = cb.closest("tr");
        if (row && row.style.display === "none") return;
        selectedIds.push(cb.dataset.termineId);
    });
    console.log(selectedIds)
    return selectedIds;
}

// rechnung erstellen
document.getElementById('getSelectedButton').addEventListener('click', () => {
    const selectedIds = [];
    document.querySelectorAll('#offeneTermineTabelle tbody input[type="checkbox"]:checked').forEach(cb => {
        selectedIds.push(cb.dataset.termineId);
    });
    console.log("Ausgewählte Termine-IDs:", selectedIds);

    // Termine in der Zukunft herausfiltern; heute und vergangene Tage bleiben gültig
    const today = new Date();
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let zukunftIds = [];
    let gueltigeIds = [];
    selectedIds.forEach(id => {
        const row = document.querySelector(`#offeneTermineTabelle tr[data-termine-id="${id}"]`);
        if (!row) return;
        // Datum aus der Tabelle holen (2. Spalte, th)
        const datumText = row.cells[1].textContent.trim();
        // Format DD.MM.YYYY
        const [d, m, y] = datumText.split(".").map(part => part.trim());
        if (!y || !m || !d) return;
        const terminDate = new Date(Number(y), Number(m) - 1, Number(d));
        if (terminDate > todayDate) {
            zukunftIds.push(id);
        } else {
            gueltigeIds.push(id);
        }
    });
    if (zukunftIds.length > 0) {
        // Checkboxen für zukünftige Termine abwählen
        zukunftIds.forEach(id => {
            const cb = document.querySelector(`#offeneTermineTabelle input.selectRow[data-termine-id="${id}"]`);
            if (cb) cb.checked = false;
        });
        alert("Achtung: Termine mit einem Datum in der Zukunft können nicht abgerechnet werden und wurden von der Auswahl entfernt.");
    }

    // Prüfen, ob alle Termine pro Kunde den gleichen ust-Wert haben
    // Map: kundeId -> { ust: Set, ids: [] }
    const kundeMap = {};
    gueltigeIds.forEach(id => {
        const row = document.querySelector(`#offeneTermineTabelle tr[data-termine-id="${id}"]`);
        if (!row) return;
        const kundeId = row.cells[13] ? row.cells[13].textContent.trim() : null;
        const ust = row.cells[12] ? row.cells[12].textContent.trim() : null;
        console.log(`Termin ${id}: KundeID=${kundeId}, USt=${ust}`);
        if (!kundeId) return;
        if (!kundeMap[kundeId]) {
            kundeMap[kundeId] = { ustSet: new Set(), ids: [] };
        }
        kundeMap[kundeId].ustSet.add(ust);
        kundeMap[kundeId].ids.push(id);
    });

    // IDs, die entfernt werden müssen (wegen unterschiedlicher ust pro Kunde)
    let removedIds = [];
    Object.entries(kundeMap).forEach(([kundeId, obj]) => {
        if (obj.ustSet.size > 1) {
            // Mehrere unterschiedliche ust-Werte für diesen Kunden
            removedIds = removedIds.concat(obj.ids);
        }
    });

    let filteredIds = gueltigeIds.filter(id => !removedIds.includes(id));
    if (removedIds.length > 0) {
        // Kundenkürzel der betroffenen Kunden sammeln
        const kundeKuerzel = Object.entries(kundeMap)
            .filter(([_, obj]) => obj.ustSet.size > 1)
            .map(([kundeId, _]) => {
            // Suche das erste Vorkommen in der Tabelle, um das Kürzel zu holen
            const row = document.querySelector(`#offeneTermineTabelle tr[data-termine-id="${kundeMap[kundeId].ids[0]}"]`);
            return row ? row.cells[4].textContent.trim() : kundeId;
            });

        alert(
            "Achtung: Für mindestens einen Kunden wurden Termine mit unterschiedlichen USt-Werten ausgewählt. Diese Termine werden von der Rechnungsstellung ausgeschlossen.\n\nBetroffene Kunden: " +
            kundeKuerzel.join(", ")
        );
        // Optional: Checkboxen für entfernte Termine abwählen
        removedIds.forEach(id => {
            const cb = document.querySelector(`#offeneTermineTabelle input.selectRow[data-termine-id="${id}"]`);
            if (cb) cb.checked = false;
        });
    }

    if (filteredIds.length === 0) {
        alert("Keine gültigen Termine für die Rechnungsstellung ausgewählt.");
        return;
    }

    // POST-Request an Flask senden
    const formData = new FormData();
    filteredIds.forEach(id => formData.append("termine_ids[]", id));
    console.log("FormData zum Senden:", Array.from(formData.entries()));

    fetch('/api/rechnungen/aus-termine', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'   // ❗ extrem wichtig
            },
            body: JSON.stringify({
                termine_ids: filteredIds
            })
        })
    .then(response => response.json())
    .then(async data => {
        if (data.success) {
            // Rechnungsnummern und IDs extrahieren
            const rechnungsNrs = data.rechnungen.map(r => r.rechnungsnr);
            const rechnungenMitEmail = data.rechnungen.filter(r => r.hat_email);
            const rechnungenOhneEmail = data.rechnungen.filter(r => !r.hat_email);
            console.log("Neue Rechnungsnummern vom Server:", rechnungsNrs);
            const infoLines = [`Neue Rechnungen erstellt! Nummern: ${rechnungsNrs.join(", ")}`];

            if (rechnungenOhneEmail.length > 0) {
                const fehlendeKunden = rechnungenOhneEmail
                    .map(r => `${r.kunde_name || `Kunde ${r.kunde_id}`} (ReNr ${r.rechnungsnr})`)
                    .join("\n");
                infoLines.push(
                    "Hinweis: Für folgende Kunden ist keine E-Mail-Adresse hinterlegt. Die Rechnungen wurden erstellt, werden aber nicht automatisch per Mail versendet:\n" +
                    fehlendeKunden
                );
            }

            let pdfStatusHinweis = "UNBEKANNT";
            try {
                const encResp = await fetch('/api/programmvariablen/by-name/pdf_ausgabe_verschluesseln');
                if (encResp.ok) {
                    const encData = await encResp.json();
                    const encEnabled = String(encData?.wert ?? "0").trim() === "1";
                    pdfStatusHinweis = encEnabled ? "VERSCHLUESSELT" : "NICHT VERSCHLUESSELT";
                }
            } catch (e) {
                console.warn("PDF-Verschlüsselungsstatus konnte nicht geladen werden:", e);
            }
            infoLines.push(`PDF STATUS: ${pdfStatusHinweis}.`);

            // Offene Termine aktualisieren und Auswahl zurücksetzen
            ladeTermine();
            localStorage.removeItem(SELECTED_STUNDEN_KEY);
            document.querySelectorAll(".selectRow").forEach(cb => cb.checked = false);
            document.getElementById("selectAllTermine").checked = false;

            if (rechnungenMitEmail.length > 0) {
                const bestaetigungsText = [
                    ...infoLines,
                    `Es sind ${rechnungenMitEmail.length} Rechnung(en) mit E-Mail-Adresse vorhanden.`,
                    "Das Mailprogramm wird jetzt geöffnet."
                ].join("\n\n");
                alert(bestaetigungsText);
            } else {
                alert(infoLines.join("\n\n"));
                return;
            }

            // Für jede neue Rechnungs-ID Mail/PDF erzeugen und Verschlüsselungsstatus sammeln
            const mailResults = await Promise.all(
                rechnungenMitEmail.map(async (r) => {
                    const id = r.rechnung_id;
                    try {
                        const resp = await fetch(`/api/rechnungen/mail/${id}`, { method: "GET" });
                        if (!resp.ok) {
                            const errData = await resp.json().catch(() => ({}));
                            return {
                                ok: false,
                                rechnungsnr: r.rechnungsnr,
                                error: errData.error || `Fehler bei Rechnung ${id} (Status: ${resp.status})`
                            };
                        }
                        const payload = await resp.json().catch(() => ({}));
                        return {
                            ok: true,
                            rechnungsnr: r.rechnungsnr,
                            encrypted: !!payload.pdf_encrypted,
                            status: payload.pdf_encryption_status || "UNBEKANNT",
                            senderWarning: payload.mail_sender_warning || "ABSENDER DER MAIL PRUEFEN!"
                        };
                    } catch (err) {
                        return {
                            ok: false,
                            rechnungsnr: r.rechnungsnr,
                            error: `Fetch-Fehler für Rechnung ${id}: ${err}`
                        };
                    }
                })
            );

            if (mailResults.length > 0) {
                const okResults = mailResults.filter(x => x.ok);
                const failResults = mailResults.filter(x => !x.ok);

                infoLines.push(`PDF/Mail: ${okResults.length} erfolgreich, ${failResults.length} fehlgeschlagen.`);
                if (okResults.length > 0) {
                    infoLines.push("ABSENDER DER MAIL PRUEFEN!");
                }
                if (failResults.length > 0) {
                    infoLines.push("Fehler:");
                    failResults.forEach(x => infoLines.push(`- ReNr ${x.rechnungsnr}: ${x.error}`));
                }
            }

        } else {
            // Fehler z.B. keine Druckvorlage
            alert(data.error || "Fehler beim Erstellen der Rechnung.");
            console.error("Fehler beim Erstellen der Rechnung:", data.error);
        }
    })
    .catch(err => {
        console.error("Fetch-Fehler beim Erstellen der Rechnung:", err);
        alert("Fetch-Fehler beim Erstellen der Rechnung.");
    });
});

// ================================
// FILTER ZURÜCKSETZEN
// ================================
document.getElementById("filterLeeren").addEventListener("click", () => {
    console.log("Filter wird zurückgesetzt");

    // Textfilter
    document.getElementById("filterVorname").value = "";
    document.getElementById("filterNachname").value = "";
    document.getElementById("filterKuerzel").value = "";
    document.getElementById("filterGruppe").value = "";

    // Statusfilter
    document.getElementById("filterTermineStatus").value = "";

    // Datumsfilter
    document.getElementById("RechnungsDatumVon").value = "";
    document.getElementById("RechnungsDatumBis").value = "";

    // LocalStorage löschen
    localStorage.removeItem(FILTER_STATE_KEY);

    // OPTIONAL: Checkbox-Auswahl zurücksetzen (empfohlen)
    localStorage.removeItem(SELECTED_STUNDEN_KEY);
    document.querySelectorAll(".selectRow").forEach(cb => cb.checked = false);
    document.getElementById("selectAllTermine").checked = false;

    // Tabelle neu laden
    ladeTermine();
});