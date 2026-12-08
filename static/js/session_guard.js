(() => {
    const timeoutMs = Number(window.PSYDB_SESSION_TIMEOUT_MS || 15 * 60 * 1000);
    const unlockUrl = window.PSYDB_UNLOCK_URL || "/unlock";
    const activityEndpoint = window.PSYDB_ACTIVITY_ENDPOINT || "/api/activity";
    const storageKey = "psydb:last-activity";

    if (window.location.pathname.startsWith("/unlock")) {
        return;
    }

    let lockTimer = null;
    let pingTimer = null;
    let lastPingAt = 0;

    const getNextUrl = () => {
        const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        return `${unlockUrl}?next=${encodeURIComponent(current)}`;
    };

    const redirectToUnlock = () => {
        window.location.replace(getNextUrl());
    };

    const getStoredActivity = () => {
        const raw = window.localStorage.getItem(storageKey);
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : null;
    };

    const storeActivity = timestamp => {
        window.localStorage.setItem(storageKey, String(timestamp));
    };

    const scheduleLock = () => {
        if (lockTimer) {
            clearTimeout(lockTimer);
        }

        const lastActivity = getStoredActivity() || Date.now();
        const remaining = timeoutMs - (Date.now() - lastActivity);
        if (remaining <= 0) {
            redirectToUnlock();
            return;
        }

        lockTimer = window.setTimeout(redirectToUnlock, remaining + 100);
    };

    const pingServer = () => {
        if (pingTimer) {
            clearTimeout(pingTimer);
        }

        pingTimer = window.setTimeout(() => {
            lastPingAt = Date.now();
            fetch(activityEndpoint, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: "{}",
                keepalive: true,
            }).then(response => {
                if (response.status === 401) {
                    redirectToUnlock();
                }
            }).catch(() => {
                // Netzwerkfehler sollen die lokale Sperrlogik nicht blockieren.
            });
        }, 250);
    };

    const markActivity = () => {
        const now = Date.now();
        storeActivity(now);
        scheduleLock();
        if (now - lastPingAt > 2000) {
            pingServer();
        }
    };

    const initialize = () => {
        const currentUrl = new URL(window.location.href);
        if (currentUrl.searchParams.get("unlocked") === "1") {
            currentUrl.searchParams.delete("unlocked");
            window.history.replaceState({}, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
            storeActivity(Date.now());
        }

        const storedActivity = getStoredActivity();
        const now = Date.now();

        if (storedActivity && now - storedActivity >= timeoutMs) {
            redirectToUnlock();
            return;
        }

        storeActivity(storedActivity || now);
        scheduleLock();
        pingServer();
    };

    const activityEvents = ["click", "change", "input", "keydown", "pointerdown", "touchstart", "focusin"];
    activityEvents.forEach(eventName => {
        document.addEventListener(eventName, markActivity, true);
    });

    window.addEventListener("focus", markActivity);
    window.addEventListener("popstate", markActivity);
    window.addEventListener("hashchange", markActivity);
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) {
            markActivity();
        }
    });
    window.addEventListener("pageshow", markActivity);
    window.addEventListener("beforeunload", () => {
        if (pingTimer) {
            clearTimeout(pingTimer);
        }
    });

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize, { once: true });
    } else {
        initialize();
    }
})();
