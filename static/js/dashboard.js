// Praxiskalender-Button: Async Sync mit Toast wie im Kalender-Tab

document.addEventListener("DOMContentLoaded", function() {
    async function syncCalendar(interactive = false) {
        if (!navigator.onLine) {
            showToast("Offline: Sync nicht möglich!", 2000);
            return;
        }
        console.log("Sync Termine gestartet");
        const startedAt = performance.now();
        showToast("Sync Termine läuft …", null);
        try {
            const requestSync = async (missingEventAction = null, missingEventActions = null, changedEventActions = null, newEventActions = null) => {
                const payload = { interactive };
                if (missingEventAction) {
                    payload.missing_event_action = missingEventAction;
                }
                if (missingEventActions && Object.keys(missingEventActions).length) {
                    payload.missing_event_actions = missingEventActions;
                }
                if (changedEventActions && Object.keys(changedEventActions).length) {
                    payload.changed_event_actions = changedEventActions;
                }
                if (newEventActions && Object.keys(newEventActions).length) {
                    payload.new_event_actions = newEventActions;
                }

                const res = await fetch("/api/calendar/sync", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload)
                });

                if (!res.ok) throw new Error("Fehler beim Sync");
                return await res.json();
            };

            let missingActions = null;
            let changedActions = null;
            let newActions = null;
            let data = await requestSync(null, missingActions, changedActions, newActions);

            if (interactive && data.requires_missing_action) {
                const actions = await window.askMissingOnlineEventsAction(data.missing_events || []);
                if (!actions) {
                    showToast("Sync abgebrochen", 2000);
                    return;
                }
                missingActions = actions;
                data = await requestSync(null, missingActions, changedActions, newActions);
            }

            if (interactive && data.requires_changed_action) {
                const actions = await window.askChangedOnlineEventsAction(data.changed_events || []);
                if (!actions) {
                    showToast("Sync abgebrochen", 2000);
                    return;
                }
                changedActions = actions;
                data = await requestSync(null, missingActions, changedActions, newActions);
            }

            if (interactive && data.requires_new_action) {
                const actions = await window.askNewOnlineEventsAction(data.new_events || []);
                if (!actions) {
                    showToast("Sync abgebrochen", 2000);
                    return;
                }
                newActions = actions;
                data = await requestSync(null, missingActions, changedActions, newActions);
            }

            const duration = ((performance.now() - startedAt) / 1000).toFixed(1);
            showToast(`Sync Termine ✅ (${duration}s)`);
            setTimeout(() => {
                window.location.reload();
            }, 1200);
        } catch (e) {
            showToast("Sync Fehler!", 2000);
        }
    }


    // Sync nur beim ersten Laden ausführen, nicht bei jedem Tab-Reload
    if (!localStorage.getItem("dashboardCalendarSynced")) {
        syncCalendar(false);
        localStorage.setItem("dashboardCalendarSynced", "1");
    }

    // Button-Handler wie gehabt
    const btn = document.getElementById("praxiskalenderButton");
    if (btn) {
        btn.addEventListener("click", function() {
            syncCalendar(true);
        });
    }

    const stundeninfoButton = document.getElementById("stundeninfoButton");
    const stundeninfoPanel = document.getElementById("stundeninfoPanel");
    const stundeninfoDaysInput = document.getElementById("stundeninfoDaysInput");
    const stundeninfoDayButtons = document.querySelectorAll(".stundeninfo-day-btn");
    const stundeninfoListe = document.getElementById("stundeninfoListe");
    const stundeninfoSendButton = document.getElementById("stundeninfoSendButton");
    const stundeninfoStatus = document.getElementById("stundeninfoStatus");

    let stundeninfoTermine = [];

    function parseDaysValue() {
        const n = parseInt((stundeninfoDaysInput?.value || "1").trim(), 10);
        if (Number.isNaN(n)) {
            return 1;
        }
        return Math.min(365, Math.max(1, n));
    }

    function setDaysAndHighlight(days) {
        const clean = Math.min(365, Math.max(1, Number(days) || 1));
        if (stundeninfoDaysInput) {
            stundeninfoDaysInput.value = String(clean);
        }
        stundeninfoDayButtons.forEach((button) => {
            button.classList.toggle("active", Number(button.dataset.days) === clean);
        });
    }

    function escapeHtml(value) {
        return String(value || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/\"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function renderStundeninfoList() {
        if (!stundeninfoListe) {
            return;
        }

        if (!stundeninfoTermine.length) {
            stundeninfoListe.innerHTML = "<div class=\"stundeninfo-item\"><div class=\"stundeninfo-item-main\">Keine geplanten Stunden im ausgewählten Zeitraum.</div></div>";
            return;
        }

        stundeninfoListe.innerHTML = stundeninfoTermine.map((t) => {
            const checked = t.selected ? "checked" : "";
            const nameLabel = (t.name || "").trim() || (t.kuerzel || "").trim() || "(ohne Name)";
            const emailLabel = (t.email || "").trim() || "keine E-Mail hinterlegt";
            const datumLabel = escapeHtml(t.datum_anzeige);
            const startzeitLabel = escapeHtml(t.startzeit || "");
            const endzeitLabel = escapeHtml(t.endzeit || "");
            const nameLabelEscaped = escapeHtml(nameLabel);
            const emailLabelEscaped = escapeHtml(emailLabel);

            return `
                <label class="stundeninfo-item">
                    <input type="checkbox" class="stundeninfo-checkbox" data-id="${t.id}" ${checked}>
                    <div>
                        <div class="stundeninfo-item-main">${datumLabel} ${startzeitLabel} - ${endzeitLabel} | ${nameLabelEscaped}</div>
                        <div class="stundeninfo-item-sub">${emailLabelEscaped}</div>
                    </div>
                </label>
            `;
        }).join("");

        stundeninfoListe.querySelectorAll(".stundeninfo-checkbox").forEach((checkbox) => {
            checkbox.addEventListener("change", (event) => {
                const id = Number(event.target.dataset.id);
                const item = stundeninfoTermine.find((entry) => Number(entry.id) === id);
                if (item) {
                    item.selected = Boolean(event.target.checked);
                }
            });
        });
    }

    async function ladeStundenVorschau() {
        const days = parseDaysValue();
        setDaysAndHighlight(days);

        if (stundeninfoStatus) {
            stundeninfoStatus.textContent = "Lade geplante Stunden...";
        }

        try {
            const response = await fetch(`/api/termine/erinnerungen/vorschau?tage=${days}`);
            const data = await response.json();
            if (!response.ok) {
                throw new Error(data.error || "Fehler beim Laden der Stunden");
            }

            stundeninfoTermine = Array.isArray(data.termine)
                ? data.termine.map((t) => ({ ...t, selected: true }))
                : [];

            renderStundeninfoList();

            if (stundeninfoStatus) {
                stundeninfoStatus.textContent = `${stundeninfoTermine.length} Stunde(n) gefunden.`;
            }
        } catch (error) {
            stundeninfoTermine = [];
            renderStundeninfoList();
            if (stundeninfoStatus) {
                stundeninfoStatus.textContent = error.message || "Fehler beim Laden";
            }
        }
    }

    if (stundeninfoButton && stundeninfoPanel) {
        stundeninfoButton.addEventListener("click", async () => {
            const isVisible = stundeninfoPanel.style.display !== "none";
            stundeninfoPanel.style.display = isVisible ? "none" : "block";

            if (!isVisible) {
                await ladeStundenVorschau();
            }
        });
    }

    stundeninfoDayButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const days = Number(button.dataset.days) || 1;
            setDaysAndHighlight(days);
            ladeStundenVorschau();
        });
    });

    if (stundeninfoDaysInput) {
        stundeninfoDaysInput.addEventListener("change", () => {
            ladeStundenVorschau();
        });
    }

    if (stundeninfoSendButton) {
        stundeninfoSendButton.addEventListener("click", async () => {
            const selectedIds = stundeninfoTermine
                .filter((t) => t.selected)
                .map((t) => Number(t.id));

            if (!selectedIds.length) {
                alert("Bitte mindestens eine Stunde auswählen.");
                return;
            }

            stundeninfoSendButton.disabled = true;
            try {
                const response = await fetch("/api/termine/erinnerungen/versenden", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ termin_ids: selectedIds })
                });
                const data = await response.json();

                if (!response.ok) {
                    throw new Error(data.error || "Versand fehlgeschlagen");
                }

                const fehlende = Array.isArray(data.ohne_email) ? data.ohne_email.length : 0;
                const fehler = Array.isArray(data.fehler) ? data.fehler.length : 0;
                const gesendet = Number(data.gesendet || 0);

                showToast(`Erinnerungen gestartet: ${gesendet} Mail(s), ${fehlende} ohne E-Mail, ${fehler} Fehler`, 3500);
                await ladeStundenVorschau();
            } catch (error) {
                alert(error.message || "Fehler beim Versenden der Erinnerungen.");
            } finally {
                stundeninfoSendButton.disabled = false;
            }
        });
    }
});

// Logo beim Laden anzeigen
document.addEventListener('DOMContentLoaded', () => {
    fetch('/api/programmvariablen')
        .then(res => res.json())
        .then(data => {
            const logoVar = data.find(v => v.name === "logo_file");
            const logoImg = document.getElementById("dashboardLogo");
            
            if (logoVar && logoVar.wert) {
                logoImg.src = `/api/logo-file?ts=${Date.now()}`;
                logoImg.style.display = "block";
            } else {
                logoImg.style.display = "none";
            }
        }).catch(err => {
            console.error("Fehler beim Laden des Logos:", err);
        });
});
