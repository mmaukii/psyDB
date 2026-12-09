// Datenbank Passwort ändern
document.getElementById("changeDbPassphraseBtn").addEventListener("click", () => {
    const current = document.getElementById("dbPassphraseCurrent").value;
    const next = document.getElementById("dbPassphraseNew").value;
    const confirm = document.getElementById("dbPassphraseNewConfirm").value;

    if (!current || !next || !confirm) {
        alert("Bitte alle Passwortfelder ausfüllen!");
        return;
    }
    if (next !== confirm) {
        alert("Neue Passwörter stimmen nicht überein!");
        return;
    }

    fetch('/api/passphrase', {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            current_password: current,
            new_password: next
        })
    }).then(response => response.json())
    .then(data => {
        if (data.message) {
            alert("Datenbank Passwort geändert!");
            document.getElementById("dbPassphraseCurrent").value = "";
            document.getElementById("dbPassphraseNew").value = "";
            document.getElementById("dbPassphraseNewConfirm").value = "";
        } else {
            alert("Fehler: " + data.error);
        }
    }).catch(err => {
        console.error("Fehler:", err);
        alert("Fehler beim Ändern des Passworts!");
    });
});

document.getElementById("saveWebdavPasswordBtn").addEventListener("click", () => {
    const passwordInput = document.getElementById("webdavPassword");
    const password = passwordInput.value.trim();

    if (!password) {
        showToast("Bitte ein WebDAV Passwort eingeben!", 2500);
        return;
    }

    fetch("/api/webdav-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
    })
    .then(response => response.json().then(data => ({ ok: response.ok, data })))
    .then(({ ok, data }) => {
        if (ok) {
            passwordInput.value = "";
            showToast("WebDAV Passwort gespeichert!", 2000);
        } else {
            showToast(`Fehler beim Speichern: ${data.error || "Unbekannter Fehler"}`, 3500);
        }
    })
    .catch(err => {
        console.error("Fehler beim Speichern des WebDAV Passworts:", err);
        showToast("Fehler beim Speichern des WebDAV Passworts!", 3500);
    });
});

document.getElementById("testWebcalConnectionBtn").addEventListener("click", () => {
    showToast("WebCal Verbindung wird geprüft...", null);

    fetch("/api/kalender/test_webcal", {
        method: "GET"
    })
    .then(response => response.json().then(data => ({ ok: response.ok, data })))
    .then(({ ok, data }) => {
        if (ok) {
            showToast(data.message || "WebCal Verbindung erfolgreich!", 2500);
        } else {
            const toast = document.getElementById("toast");
            if (toast) toast.classList.remove("show");
            alert(data.error || "WebCal Verbindung fehlgeschlagen!");
        }
    })
    .catch(err => {
        console.error("Fehler beim Test der WebCal Verbindung:", err);
        const toast = document.getElementById("toast");
        if (toast) toast.classList.remove("show");
        alert("Fehler beim Test der WebCal Verbindung!");
    });
});

const MASKED_SECRET_VALUE = "********";

function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

async function toggleSecretField(input, button) {
    if (!input || !button) return;

    const isRevealed = input.dataset.revealed === "1";
    if (isRevealed) {
        input.value = MASKED_SECRET_VALUE;
        input.type = "password";
        input.readOnly = true;
        input.dataset.revealed = "0";
        button.textContent = "Anzeigen";
        return;
    }

    try {
        const response = await fetch(`/api/programmvariablen/${input.dataset.id}/reveal`);
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || "Konnte Wert nicht laden");
        }

        input.value = data.wert || "";
        input.type = "text";
        input.readOnly = false;
        input.dataset.revealed = "1";
        button.textContent = "Verbergen";
    } catch (err) {
        console.error("Fehler beim Anzeigen des geheimen Werts:", err);
        alert("Geheimer Wert konnte nicht angezeigt werden.");
    }
}
// Kopie von standorte.js, angepasst auf einstellungen
function loadEinstellungen() {
    fetch('/api/standorte')
        .then(res => res.json())
        .then(data => {
            const tbody = document.querySelector("#standorteTable tbody");
            tbody.innerHTML = "";
            data.forEach(s => {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td contenteditable="true" data-field="name">${s.name || ""}</td>
                    <td contenteditable="true" data-field="adresse">${s.adresse || ""}</td>
                    <td contenteditable="true" data-field="plz">${s.plz || ""}</td>
                    <td contenteditable="true" data-field="ort">${s.ort || ""}</td>
                    <td contenteditable="true" data-field="email">${s.email || ""}</td>
                    <td contenteditable="true" data-field="kuerzel">${s.kuerzel || ""}</td>
                    <td contenteditable="true" data-field="bankname">${s.bankname || ""}</td>
                    <td contenteditable="true" data-field="bic">${s.bic || ""}</td>
                    <td contenteditable="true" data-field="iban">${s.iban || ""}</td>
                    <td contenteditable="true" data-field="kontoName">${s.kontoName || ""}</td>
                    <td style="text-align:center;">
                        <input type="checkbox" class="standardCheckbox" ${s.standard ? "checked" : ""} title="Standard-Einstellung">
                    </td>
                    <td>
                        <button class="deleteBtn" title="Datensatz löschen">🗑️</button>
                    </td>
                `;
                const standardCheckbox = tr.querySelector('.standardCheckbox');
                standardCheckbox.addEventListener('change', function() {
                    if (this.checked) {
                        document.querySelectorAll('.standardCheckbox').forEach(cb => {
                            if (cb !== this) cb.checked = false;
                        });
                        fetch(`/api/standorte/${s.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ standard: 1 })
                        }).then(() => {
                            fetch('/api/standorte')
                                .then(res => res.json())
                                .then(standorte => {
                                    standorte.forEach(st => {
                                        if (st.id !== s.id && st.standard) {
                                            fetch(`/api/standorte/${st.id}`, {
                                                method: "PUT",
                                                headers: { "Content-Type": "application/json" },
                                                body: JSON.stringify({ standard: 0 })
                                            });
                                        }
                                    });
                                });
                        });
                    } else {
                        this.checked = true;
                    }
                });
                tbody.appendChild(tr);
                tr.querySelectorAll('td[contenteditable="true"]').forEach(td => {
                    td.addEventListener("blur", () => {
                        const field = td.dataset.field;
                        const value = td.textContent;
                        fetch(`/api/standorte/${s.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ [field]: value })
                        });
                    });
                    td.addEventListener("keydown", (ev) => {
                        if (ev.key === "Enter") {
                            ev.preventDefault();
                            td.blur();
                        }
                    });
                });
                tr.querySelector(".deleteBtn").addEventListener("click", () => {
                    if (confirm("Standort wirklich löschen?")) {
                        fetch(`/api/standorte/${s.id}`, { method: "DELETE" })
                            .then(() => loadEinstellungen());
                    }
                });
            });
        });
}

/*
function loadDruckvorlagen() {
    fetch('/api/druckvorlagen')
        .then(res => res.json())
        .then(data => {
            const tbody = document.querySelector("#druckvorlagenTable tbody");
            tbody.innerHTML = "";
            data.forEach(v => {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td contenteditable="true" data-field="name">${v.name || ""}</td>
                    <td contenteditable="true" data-field="kuerzel">${v.kuerzel || ""}</td>
                    <td>
                        <div class="pfadCell">
                            <input type="text" class="pfadInput" data-field="pfad" value="${v.pfad || ""}" readonly>
                            <input type="file" class="pfadFile" title="Datei auswählen">
                        </div>
                    </td>
                    <td>
                        <button class="deleteDruckvorlageBtn" title="Datensatz löschen">🗑️</button>
                    </td>
                `;
                tbody.appendChild(tr);
                tr.querySelectorAll('td[contenteditable="true"]').forEach(td => {
                    td.addEventListener("blur", () => {
                        const field = td.dataset.field;
                        const value = td.textContent;
                        fetch(`/api/druckvorlagen/${v.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ [field]: value })
                        });
                    });
                    td.addEventListener("keydown", (e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            td.blur();
                        }
                    });
                });
                const pfadInput = tr.querySelector(".pfadInput");
                const pfadFile = tr.querySelector(".pfadFile");
                pfadFile.addEventListener("change", () => {
                    if (pfadFile.files && pfadFile.files[0]) {
                        const filename = pfadFile.files[0].name;
                        const relativePath = `Vorlagen/${filename}`;
                        pfadInput.value = relativePath;
                        fetch(`/api/druckvorlagen/${v.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ pfad: relativePath })
                        });
                    }
                });
                tr.querySelector(".deleteDruckvorlageBtn").addEventListener("click", () => {
                    if (confirm("Druckvorlage wirklich löschen?")) {
                        fetch(`/api/druckvorlagen/${v.id}`, { method: "DELETE" })
                            .then(() => loadDruckvorlagen());
                    }
                });
            });
        });
}
*/

document.getElementById("addStandortBtn").addEventListener("click", () => {
    const tbody = document.querySelector("#standorteTable tbody");
    const tr = document.createElement("tr");
    tr.innerHTML = `
        <td contenteditable="true" data-field="name"></td>
        <td contenteditable="true" data-field="adresse"></td>
        <td contenteditable="true" data-field="plz"></td>
        <td contenteditable="true" data-field="ort"></td>
        <td contenteditable="true" data-field="email"></td>
        <td contenteditable="true" data-field="kuerzel"></td>
        <td contenteditable="true" data-field="bankname"></td>
        <td contenteditable="true" data-field="bic"></td>
        <td contenteditable="true" data-field="iban"></td>
        <td contenteditable="true" data-field="kontoName"></td>
        <td>
            <button class="saveBtn" title="Speichern">💾</button>
        </td>
    `;
    tbody.appendChild(tr);
    tr.querySelector(".saveBtn").addEventListener("click", () => {
        const cells = tr.querySelectorAll('td[contenteditable="true"]');
        const newData = {};
        cells.forEach(td => newData[td.dataset.field] = td.textContent);
        fetch("/api/standorte", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newData)
        }).then(() => loadEinstellungen());
    });
});

document.addEventListener("DOMContentLoaded", () => {
    loadEinstellungen();
    /* loadDruckvorlagen(); */
    loadProgrammvariablen();
});

/*
document.getElementById("addDruckvorlageBtn").addEventListener("click", () => {
    const tbody = document.querySelector("#druckvorlagenTable tbody");
    const tr = document.createElement("tr");
    tr.innerHTML = `
        <td contenteditable="true" data-field="name"></td>
        <td contenteditable="true" data-field="kuerzel"></td>
        <td>
            <div class="pfadCell">
                <input type="text" class="pfadInput" data-field="pfad" readonly>
                <input type="file" class="pfadFile" title="Datei auswählen">
            </div>
        </td>
        <td>
            <button class="saveDruckvorlageBtn" title="Speichern">💾</button>
        </td>
    `;
    tbody.appendChild(tr);
    const pfadInput = tr.querySelector(".pfadInput");
    const pfadFile = tr.querySelector(".pfadFile");
    pfadFile.addEventListener("change", () => {
        if (pfadFile.files && pfadFile.files[0]) {
            const filename = pfadFile.files[0].name;
            pfadInput.value = `Vorlagen/${filename}`;
        }
    });
    tr.querySelector(".saveDruckvorlageBtn").addEventListener("click", () => {
        const nameCell = tr.querySelector('td[contenteditable="true"]');
        const newData = {
            name: nameCell ? nameCell.textContent : "",
            pfad: pfadInput.value
        };
        fetch("/api/druckvorlagen", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(newData)
        }).then(() => loadDruckvorlagen());
    });
});
*/

function loadProgrammvariablen() {
    fetch('/api/programmvariablen')
        .then(res => res.json())
        .then(data => {
            const tbody = document.querySelector("#programmvariablenTable tbody");
            tbody.innerHTML = "";
            // Logo-File laden und anzeigen
            const logoFile = data.find(v => v.name === "logo_file");
            if (logoFile && logoFile.wert) {
                document.getElementById("logoFileInput").value = logoFile.wert;
            } else {
                document.getElementById("logoFileInput").value = '';
            }
            // ...entfernt: Rechnungs-PfadInput-Logik...
            // Prüfen, ob kalender_sync aktiv ist
            const kalenderSyncActive = !!data.find(v => v.name === "kalender_sync" && v.wert == "1");
            // Standardtexte separat sammeln
            const standardtextVars = [
                "rechnung_text_oben", "rechnung_text_unten",
                "mahnung1_text_oben", "mahnung1_text_unten",
                "mahnung2_text_oben", "mahnung2_text_unten",
                "rechnung_text_email", "mahnung_text_email",
                "email_text_nach_anrede"
            ];
            const standardtexte = [];
            const kalenderFelder = [
                "kalender_sync_nur_zum_server",
                "kalender_sync_abfragen",
                "termine_kalender",
                "andere_kalender",
                "webdav_pfad",
                "webdav_user"
            ];

            // PDF-Verschlüsselung wird wieder als normale Programmvariable in der Haupttabelle dargestellt.

            function getSortGroup(value) {
                const numericValue = parseInt(value, 10);
                if (Number.isNaN(numericValue)) return null;
                return Math.floor(Math.abs(numericValue) / 100);
            }

            const renderedRows = [];
            data.forEach(v => {
                if (v.name === "logo_file") return;
                if (standardtextVars.includes(v.name)) {
                    standardtexte.push(v);
                    return;
                }
                // Felder nur anzeigen, wenn kalenderSyncActive oder sie nicht zu den Kalenderfeldern gehören
                if (kalenderFelder.includes(v.name) && !kalenderSyncActive) return;
                const tr = document.createElement("tr");
                tr.dataset.sortGroup = getSortGroup(v.sort);
                let tdContent = "";
                if (v.checkbox === true || v.checkbox === 1 || v.checkbox === "1") {
                    const checked = v.wert == "1" ? "checked" : "";
                    tdContent = `<td style="text-align:left;"><input type="checkbox" data-field="wert" data-id="${v.id}" ${checked}></td>`;
                } else if (v.sensitive) {
                    tdContent = `<td>
                        <div class="secretFieldWrap">
                            <input
                                type="password"
                                value="${escapeHtml(v.wert || "")}" 
                                data-field="wert"
                                data-id="${v.id}"
                                data-sensitive="1"
                                data-revealed="0"
                                readonly
                                autocomplete="off"
                                class="sensitiveValueInput"
                            >
                            <button type="button" class="revealSecretBtn">Anzeigen</button>
                        </div>
                    </td>`;
                } else {
                    tdContent = `<td contenteditable="true" data-field="wert" data-id="${v.id}">${v.wert || ""}</td>`;
                }
                tr.innerHTML = `
                    <td>${v.bezeichnung}</td>
                    ${tdContent}
                `;
                tbody.appendChild(tr);

                const revealBtn = tr.querySelector(".revealSecretBtn");
                const sensitiveInput = tr.querySelector('input[data-sensitive="1"]');
                if (revealBtn && sensitiveInput) {
                    revealBtn.addEventListener("click", () => toggleSecretField(sensitiveInput, revealBtn));
                }

                renderedRows.push(tr);
            });

            let activeGroup = null;
            let groupRows = [];

            function styleGroupRows(rows) {
                if (!rows.length) return;
                rows.forEach(row => {
                    const cells = row.querySelectorAll("td");
                    cells.forEach((cell, cellIndex) => {
                        cell.style.borderTop = "none";
                        cell.style.borderBottom = "1px solid #cfcfcf";
                        cell.style.borderLeft = "none";
                        cell.style.borderRight = "none";
                        if (cellIndex === 0) {
                            cell.style.borderLeft = "3px solid #000";
                        }
                        if (cellIndex === cells.length - 1) {
                            cell.style.borderRight = "3px solid #000";
                        }
                    });
                });

                const firstCells = rows[0].querySelectorAll("td");
                firstCells.forEach(cell => {
                    cell.style.borderTop = "3px solid #000";
                });

                const lastCells = rows[rows.length - 1].querySelectorAll("td");
                lastCells.forEach(cell => {
                    cell.style.borderBottom = "3px solid #000";
                });

                rows.forEach((row, rowIndex) => {
                    if (rowIndex === rows.length - 1) return;
                    row.querySelectorAll("td").forEach(cell => {
                        cell.style.borderBottom = "1px solid #cfcfcf";
                    });
                });
            }

            renderedRows.forEach(row => {
                const rowGroup = row.dataset.sortGroup;
                if (rowGroup !== activeGroup) {
                    styleGroupRows(groupRows);
                    activeGroup = rowGroup;
                    groupRows = [];
                }
                groupRows.push(row);
            });

            styleGroupRows(groupRows);
            // Standardtexte in eigene Tabelle rendern
            const stdTbody = document.querySelector("#standardtexteTable tbody");
            stdTbody.innerHTML = "";
            standardtexte.forEach(v => {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td>${v.bezeichnung}</td>
                    <td><textarea data-field="wert" data-id="${v.id}" style="width:100%;height:100px;">${v.wert || ""}</textarea></td>
                `;
                stdTbody.appendChild(tr);
            });
        });
}

// Logo-File Picker Handler
document.getElementById("logoFilePicker").addEventListener("change", () => {
    const filePicker = document.getElementById("logoFilePicker");
    const fileInput = document.getElementById("logoFileInput");

    if (!filePicker.files || !filePicker.files[0]) {
        return;
    }

    const selectedFile = filePicker.files[0];
    const fileName = selectedFile.name.toLowerCase();
    const isPng = fileName.endsWith(".png");
    const isJpeg = fileName.endsWith(".jpg") || fileName.endsWith(".jpeg") || fileName.endsWith(".jpe");

    if (!isPng && !isJpeg) {
        alert("Bitte nur PNG oder JPEG auswählen.");
        filePicker.value = "";
        return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);

    fetch("/api/upload-logo", {
        method: "POST",
        body: formData
    })
        .then(response => response.json().then(data => ({ ok: response.ok, data })))
        .then(({ ok, data }) => {
            if (!ok || !data.success) {
                throw new Error(data.error || "Upload fehlgeschlagen");
            }
            fileInput.value = data.path;
            filePicker.value = "";
            showToast("Logo gespeichert.", 2000);
        })
        .catch(err => {
            console.error("Fehler beim Logo-Upload:", err);
            alert("Fehler beim Logo-Upload: " + err.message);
            filePicker.value = "";
        });
});

// Programmvariablen speichern
document.getElementById("saveProgrammvariablenBtn").addEventListener("click", () => {
    const tbody = document.querySelector("#programmvariablenTable tbody");
    const updates = [];

    tbody.querySelectorAll("tr").forEach(tr => {
        const checkbox = tr.querySelector('input[type="checkbox"][data-field="wert"]');
        if (checkbox) {
            const id = checkbox.dataset.id;
            const wert = checkbox.checked ? "1" : "0";
            updates.push({ id: parseInt(id), wert: wert });
        } else {
            const sensitiveInput = tr.querySelector('input[data-field="wert"][data-sensitive="1"]');
            if (sensitiveInput) {
                if (sensitiveInput.dataset.revealed !== "1" && sensitiveInput.value === MASKED_SECRET_VALUE) {
                    return;
                }
                const id = sensitiveInput.dataset.id;
                const wert = sensitiveInput.value;
                updates.push({ id: parseInt(id), wert: wert });
                return;
            }

            const td = tr.querySelector('td[data-field="wert"]');
            if (td) {
                const id = td.dataset.id;
                const wert = td.textContent;
                updates.push({ id: parseInt(id), wert: wert });
            }
        }
    });

    // ...entfernt: Rechnungs-PfadInput-Logik...

    Promise.all(updates.map(update =>
        fetch(`/api/programmvariablen/${update.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ wert: update.wert })
        })
    )).then(() => {
        alert("Gespeichert!");
        loadProgrammvariablen();
    }).catch(err => {
        console.error("Fehler beim Speichern:", err);
        alert("Fehler beim Speichern!");
    });
});

// Standardtexte speichern
document.getElementById("saveStandardtexteBtn").addEventListener("click", () => {
    const stdTbody = document.querySelector("#standardtexteTable tbody");
    const updates = [];
    stdTbody.querySelectorAll("tr").forEach(tr => {
        const textarea = tr.querySelector('textarea[data-field="wert"]');
        const id = textarea.dataset.id;
        const wert = textarea.value;
        updates.push({ id: parseInt(id), wert: wert });
    });

    Promise.all(updates.map(update =>
        fetch(`/api/programmvariablen/${update.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ wert: update.wert })
        })
    )).then(() => {
        alert("Standardtexte gespeichert!");
        loadProgrammvariablen();
    }).catch(err => {
        console.error("Fehler beim Speichern der Standardtexte:", err);
        alert("Fehler beim Speichern der Standardtexte!");
    });
});


// --- Leistungen (Routen) Tabelle ---
function loadLeistungen() {
    fetch('/api/leistungen')
        .then(res => res.json())
        .then(data => {
            const tbody = document.querySelector('#leistungenTable tbody');
            tbody.innerHTML = '';
            data.forEach(l => {
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td contenteditable="true" data-field="bezeichnung">${l.bezeichnung ?? ''}</td>
                    <td contenteditable="true" data-field="dauer_min">${l.dauer_min ?? ''}</td>
                    <td contenteditable="true" data-field="betrag">${l.betrag ?? ''}</td>
                    <td style="text-align:center;">
                        <input type="checkbox" class="ustCheckbox" data-field="ust" ${l.ust ? 'checked' : ''}>
                    </td>
                    <td style="text-align:center;">
                        <input type="checkbox" class="gruppeCheckbox" data-field="gruppe" ${l.gruppe ? 'checked' : ''}>
                    </td>
                    <td><button class="deleteLeistungBtn" title="Löschen">🗑️</button></td>
                `;
                tbody.appendChild(tr);
                // Edit handler for text fields
                tr.querySelectorAll('td[contenteditable="true"]').forEach(td => {
                    td.addEventListener('blur', () => {
                        const field = td.dataset.field;
                        const value = td.textContent;
                        fetch(`/api/leistungen/${l.id}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ [field]: value })
                        });
                    });
                    td.addEventListener('keydown', ev => {
                        if (ev.key === 'Enter') {
                            ev.preventDefault();
                            td.blur();
                        }
                    });
                });
                // Edit handler for gruppe checkbox
                const gruppeCheckbox = tr.querySelector('.gruppeCheckbox');
                if (gruppeCheckbox) {
                    gruppeCheckbox.addEventListener('change', () => {
                        fetch(`/api/leistungen/${l.id}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ gruppe: gruppeCheckbox.checked ? 1 : 0 })
                        });
                    });
                }
                // Edit handler for ust checkbox
                const ustCheckbox = tr.querySelector('.ustCheckbox');
                if (ustCheckbox) {
                    ustCheckbox.addEventListener('change', () => {
                        fetch(`/api/leistungen/${l.id}`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ ust: ustCheckbox.checked ? 1 : 0 })
                        });
                    });
                }
                // Delete handler
                tr.querySelector('.deleteLeistungBtn').addEventListener('click', () => {
                    if (confirm('Leistung wirklich löschen?')) {
                        fetch(`/api/leistungen/${l.id}`, { method: 'DELETE' })
                            .then(() => loadLeistungen());
                    }
                });
            });
        });
}

document.getElementById('addLeistungBtn').addEventListener('click', () => {
    const tbody = document.querySelector('#leistungenTable tbody');
    const tr = document.createElement('tr');
    tr.innerHTML = `
        <td contenteditable="true" data-field="bezeichnung"></td>
        <td contenteditable="true" data-field="dauer_min"></td>
        <td contenteditable="true" data-field="betrag"></td>
        <td style="text-align:center;">
            <input type="checkbox" class="ustCheckbox" data-field="ust">
        </td>
        <td style="text-align:center;">
            <input type="checkbox" class="gruppeCheckbox" data-field="gruppe">
        </td>
        <td><button class="saveLeistungBtn" title="Speichern">💾</button></td>
    `;
    tbody.appendChild(tr);
    tr.querySelector('.saveLeistungBtn').addEventListener('click', () => {
        const cells = tr.querySelectorAll('td[contenteditable="true"]');
        const newData = {};
        cells.forEach(td => newData[td.dataset.field] = td.textContent);
        const ustCheckbox = tr.querySelector('.ustCheckbox');
        newData.ust = ustCheckbox && ustCheckbox.checked ? 1 : 0;
        // Gruppe-Checkbox Wert hinzufügen
        const gruppeCheckbox = tr.querySelector('.gruppeCheckbox');
        newData.gruppe = gruppeCheckbox && gruppeCheckbox.checked ? 1 : 0;
        fetch('/api/leistungen', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newData)
        }).then(() => loadLeistungen());
    });
});

document.addEventListener('DOMContentLoaded', function() {
	const btn = document.getElementById('rewriteCalendarBtn');
	const status = document.getElementById('rewriteCalendarStatus');
	if (btn) {
		btn.addEventListener('click', function() {
			btn.disabled = true;
			status.textContent = 'Bitte warten...';
			fetch('api/kalender/force_rewrite_all', {method: 'POST'})
				.then(r => r.json())
				.then(data => {
					if (data.success) {
						status.textContent = 'Fertig! ' + (data.logs ? data.logs.join(' | ') : '');
					} else {
						status.textContent = 'Fehler: ' + (data.error || 'Unbekannt');
					}
				})
				.catch(e => {
					status.textContent = 'Fehler beim Senden: ' + e;
				})
				.finally(() => {
					btn.disabled = false;
				});
		});
	}
    loadLeistungen();
});

// Kunden per CSV importieren
const importKundenCsvBtn = document.getElementById("importKundenCsvBtn");
if (importKundenCsvBtn) {
    importKundenCsvBtn.addEventListener("click", async () => {
        const fileInput = document.getElementById("kundenCsvFile");
        const file = fileInput?.files?.[0];
        if (!file) {
            alert("Bitte zuerst eine CSV-Datei auswählen!");
            return;
        }

        importKundenCsvBtn.disabled = true;
        importKundenCsvBtn.textContent = "Import läuft ...";

        try {
            const formData = new FormData();
            formData.append("file", file);
            const response = await fetch("/api/kunden/import-csv", {
                method: "POST",
                body: formData
            });
            const data = await response.json();

            if (!response.ok) {
                alert("Fehler beim Kundenimport: " + (data.error || response.statusText));
                return;
            }

            const counts = data.counts || {};
            let message =
                "Kundenimport abgeschlossen:\n\n" +
                "Neu eingefügt: " + (counts.eingefuegt || 0) + "\n" +
                "Bereits vorhandene Kürzel: " + (counts.duplikate || 0) + "\n" +
                "Übersprungene Zeilen: " + (counts.uebersprungen || 0);
            if (data.errors?.length) {
                message += "\n\n" + data.errors.join("\n");
            }
            alert(message);
            fileInput.value = "";
        } catch (error) {
            console.error("Fehler beim Kundenimport:", error);
            alert("Fehler beim Kundenimport: " + error.message);
        } finally {
            importKundenCsvBtn.disabled = false;
            importKundenCsvBtn.textContent = "CSV importieren";
        }
    });
}
