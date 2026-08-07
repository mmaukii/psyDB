// Filter zurücksetzen für Rechnungen
document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("filterLeerenRechnungen");
  if (btn) {
    btn.addEventListener("click", () => {
      document.getElementById("filterRechnungsNr").value = "";
      document.getElementById("filterRechnungsKunde").value = "";
      document.getElementById("filterRechnungsStatus").value = "";
      document.getElementById("RechnungsDatumVon").value = "";
      document.getElementById("RechnungsDatumBis").value = "";
      filterRechnungen();
      saveRechnungUIState("");
    });
  }
});
// Automatische Status-Umschaltung bei Zahlungsverweis-Eingabe
document.getElementById("zahlungsverweis").addEventListener("input", function() {
  // Hole die aktuelle Rechnungs-ID aus dem Bearbeitungsbereich
  const rechnungId = document.getElementById("rechnungid").value;
  if (!rechnungId) return;
  // Suche das Statusfeld (select) in der Tabelle mit passender data-id
  const statusSelect = document.querySelector('.status-select[data-id="' + rechnungId + '"]');
  if (!statusSelect) return;
  if (this.value.trim() !== "") {
    statusSelect.value = "1";
  } else {
    statusSelect.value = "0";
  }
});
// Utility: Felder leeren und Markierung entfernen
function clearRechnungFields() {
  document.getElementById("rechnungTextOben").value = "";
  document.getElementById("rechnungTextUnten").value = "";
  document.getElementById("rechnungsnr").value = "";
  document.getElementById("rechnungid").value = "";
  document.getElementById("kommentar").value = "";
  document.getElementById("rechnungsdatum").value = "";
  document.getElementById("rechnungsdatumid").value = "";
  document.getElementById("zahlungsverweis").value = "";
  const selectedRow = document.querySelector("#rechnungsTabelle tr.selected");
  if (selectedRow) selectedRow.classList.remove("selected");
  const termineBody = document.getElementById("termineproRechnungBody");
  if (termineBody) termineBody.innerHTML = "";
  const mahnungenBody = document.getElementById("mahnungenproRechnungBody");
  if (mahnungenBody) mahnungenBody.innerHTML = "";
}

// Utility: Prüfen, ob selektierte Rechnung noch sichtbar ist
function selectedRechnungVisible() {
  const selectedRow = document.querySelector("#rechnungsTabelle tr.selected");
  if (!selectedRow) return false;
  // Versteckte Zeilen werden durch filterRechnungen() mit display:none ausgeblendet
  return selectedRow.style.display !== "none";
}

// Nach jeder Filteränderung prüfen, ob selektierte Rechnung noch sichtbar ist
['filterRechnungsNr', 'filterRechnungsKunde', 'filterRechnungsStatus', 'RechnungsDatumVon', 'RechnungsDatumBis'].forEach(fid => {
  const el = document.getElementById(fid);
  if (el) {
    el.addEventListener('input', () => {
      setTimeout(() => { // nach Filterung prüfen
        if (!selectedRechnungVisible()) clearRechnungFields();
      }, 0);
    });
  }
});
const RECHNUNG_UI_STATE_KEY = "rechnungUiState";

const termineproRechnungTabelle = document.getElementById("termineproRechnungTabelle")

// Hilfsfunktion: DD.MM.YYYY -> "YYYY-MM-DD"
function parseGermanDateToISO(dateStr) {
    if (!dateStr) return null;
    const parts = dateStr.split(".");
    const d = parts[0].padStart(2,"0");
    const m = parts[1].padStart(2,"0");
    const y = parts[2];
    return `${y}-${m}-${d}`;
}

// Deutsche Formatierung
const formatDE = (num) => {
    if (num === undefined || num === null) return "";
    return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(num);
};


// Klick auf Rechnungzeile um Termine für Rechnung anzuzeigen


const rechnungsTabelle = document.getElementById("rechnungsTabelle").querySelector("tbody");
const termineproRechnungBody = document.getElementById("termineproRechnungBody");

rechnungsTabelle.addEventListener("click", async (e) => {
    const row = e.target.closest("tr[data-id]");
    if (!row) return;

    // 🔐 Auswahl speichern
    saveRechnungUIState(row.dataset.id);

    // Visuelle Markierung
    rechnungsTabelle.querySelectorAll("tr").forEach(r => r.classList.remove("selected"));
    row.classList.add("selected");
    // Termine laden
    try {
        const response = await fetch(`api/rechnungen/${row.dataset.id}/termine`); 
        if (!response.ok) throw new Error("Fehler beim Laden der Termine");
        const data = await response.json();

        // Status der ersten Spalte abfragen
        //const thFirst = termineproRechnungTabelle.querySelector("thead th:first-child");
        //const isHidden = thFirst.hidden;

        // Prüfen, ob mindestens ein gruppenkuerzel vorhanden ist
        const hatGruppenkuerzel = data.termine.some(st => st.gruppenkuerzel && st.gruppenkuerzel !== "");
        // Tabellenkopf dynamisch anpassen
        const thGruppenkuerzel = document.getElementById("thGruppenkuerzel");
        if (thGruppenkuerzel) {
          thGruppenkuerzel.style.display = hatGruppenkuerzel ? "" : "none";
        }
        if (data.termine.length === 0) {
          termineproRechnungBody.innerHTML = `<tr><td colspan="${hatGruppenkuerzel ? 5 : 4}">Keine Termine vorhanden.</td></tr>`;
        } else {
          termineproRechnungBody.innerHTML = data.termine.map(st => {
            // Datum umformatieren von YYYY-MM-DD → DD.MM.YYYY
            const datumParts = st.datum.split("-");
            const datumDeutsch = `${datumParts[2]}.${datumParts[1]}.${datumParts[0]}`;
            let betragNum = parseFloat(st.betrag);
            let betragFormatted = isNaN(betragNum) ? "" : betragNum.toFixed(2).replace(".", ",");

            const abgesagt = st.abgesagt && st.abgesagt !== "null" && st.abgesagt !== "0"; 
            const datumHtml = abgesagt
              ? `<s>${datumDeutsch}</s>` // <s> = durchgestrichen
              : datumDeutsch;

            return `
            <tr data-termine-id="${st.termine_id}">
              <th align="center">${datumHtml}</th>
              <td>${st.beschreibung}</td>
              ${hatGruppenkuerzel ? `<td>${st.gruppenkuerzel ? st.gruppenkuerzel : ''}</td>` : ''}
              <td align="right">${betragFormatted} €</td>
            </tr>
            `;
          }).join("");
        }
            // Für Anzeige im type=date Feld ISO-Format verwenden
            let datumISO = data.rechnung.datum;
            let datumDeutsch = "";
            if (datumISO && datumISO.includes("-")) {
              const datumParts = datumISO.split("-");
              datumDeutsch = `${datumParts[2]}.${datumParts[1]}.${datumParts[0]}`;
            }
          // 2️⃣ Rechnungstexte setzen
        // Annahme: Dein Endpoint `/terminerechnung/<id>` liefert auch die Felder `rechnungTextOben` und `rechnungTextUnten`       
            document.getElementById("rechnungTextOben").value = data.rechnung.rechnungTextOben || "";
            document.getElementById("rechnungTextUnten").value = data.rechnung.rechnungTextUnten || "";
            document.getElementById("rechnungsnr").value = data.rechnung.rechnungsnr || "";
            document.getElementById("rechnungid").value = data.rechnung.id || "";
            document.getElementById("kommentar").value = data.rechnung.kommentar || "";
            document.getElementById("rechnungsdatum").value = datumISO || "";
            document.getElementById("rechnungsdatumid").value = datumISO || "";
            document.getElementById("zahlungsverweis").value = data.rechnung.zahlungsverweis || "";
        
    } catch (err) {
        console.error(err);
        termineproRechnungBody.innerHTML = `<tr><td colspan="4">Fehler beim Laden der Termine.</td></tr>`;
    }
    await ladeMahnungen(row.dataset.id);
});


function getCheckedTermine() {
    const rows = document.querySelectorAll("#termineproRechnungBody tr");
    const checkedIds = [];

    rows.forEach(row => {
        const checkbox = row.querySelector('input[type="checkbox"]');
        if (checkbox && checkbox.checked) {
            checkedIds.push(Number(row.dataset.termineId));
        }
    });

    return checkedIds;
}

document.getElementById("saveBtnRechnungTextRnr").addEventListener("click", (e) => {
  e.preventDefault();
  document.getElementById("rechnungsFormular").requestSubmit();
});

document.getElementById("rechnungsFormular").addEventListener("submit", async (e) => {
  e.preventDefault();
  // Prüfen, ob selektierte Rechnung noch sichtbar ist (vor dem Speichern)
  if (!selectedRechnungVisible()) {
    clearRechnungFields();
    alert("Die aktuell ausgewählte Rechnung ist nicht mehr sichtbar. Bitte wählen Sie eine gültige Rechnung aus.");
    return;
  }

  // Rechnungsnummer aus dem Formular
  const rechnungsnr = document.getElementById("rechnungsnr").value.trim();
  // Rechnungsdaten laden (dataRn)
  const rechnungId = document.getElementById("rechnungid").value;
  const response1 = await fetch(`/api/rechnungen`); // Annahme: liefert alle Rechnungen als Array
  if (!response1.ok) throw new Error("Fehler beim Laden der Rechnungen");
  const dataRn = await response1.json();

  // Prüfen, ob Rechnungsnummer schon vorhanden (außer für aktuelle Rechnung)
  const exists = dataRn.some(r => {
    const rnr = (r.rechnungsnr || "").toString().trim();
    const rid = (r.id || r.rechnung_id || "").toString();
    return rnr === rechnungsnr && rid !== rechnungId;
  });
  if (exists) {
    alert("Diese Rechnungsnummer ist bereits vergeben. Bitte wählen Sie eine andere Nummer.");
    return;
  }

  // Wert des Zahlungsverweis-Felds vor dem Speichern
  const zahlungsverweisValue = document.getElementById("zahlungsverweis").value;
  // Status bezahlt automatisch setzen
  let bezahltStatus = null;
  if (zahlungsverweisValue && zahlungsverweisValue.trim() !== "") {
    bezahltStatus = 1;
  } else {
    bezahltStatus = 0;
  }

  const data = {
    rechnungsnr: document.getElementById("rechnungsnr").value,
    rechnungTextOben: document.getElementById("rechnungTextOben").value,
    rechnungTextUnten: document.getElementById("rechnungTextUnten").value,
    rechnungId: document.getElementById("rechnungid").value,
    datum: document.getElementById("rechnungsdatum").value,
    kommentar: document.getElementById("kommentar").value,
    zahlungsverweis: zahlungsverweisValue,
    bezahlt: bezahltStatus,
    termine: getCheckedTermine()  
  };

  const response = await fetch(`/api/rechnungen/${rechnungId}`, {
    method: "PUT",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(data)
  });

  if (response.ok) {
    showToast("Gespeichert!");
    if (typeof ladeRechnungen === "function") {
      ladeRechnungen();
      setTimeout(() => {
        if (!selectedRechnungVisible()) {
          clearRechnungFields();
        }
      }, 100);
    }
  } else {
    alert("Fehler beim Speichern!");
  }
});

async function ladeRechnungen() {
  console.log("ladeRechnungen aufgerufen");
  const response = await fetch('/api/rechnungen/mit-kunde');
  const rechnungen = await response.json();


  // Sortierbare Spalten definieren
  const columns = [
    { key: 'rechnungsnr', label: 'Rechnungs-Nr' },
    { key: 'kuerzel', label: 'Kürzel' },
    { key: 'vorname', label: 'Vorname' },
    { key: 'nachname', label: 'Nachname' },
    { key: 'datum', label: 'Datum' },
    { key: 'betrag', label: 'Betrag' },
    { key: 'zahlungsziel', label: 'Zahlungsziel' },
    { key: 'status', label: 'Status' },
    { key: null, label: 'Aktionen', isAction: true }
  ];
  if (!window.rechnungSort) window.rechnungSort = { col: null, asc: true };
  // Tabellenkopf dynamisch erzeugen (mit Sortiericons)
  const thead = rechnungsTabelle.parentElement.querySelector("thead tr");
  if (thead) {
    thead.innerHTML = columns.map((col, idx) => {
      if (!col.key) return `<th>${col.label}</th>`;
      return `<th style=\"cursor:pointer;user-select:none;\" onclick=\"window.rechnungSortCol && window.rechnungSortCol('${col.key}')\">${col.label} <span style='font-size:0.8em;'>${window.rechnungSort.col===col.key?(window.rechnungSort.asc?'▲':'▼'):'↕'}</span></th>`;
    }).join("");
  }
  // Sortierung anwenden
  let rechnungenSorted = [...rechnungen];
  if (window.rechnungSort.col) {
    rechnungenSorted.sort((a, b) => {
      let va = a[window.rechnungSort.col] || '';
      let vb = b[window.rechnungSort.col] || '';
      // Spezialfall: Datum
      if (window.rechnungSort.col === 'datum') {
        va = va || '';
        vb = vb || '';
        return window.rechnungSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      // Betrag als Zahl
      if (window.rechnungSort.col === 'betrag') {
        va = parseFloat(va) || 0;
        vb = parseFloat(vb) || 0;
        return window.rechnungSort.asc ? va - vb : vb - va;
      }
      // Status als Zahl
      if (window.rechnungSort.col === 'status') {
        va = Number(a.bezahlt);
        vb = Number(b.bezahlt);
        return window.rechnungSort.asc ? va - vb : vb - va;
      }
      // Standard: Stringvergleich
      if (typeof va === 'string' && typeof vb === 'string') {
        return window.rechnungSort.asc ? va.localeCompare(vb) : vb.localeCompare(va);
      } else {
        return window.rechnungSort.asc ? va - vb : vb - va;
      }
    });
  }
  // Tabelle füllen
  rechnungsTabelle.innerHTML = rechnungenSorted.map(r => {
      // Globale Sortierfunktion für OnClick
      window.rechnungSortCol = function(colKey) {
        if (window.rechnungSort.col === colKey) {
          window.rechnungSort.asc = !window.rechnungSort.asc;
        } else {
          window.rechnungSort.col = colKey;
          window.rechnungSort.asc = true;
        }
        ladeRechnungen();
      };
    // Datum umformatieren von YYYY-MM-DD → DD.MM.YYYY
    const datumParts = r.datum.split("-");
    const datumDeutsch = `${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(-2)}`;

    // Zahlungsziel (Tage)
    const zahlungsziel = parseInt(r.zahlungsziel_tage) || 0;
    // Neues Datum = Rechnungsdatum + Zahlungsziel
    const zielDatum = new Date(r.datum);
    zielDatum.setDate(zielDatum.getDate() + zahlungsziel);
    console.log("ZielDatum:", zielDatum);
    const heute = new Date();
    heute.setHours(0,0,0,0);
    const istUeberfaellig = zielDatum < heute;
    // Zahlungsziel-Datum aus zielDatum (einfacher)
    const zahlungsziel_datum = zielDatum.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });

    let betragNum = parseFloat(r.betrag);
    let betragFormatted = isNaN(betragNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(betragNum);

    // Farb-Logik: bezahlt = grün, sonst überfällig = rot, sonst schwarz
    let farbe = '#000';
    let zielFarbe = '';
    let zielStyle = '';
    if (r.bezahlt === 1) {
      farbe = '#009900';
      zielFarbe = '#009900';
      zielStyle = 'font-weight: bold;';
    } else if (istUeberfaellig) {
      farbe = '#d60000';
      zielFarbe = '#d60000';
      zielStyle = 'text-decoration: underline double; font-weight: bold;';
    }

    return `
    <tr data-id="${r.rechnung_id}">
      <th align="center"><span style="color:${farbe};">${r.rechnungsnr}</span></th>
      <td align="center">${r.kuerzel}</td>
      <td align="center">${r.vorname || ""}</td>
      <td align="center">${r.nachname || ""}</td>
      <td align="center">${datumDeutsch}</td>
      <td align="right">${betragFormatted} €</td>
      <td align="center">
      <span style="color:${zielFarbe};${zielStyle}">
        ${zahlungsziel_datum} (${r.zahlungsziel_tage || ''} d)
      </span>
      </td>
      <td>
      <select class="status-select" data-id="${r.rechnung_id}">
        <option value="0" ${r.bezahlt === 0 ? "selected" : ""}>offen</option>
        <option value="1" ${r.bezahlt === 1 ? "selected" : ""}>bezahlt</option>
      </select>
      </td>
      <td>
      <button class="mail-btn table-btn" data-id="${r.rechnung_id}" title="Rechnung per E-Mail senden">📧</button>
      <button class="pdf-btn table-btn" data-id="${r.rechnung_id}" title="Rechnung als PDF herunterladen">🗂️</button>
      <button class="mahnung-btn table-btn" data-id="${r.rechnung_id}" title="Mahnung erstellen">⏰</button>
      <button class="delete-btn table-btn" data-id="${r.rechnung_id}" title="Datensatz löschen">🗑️</button>
      </td>
    </tr>
    `
  }).join("");
  console.log(`Es wurden ${rechnungen.length} Rechnungen geladen.`);
  // Wenn keine Rechnungen vorhanden, alles leeren
  if (rechnungen.length === 0) {
    console.log("Keine Rechnungen gefunden, Felder leeren");
    // Mahnungen und Termine leeren
    if (typeof mahnungenproRechnungBody !== 'undefined' && mahnungenproRechnungBody) {
      mahnungenproRechnungBody.innerHTML = "";
    }
    if (typeof termineproRechnungBody !== 'undefined' && termineproRechnungBody) {
      termineproRechnungBody.innerHTML = "";
    }
    // Bearbeitungsbereich leeren
    clearRechnungFields();
    // Bearbeitungsbereich schließen
    const rechnungBereich = document.getElementById("rechnungBereich");
    if (rechnungBereich) {
      console.log("Keine Rechnungen - Bearbeitungsbereich ausblenden");
      setRechnungDetailsVisibility(false);
    }
    return;
  }

  // 🔹 Status ändern
  document.querySelectorAll('.status-select').forEach(select => {
    select.addEventListener('change', async (e) => {
      const id = e.target.dataset.id;
      const neuerStatus = e.target.value;
      const body = { bezahlt: neuerStatus };

      if (neuerStatus === "1") { // auf bezahlt gestellt
        let zahlungsverweis = prompt("Optional: Zahlungsverweis für diese Rechnung eingeben (z.B. Zahlungsreferenz, Bank, Verwendungszweck etc.):", "");
        if (zahlungsverweis !== null && zahlungsverweis.trim() !== "") {
          body.zahlungsverweis = zahlungsverweis.trim();
        }
        // Wenn Abbrechen gedrückt, prompt gibt null zurück → trotzdem Status speichern, aber kein Zahlungsverweis
        await fetch(`api/rechnungen/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        ladeRechnungen();
      } else if (neuerStatus === "0") { // auf offen gestellt
        if (confirm("Der Zahlungsverweis wird gelöscht, wenn Sie den Status auf 'offen' setzen. Fortfahren?")) {
          body.zahlungsverweis = null;
          await fetch(`api/rechnungen/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
          });
          ladeRechnungen();
        } else {
          // Status zurücksetzen auf vorherigen Wert
          // Hole aktuelle Rechnung aus Backend, um Wert zu setzen
          const response = await fetch(`/api/rechnungen/${id}`);
          if (response.ok) {
            const rechnung = await response.json();
            select.value = rechnung.bezahlt;
          }
        }
      }
    });
  });

  // 🔹 mail-Button
  document.querySelectorAll('.mail-btn').forEach(button => {
    button.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = button.dataset.id;

      try {
        const response = await fetch(`/api/rechnungen/mail/${id}`, { method: "GET" });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          alert(data.error || "Mail kann nicht versendet werden, weil keine E-Mail-Adresse hinterlegt ist.");
        } else {
          const data = await response.json().catch(() => ({}));
          const pdfStatus = data.pdf_encryption_status || "UNBEKANNT";
          const senderWarning = data.mail_sender_warning || "ABSENDER DER MAIL PRUEFEN!";
          alert(`PDF STATUS: ${pdfStatus}\n${senderWarning}`);
        }
      } catch (err) {
        console.error(err);
      }
    });
  });

  // 🔹 pdf-Button
  document.querySelectorAll('.pdf-btn').forEach(button => {
    button.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = button.dataset.id;

      try {
        const response = await fetch(`/api/rechnungen/pdf/${id}`, { method: "GET" });
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          alert(data.error || "PDF konnte nicht erzeugt werden.");
          return;
        }
      } catch (err) {
        console.error(err);
        alert("PDF konnte nicht erzeugt werden.");
        return;
      }

      window.open(`api/rechnungen/pdf/${id}`, "_blank");
    });
    
  });

 // 🔹 Löschen-Button (SEPARAT & STABIL)
  document.querySelectorAll('.delete-btn').forEach(button => {
    button.addEventListener('click', async (e) => {
      e.stopPropagation();

      const id = button.dataset.id; // ✅ korrekt
      if (!id) {
        console.error("Delete ohne ID");
        return;
      }

      if (!confirm("Diese Rechnung und zugehörige Mahnungen wirklich löschen?")) return;

      // 1. Alle Mahnungen zu dieser Rechnung suchen und löschen
      try {
        const mahnungenRes = await fetch(`/api/rechnungen/${id}/mahnungen`);
        if (mahnungenRes.ok) {
          const mahnungen = await mahnungenRes.json();
          for (const m of mahnungen) {
            await fetch(`/api/mahnungen/${m.id}`, { method: "DELETE" });
          }
        }
      } catch (err) {
        console.error("Fehler beim Löschen der Mahnungen", err);
        alert("Fehler beim Löschen der zugehörigen Mahnungen!");
        return;
      }

      // 2. Rechnung löschen
      const response = await fetch(`/api/rechnungen/${id}`, {
        method: "DELETE"
      });

      if (response.ok) {
        showToast("Rechnung gelöscht!");
        ladeRechnungen();
        if (rechnungBereich?.reset) rechnungBereich.reset();
      } else {
        alert("Fehler beim Löschen!");
      }
    });
  });

  // ================================
  // 🔁 Auswahl wiederherstellen (RICHTIG)
  // ================================
  const saved = localStorage.getItem(RECHNUNG_UI_STATE_KEY);

  if (saved) {
      try {
          const { rechnungId, filterNr, filterKunde, filterStatus, filterVon, filterBis } = JSON.parse(saved);

          // Filterfelder setzen
          if (filterNr !== undefined) document.getElementById("filterRechnungsNr").value = filterNr;
          if (filterKunde !== undefined) document.getElementById("filterRechnungsKunde").value = filterKunde;
          if (filterStatus !== undefined) document.getElementById("filterRechnungsStatus").value = filterStatus;
          if (filterVon !== undefined) document.getElementById("RechnungsDatumVon").value = filterVon;
          if (filterBis !== undefined) document.getElementById("RechnungsDatumBis").value = filterBis;

          // Filter anwenden
          filterRechnungen();

          // Rechnung markieren
          if (rechnungId) {
              const row = rechnungsTabelle.querySelector(`tr[data-id="${rechnungId}"]`);
              if (row) {
                  row.click();
              }
          }

      } catch (e) {
          console.warn("Rechnungs-UI-State ungültig", e);
      }
  }
}

document.getElementById("filterRechnungsNr").addEventListener("input", () => { filterRechnungen(); saveRechnungUIState(document.getElementById("rechnungid").value); });
document.getElementById("filterRechnungsKunde").addEventListener("input", () => { filterRechnungen(); saveRechnungUIState(document.getElementById("rechnungid").value); });
document.getElementById("filterRechnungsStatus").addEventListener("input", () => { filterRechnungen(); saveRechnungUIState(document.getElementById("rechnungid").value); });
document.getElementById("RechnungsDatumVon").addEventListener("input", () => { filterRechnungen(); saveRechnungUIState(document.getElementById("rechnungid").value); });
document.getElementById("RechnungsDatumBis").addEventListener("input", () => { filterRechnungen(); saveRechnungUIState(document.getElementById("rechnungid").value); });




const mahnungenproRechnungBody = document.getElementById("mahnungenproRechnungBody");

async function ladeMahnungen(rechnungId) {
  try {
    const response = await fetch(`/api/rechnungen/${rechnungId}/mahnungen`);
    if (!response.ok) throw new Error("Fehler beim Laden der Mahnungen");
    const mahnungen = await response.json();
    if (mahnungen.length === 0) {
      mahnungenproRechnungBody.innerHTML = `<tr><td colspan="7">Keine Mahnungen vorhanden.</td></tr>`;
    } else {
      mahnungenproRechnungBody.innerHTML = mahnungen.map((m, index) => {
        // Datum
        const datumParts = m.datum ? m.datum.split("-") : ["", "", ""];
        const datumDeutsch = datumParts[2] ? `${datumParts[2]}.${datumParts[1]}.${datumParts[0]}` : "";
        // Zahlungsziel
        const zahlungsziel = parseInt(m.zahlungsziel_tage) || 0;
        const zielDatum = new Date(m.datum);
        zielDatum.setDate(zielDatum.getDate() + zahlungsziel);
        const heute = new Date();
        heute.setHours(0,0,0,0);
        const istUeberfaellig = zielDatum < heute;
        // Zahlungsziel-Datum aus zielDatum (einfacher)
        const zahlungsziel_datum = zielDatum.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
        // "wie vielte Mahnung": 1 = erste, 2 = zweite, ...
        const mahnungNr = index + 1;
        return `
          <tr data-mahnung-id="${m.id}">
          <th align="center"${istUeberfaellig ? ' style="color:#d60000;font-weight:bold;"' : ''}>${datumDeutsch}</th>
          <td align="center">${m.mahnungsnr}</td>     
          <td contenteditable="true" class="kommentar-cell">${m.kommentar || ""}</td>
          <td align="center" contenteditable="true" class="verzugszinsen-cell">${formatDE(m.verzugszinsenProz) || ""}</td>
          <td align="center" contenteditable="true" class="mahnspesen-cell">${formatDE(m.mahnspesen) || ""} €</td>
          <td align="center" contenteditable="true" class="verzugszinsen-cell">${formatDE(m.verzugszinsen) || ""} €</td>
          <td align="center" contenteditable="true">
            <span${istUeberfaellig ? ' style="color:#d60000;font-weight:bold;text-decoration: underline double;"' : ''}>
              ${zahlungsziel_datum} (${m.zahlungsziel_tage|| ""} d)
            </span>
          </td>
          <td>    
          <button class="mail-mahnung-btn table-btn" data-id="${m.id}" title="Mahnung per E-Mail senden">📧</button>
                <button class="pdf-mahnung-btn table-btn" data-id="${m.id}" title="Mahnung als PDF herunterladen">🗂️</button>
                <button class="delete-mahnung-btn table-btn" data-id="${m.id}"title="Datensatz löschen">🗑️</button>
            </td>
              </tr>
            `;
      }).join("");
    }
    // 🔹 Buttons einrichten

        // Mail
        document.querySelectorAll(".mail-mahnung-btn").forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;

                try {
                  const response = await fetch(`/api/mahnungen/mail/${id}`, { method: "GET" });
                  if (!response.ok) {
                    const data = await response.json().catch(() => ({}));
                    alert(data.error || "Mail kann nicht versendet werden, weil keine E-Mail-Adresse hinterlegt ist.");
                  } else {
                    const data = await response.json().catch(() => ({}));
                    const pdfStatus = data.pdf_encryption_status || "UNBEKANNT";
                    const senderWarning = data.mail_sender_warning || "ABSENDER DER MAIL PRUEFEN!";
                    alert(`PDF STATUS: ${pdfStatus}\n${senderWarning}`);
                  }
                } catch (err) {
                  console.error(err);
                }
            });
        });

        // PDF
        document.querySelectorAll(".pdf-mahnung-btn").forEach(btn => {
          btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
            try {
              const response = await fetch(`/api/mahnungen/pdf/${id}`, { method: "GET" });
              if (!response.ok) {
                const data = await response.json().catch(() => ({}));
                alert(data.error || "PDF konnte nicht erzeugt werden.");
                return;
              }
            } catch (err) {
              console.error(err);
              alert("PDF konnte nicht erzeugt werden.");
              return;
            }
                window.open(`/api/mahnungen/pdf/${id}`, "_blank");
            });
        });

        // Löschen
        document.querySelectorAll(".delete-mahnung-btn").forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                if (!confirm("Möchten Sie diese Mahnung wirklich löschen?")) return;

                const res = await fetch(`/api/mahnungen/${id}`, { method: "DELETE" });
                if (res.ok) {
                    showToast("Mahnung gelöscht!");
                    ladeMahnungen(rechnungId);
                } else {
                    alert("Fehler beim Löschen der Mahnung");
                }
            });
        });

  } catch (err) {
    console.error(err);
    mahnungenproRechnungBody.innerHTML = `<tr><td colspan="7">Fehler beim Laden der Mahnungen.</td></tr>`;
  }
}

function filterRechnungen() {
    const fNr = document.getElementById("filterRechnungsNr").value.toLowerCase();
    const fKunde = document.getElementById("filterRechnungsKunde").value.toLowerCase();
    const fStatusVal = document.getElementById("filterRechnungsStatus").value;
    const fStatus = fStatusVal === "" ? null : Number(fStatusVal);// Status als Zahl oder null, falls leer
    const fDateFromVal = document.getElementById("RechnungsDatumVon").value;
    const fDateToVal   = document.getElementById("RechnungsDatumBis").value;

    fromDate = fDateFromVal ? new Date(fDateFromVal).toISOString().slice(0,10) : null;
    toDate = fDateToVal ? new Date(fDateToVal).toISOString().slice(0,10) : null;



    rechnungsTabelle.querySelectorAll("tr").forEach(row => {
        const nr = row.cells[0].textContent.toLowerCase();
        const kunde = (
          row.cells[1].textContent + " " +
          row.cells[2].textContent + " " +
          row.cells[3].textContent
        ).toLowerCase();
        const rowDate = parseGermanDateToISO(row.cells[4].textContent.trim());

        // Status als Zahl
        const status = Number(row.cells[7].querySelector(".status-select").value);

        // Datumsfilter prüfen
        let dateMatch = true;
        if (fromDate && toDate) dateMatch = rowDate >= fromDate && rowDate <= toDate;
        else if (fromDate)      dateMatch = rowDate >= fromDate;
        else if (toDate)        dateMatch = rowDate <= toDate;

        // Status-Filter prüfen
        let statusMatch = fStatus === null ? true : status === fStatus;

        // Gesamtes Match
        const match =
            nr.includes(fNr) &&
            kunde.includes(fKunde) &&
            statusMatch &&
            dateMatch;

        row.style.display = match ? "" : "none";
    });
}



// Rechnungen beim Laden der Seite füllen
ladeRechnungen();

function setRechnungDetailsVisibility(isVisible) {
  const toggleButtonRechnung = document.getElementById("toggleButtonRechnung");
  const rechnungBereich = document.getElementById("rechnungBereich");

  if (!toggleButtonRechnung || !rechnungBereich) return;

  rechnungBereich.style.display = isVisible ? "grid" : "none";
  toggleButtonRechnung.textContent = isVisible ? "Details ausblenden" : "Details einblenden";
  toggleButtonRechnung.classList.toggle("active", isVisible);
}

document.addEventListener("DOMContentLoaded", () => {
  const toggleButtonRechnung = document.getElementById("toggleButtonRechnung");
  const rechnungBereich = document.getElementById("rechnungBereich");

  toggleButtonRechnung.addEventListener("click", () => {
    const current = window.getComputedStyle(rechnungBereich).display;
    setRechnungDetailsVisibility(current === "none");
  });
});



// Optional: sicherstellen, dass DOMContentLoaded auch abgedeckt ist
document.addEventListener("DOMContentLoaded", () => {
    // vorhandener DOMContentLoaded-Code ...
    
    // Filter einmal anwenden, wenn Inputs schon Werte enthalten
    filterRechnungen();
});

// Mahnung-Button klicken
document.addEventListener("click", async function(e) {
  if (e.target.classList.contains("mahnung-btn")) {
    const rechnungId = e.target.dataset.id;

    // Abfrage, ob wirklich Mahnung erstellt werden soll
    if (!confirm("Möchten Sie wirklich eine Mahnung für diese Rechnung erstellen?")) return;

    // Prompt für Kommentar
    let kommentar = prompt("Kommentar für die Mahnung (optional):", "");
    if (kommentar === null) return; // Abbrechen


    try {
      // 1️⃣ Aktuelle Anzahl der Mahnungen für diese Rechnung abrufen
      const response = await fetch(`/api/rechnungen/${rechnungId}/mahnungen`);
      const mahnungen = await response.json();
      const neueMahnungNr = mahnungen.length + 1; // fortlaufend

      // 2️⃣ Mahnung erstellen
      const res = await fetch("/api/mahnungen", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rechnung_id: rechnungId,
          datum: new Date().toISOString().split("T")[0],
          timestamp: new Date().toISOString(),
          kommentar: kommentar || "",
          mahnungsnr: neueMahnungNr // hier speichern
        })
      });

      const data = await res.json();

      if (data.success) {
        showToast(`Mahnung Nr. ${neueMahnungNr} erfolgreich erstellt!`);
        if (typeof ladeMahnungen === "function") {
          ladeMahnungen(rechnungId); // Tabelle aktualisieren
        }
      } else {
        alert("Fehler beim Erstellen der Mahnung");
      }

    } catch (err) {
      console.error(err);
      alert("Fehler beim Erstellen der Mahnung");
    }
  }
});


document.querySelectorAll('#mahnungenproRechnungBody td[contenteditable="true"]').forEach(cell => {
  cell.addEventListener('blur', async (e) => {
    const tr = e.target.closest('tr[data-mahnung-id]');
    const mahnungId = tr.dataset.mahnungId;

    const updatedData = {
      kommentar: tr.querySelector('.kommentar-cell')?.innerText || "",
      verzugszinsenProz: parseFloat(tr.querySelector('.verzugszinsen-cell')?.innerText) || 0,
      verzugszinsen: parseFloat(tr.querySelector('.verzugszinsen-cell')?.innerText) || 0,
      mahnspesen: parseFloat(tr.querySelector('.mahnspesen-cell')?.innerText) || 0
    };

    try {
      const res = await fetch(`/api/mahnungen/${mahnungId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedData)
      });

      if (!res.ok) {
        alert("Fehler beim Speichern der Mahnung");
      }
    } catch (err) {
      console.error(err);
      alert("Fehler beim Speichern der Mahnung");
    }
  });
});

// Helder für filter speichern 
function saveRechnungUIState(rechnungId) {
    const state = {
        rechnungId: rechnungId,
        filterNr: document.getElementById("filterRechnungsNr").value,
        filterKunde: document.getElementById("filterRechnungsKunde").value,
        filterStatus: document.getElementById("filterRechnungsStatus").value,
        filterVon: document.getElementById("RechnungsDatumVon").value,
        filterBis: document.getElementById("RechnungsDatumBis").value
    };
    localStorage.setItem(RECHNUNG_UI_STATE_KEY, JSON.stringify(state));
}

// Toast-Funktion für kurze Erfolgsmeldungen
function showToast(text = "Gespeichert!") {
    const toast = document.getElementById("toast");
    toast.textContent = text;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 2000);
}