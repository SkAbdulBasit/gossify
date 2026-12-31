/* =========================================================
   Gossify — Contacts Permission & Sync Module
   File: static/js/contacts.js
   Handles "Allow Contacts" prompt after login, optional
   browser Contact Picker API (Android Chrome), PostgreSQL
   sync (/api/contacts/sync), and Synced Contacts drawer.
   ========================================================= */

(function () {
    let syncedContacts = [];
    let currentOwnerId = null;
    let promptedForUser = null;

    // Elements
    const allowContactsModal = document.getElementById("allowContactsModal");
    const allowPermView = document.getElementById("allowPermView");
    const allowSyncingView = document.getElementById("allowSyncingView");
    const allowDoneView = document.getElementById("allowDoneView");
    const syncBarFill = document.getElementById("syncBarFill");
    const syncStatusText = document.getElementById("syncStatusText");
    const syncDoneCount = document.getElementById("syncDoneCount");

    const allowContactsBtn = document.getElementById("allowContactsBtn");
    const skipContactsBtn = document.getElementById("skipContactsBtn");
    const viewSyncedAfterBtn = document.getElementById("viewSyncedAfterBtn");

    const openContactsBtn = document.getElementById("openContactsBtn");
    const rowSyncedContacts = document.getElementById("rowSyncedContacts");
    const syncedContactsDrawer = document.getElementById("syncedContactsDrawer");
    const closeSyncedContactsBtn = document.getElementById("closeSyncedContactsBtn");
    const syncedSearchInput = document.getElementById("syncedSearchInput");
    const resyncContactsBtn = document.getElementById("resyncContactsBtn");
    const syncedCountText = document.getElementById("syncedCountText");
    const syncedTimeText = document.getElementById("syncedTimeText");
    const syncedContactsList = document.getElementById("syncedContactsList");

    // Add New Contact modal elements
    const openAddContactBtn = document.getElementById("openAddContactBtn");
    const fabAddContactBtn = document.getElementById("fabAddContactBtn");
    const addContactModal = document.getElementById("addContactModal");
    const closeAddContactBtn = document.getElementById("closeAddContactBtn");
    const cancelAddContactBtn = document.getElementById("cancelAddContactBtn");
    const addContactForm = document.getElementById("addContactForm");
    const newContactName = document.getElementById("newContactName");
    const newContactIdentifier = document.getElementById("newContactIdentifier");
    const addContactError = document.getElementById("addContactError");
    const contactLookupStatus = document.getElementById("contactLookupStatus");
    const saveAddContactBtn = document.getElementById("saveAddContactBtn");
    let lookupTimer = null;
    let lastFoundUser = null;

    function prefKey(userId) {
        return `gossify_contacts_perm_${userId}`;
    }

    function escapeText(str) {
        const d = document.createElement("div");
        d.textContent = str ?? "";
        return d.innerHTML;
    }

    function getInitial(name) {
        return (name || "U").trim().charAt(0).toUpperCase();
    }

    function resetModalViews() {
        allowPermView.classList.remove("hidden");
        allowSyncingView.classList.add("hidden");
        allowDoneView.classList.add("hidden");
        syncBarFill.style.width = "0%";
    }

    function showAllowModal() {
        resetModalViews();
        allowContactsModal.classList.remove("hidden");
    }

    function hideAllowModal() {
        allowContactsModal.classList.add("hidden");
    }

    // Try native Contact Picker API on supported mobile browsers (Android Chrome HTTPS)
    async function readDeviceContactsIfSupported() {
        if (!("contacts" in navigator && "ContactsManager" in window)) {
            return [];
        }
        try {
            const props = ["name", "email", "tel"];
            const picked = await navigator.contacts.select(props, { multiple: true });
            return picked.map((c) => ({
                name: (c.name && c.name[0]) || "Unknown",
                email: (c.email && c.email[0]) || null,
                phone: (c.tel && c.tel[0]) || null,
            }));
        } catch (_) {
            return [];
        }
    }

    async function runSyncFlow(showProgressModal = true) {
        if (showProgressModal) {
            allowPermView.classList.add("hidden");
            allowDoneView.classList.add("hidden");
            allowSyncingView.classList.remove("hidden");
            syncStatusText.textContent = "Checking device & Gossify directory...";
            syncBarFill.style.width = "25%";
        }
        if (resyncContactsBtn) resyncContactsBtn.classList.add("spinning");

        try {
            const deviceContacts = showProgressModal ? await readDeviceContactsIfSupported() : [];
            if (showProgressModal) {
                syncStatusText.textContent = "Syncing contacts to PostgreSQL...";
                syncBarFill.style.width = "65%";
            }

            const result = await api("/api/contacts/sync", {
                method: "POST",
                body: JSON.stringify({ device_contacts: deviceContacts }),
            });

            syncedContacts = result.contacts || [];
            if (currentOwnerId) {
                localStorage.setItem(prefKey(currentOwnerId), "allowed");
            }

            renderSyncedContacts();

            if (showProgressModal) {
                syncBarFill.style.width = "100%";
                syncStatusText.textContent = "Sync complete!";
                setTimeout(() => {
                    allowSyncingView.classList.add("hidden");
                    allowDoneView.classList.remove("hidden");
                    syncDoneCount.textContent = `${syncedContacts.length} contact${syncedContacts.length === 1 ? "" : "s"} synced`;
                }, 380);
            }
        } catch (err) {
            if (showProgressModal) {
                syncStatusText.textContent = err.message || "Could not sync contacts.";
                syncBarFill.style.width = "0%";
                setTimeout(() => {
                    allowSyncingView.classList.add("hidden");
                    allowPermView.classList.remove("hidden");
                }, 1400);
            }
        } finally {
            if (resyncContactsBtn) resyncContactsBtn.classList.remove("spinning");
        }
    }

    async function loadSyncedContacts() {
        try {
            syncedContacts = await api("/api/contacts");
            renderSyncedContacts();
        } catch (_) {
            syncedContacts = [];
            renderSyncedContacts();
        }
    }

    function renderSyncedContacts() {
        const q = (syncedSearchInput.value || "").trim().toLowerCase();
        const filtered = syncedContacts.filter(
            (c) =>
                (c.display_name || "").toLowerCase().includes(q) ||
                (c.username || "").toLowerCase().includes(q) ||
                (c.email || "").toLowerCase().includes(q)
        );

        syncedCountText.textContent = `${syncedContacts.length} synced`;
        if (syncedContacts.length && syncedContacts[0].synced_at) {
            const t = new Date(syncedContacts[0].synced_at);
            syncedTimeText.textContent = `Updated ${t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
        } else {
            syncedTimeText.textContent = "Not synced yet";
        }

        if (!filtered.length) {
            syncedContactsList.innerHTML = `
                <div class="synced-empty">
                    ${syncedContacts.length
                        ? "No synced contacts match your search."
                        : "No contacts synced yet.<br>Click <strong>Sync</strong> above to load all contacts."}
                </div>`;
            return;
        }

        syncedContactsList.innerHTML = filtered
            .map((c) => {
                const online = c.is_online || (typeof onlineUserIds !== "undefined" && onlineUserIds.has(c.contact_user_id));
                const showDot = typeof prefs !== "undefined" ? prefs.showOnline && online : online;
                const sub = c.phone
                    ? `${c.phone} • @${c.username || ""}`
                    : (c.username ? `@${c.username}` : (c.email || "Gossify contact"));
                return `
                    <div class="synced-contact-row" data-uid="${c.contact_user_id}">
                        <div class="avatar sm">
                            ${escapeText(getInitial(c.display_name))}
                            ${showDot ? '<span class="online-dot"></span>' : ""}
                        </div>
                        <div class="synced-contact-info">
                            <strong>${escapeText(c.display_name)}</strong>
                            <small>${escapeText(sub)}</small>
                        </div>
                        <span class="synced-tag">${c.source === "device" ? "Phone" : (c.source === "manual" ? "Saved" : "Synced")}</span>
                    </div>`;
            })
            .join("");

        syncedContactsList.querySelectorAll(".synced-contact-row").forEach((row) => {
            row.addEventListener("click", () => {
                const uid = Number(row.dataset.uid);
                const user = (typeof allUsers !== "undefined" ? allUsers : []).find((u) => u.id === uid);
                if (user && typeof openChatWith === "function") {
                    closeSyncedDrawer();
                    openChatWith(user);
                }
            });
        });
    }

    function openSyncedDrawer() {
        if (typeof settingsDrawer !== "undefined" && settingsDrawer) {
            settingsDrawer.classList.add("hidden");
        }
        if (typeof closeProfileMenu === "function") closeProfileMenu();
        syncedContactsDrawer.classList.remove("hidden");
        loadSyncedContacts();
    }

    function closeSyncedDrawer() {
        syncedContactsDrawer.classList.add("hidden");
    }

    // Event bindings
    allowContactsBtn.addEventListener("click", () => runSyncFlow(true));

    skipContactsBtn.addEventListener("click", () => {
        if (currentOwnerId) {
            localStorage.setItem(prefKey(currentOwnerId), "skipped");
        }
        hideAllowModal();
    });

    viewSyncedAfterBtn.addEventListener("click", () => {
        hideAllowModal();
        openSyncedDrawer();
    });

    if (openContactsBtn) openContactsBtn.addEventListener("click", openSyncedDrawer);
    if (rowSyncedContacts) rowSyncedContacts.addEventListener("click", openSyncedDrawer);
    closeSyncedContactsBtn.addEventListener("click", closeSyncedDrawer);
    syncedSearchInput.addEventListener("input", renderSyncedContacts);
    resyncContactsBtn.addEventListener("click", () => runSyncFlow(false));

    function setLookupStatus(kind, html) {
        if (!kind) {
            contactLookupStatus.className = "lookup-status hidden";
            contactLookupStatus.innerHTML = "";
            return;
        }
        contactLookupStatus.className = `lookup-status ${kind}`;
        contactLookupStatus.innerHTML = html;
    }

    function openAddContactModal() {
        addContactError.classList.add("hidden");
        addContactForm.reset();
        lastFoundUser = null;
        saveAddContactBtn.disabled = true;
        setLookupStatus(null, "");
        addContactModal.classList.remove("hidden");
        setTimeout(() => newContactName.focus(), 20);
    }

    function closeAddContactModal() {
        clearTimeout(lookupTimer);
        addContactModal.classList.add("hidden");
    }

    newContactIdentifier.addEventListener("input", () => {
        clearTimeout(lookupTimer);
        const q = newContactIdentifier.value.trim();
        lastFoundUser = null;
        saveAddContactBtn.disabled = true;
        addContactError.classList.add("hidden");

        if (q.length < 3) {
            setLookupStatus(null, "");
            return;
        }

        setLookupStatus("checking", "Checking Gossify database...");
        lookupTimer = setTimeout(async () => {
            try {
                const res = await api(`/api/contacts/lookup?q=${encodeURIComponent(q)}`);
                if (newContactIdentifier.value.trim() !== q) return; // stale response guard
                if (res.found && res.user) {
                    lastFoundUser = res.user;
                    saveAddContactBtn.disabled = false;
                    const dot = res.user.is_online ? " • Online" : "";
                    setLookupStatus(
                        "found",
                        `✓ Found on Gossify: <strong>${escapeText(res.user.full_name)}</strong> (@${escapeText(res.user.username)})${dot}`
                    );
                    if (!newContactName.value.trim()) {
                        newContactName.value = res.user.full_name;
                    }
                } else if (res.reason === "self") {
                    setLookupStatus("not-found", "That's your own account.");
                } else {
                    setLookupStatus("not-found", "Not found on Gossify — ask them to create an account first.");
                }
            } catch (err) {
                setLookupStatus("not-found", escapeText(err.message || "Lookup failed."));
            }
        }, 250);
    });

    if (openAddContactBtn) openAddContactBtn.addEventListener("click", openAddContactModal);
    if (fabAddContactBtn) fabAddContactBtn.addEventListener("click", openAddContactModal);
    closeAddContactBtn.addEventListener("click", closeAddContactModal);
    cancelAddContactBtn.addEventListener("click", closeAddContactModal);
    addContactModal.addEventListener("click", (e) => {
        if (e.target === addContactModal) closeAddContactModal();
    });

    addContactForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        addContactError.classList.add("hidden");
        const name = newContactName.value.trim();
        const identifier = newContactIdentifier.value.trim();
        if (!name || !identifier) return;

        saveAddContactBtn.disabled = true;
        saveAddContactBtn.textContent = "Saving...";
        try {
            const res = await api("/api/contacts/add", {
                method: "POST",
                body: JSON.stringify({ display_name: name, identifier }),
            });
            await loadSyncedContacts();

            // Sync saved display_name into gossify.js allUsers so sidebar & chat match (no duplicate/conflicting names)
            if (typeof allUsers !== "undefined" && res.user) {
                const savedDisplay = (res.contact && res.contact.display_name) || res.user.full_name;
                const merged = { ...res.user, full_name: savedDisplay };
                const idx = allUsers.findIndex((u) => u.id === res.user.id);
                if (idx >= 0) allUsers[idx] = { ...allUsers[idx], ...merged };
                else allUsers.push(merged);
                if (typeof loadSidebarData === "function") await loadSidebarData();
                res.user = merged;
            }
            closeAddContactModal();
            closeSyncedDrawer();
            if (res.user && typeof openChatWith === "function") {
                openChatWith(res.user);
            }
        } catch (err) {
            addContactError.textContent = err.message;
            addContactError.classList.remove("hidden");
        } finally {
            saveAddContactBtn.disabled = false;
            saveAddContactBtn.textContent = "Save & Chat";
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (!addContactModal.classList.contains("hidden")) {
                closeAddContactModal();
            } else if (!allowContactsModal.classList.contains("hidden")) {
                hideAllowModal();
            } else if (!syncedContactsDrawer.classList.contains("hidden")) {
                closeSyncedDrawer();
            }
        }
    });

    // Public hooks called from gossify.js on login/logout
    window.GossifyContacts = {
        onLogin(user) {
            if (!user) return;
            currentOwnerId = user.id;
            const perm = localStorage.getItem(prefKey(user.id));
            if (!perm && promptedForUser !== user.id) {
                promptedForUser = user.id;
                // First time after login — show "Allow Contacts?" popup!
                setTimeout(showAllowModal, 350);
            } else if (perm === "allowed") {
                loadSyncedContacts();
            }
        },
        onLogout() {
            currentOwnerId = null;
            promptedForUser = null;
            syncedContacts = [];
            hideAllowModal();
            closeSyncedDrawer();
        },
        openAllowModal: showAllowModal,
        openDrawer: openSyncedDrawer,
    };

    // If user is already logged in when contacts.js finishes loading (e.g. page refresh), trigger immediately
    if (typeof currentUser !== "undefined" && currentUser) {
        window.GossifyContacts.onLogin(currentUser);
    }
})();
