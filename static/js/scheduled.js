/* =========================================================
   Gossify — Scheduled Messages Module
   File: static/js/scheduled.js
   Clock button opens tabbed modal (New Schedule | Pending | Sent),
   plus header badge & global "⋮ → Scheduled Messages" viewer!
   ========================================================= */

(function () {
    let chatItems = [];
    let allItems = [];
    let modalTab = "new"; // "new" | "pending" | "sent"
    let viewScope = "all"; // "chat" | "all"
    let activeFilterTab = "pending"; // "pending" | "sent"
    let countdownTicker = null;
    let modalCountdownTicker = null;

    const openScheduleBtn = document.getElementById("openScheduleBtn");
    const openAllScheduledBtn = document.getElementById("openAllScheduledBtn");
    const schedHeaderBtn = document.getElementById("schedHeaderBtn");
    const schedHeaderCount = document.getElementById("schedHeaderCount");

    // Tabbed Schedule Modal (opened from clock icon inside composer)
    const scheduleModal = document.getElementById("scheduleModal");
    const closeScheduleModalBtn = document.getElementById("closeScheduleModalBtn");
    const cancelScheduleBtn = document.getElementById("cancelScheduleBtn");
    const smTabNew = document.getElementById("smTabNew");
    const smTabPending = document.getElementById("smTabPending");
    const smTabSent = document.getElementById("smTabSent");
    const smPendingCount = document.getElementById("smPendingCount");
    const smPanelNew = document.getElementById("smPanelNew");
    const smPanelList = document.getElementById("smPanelList");
    const smListContainer = document.getElementById("smListContainer");

    const scheduleForm = document.getElementById("scheduleForm");
    const scheduleContentInput = document.getElementById("scheduleContentInput");
    const scheduleDateTimeInput = document.getElementById("scheduleDateTimeInput");
    const scheduleError = document.getElementById("scheduleError");
    const submitScheduleBtn = document.getElementById("submitScheduleBtn");

    // Global Pending / Sent Viewer Modal (from ⋮ menu / header badge)
    const scheduledListModal = document.getElementById("scheduledListModal");
    const scheduledListTitle = document.getElementById("scheduledListTitle");
    const closeScheduledListBtn = document.getElementById("closeScheduledListBtn");
    const schedTabPending = document.getElementById("schedTabPending");
    const schedTabSent = document.getElementById("schedTabSent");
    const scheduledListContainer = document.getElementById("scheduledListContainer");

    function esc(s) {
        const d = document.createElement("div");
        d.textContent = s ?? "";
        return d.innerHTML;
    }

    function toLocalInputValue(date) {
        const pad = (n) => String(n).padStart(2, "0");
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    function formatHumanDate(iso) {
        const d = new Date(iso);
        return `${d.toLocaleDateString([], { day: "2-digit", month: "short" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
    }

    function formatRemaining(iso) {
        const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
        if (diffSec <= 0) return "Sending now...";
        if (diffSec < 60) return `in ${diffSec}s`;
        const mins = Math.floor(diffSec / 60);
        const secs = diffSec % 60;
        if (mins < 60) return `in ${mins}m ${secs}s`;
        const hrs = Math.floor(mins / 60);
        return `in ${hrs}h ${mins % 60}m`;
    }

    async function refreshScheduledCount(convId) {
        const cid = convId || (typeof activeConversationId !== "undefined" ? activeConversationId : null);
        if (!cid || !token) {
            schedHeaderBtn.classList.add("hidden");
            chatItems = [];
            smPendingCount.textContent = "0";
            return;
        }
        try {
            chatItems = await api(`/api/scheduled?conversation_id=${cid}&include_sent=true`);
            const pendingCount = chatItems.filter((x) => x.status === "pending").length;
            smPendingCount.textContent = String(pendingCount);
            if (pendingCount > 0) {
                schedHeaderCount.textContent = String(pendingCount);
                schedHeaderBtn.classList.remove("hidden");
            } else {
                schedHeaderBtn.classList.add("hidden");
            }
            if (!scheduleModal.classList.contains("hidden") && modalTab !== "new") {
                renderModalList();
            }
        } catch (_) {
            schedHeaderBtn.classList.add("hidden");
        }
    }

    function renderItemsInto(container, items, statusFilter, showChatTag, onAfterAction) {
        const filtered = items
            .filter((item) => item.status === statusFilter)
            .sort((a, b) => {
                const diff = new Date(b.scheduled_for).getTime() - new Date(a.scheduled_for).getTime();
                return diff || (Number(b.id) - Number(a.id));
            })
            .slice(0, 5);
        if (!filtered.length) {
            container.innerHTML = `<div class="sched-empty">${
                statusFilter === "pending"
                    ? "No pending scheduled messages."
                    : "No sent scheduled messages yet."
            }</div>`;
            return;
        }

        container.innerHTML = filtered
            .map((item) => {
                const isPending = item.status === "pending";
                const chatLabel = item.chat_type === "group" ? `Group: ${item.chat_title}` : item.chat_title;
                const headHtml = showChatTag
                    ? `<div class="sched-item-head">
                            <span class="sched-chat-tag">${esc(chatLabel)}</span>
                            <span class="sched-status-pill ${isPending ? "" : "sent"}">${esc(item.status)}</span>
                       </div>`
                    : "";
                const actionsHtml = isPending
                    ? `<div class="sched-item-actions">
                            <button type="button" class="gi-mini-btn send-now-btn" data-id="${item.id}">Send Now</button>
                            <button type="button" class="gi-mini-btn danger cancel-sched-btn" data-id="${item.id}">Cancel</button>
                       </div>`
                    : "";
                const timeInfo = isPending
                    ? `${esc(formatHumanDate(item.scheduled_for))} &bull; <strong class="sched-countdown" data-iso="${esc(item.scheduled_for)}">${esc(formatRemaining(item.scheduled_for))}</strong>`
                    : `Sent ${esc(formatHumanDate(item.scheduled_for))}`;

                return `
                    <div class="sched-item" data-sched-id="${item.id}">
                        ${headHtml}
                        <div class="sched-item-text">${esc(item.content)}</div>
                        <div class="sched-item-foot">
                            <span class="sched-item-time">
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                                    <circle cx="12" cy="12" r="10"/>
                                    <polyline points="12 6 12 12 16 14"/>
                                </svg>
                                ${timeInfo}
                            </span>
                            ${actionsHtml}
                        </div>
                    </div>`;
            })
            .join("");

        container.querySelectorAll(".send-now-btn").forEach((btn) => {
            btn.addEventListener("click", async () => {
                btn.disabled = true;
                try {
                    await api(`/api/scheduled/${btn.dataset.id}/send-now`, { method: "POST" });
                    await onAfterAction();
                } catch (_) {
                    btn.disabled = false;
                }
            });
        });

        container.querySelectorAll(".cancel-sched-btn").forEach((btn) => {
            btn.addEventListener("click", async () => {
                btn.disabled = true;
                try {
                    await api(`/api/scheduled/${btn.dataset.id}`, { method: "DELETE" });
                    await onAfterAction();
                } catch (_) {
                    btn.disabled = false;
                }
            });
        });
    }

    // ---------- Tabbed Composer Clock Modal ----------
    function switchModalTab(tab) {
        modalTab = tab;
        smTabNew.classList.toggle("active", tab === "new");
        smTabPending.classList.toggle("active", tab === "pending");
        smTabSent.classList.toggle("active", tab === "sent");
        smPanelNew.classList.toggle("hidden", tab !== "new");
        smPanelList.classList.toggle("hidden", tab === "new");

        clearInterval(modalCountdownTicker);
        if (tab !== "new") {
            renderModalList();
            modalCountdownTicker = setInterval(() => {
                smListContainer.querySelectorAll(".sched-countdown").forEach((el) => {
                    el.textContent = formatRemaining(el.dataset.iso);
                });
            }, 1000);
        }
    }

    function renderModalList() {
        renderItemsInto(smListContainer, chatItems, modalTab, false, async () => {
            await refreshScheduledCount(activeConversationId);
            renderModalList();
        });
    }

    async function openScheduleModal(defaultTab = "new") {
        if (!activeConversationId) return;
        scheduleError.classList.add("hidden");
        scheduleContentInput.value = messageInput.value.trim();

        const now = new Date();
        const def = new Date(now.getTime() + 2 * 60 * 1000);
        scheduleDateTimeInput.min = toLocalInputValue(now);
        scheduleDateTimeInput.value = toLocalInputValue(def);

        scheduleModal.classList.remove("hidden");
        switchModalTab(defaultTab);
        await refreshScheduledCount(activeConversationId);
        if (defaultTab !== "new") renderModalList();

        setTimeout(() => {
            if (defaultTab === "new") {
                if (!scheduleContentInput.value) scheduleContentInput.focus();
                else scheduleDateTimeInput.focus();
            }
        }, 20);
    }

    function closeScheduleModal() {
        clearInterval(modalCountdownTicker);
        modalCountdownTicker = null;
        scheduleModal.classList.add("hidden");
    }

    smTabNew.addEventListener("click", () => switchModalTab("new"));
    smTabPending.addEventListener("click", async () => {
        switchModalTab("pending");
        await refreshScheduledCount(activeConversationId);
    });
    smTabSent.addEventListener("click", async () => {
        switchModalTab("sent");
        await refreshScheduledCount(activeConversationId);
    });

    document.querySelectorAll(".sched-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            const mode = chip.dataset.preset;
            const now = new Date();
            let target;
            if (mode === "1m") target = new Date(now.getTime() + 60 * 1000);
            else if (mode === "15m") target = new Date(now.getTime() + 15 * 60 * 1000);
            else if (mode === "1h") target = new Date(now.getTime() + 60 * 60 * 1000);
            else {
                target = new Date(now);
                target.setDate(target.getDate() + 1);
                target.setHours(9, 0, 0, 0);
            }
            scheduleDateTimeInput.value = toLocalInputValue(target);
        });
    });

    scheduleForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (!activeConversationId) return;
        scheduleError.classList.add("hidden");
        const content = scheduleContentInput.value.trim();
        const dtVal = scheduleDateTimeInput.value;
        if (!content || !dtVal) {
            scheduleError.textContent = "Enter both message text and date/time.";
            scheduleError.classList.remove("hidden");
            return;
        }
        submitScheduleBtn.disabled = true;
        submitScheduleBtn.textContent = "Scheduling...";
        try {
            await api("/api/scheduled", {
                method: "POST",
                body: JSON.stringify({
                    conversation_id: activeConversationId,
                    content,
                    scheduled_for: dtVal,
                }),
            });
            messageInput.value = "";
            if (typeof saveDraft === "function") saveDraft(activeConversationId, "", true);
            if (typeof renderSidebar === "function") renderSidebar();
            scheduleContentInput.value = "";
            await refreshScheduledCount(activeConversationId);
            switchModalTab("pending");
        } catch (err) {
            scheduleError.textContent = err.message;
            scheduleError.classList.remove("hidden");
        } finally {
            submitScheduleBtn.disabled = false;
            submitScheduleBtn.textContent = "Schedule Message";
        }
    });

    // ---------- Global Viewer Modal (⋮ menu) ----------
    async function loadViewerItems() {
        if (!token) return;
        const query = viewScope === "chat" && activeConversationId
            ? `/api/scheduled?conversation_id=${activeConversationId}&include_sent=true`
            : `/api/scheduled?include_sent=true`;
        try {
            allItems = await api(query);
        } catch (_) {
            allItems = [];
        }
        renderViewerList();
    }

    function renderViewerList() {
        schedTabPending.classList.toggle("active", activeFilterTab === "pending");
        schedTabSent.classList.toggle("active", activeFilterTab === "sent");
        renderItemsInto(scheduledListContainer, allItems, activeFilterTab, true, async () => {
            await Promise.all([refreshScheduledCount(activeConversationId), loadViewerItems()]);
        });
    }

    function openScheduledListModal(scope = "all") {
        viewScope = scope;
        scheduledListTitle.textContent = scope === "chat" ? "Chat Scheduled Messages" : "All Scheduled Messages";
        scheduledListModal.classList.remove("hidden");
        loadViewerItems();
        clearInterval(countdownTicker);
        countdownTicker = setInterval(() => {
            scheduledListContainer.querySelectorAll(".sched-countdown").forEach((el) => {
                el.textContent = formatRemaining(el.dataset.iso);
            });
        }, 1000);
    }

    function closeScheduledListModal() {
        clearInterval(countdownTicker);
        countdownTicker = null;
        scheduledListModal.classList.add("hidden");
    }

    if (openScheduleBtn) openScheduleBtn.addEventListener("click", () => openScheduleModal("new"));
    if (openAllScheduledBtn) {
        openAllScheduledBtn.addEventListener("click", () => {
            if (typeof closeProfileMenu === "function") closeProfileMenu();
            activeFilterTab = "pending";
            openScheduledListModal("all");
        });
    }
    if (schedHeaderBtn) {
        schedHeaderBtn.addEventListener("click", () => openScheduleModal("pending"));
    }
    schedTabPending.addEventListener("click", () => {
        activeFilterTab = "pending";
        renderViewerList();
    });
    schedTabSent.addEventListener("click", () => {
        activeFilterTab = "sent";
        renderViewerList();
    });
    closeScheduleModalBtn.addEventListener("click", closeScheduleModal);
    cancelScheduleBtn.addEventListener("click", closeScheduleModal);
    scheduleModal.addEventListener("click", (e) => {
        if (e.target === scheduleModal) closeScheduleModal();
    });
    closeScheduledListBtn.addEventListener("click", closeScheduledListModal);
    scheduledListModal.addEventListener("click", (e) => {
        if (e.target === scheduledListModal) closeScheduledListModal();
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (!scheduleModal.classList.contains("hidden")) closeScheduleModal();
            else if (!scheduledListModal.classList.contains("hidden")) closeScheduledListModal();
        }
    });

    window.GossifyScheduler = {
        refresh: refreshScheduledCount,
        onChatClosed() {
            schedHeaderBtn.classList.add("hidden");
            chatItems = [];
            smPendingCount.textContent = "0";
            closeScheduleModal();
            closeScheduledListModal();
        },
        onScheduledSent(convId) {
            if (typeof activeConversationId !== "undefined" && Number(activeConversationId) === Number(convId)) {
                refreshScheduledCount(convId);
            }
            if (!scheduledListModal.classList.contains("hidden")) {
                loadViewerItems();
            }
        },
    };
})();
