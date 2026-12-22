let selectedGruppeId = localStorage.getItem("selectedGruppeId");

const form = document.getElementById("gruppenForm");
const gruppenDokuText = document.getElementById("gruppenDokuText");
const gruppenDokuSaveBtn = document.getElementById("gruppenDokuSaveBtn");
const mailGruppeBtn = document.getElementById("mailGruppeBtn");
const gruppenSaveBtn = document.querySelector('button[type="submit"][form="gruppenForm"]');
const offeneGruppeCheckbox = document.getElementById("offene_gruppe");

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

function isOffeneGruppeAktiv() {
    return !!(offeneGruppeCheckbox && offeneGruppeCheckbox.checked);
}

function updateOffeneGruppeUI() {
    const kundenAuswahlLabel = document.getElementById("kundenAuswahlLabel");
    const searchInputEl = document.getElementById("searchKundefuergruppe");
    const listDivEl = document.getElementById("list");
    const selectedDivEl = document.getElementById("selectedKunden");
    const isOffen = isOffeneGruppeAktiv();

    if (kundenAuswahlLabel) {
        kundenAuswahlLabel.textContent = isOffen
            ? "Teilnehmer: (bei offenen Gruppen im Termin auswählbar)"
            : "Teilnehmer:";
    }

    if (searchInputEl) {
        searchInputEl.disabled = isOffen;
        if (isOffen) searchInputEl.value = "";
    }
    if (listDivEl) {
        listDivEl.style.display = isOffen ? "none" : "block";
    }
    if (selectedDivEl && isOffen) {
        selectedDivEl.innerHTML = "<div style='color:#666;'>Keine feste Teilnehmerliste für offene Gruppen</div>";
    }

    if (mailGruppeBtn) {
        mailGruppeBtn.style.display = isOffen ? "none" : "inline-block";
    }
}

document.addEventListener("DOMContentLoaded", async () => {
    await loadTherapieformenGruppen();
    await reloadGruppenTabelle();
    updateOffeneGruppeUI();
});

if (gruppenSaveBtn && form) {
    gruppenSaveBtn.addEventListener("click", (e) => {
        const missingFields = getMissingRequiredFieldNames(form);
        if (missingFields.length > 0) {
            e.preventDefault();
            showToast(`Speichern nicht möglich. Bitte Pflichtfelder ausfüllen: ${missingFields.join(", ")}`, 4000, "warn");
            form.reportValidity();
        }
    });
}

if (mailGruppeBtn) {
    mailGruppeBtn.addEventListener("click", async () => {
        const gruppeId = document.getElementById("gruppenForm_id").value;
        if (!gruppeId) {
            alert("Bitte zuerst eine Gruppe auswählen.");
            return;
        }

        try {
            const res = await fetch(`/api/gruppen/${gruppeId}/kunden`);
            if (!res.ok) throw new Error("Fehler beim Laden der Teilnehmer");
            const kunden = await res.json();
            const kundenMitEmail = kunden.filter(k => (k.email || "").trim().length > 0);
            const kundenOhneEmail = kunden.filter(k => (k.email || "").trim().length === 0);
            const emails = kundenMitEmail.map(k => (k.email || "").trim());

            if (kundenOhneEmail.length > 0) {
                const fehlende = kundenOhneEmail
                    .map(k => {
                        const name = `${(k.vorname || "").trim()} ${(k.nachname || "").trim()}`.trim();
                        return name || k.kuerzel || `Kunde ${k.id}`;
                    })
                    .join("\n");

                alert(
                    "Mailversand für folgende Teilnehmer nicht möglich (keine E-Mail-Adresse hinterlegt):\n\n" +
                    fehlende +
                    "\n\nFür alle anderen Teilnehmer wird jetzt eine Sammelmail geöffnet."
                );
            }

            if (emails.length === 0) {
                alert("Keine E-Mail-Adressen bei den Teilnehmern gefunden.");
                return;
            }

            const gruppenname = (document.getElementById("gruppenname").value || "").trim();
            const subject = `Info zur Gruppe ${gruppenname ? gruppenname  : ""}`;
            const body = `Hallo Teilnehmer der Gruppe - ${gruppenname ? gruppenname : ""}!`;

            const mailto = `mailto:?bcc=${encodeURIComponent(emails.join(","))}` +
                `&subject=${encodeURIComponent(subject)}` +
                `&body=${encodeURIComponent(body)}`;

            window.location.href = mailto;
        } catch (err) {
            console.error(err);
            alert("Fehler beim Erstellen der E-Mail.");
        }
    });
}

// Filterfunktion
document.getElementById("search").addEventListener("input", function() {
    const f = this.value.toLowerCase();
    document.querySelectorAll("#gruppentabelle tbody tr").forEach(row => {
        row.style.display = row.textContent.toLowerCase().includes(f) ? "" : "none";
    });
});

// Funktion: Zeile anklickbar machen – jetzt async
function activateRowEvents() { 
    const rows = document.querySelectorAll("#gruppentabelle tbody tr");

  
    rows.forEach(row => {
        row.addEventListener("click", async () => {
            selectedGruppeId = row.dataset.id;
            localStorage.setItem("selectedGruppeId", selectedGruppeId);

            // visuell hervorheben
            document.querySelectorAll("#gruppentabelle tbody tr")
                .forEach(r => r.classList.remove("selected"));
            row.classList.add("selected");

            // Formular befüllen
            document.getElementById("gruppenForm_id").value = row.dataset.id; 
            document.getElementById("gruppenname").value = row.dataset.gruppenname;
            document.getElementById("gruppenkuerzel").value = row.dataset.gruppenkuerzel;
            document.getElementById("standardtermintext").value = row.dataset.standardtermintext || "";
            document.getElementById("standardbetrag").value = row.dataset.standardbetrag;
            document.getElementById("dauer_min").value = row.dataset.dauer_min;
            if (gruppenDokuText) {
                gruppenDokuText.value = row.dataset.doku || "";
            }
            document.getElementById("rechnungstext").value = row.dataset.rechnungstext;
            document.getElementById("aktiv").checked = row.dataset.aktiv === "1" || row.dataset.aktiv === "true";
            document.getElementById("offene_gruppe").checked = row.dataset.offene_gruppe === "1" || row.dataset.offene_gruppe === "true";
            document.getElementById("therapieform").value = row.dataset.therapieform || "";
            document.getElementById("ust").checked = row.dataset.ust === "1" || row.dataset.ust === "true";

            updateOffeneGruppeUI();

            

            // Kunden laden
            await loadSelectedKunden(row.dataset.id);

            // Termine laden
            console.log("tabellen laden")
            console.log(row.dataset.id)
            reloadGruppentermineAnwesenheit(row.dataset.id);

        });
    });
}

//laden anwesenheitstabelle Terminetabelle

if (!window.termineGruppeSort) {
    window.termineGruppeSort = { col: "datum", asc: false }; // Standard: jüngste oben
}

window.termineGruppeSortCol = function (colKey) {
    if (!colKey) return;
    if (window.termineGruppeSort.col === colKey) {
        window.termineGruppeSort.asc = !window.termineGruppeSort.asc;
    } else {
        window.termineGruppeSort.col = colKey;
        window.termineGruppeSort.asc = colKey === "datum" ? false : true;
    }
    const aktuelleGruppeId = document.getElementById("gruppenForm_id")?.value || selectedGruppeId;
    if (aktuelleGruppeId) {
        reloadGruppentermineAnwesenheit(aktuelleGruppeId);
    }
};

function sortiereGruppentermine(termine) {
    const sortState = window.termineGruppeSort || { col: "datum", asc: false };
    const termineSorted = [...termine];

    termineSorted.sort((a, b) => {
        const col = sortState.col;
        const asc = sortState.asc;

        if (col === "datum") {
            const va = `${a.datum || ""} ${a.startzeit || ""}`;
            const vb = `${b.datum || ""} ${b.startzeit || ""}`;
            return asc ? va.localeCompare(vb) : vb.localeCompare(va);
        }

        if (col === "betrag") {
            const va = parseFloat(a.betrag) || 0;
            const vb = parseFloat(b.betrag) || 0;
            return asc ? va - vb : vb - va;
        }

        const va = (a[col] || "").toString();
        const vb = (b[col] || "").toString();
        return asc ? va.localeCompare(vb) : vb.localeCompare(va);
    });

    return termineSorted;
}

function normalizeSearchText(value) {
    return (value || "").toString().toLowerCase().trim();
}

function escapeHtml(value) {
    return (value || "").toString().replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

function formatKundeLabel(kunde) {
    const kuerzel = (kunde.kuerzel || "").trim();
    const name = `${(kunde.vorname || "").trim()} ${(kunde.nachname || "").trim()}`.trim();
    if (kuerzel && name) return `${kuerzel} - ${name}`;
    if (kuerzel) return kuerzel;
    if (name) return name;
    return `Kunde ${kunde.id}`;
}

function bindAnwesenheitTagToggle(tag) {
    if (!tag || tag.classList.contains("disabled") || tag.dataset.toggleBound === "1") return;
    tag.addEventListener("click", () => {
        const row = tag.closest("tr[data-offene-gruppe]");
        const istOffeneGruppe = row && row.dataset.offeneGruppe === "1";

        if (istOffeneGruppe) {
            // Bei offenen Gruppen Teilnehmer direkt entfernen, wenn sie erneut angeklickt werden.
            tag.remove();
            return;
        }

        tag.classList.toggle("selected");
    });
    tag.dataset.toggleBound = "1";
}

function setupOffeneGruppeSuche(aktiveKunden) {
    const rows = document.querySelectorAll("#termineProGruppeAnwesenheitsListe tr[data-offene-gruppe='1']");

    rows.forEach(row => {
        const input = row.querySelector(".offene-gruppe-kunde-suche");
        const trefferBox = row.querySelector(".offene-gruppe-suche-treffer");
        const tagsContainer = row.querySelector(".anwesenheit-container");
        if (!input || !trefferBox || !tagsContainer) return;

        const addKundeTag = (kundeId, kuerzel, label) => {
            if (!kundeId || tagsContainer.querySelector(`.anwesenheit-tag[data-kunden-id='${kundeId}']`)) return false;

            const tag = document.createElement("div");
            tag.className = "anwesenheit-tag selected";
            tag.dataset.kundenId = kundeId;
            tag.title = label;
            tag.textContent = kuerzel || label;
            tagsContainer.appendChild(tag);
            bindAnwesenheitTagToggle(tag);

            input.value = "";
            trefferBox.innerHTML = "";
            trefferBox.style.display = "none";
            input.focus();
            return true;
        };

        const renderTreffer = () => {
            const query = normalizeSearchText(input.value);
            if (!query) {
                trefferBox.innerHTML = "";
                trefferBox.style.display = "none";
                return;
            }

            const vorhandeneIds = new Set(
                Array.from(tagsContainer.querySelectorAll(".anwesenheit-tag")).map(el => String(el.dataset.kundenId))
            );

            const matches = aktiveKunden
                .filter(k => !vorhandeneIds.has(String(k.id)))
                .filter(k => {
                    const haystack = normalizeSearchText(`${k.kuerzel || ""} ${(k.vorname || "")} ${(k.nachname || "")}`);
                    return haystack.includes(query);
                })
                .slice(0, 8);

            if (!matches.length) {
                trefferBox.innerHTML = "<div style='padding:6px 8px;color:#666;font-size:12px;'>Keine Treffer</div>";
                trefferBox.style.display = "block";
                return;
            }

            trefferBox.innerHTML = "";
            matches.forEach(k => {
                const label = formatKundeLabel(k);
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "offene-gruppe-kunde-option";
                btn.dataset.kundeId = String(k.id);
                btn.dataset.kuerzel = (k.kuerzel || "").toString();
                btn.style.display = "block";
                btn.style.width = "100%";
                btn.style.textAlign = "left";
                btn.style.background = "#fff";
                btn.style.border = "0";
                btn.style.borderBottom = "1px solid #eee";
                btn.style.padding = "6px 8px";
                btn.style.cursor = "pointer";
                btn.style.color = "#222";
                btn.textContent = label;
                trefferBox.appendChild(btn);
            });
            trefferBox.style.display = "block";
        };

        input.addEventListener("input", renderTreffer);
        input.addEventListener("focus", renderTreffer);
        input.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                const first = trefferBox.querySelector(".offene-gruppe-kunde-option");
                if (first) {
                    e.preventDefault();
                    first.click();
                }
            }
        });
        input.addEventListener("blur", () => {
            window.setTimeout(() => {
                trefferBox.innerHTML = "";
                trefferBox.style.display = "none";
            }, 220);
        });

        // Auswahl bereits bei mousedown verarbeiten, damit input-blur die Aktion nicht verschluckt.
        trefferBox.addEventListener("mousedown", (e) => {
            const btn = e.target.closest(".offene-gruppe-kunde-option");
            if (!btn) return;
            e.preventDefault();

            const kundeId = btn.dataset.kundeId;
            const kuerzel = btn.dataset.kuerzel || "";
            const label = (btn.textContent || "").trim() || kuerzel || `Kunde ${kundeId}`;
            addKundeTag(kundeId, kuerzel, label);
        });

        trefferBox.addEventListener("click", (e) => {
            const btn = e.target.closest(".offene-gruppe-kunde-option");
            if (!btn) return;

            const kundeId = btn.dataset.kundeId;
            const kuerzel = btn.dataset.kuerzel || "";
            const label = (btn.textContent || "").trim() || kuerzel || `Kunde ${kundeId}`;
            addKundeTag(kundeId, kuerzel, label);
        });
    });
}

window.sendMailOffeneGruppeTermin = async function (button, gruppenterminId) {
    const row = button && button.closest ? button.closest("tr") : null;
    if (!row) {
        alert("Terminzeile nicht gefunden.");
        return;
    }

    const selectedIds = Array.from(row.querySelectorAll(".anwesenheit-tag.selected"))
        .map(tag => parseInt(tag.dataset.kundenId, 10))
        .filter(id => !isNaN(id));

    if (!selectedIds.length) {
        alert("Keine Teilnehmer für diesen Termin ausgewählt.");
        return;
    }

    try {
        const kundenRes = await fetch("/api/kunden");
        if (!kundenRes.ok) throw new Error("Kundendaten konnten nicht geladen werden");
        const kunden = await kundenRes.json();

        const selectedSet = new Set(selectedIds);
        const empfaenger = kunden.filter(k => selectedSet.has(k.id));

        const kundenMitEmail = empfaenger.filter(k => (k.email || "").trim().length > 0);
        const kundenOhneEmail = empfaenger.filter(k => (k.email || "").trim().length === 0);
        const emails = kundenMitEmail.map(k => (k.email || "").trim());

        if (kundenOhneEmail.length > 0) {
            const fehlende = kundenOhneEmail
                .map(k => {
                    const name = `${(k.vorname || "").trim()} ${(k.nachname || "").trim()}`.trim();
                    return name || k.kuerzel || `Kunde ${k.id}`;
                })
                .join("\n");

            alert(
                "Mailversand für folgende Teilnehmer nicht möglich (keine E-Mail-Adresse hinterlegt):\n\n" +
                fehlende +
                "\n\nFür alle anderen Teilnehmer wird jetzt eine Sammelmail geöffnet."
            );
        }

        if (emails.length === 0) {
            alert("Keine E-Mail-Adressen bei den ausgewählten Teilnehmern gefunden.");
            return;
        }

        const gruppenname = (document.getElementById("gruppenname")?.value || "").trim();
        const datum = row.querySelector("th")?.textContent?.trim() || "";
        const subject = `Info zum Gruppentermin ${gruppenname ? "- " + gruppenname + " " : ""}${datum}`.trim();
        const body = `Hallo,\n\nhier eine Information zum Gruppentermin ${datum ? "am " + datum : ""}.`;

        const mailto = `mailto:?bcc=${encodeURIComponent(emails.join(","))}` +
            `&subject=${encodeURIComponent(subject)}` +
            `&body=${encodeURIComponent(body)}`;

        window.location.href = mailto;
    } catch (err) {
        console.error(err);
        alert("Fehler beim Erstellen der E-Mail.");
    }
};

//laden der Terminetabelle/
async function reloadGruppentermineAnwesenheit(gruppeId) {
    // Termine laden
    try {
        console.log("Lade Gruppentermine für Gruppe ID:", gruppeId);
        // 1️⃣ Fetch für Gruppentermine mit Teilnehmern
        const response = await fetch(`api/gruppentermine/${gruppeId}/termine`);
        if (!response.ok) throw new Error("Fehler beim Laden der Gruppentermine");
        const gruppentermine = await response.json();
        console.log("gruppentermine", gruppentermine)

        // 1b: Für jeden Gruppentermin: hole Kunden mit Rechnung
        // Map: gruppentermin_id -> Set(kunden_id)
        const kundenMitRechnungMap = {};
        await Promise.all(gruppentermine.map(async st => {
            const res = await fetch(`/api/gruppentermine/${st.id}/kunden_mit_rechnung`);
            if (res.ok) {
                const kundenIds = await res.json();
                kundenMitRechnungMap[st.id] = new Set(kundenIds);
            } else {
                kundenMitRechnungMap[st.id] = new Set();
            }
            console.log(`Kunden mit Rechnung für Gruppentermin ${st.id}:`, kundenMitRechnungMap[st.id]);
        }));

        // 2️⃣ Fetch für alle bestehenden Termine
        console.log("Lade alle Termine für Anwesenheitsabgleich");
        const termineResponse = await fetch("api/termine");
        if (!termineResponse.ok) throw new Error("Fehler beim Laden aller Termine");
        const alleTermine = await termineResponse.json(); // enthält gruppe_id + kunde_id

        // 2️⃣ Fetch für alle bestehenden kunden
        const kunden = await fetch(`/api/gruppen/${gruppeId}/kunden`);
        if (!kunden.ok) throw new Error("Fehler beim Laden aller Kunden");
        const alleKunden = await kunden.json(); // enthält gruppe_id + kunde_id
        console.log("alleKunden", alleKunden)

        let aktiveKunden = [];
        if (gruppentermine.some(st => !!st.offene_gruppe)) {
            const aktiveKundenRes = await fetch("/api/kunden/aktiv");
            if (aktiveKundenRes.ok) {
                aktiveKunden = await aktiveKundenRes.json();
            }
        }

        // Sortierbare Spalten (wie bei Termine/Kunden)
        const columns = [
            { key: "datum", label: "Datum" },
            { key: "startzeit", label: "Startzeit" },
            { key: "endzeit", label: "Endzeit" },
            { key: "beschreibung", label: "Beschreibung" },
            { key: "betrag", label: "Betrag" },
            { key: null, label: "Aktion" }
        ];
        const thead = document.querySelector("#termineproGruppeTabelle thead tr");
        if (thead) {
            thead.innerHTML = columns.map(col => {
                if (!col.key) return `<th>${col.label}</th>`;
                return `<th style="cursor:pointer;user-select:none;" onclick="window.termineGruppeSortCol && window.termineGruppeSortCol('${col.key}')">${col.label} <span style='font-size:0.8em;'>${window.termineGruppeSort.col===col.key?(window.termineGruppeSort.asc?'▲':'▼'):'↕'}</span></th>`;
            }).join("");
        }

        const gruppentermineSorted = sortiereGruppentermine(gruppentermine);

        // Statistik: vergangene, geplante und abgesagte Termine
        const heute = new Date().toISOString().slice(0, 10);
        const vergangen = gruppentermine.filter(st => !st.entfallen && st.datum < heute).length;
        const geplant   = gruppentermine.filter(st => !st.entfallen && st.datum >= heute).length;
        const entfallen = gruppentermine.filter(st => !!st.entfallen).length;
        const statsEl = document.getElementById("gruppeTermineStats");
        if (statsEl) {
            statsEl.textContent = `Abgehalten: ${vergangen} | Geplant: ${geplant} | Abgesagt: ${entfallen}`;
        }

        if (gruppentermine.length === 0) {
            termineProGruppeListe.innerHTML = `<tr><td colspan="3">Keine Termine vorhanden.</td></tr>`;
            termineProGruppeAnwesenheitsListe.innerHTML = `<tr><td colspan="3">Keine Termine vorhanden.</td></tr>`;
        } else {

            termineProGruppeAnwesenheitsListe.innerHTML = gruppentermineSorted
                .filter(st => !st.entfallen) // Immer abgesagte/entfallene Termine ausblenden
                .map(st => {
                    // Datum umformatieren von YYYY-MM-DD → Wochentag DD.MM.YY
                    console.log("Stundendaten für Anwesenheitstabelle:", st);
                    const datumParts = st.datum.split("-");
                    const datumObj = new Date(Number(datumParts[0]), Number(datumParts[1]) - 1, Number(datumParts[2]));
                    const wochentage = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."];
                    const wochentag = wochentage[datumObj.getDay()];
                    const datumDeutsch = `${wochentag} ${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(2)}`;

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

                    // Kunden mit Rechnung für diesen Gruppentermin
                    const kundenMitRechnung = kundenMitRechnungMap[st.id] || new Set();
                    return `
                    <tr data-id="${st.id}" data-offene-gruppe="${st.offene_gruppe ? '1' : '0'}" class="${st.entfallen ? 'abgesagt' : ''}"
                        data-startzeit="${utcToLocalTime(st.datum, st.startzeit)}" 
                        data-endzeit="${utcToLocalTime(st.datum, st.endzeit)}" 
                        data-betrag="${st.betrag}">
                        <th align="center">${datumDeutsch}</td>
                        <td>${st.beschreibung}</td>
                        <td>
                            <div class="anwesenheit-container">
                                ${st.teilnehmer.map(t => {
                                    // Prüfen, ob für diese Gruppentermin und diesen Kunden bereits eine Termin existiert
                                    const istSelected = alleTermine.some(s =>
                                        s.gruppentermin_id === st.id && s.kunde_id === t.kunde_id
                                    );
                                    // Wenn der Kunde bereits in alleTermine ist, nicht toggelbar machen
                                    // NEU: Wenn Kunde in kundenMitRechnung, dann nicht toggelbar
                                    const istDisabled = kundenMitRechnung.has(t.kunde_id);
                                    const notTogglableClass = istDisabled ? ' not-togglable' : '';
                                    return `
                                        <div class="anwesenheit-tag${istSelected ? ' selected' : ''}${istDisabled ? ' disabled' : ''}${notTogglableClass}" 
                                            data-kunden-id="${t.kunde_id}"${istDisabled ? ' title="bereits in Rechnung"' : ''}>
                                            ${t.kuerzel}
                                        </div>
                                    `;
                                }).join('')}
                            </div>
                            ${st.offene_gruppe ? `
                                <div style="margin-top:6px;position:relative;max-width:380px;">
                                    <input type="text" class="offene-gruppe-kunde-suche" placeholder="Teilnehmer hinzufügen (Name/Kürzel/Teil davon)" style="width:100%;box-sizing:border-box;">
                                    <div class="offene-gruppe-suche-treffer" style="display:none;position:absolute;left:0;right:0;top:100%;z-index:6;border:1px solid #ddd;background:#fff;max-height:220px;overflow:auto;box-shadow:0 6px 18px rgba(0,0,0,0.12);"></div>
                                </div>
                            ` : ""}
                        </td>
                        <td class="actions">
                            ${st.offene_gruppe ? `<button class="table-btn" onclick="window.sendMailOffeneGruppeTermin && window.sendMailOffeneGruppeTermin(this, ${st.id})" title="Mail an ausgewählte Teilnehmer" style="font-size: 18px; line-height: 1;">📧</button>` : ""}
                            <button class="refresh-btn table-btn" onclick="aktualisiereTermin(this, ${st.id}, '${st.datum}')" title="Speichern der Anwesenheit">
                                💾
                            </button>
                        </td>
                    </tr>
                `;
                }).join("");

            termineProGruppeListe.innerHTML = gruppentermineSorted.map(st => {
                // Datum umformatieren von YYYY-MM-DD → Wochentag DD.MM.YY
                const datumParts = st.datum.split("-");
                const datumObj = new Date(Number(datumParts[0]), Number(datumParts[1]) - 1, Number(datumParts[2]));
                const wochentage = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."];
                const wochentag = wochentage[datumObj.getDay()];
                const datumDeutsch = `${wochentag} ${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(2)}`;
                let betragNum = parseFloat(st.betrag);
                let betragFormatted = isNaN(betragNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(betragNum);
                // Zeile zurückgeben, Klasse "abgesagt" setzen, optional display:none wenn Toggle aktiv
                const rowStyle = (st.entfallen && toggleAbgesagtBtn.dataset.show === "false") ? "display:none;" : "";

                // Zeitfelder in lokale Zeit umwandeln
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

                const localStart = utcToLocalTime(st.datum, st.startzeit);
                const localEnd = utcToLocalTime(st.datum, st.endzeit);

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
                const dokuButton = `<button class="dokuBtntermineproKunde table-btn" data-id="${st.id}" title="Doku Eintrag erstellen/bearbeiten" style="${dokuBorderStyle}">📚</button>`;

                // Buttons je nach Status anzeigen
                const hatTermine = alleTermine.some(t => t.gruppentermin_id === st.id);
                const darfDirektBearbeiten = !!st.offene_gruppe || !hatTermine;
                let buttons = "";
                if (st.entfallen) {
                    buttons = `<button class="restoreBtnTermineProGruppe table-btn" data-id="${st.id}" title="Termin wiederherstellen">📅↩️</button>`;
                    buttons += `<button class="deleteBtnTermineProGruppe table-btn" data-id="${st.id}" title="Datensatz löschen">🗑️</button>`;
                    buttons += dokuButton;
                } else {
                    if (darfDirektBearbeiten) {
                        buttons += `<button class="editBtnTermineProGruppe table-btn" data-id="${st.id}" title="Datensatz editieren">🛠️</button>`;
                    }
                    buttons += dokuButton;
                    if (darfDirektBearbeiten) {
                        buttons += `<button class="absageBtnGruppe table-btn" data-id="${st.id}" title="Ereignis absagen">🚫</button>`;
                        buttons += `<button class="deleteBtnTermineProGruppe table-btn" data-id="${st.id}" title="Datensatz löschen">🗑️</button>`;
                    }
                }
                return `
                <tr data-id="${st.id}" class="${st.entfallen ? 'abgesagt' : ''}" style="${rowStyle}">
                    <th align="center">${datumDeutsch}</td>
                    <td align="center">${utcToLocalTime(st.datum, st.startzeit)}</td>
                    <td align="center">${utcToLocalTime(st.datum, st.endzeit)}</td>
                    <td>${st.beschreibung}</td>
                    <td align="right">${betragFormatted} €</td>
                    <td>${buttons}</td>
                </tr>
            `;
            }).join("");

            // Event Listener für Toggle direkt nach Einfügen
            // Click-Events nur für nicht-disabled Tags
            termineProGruppeAnwesenheitsListe.querySelectorAll(".anwesenheit-tag").forEach(tag => {
                bindAnwesenheitTagToggle(tag);
            });

            setupOffeneGruppeSuche(aktiveKunden);
        }
       if (!kunden || kunden.length === 0) {
            BetragTeilnehmerListe.innerHTML = `<tr><td colspan="3">Keine Termine vorhanden.</td></tr>`;
        } else {
            const rawBetrag = document.getElementById("standardbetrag").value || "0";
            const gruppeId = document.getElementById("gruppenForm_id").value; // aktuelle Gruppe

            BetragTeilnehmerListe.innerHTML = alleKunden.map(k => {
                let betragNum = parseFloat(k.betrag);
                let betragFormatted = isNaN(betragNum)
                    ? rawBetrag
                    : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(betragNum);

                return `
                    <tr data-id="${k.id}" data-gruppe-id="${gruppeId}">
                        <td>${k.kuerzel} - ${k.nachname}</td>
                        <td contenteditable="true" data-field="betrag" style="text-align:right;">
                            ${betragFormatted}
                        </td>
                    </tr>
                `;
            }).join("");

            // Listener für Änderungen
            // Listener für direkte Änderungen
            BetragTeilnehmerListe.querySelectorAll('[contenteditable][data-field="betrag"]').forEach(cell => {
                const tr = cell.closest("tr");
                const kundeId = tr.dataset.id;
                const gruppeId = tr.dataset.gruppeId;

                const saveBetrag = async () => {
                    const neuerBetrag = parseFloat(cell.innerText.replace(",", "."));
                    if (isNaN(neuerBetrag)) return;
                    console.log(`Neuer Betrag für Kunde ${kundeId} in Gruppe ${gruppeId}: ${neuerBetrag} €`);
                    
                    try {
                        await fetch(`/api/gruppen/${gruppeId}/kunden/${kundeId}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ betrag: neuerBetrag })
                        });
                        console.log(`Gruppe ${gruppeId}, Kunde ${kundeId} aktualisiert: ${neuerBetrag} €`);
                    } catch (err) {
                        console.error("Fehler beim Speichern:", err);
                        alert(`Fehler beim Speichern des Betrags für Kunde ${kundeId}`);
                    }
                    showToast("Neuer Betrag gespeichert", 1500);
                };

                // Speichern bei Blur
                cell.addEventListener("blur", saveBetrag);

                // Speichern bei Enter
                cell.addEventListener("keydown", (e) => {
                    if (e.key === "Enter") {
                        e.preventDefault(); // kein Zeilenumbruch
                        cell.blur();        // löst automatisch saveBetrag aus
                    }
                });
            });
        }

            


    } catch (err) {
        console.error(err);
        termineProGruppeListe.innerHTML = `<tr><td colspan="6">Fehler beim Laden der Termine.</td></tr>`;
        termineProGruppeAnwesenheitsListe.innerHTML = `<tr><td colspan="6">Fehler beim Laden der Anwesenheit.</td></tr>`;
    }

} 

//akutalisieren Tabellen nach schließen fensterTerminAnpassen
document.addEventListener("kalenderTermineAnpassung", function (e) {
    reloadGruppentermineAnwesenheit(document.getElementById("gruppenForm_id").value); // einfach, zuverlässig
});

// Doku-Änderung sofort in der Anzeige übernehmen (z. B. Rahmenfarbe am Doku-Button)
document.addEventListener("dokuGespeichert", function () {
    const gruppeId = document.getElementById("gruppenForm_id")?.value || selectedGruppeId;
    if (!gruppeId) return;
    reloadGruppentermineAnwesenheit(gruppeId);
});

//für button löschen delete in der Tabelle
const termineProGruppeListeElement =
    document.getElementById("termineProGruppeListe");

termineProGruppeListeElement.addEventListener("click", async (e) => {

    // 🗑️ LÖSCHEN
    if (e.target.classList.contains("deleteBtnTermineProGruppe")) {
        const id = e.target.dataset.id;
        if (!confirm("Soll diese Termin wirklich gelöscht werden?")) return;

        try {
            const res = await fetch(`/api/gruppentermine/${id}`, { method: "DELETE" });
            if (res.ok) {
                console.log("🗑️ Termin gelöscht:", id);
                const gruppeId = document.getElementById("gruppenForm_id")?.value || selectedGruppeId;
                if (gruppeId) {
                    await reloadGruppentermineAnwesenheit(gruppeId);
                }
            } else {
                alert("Fehler beim Löschen");
            }
        } catch (err) {
            console.error(err);
            alert("Verbindung fehlgeschlagen");
        }
    }

    // 📅↩️ RESTORE (Termin wiederherstellen)
    if (e.target.classList.contains("restoreBtnTermineProGruppe")) {
        const id = e.target.dataset.id;
        const row = e.target.closest("tr");
        // Toggle-Status merken
        const showAbgesagte = toggleAbgesagtBtn.dataset.show;
        // UI sofort
        row.classList.remove("abgesagt");
        row.style.display = "";
        e.target.disabled = true;
        //e.target.textContent = "Wiederhergestellt";
        // Datum ggf. durchgestrichen entfernen
        const datumCell = row.cells[0];
        if (datumCell && datumCell.querySelector("s")) {
            datumCell.innerHTML = datumCell.querySelector("s").textContent;
        }
        // Backend-Update
        try {
            const res = await fetch(`/api/gruppentermine/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ entfallen: null })
            });
            if (!res.ok) throw new Error("Fehler beim Wiederherstellen");
            // Tabelle neu laden und Toggle-Status wiederherstellen
            await reloadGruppentermineAnwesenheit(document.getElementById("gruppenForm_id").value);
            // Toggle-Status zurücksetzen
            toggleAbgesagtBtn.dataset.show = showAbgesagte;
            toggleAbgesagtBtn.textContent = showAbgesagte === "true"
                ? "Abgesagte ausblenden"
                : "Abgesagte anzeigen";
            // Zeilenanzeige entsprechend Toggle
            const rows = document.querySelectorAll("#termineProGruppeListe tr.abgesagt");
            rows.forEach(r => {
                r.style.display = showAbgesagte === "true" ? "" : "none";
            });
            const rows1 = document.querySelectorAll("#termineProGruppeAnwesenheitsListe tr.abgesagt");
            rows1.forEach(r => {
                r.style.display = showAbgesagte === "true" ? "" : "none";
            });
        } catch (err) {
            console.error(err);
            alert("Fehler beim Wiederherstellen des Termins!");
        }
    }

    // 🛠️ BEARBEITEN
    if (e.target.classList.contains("editBtnTermineProGruppe")) {
        const id = e.target.dataset.id;
        console.log("🛠️ Termin bearbeiten:", id);

        try {
            const response = await fetch(`/api/gruppentermine/${id}`);
            if (!response.ok) throw new Error("Fehler beim Laden");

            const stunde = await response.json();

            openfensterTerminAnpassen({
                stundensatz: stunde.betrag || "",
                beschreibung: stunde.beschreibung || "",
                datum: stunde.datum || "",
                startzeit: stunde.startzeit || "",
                endzeit: stunde.endzeit || "",
                stundeId: stunde.id || "",
                gruppeId: stunde.gruppe_id || "",
                therapieform: stunde.therapieform || "",
                ust: stunde.ust || 0
            });

        } catch (err) {
            console.error(err);
            alert("Fehler beim Laden der Termin");
        }
    }

    if (e.target.classList.contains("absageBtnGruppe")) {
        const stundeId = e.target.dataset.id;
        const row = e.target.closest("tr");
        const btn = e.target;

        // --- Doku-Eintrag abfragen ---
        let dokuText = prompt("Optional: Doku-Eintrag zur Absage hinzufügen (leer lassen für keinen Eintrag):", "");
        if (dokuText === null) return; // Abbruch

        // --- Fetch im Hintergrund ---
        fetch(`/api/gruppentermine/${stundeId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ entfallen: 1, doku: dokuText })
        })
        .then(res => {
            if (!res.ok) throw new Error("Fehler beim Absagen");
            return res.text();
        })
        .then(result => {
            // Nach erfolgreicher Absage Tabelle neu laden, damit die Button-Logik korrekt ist
            reloadGruppentermineAnwesenheit(document.getElementById("gruppenForm_id").value);
        })
        .catch(err => {
            console.error(err);
            alert("Absage konnte nicht gespeichert werden!");
        });
    }

    // ===============================
    // � DOKU BUTTON GEDRÜCKT
    // ===============================
    if (e.target.classList.contains("dokuBtntermineproKunde")) {
        const gruppentermineId = e.target.dataset.id;
        console.log("Doku Button gedrückt für Termin ID:", gruppentermineId);
        const res = await fetch(`/api/gruppentermine/${gruppentermineId}`);
        if (!res.ok) {
            alert("Fehler beim Laden der Doku!");
            return;
        }
         const stunde = await res.json();

        console.log("📚 Doku öffnen für Termin:", gruppentermineId);

        // Datum formatieren für Titelanzeige
        const datumParts = (stunde.datum || "").split("-");
        const datumDoku = datumParts.length === 3
            ? `${datumParts[2]}.${datumParts[1]}.${datumParts[0].slice(2)}`
            : (stunde.datum || "");
        const kuerzelDoku = document.getElementById("gruppenkuerzel")?.value || "";

        openFensterDoku({
            gruppentermineId,
            doku : stunde.doku || "",
            pers_doku: stunde.pers_doku || "",
            datum: datumDoku,
            kuerzel: kuerzelDoku
        });
     }   
});

// Referenz auf Button holen
const toggleAbgesagtBtn = document.getElementById("toggleAbgesagtBtn");

// Startzustand: abgesagte Zeilen verstecken (auch bei dynamisch geladenen)
function hideAbgesagteRows() {
  document.querySelectorAll("#termineProGruppeListe tr.abgesagt").forEach(row => {
     row.style.visibility = "hidden";
  });
  console.log("Abgesagte Zeilen ausgeblendet");
}
hideAbgesagteRows();

// Klick-Event für Toggle-Button
toggleAbgesagtBtn.addEventListener("click", () => {
    const currentlyShown = toggleAbgesagtBtn.dataset.show === "true";
    const rows = document.querySelectorAll("#termineProGruppeListe tr.abgesagt");
    rows.forEach(row => {
        row.style.display = currentlyShown ? "none" : "";
    });
    const rows1 = document.querySelectorAll("#termineProGruppeAnwesenheitsListe tr.abgesagt");
    rows1.forEach(row => {
        row.style.display = currentlyShown ? "none" : "";
    });
    toggleAbgesagtBtn.dataset.show = (!currentlyShown).toString();
    toggleAbgesagtBtn.textContent = currentlyShown
        ? "Abgesagte anzeigen"
        : "Abgesagte ausblenden";
});

// Funktion: Termin aktualisieren basierend auf ausgewählten Teilnehmern
async function aktualisiereTermin(button, termineId, datum) {
    const tr = button.closest("tr");
    showToast("Wird akualisiert …", null);

    if (!tr) {
        console.error("Keine Tabellenzeile gefunden");
        return;
    }

    const gruppenId = document.getElementById("gruppenForm_id").value;

    // ausgewählte Teilnehmer
    const selectedDivs = tr.querySelectorAll(".anwesenheit-tag.selected");
    const selectedIds = Array.from(selectedDivs).map(div => div.dataset.kundenId);

    const { startzeit, endzeit } = tr.dataset;

    try {
        // 1️⃣ vorhandene Termine laden
        const res = await fetch("/api/termine");
        const allTermine = await res.json();

        const termineDerGruppe = allTermine.filter(
            s => s.gruppentermin_id === termineId
        );

        const vorhandeneIds = termineDerGruppe.map(s => s.kunde_id.toString());

        // 2️⃣ Gruppentermin EINMAL laden (optimiert)
        let beschreibung = "";
        let ust = 0;
        let therapieform = 0;

        try {
            const gtRes = await fetch(`/api/gruppentermine/${termineId}`);
            if (gtRes.ok) {
                const gtData = await gtRes.json();
                beschreibung = typeof gtData.beschreibung === "string" ? gtData.beschreibung : "";
                ust = typeof gtData.ust === "number" ? gtData.ust : (parseInt(gtData.ust) || 0);
                therapieform = typeof gtData.therapieform === "number"
                    ? gtData.therapieform
                    : (parseInt(gtData.therapieform) || 0);
            }
        } catch (err) {
            console.warn("Konnte Gruppentermin nicht laden", err);
        }

        // 3️⃣ Termine pro Kunde erstellen (OHNE doppelte Schleife)
        await Promise.all(selectedIds.map(async kundeId => {
            if (!vorhandeneIds.includes(kundeId)) {

                const rawBetrag = parseFloat(document.getElementById("standardbetrag").value) || 0;

                let betrag = rawBetrag;
                const betragRes = await fetch(`api/gruppen/${gruppenId}/kunden/${kundeId}/betrag`);

                if (betragRes.ok) {
                    const betragData = await betragRes.json();
                    const fetchedBetrag = parseFloat(betragData.betrag);
                    if (!isNaN(fetchedBetrag) && fetchedBetrag > 0) {
                        betrag = fetchedBetrag;
                    }
                }

                console.log("POST /api/termine/", {
                    kundeId,
                    datum,
                    startzeit,
                    endzeit,
                    betrag
                });

                const createRes = await fetch(`/api/termine/${kundeId}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        datum,
                        startzeit,
                        endzeit,
                        betrag,
                        gruppentermin_id: termineId,
                        therapieform,
                        ust,
                        beschreibung,
                        push_termin: 1
                    })
                });

                const createData = await createRes.json();
                console.log("➕ Termin erstellt:", createData);
            }
        }));

        // 4️⃣ Alle Termine, die zu diesem Gruppentermin gehören, aber deren Kunde NICHT mehr ausgewählt ist, löschen
        const zuLoeschende = termineDerGruppe.filter(
            s => !selectedIds.includes(s.kunde_id.toString())
        );
        await Promise.all(zuLoeschende.map(async termin => {
            try {
            await fetch(`/api/termine/${termin.id}`, { method: "DELETE" });
            console.log(`Termin ${termin.id} für Kunde ${termin.kunde_id} gelöscht`);
            } catch (err) {
            console.error(`Fehler beim Löschen von Termin ${termin.id}:`, err);
            }
        }));

        // Tabelle neu laden, damit Button-Anzeige stimmt
        await reloadGruppentermineAnwesenheit(gruppenId);

    } catch (err) {
        console.error("Fehler:", err);
    }
}

// Nach dem Einfügen: Klick-Events auf Tags
document.querySelectorAll('.anwesenheit-container .anwesenheit-tag').forEach(tag => {
    bindAnwesenheitTagToggle(tag);
});

if (offeneGruppeCheckbox) {
    offeneGruppeCheckbox.addEventListener("change", () => {
        if (offeneGruppeCheckbox.checked) {
            selected = [];
        }
        renderSelected();
        renderList();
        updateOffeneGruppeUI();
    });
}

//Bearbeitung ein und ausblenden
//zeilen ein ausblenden
const toggleButton = document.getElementById("toggleButton");
const gruppenBereich = document.getElementById("gruppenBereich");
const kundenAuswahl = document.getElementById("kundenAuswahl");

function setDetailsVisibility(isVisible) {
    gruppenBereich.style.display = isVisible ? "grid" : "none";
    kundenAuswahl.style.display = isVisible ? "grid" : "none";
    toggleButton.textContent = isVisible ? "Details ausblenden" : "Details einblenden";
    toggleButton.classList.toggle("active", isVisible);
}

toggleButton.addEventListener("click", () => {
    const isHidden = gruppenBereich.style.display === "none" || gruppenBereich.style.display === "";

    setDetailsVisibility(isHidden);
});

// Initial aktivieren

activateRowEvents();

// === Standardbetrag und Dauer automatisch aus Leistungen übernehmen, wenn Gruppe ===
const therapieformSelect = document.getElementById("therapieform");
if (therapieformSelect) {
    therapieformSelect.addEventListener("change", async function () {
        const value = this.value;
        if (!value) return;
        try {
            const res = await fetch("/api/leistungen");
            if (!res.ok) throw new Error("Fehler beim Laden der Leistungen");
            const leistungen = await res.json();
            // Nur Leistungen mit gruppe==1
            const leistung = leistungen.find(l => (String(l.value) === String(value)) && (l.gruppe === 1 || l.gruppe === true || l.gruppe === '1' || l.gruppe === 'true'));
            if (!leistung) return;

            // === Betrag ===
            const standardbetragInput = document.getElementById("standardbetrag");
            if (standardbetragInput) {
                const currentValue = (standardbetragInput.value || "").trim();
                const currentNum = parseFloat(currentValue.replace(",", "."));
                const standardNum = parseFloat(leistung.betrag);
                if (!currentValue) {
                    standardbetragInput.value = leistung.betrag;
                } else if (!isNaN(currentNum) && !isNaN(standardNum) && currentNum !== standardNum) {
                    let therapieText = leistung.bezeichnung || "diese";
                    if (confirm(`Umstellung Betrag von ${currentValue} nach ${leistung.betrag} für ${therapieText}`)) {
                        standardbetragInput.value = leistung.betrag;
                    }
                }
            }

            // === Dauer ===
            const dauerInput = document.getElementById("dauer_min");
            if (dauerInput) {
                const currentDauer = (dauerInput.value || "").trim();
                const currentNum = parseInt(currentDauer);
                const standardNum = parseInt(leistung.dauer_min);
                if (!currentDauer) {
                    dauerInput.value = leistung.dauer_min;
                } else if (!isNaN(currentNum) && !isNaN(standardNum) && currentNum !== standardNum) {
                    let therapieText = leistung.bezeichnung || "diese";
                    if (confirm(`Umstellung Dauer von ${currentDauer} nach ${leistung.dauer_min} für ${therapieText}`)) {
                        dauerInput.value = leistung.dauer_min;
                    }
                }
            }

            // === USt ===
            const ustInput = document.getElementById("ust");
            if (ustInput) {
                const currentUst = ustInput.checked ? 1 : 0;
                const standardUst = parseInt(leistung.ust) || 0;
                if (currentUst !== standardUst) {
                    const therapieText = leistung.bezeichnung || "diese";
                    const vonText = currentUst === 1 ? "mit USt" : "ohne USt";
                    const nachText = standardUst === 1 ? "mit USt" : "ohne USt";
                    if (confirm(`Umstellung USt von ${vonText} nach ${nachText} für ${therapieText}`)) {
                        ustInput.checked = standardUst === 1;
                    }
                }
            }
        } catch (err) {
            console.error("Fehler beim Übernehmen der Standardwerte aus Leistungen:", err);
        }
    });
}


// Neu-Button
// Neuer Gruppe Button
document.getElementById("neuBtnGruppe").addEventListener("click", () => {
    document.getElementById("gruppenForm").reset();
    document.getElementById("gruppenForm_id").value = "";
    document.getElementById("aktiv").checked = true;
    document.getElementById("offene_gruppe").checked = false;
    if (gruppenDokuText) {
        gruppenDokuText.value = "";
    }

    selected = [];
    renderSelected();
    renderList();
    updateOffeneGruppeUI();

    // Ausblendbaren Bereich einblenden
    setDetailsVisibility(true);

    // Optional: scrollen zum Formular
    document.getElementById("gruppenBereich").scrollIntoView({ behavior: "smooth", block: "start" });
});

// Löschen-Button
document.getElementById("loeschenBtnGruppe").addEventListener("click", async () => {
    const id = document.getElementById("gruppenForm_id").value;
    if (!id) return alert("Keine Gruppe ausgewählt.");

    if (confirm("Diese Gruppe wirklich löschen?")) {
        const response = await fetch(`api/gruppen/${id}`, { method: "DELETE" });
        if (response.ok) {
            // Formular zurücksetzen
            document.getElementById("gruppenForm").reset();
            document.getElementById("gruppenForm_id").value = "";
            lastSelectedGruppeId = null; // Markierung zurücksetzen

            // Tabelle neu laden
            await reloadGruppenTabelle();
        }
    }
});

//Änderung speichern-Button
document.getElementById("gruppenForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const formEl = document.getElementById("gruppenForm");
    const isDetailsVisible = gruppenBereich && gruppenBereich.style.display !== "none" && gruppenBereich.style.display !== "";
    if (!isDetailsVisible) {
        setDetailsVisibility(true);
    }
    if (formEl && !formEl.reportValidity()) {
        showToast("Bitte Pflichtfelder ausfüllen", 3000, "warn");
        return;
    }
    
    const rawBetrag = document.getElementById("standardbetrag").value;
    // Komma durch Punkt ersetzen, dann in Float konvertieren
    const standardbetrag = parseFloat(rawBetrag.replace(",", "."));
    if (isNaN(standardbetrag)) {
        showToast("Standardbetrag ist ungültig", 3000, "warn");
        return;
    }
    const aktivValue = document.getElementById('aktiv').checked ? 1 : 0;
    const offeneGruppeValue = document.getElementById('offene_gruppe').checked ? 1 : 0;
    const ustValue = document.getElementById('ust').checked ? 1 : 0;

    const id = document.getElementById("gruppenForm_id").value;
    const gruppenname = document.getElementById("gruppenname").value;
    const gruppenkuerzel = document.getElementById("gruppenkuerzel").value;
    const dauer_min = document.getElementById("dauer_min").value;
    const therapieform = document.getElementById("therapieform").value;
   
    const data = {
        gruppenname: document.getElementById("gruppenname").value,
        gruppenkuerzel: gruppenkuerzel,
        standardtermintext: document.getElementById("standardtermintext").value,
        standardbetrag: standardbetrag,
        dauer_min: document.getElementById("dauer_min").value,
        doku: gruppenDokuText ? gruppenDokuText.value : "",
        rechnungstext: document.getElementById("rechnungstext").value,
        therapieform: therapieform,
        ust: ustValue,
        offene_gruppe: offeneGruppeValue,
        aktiv: aktivValue
    };
    console.log("Daten für Gruppe:", data);

    const kundenData = {
        kunden_ids: offeneGruppeValue === 1 ? [] : selected.map(k => k.id)
    };

    try {
        if (id) {
            // 1️⃣ Gruppe anpassen
            const gruppeRes = await fetch(`/api/gruppen/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(data)
            });
            const gruppeResult = await gruppeRes.json().catch(() => ({}));
            if (!gruppeRes.ok || !gruppeResult.success) {
                throw new Error(gruppeResult.error || `Fehler beim Speichern der Gruppe (${gruppeRes.status})`);
            }

            // 2️⃣ Kunden anpassen
            const kundenRes = await fetch(`/api/gruppen/${id}/kunden`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(kundenData)
            });
            const kundenResult = await kundenRes.json().catch(() => ({}));
            if (!kundenRes.ok || (Object.prototype.hasOwnProperty.call(kundenResult, "success") && !kundenResult.success)) {
                throw new Error(kundenResult.error || `Fehler beim Speichern der Teilnehmer (${kundenRes.status})`);
            }

            showToast("Gespeichert");
        } else {
            // Neue Gruppe anlegen
            const response = await fetch("/api/gruppen", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(data)
            });
            const result = await response.json();
            if (!response.ok || !result.success || !result.id) {
                throw new Error(result.error || `Fehler beim Anlegen der Gruppe (${response.status})`);
            }
            const newId = result.id;

            // Kunden zu neuer Gruppe hinzufügen
            const kundenRes = await fetch(`/api/gruppen/${newId}/kunden`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(kundenData)
            });
            const kundenResult = await kundenRes.json().catch(() => ({}));
            if (!kundenRes.ok || (Object.prototype.hasOwnProperty.call(kundenResult, "success") && !kundenResult.success)) {
                throw new Error(kundenResult.error || `Fehler beim Speichern der Teilnehmer (${kundenRes.status})`);
            }

            document.getElementById("gruppenForm_id").value = newId;
            showToast("Neue Gruppe erstellt mit Kunden");
        }

        await reloadGruppenTabelle();
    } catch (err) {
        console.error(err);
        alert(`❌ Fehler beim Speichern: ${err.message || err}`);
    }
});


document.getElementById("gruppenAktivFilter").addEventListener("change", () => {
    ersteZeileAusgewaehlt = false; // optional
    console.log("Filter geändert, Tabelle wird neu geladen");
    reloadGruppenTabelle();
});

//---------------------------------------------------------
// Tabelle neu laden – ANALOG zu Kunden
//---------------------------------------------------------
let ersteZeileAusgewaehlt = false; // Flag, um nur einmal auszuwählen
async function reloadGruppenTabelle() {
    selectedGruppeId = localStorage.getItem("selectedGruppeId"); // 🔥 WICHTIG
    const filter = document.getElementById("gruppenAktivFilter").value;

    let url;
    switch (filter) {
        case "aktiv":
            url = "/api/gruppen/aktiv";
            break;
        case "inaktiv":
            url = "/api/gruppen/inaktiv";
            break;
        case "alle":
        default:
            url = "/api/gruppen";
    }
    const res = await fetch(url);
    const gruppen = await res.json();
    console.log("Geladene Gruppen:", gruppen);
    // Sortieren nach Kürzel alphabetisch
    gruppen.sort((a, b) => {
        const kuerzelA = a.gruppenkuerzel.toLowerCase();
        const kuerzelB = b.gruppenkuerzel.toLowerCase();
        if (kuerzelA < kuerzelB) return -1;
        if (kuerzelA > kuerzelB) return 1;
        return 0;
    });

    const tbody = document.querySelector("#gruppentabelle tbody");
    tbody.innerHTML = gruppen.map(g => {
    // stundensatz formatieren
    console.log("standardbetrag roh:", g.standardbetrag, typeof g.standardbetrag);

    let standardbetragNum = parseFloat(g.standardbetrag);
    let standardbetragFormatted = isNaN(standardbetragNum) ? "" : new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(standardbetragNum);

    return `
        <tr
            data-id="${g.id}"
            data-gruppenname="${g.gruppenname}"
            data-standardbetrag="${standardbetragFormatted}"
            data-dauer_min="${g.dauer_min}"
            data-gruppenkuerzel="${g.gruppenkuerzel}"
            data-standardtermintext="${g.standardtermintext || ""}"
            data-doku="${g.doku}"
            data-rechnungstext="${g.rechnungstext}"
            data-aktiv="${g.aktiv}"
            data-therapieform="${g.therapieform}"
            data-offene_gruppe="${g.offene_gruppe}"
            data-ust="${g.ust}" 
            >
            <td>${g.gruppenkuerzel}</td>
        </tr>
    `}).join("");

    // Event-Listener für neue Zeilen
    activateRowEvents();

    // --- Kunde nach Reload automatisch auswählen ---
    let rowToSelect = null;

    if (selectedGruppeId) {
        rowToSelect = tbody.querySelector(
            `tr[data-id="${selectedGruppeId}"]`
        );
    }

    // Fallback: erste Zeile
    if (!rowToSelect) {
        rowToSelect = tbody.querySelector("tr[data-id]");
    }

    if (rowToSelect) {
        rowToSelect.click();
    }
}

// Kundenauswahl
let kunden = [];
let selected = [];

const selectedDiv = document.getElementById("selectedKunden");
const listDiv = document.getElementById("list");
const searchInput = document.getElementById("searchKundefuergruppe");

// Kunden von Flask laden
let kundenGeladen = false;
async function loadKunden() {
    if (kundenGeladen) return;

    try {
        const response = await fetch("/api/kunden");
        if (!response.ok) throw new Error("Fehler beim Laden der Kunden");
        kunden = await response.json();
        kundenGeladen = true;
        renderList();
    } catch (err) {
        console.error(err);
        listDiv.innerHTML = "<div>Fehler beim Laden der Kunden</div>";
    }
}

// Liste rendern mit Filter
function renderList() {
    if (isOffeneGruppeAktiv()) {
        listDiv.innerHTML = "";
        return;
    }

    const filter = searchInput.value.toLowerCase().trim();
    listDiv.innerHTML = kunden
        .filter(k => !selected.some(s => s.id === k.id))
        .filter(k => {
            const text = `${k.kuerzel} ${k.nachname} ${k.vorname}`.toLowerCase();
            return text.includes(filter);
        })
        .map(k => `<div onclick="addItem(${k.id})">${k.kuerzel} - ${k.nachname}, ${k.vorname}</div>`)
        .join("");

    if (listDiv.innerHTML === "") {
        listDiv.innerHTML = "<div style='color:#888;padding:5px;'>Keine Treffer</div>";
    }
}

// Ausgewählte Kunden rendern
function renderSelected() {
    if (isOffeneGruppeAktiv()) {
        selectedDiv.innerHTML = "<div style='color:#666;'>Keine feste Teilnehmerliste für offene Gruppen</div>";
        return;
    }

    selectedDiv.innerHTML = selected
        .map(k => {
            const fullName = `${(k.vorname || "").trim()} ${(k.nachname || "").trim()}`.trim() || `Kunde ${k.id}`;
            const kuerzel = (k.kuerzel || "").trim() || `Kunde ${k.id}`;
            return `<div class="tag" title="${escapeHtml(fullName)}">${escapeHtml(kuerzel)}<span onclick="removeItem(${k.id})">×</span></div>`;
        })
        .join("");
}

// Hinzufügen
window.addItem = function(id) {
    const kunde = kunden.find(k => k.id === id);
    if (kunde && !selected.includes(kunde)) selected.push(kunde);
    renderSelected();
    renderList();
};

// Entfernen
window.removeItem = function(id) {
    const idx = selected.findIndex(k => k.id === id);
    if (idx !== -1) selected.splice(idx, 1);
    renderSelected();
    renderList();
};

// Suche
searchInput.addEventListener("input", renderList);

// Kunden in Gruppe laden
async function loadSelectedKunden(gruppenId) {
    selected = [];
    renderSelected();
    renderList();

    if (isOffeneGruppeAktiv()) return;

    const res = await fetch(`/api/kunden/${gruppenId}/gruppe`);
    const kundenInGruppe = await res.json();
    if (!kundenInGruppe || kundenInGruppe.length === 0) return;

    kundenInGruppe.forEach(k => selected.push(k));
    renderSelected();
    renderList();
}

// Initial Kunden laden
document.addEventListener("DOMContentLoaded", async () => {
    await loadKunden();
    updateOffeneGruppeUI();
});


const neuTerminBtn = document.getElementById("neuTerminBtn");
const closeModal = fensterTerminAnpassen.querySelector(".close");

// Modal öffnen und Felder vorbelegen
neuTerminBtn.addEventListener("click", async () => {
    console.log("Neuer Termin für Gruppe ID:", form.id.value);
    gruppen_id = form.querySelector("#gruppenForm_id").value
    if (!gruppen_id) {
        alert("Bitte zuerst eine Gruppe auswählen!");
        return;
    }
    console.log("gruppen_id", gruppen_id)
    const response = await fetch(`/api/gruppen/${gruppen_id}`);
    if (!response.ok) {
        alert("Fehler beim Laden der Termine");
        return;
    }
    const termine = await response.json();
    const res1 = await fetch(`/api/leistungen/${termine.therapieform}`);
    const leistung = await res1.json();
    console.log("Geladene Leistung für Einzeltherapie:", leistung);
    console.log("Geladene Gruppendaten für Termin:", termine);
    const standardtermintext = (termine.standardtermintext || "").trim();
    beschreibung = standardtermintext || (leistung.bezeichnung +" á " + termine.dauer_min + " min");
     
     openfensterTerminAnpassen({
                stundensatz: termine.standardbetrag || "",
                beschreibung: beschreibung || "",
                therapieform: termine.therapieform || "",
                ust: termine.ust || 0,
                gruppeId: gruppen_id || "",
                dauer_min: termine.dauer_min || "",
            });
    
    // Modal anzeigen
    fensterTerminAnpassen.style.display = "block";
});

// Modal schließen
closeModal.addEventListener("click", () => {
    fensterTerminAnpassen.style.display = "none";
});

// Modal schließen bei Klick außerhalb
window.addEventListener("click", (e) => {
    if (e.target === fensterTerminAnpassen) fensterTerminAnpassen.style.display = "none";
});

//für Tab Umschalten im Gruppenbereich
document.addEventListener("DOMContentLoaded", () => {
    const tabs = document.querySelectorAll(".tab");
    const contents = document.querySelectorAll(".tab-content");

    tabs.forEach(tab => {
        tab.addEventListener("click", () => {
            tabs.forEach(t => t.classList.remove("active"));
            contents.forEach(c => c.classList.remove("active"));

            tab.classList.add("active");
            const content = document.getElementById(tab.dataset.tab);
            if (content) {
                content.classList.add("active");
            }

            // Button immer zurücksetzen
            toggleAbgesagtBtn.style.pointerEvents = "auto";
            toggleAbgesagtBtn.style.visibility = (tab.dataset.tab === "termine" || tab.id === "termineTabContent") ? "visible" : "hidden";
            if (toggleAbgesagtBtn.style.visibility === "hidden") {
                toggleAbgesagtBtn.style.pointerEvents = "none";
            }

            
        });
    });
});

// Gruppen-Doku speichern
if (gruppenDokuSaveBtn) {
    gruppenDokuSaveBtn.addEventListener("click", async () => {
        const id = document.getElementById("gruppenForm_id").value;
        if (!id) {
            alert("Bitte zuerst eine Gruppe auswählen!");
            return;
        }
        showToast("Wird übertragen...", null);
        const doku = gruppenDokuText ? gruppenDokuText.value : "";

        try {
            const response = await fetch(`/api/gruppen/${id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ doku })
            });
            const data = await response.json();

            if (!data.success) {
                alert(data.error || "Fehler beim Speichern");
                return;
            }

            const row = document.querySelector(`#gruppentabelle tbody tr[data-id='${id}']`);
            if (row) {
                row.dataset.doku = doku;
            }
            showToast("Gespeichert!");
        } catch (err) {
            console.error("Fehler beim Speichern:", err);
            alert("Fehler beim Speichern. Siehe Konsole für Details.");
        }
    });
}

// Toast-Funktion für kurze Erfolgsmeldungen
function showToast(text = "Gespeichert!", duration = 2000, type = "info") {
    const toast = document.getElementById("toast");
    toast.textContent = text;
    toast.classList.remove("toast-warn");
    if (type === "warn") {
        toast.classList.add("toast-warn");
    }
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
        toast.classList.remove("toast-warn");
    }, typeof duration === "number" ? duration : 2000);
}

// Dynamische Befüllung des Therapieform-Auswahlfelds aus Leistungen (nur gruppe==1)
async function loadTherapieformenGruppen() {
    const select = document.getElementById("therapieform");
    if (!select) return;
    try {
        const res = await fetch("/api/leistungen");
        if (!res.ok) throw new Error("Fehler beim Laden der Leistungen");
        const leistungen = await res.json();
        // Vorher leeren, damit keine Duplikate entstehen
        select.innerHTML = '<option value="">– bitte wählen –</option>';
        leistungen.filter(l => l.gruppe === 1 || l.gruppe === true || l.gruppe === '1' || l.gruppe === 'true').forEach(l => {
            const opt = document.createElement("option");
            opt.value = l.value;
            opt.textContent = l.bezeichnung;
            select.appendChild(opt);
        });
    } catch (err) {
        console.error("Fehler beim Laden der Leistungen für Auswahlfeld:", err);
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "(Leistungen nicht ladbar)";
        select.appendChild(opt);
    }
}