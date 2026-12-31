/* =========================================================
   Gossify — Advanced Group Chats Module
   File: static/js/groups.js
   Create Group, Group Info Drawer, Admin Controls, Promote/
   Demote, Add/Remove Members, Leave Group, Only-Admins-Send
   Lock, and Join via Invite Code!
   ========================================================= */

(function () {
    let activeGroupDetails = null;

    // Elements
    const openNewGroupBtn = document.getElementById("openNewGroupBtn");
    const openJoinGroupBtn = document.getElementById("openJoinGroupBtn");

    // Create Group modal
    const createGroupModal = document.getElementById("createGroupModal");
    const closeCreateGroupBtn = document.getElementById("closeCreateGroupBtn");
    const cancelCreateGroupBtn = document.getElementById("cancelCreateGroupBtn");
    const createGroupForm = document.getElementById("createGroupForm");
    const groupTitleInput = document.getElementById("groupTitleInput");
    const groupDescInput = document.getElementById("groupDescInput");
    const groupMemberSearch = document.getElementById("groupMemberSearch");
    const groupMemberPickerList = document.getElementById("groupMemberPickerList");
    const groupPickedCount = document.getElementById("groupPickedCount");
    const createGroupError = document.getElementById("createGroupError");
    const submitCreateGroupBtn = document.getElementById("submitCreateGroupBtn");
    let selectedCreateMemberIds = new Set();

    // Join Group modal
    const joinGroupModal = document.getElementById("joinGroupModal");
    const closeJoinGroupBtn = document.getElementById("closeJoinGroupBtn");
    const cancelJoinGroupBtn = document.getElementById("cancelJoinGroupBtn");
    const joinGroupForm = document.getElementById("joinGroupForm");
    const joinInviteCodeInput = document.getElementById("joinInviteCodeInput");
    const joinGroupError = document.getElementById("joinGroupError");

    // Add Members modal
    const addGroupMembersModal = document.getElementById("addGroupMembersModal");
    const closeAddGroupMembersBtn = document.getElementById("closeAddGroupMembersBtn");
    const cancelAddGroupMembersBtn = document.getElementById("cancelAddGroupMembersBtn");
    const addMembersSearch = document.getElementById("addMembersSearch");
    const addMembersList = document.getElementById("addMembersList");
    const addMembersError = document.getElementById("addMembersError");
    const confirmAddMembersBtn = document.getElementById("confirmAddMembersBtn");
    let selectedAddMemberIds = new Set();

    // Group Info drawer (right panel)
    const groupInfoDrawer = document.getElementById("groupInfoDrawer");
    const closeGroupInfoBtn = document.getElementById("closeGroupInfoBtn");
    const giTitle = document.getElementById("giTitle");
    const giMemberCount = document.getElementById("giMemberCount");
    const giDesc = document.getElementById("giDesc");
    const giTotalMsgs = document.getElementById("giTotalMsgs");
    const giInviteCode = document.getElementById("giInviteCode");
    const giCopyInviteBtn = document.getElementById("giCopyInviteBtn");
    const giAdminSection = document.getElementById("giAdminSection");
    const giEditTitle = document.getElementById("giEditTitle");
    const giEditDesc = document.getElementById("giEditDesc");
    const giSaveInfoBtn = document.getElementById("giSaveInfoBtn");
    const giOnlyAdminsToggle = document.getElementById("giOnlyAdminsToggle");
    const giMembersList = document.getElementById("giMembersList");
    const giOpenAddMemberBtn = document.getElementById("giOpenAddMemberBtn");
    const giLeaveGroupBtn = document.getElementById("giLeaveGroupBtn");
    const giMsg = document.getElementById("giMsg");

    function esc(str) {
        const d = document.createElement("div");
        d.textContent = str ?? "";
        return d.innerHTML;
    }

    function initLetter(name) {
        return (name || "G").trim().charAt(0).toUpperCase();
    }

    function renderPicker(container, users, selectedSet, query, countEl) {
        const q = (query || "").trim().toLowerCase();
        const filtered = users.filter(
            (u) =>
                (u.full_name || "").toLowerCase().includes(q) ||
                (u.username || "").toLowerCase().includes(q) ||
                (u.mobile_no || "").toLowerCase().includes(q)
        );
        if (!filtered.length) {
            container.innerHTML = `<div class="synced-empty" style="padding:18px;">No users available.</div>`;
        } else {
            container.innerHTML = filtered
                .map((u) => {
                    const checked = selectedSet.has(u.id) ? "checked" : "";
                    return `
                        <label class="member-pick-row">
                            <input type="checkbox" value="${u.id}" ${checked}>
                            <div class="avatar sm">${esc(initLetter(u.full_name))}</div>
                            <div class="member-pick-meta">
                                <strong>${esc(u.full_name)}</strong>
                                <small>@${esc(u.username)}${u.mobile_no ? " • " + esc(u.mobile_no) : ""}</small>
                            </div>
                        </label>`;
                })
                .join("");

            container.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
                cb.addEventListener("change", () => {
                    const uid = Number(cb.value);
                    if (cb.checked) selectedSet.add(uid);
                    else selectedSet.delete(uid);
                    if (countEl) {
                        countEl.textContent = `${selectedSet.size} member${selectedSet.size === 1 ? "" : "s"} selected`;
                    }
                });
            });
        }
        if (countEl) {
            countEl.textContent = `${selectedSet.size} member${selectedSet.size === 1 ? "" : "s"} selected`;
        }
    }

    // ---------- Create Group Modal ----------
    function openCreateGroupModal() {
        if (typeof closeProfileMenu === "function") closeProfileMenu();
        createGroupError.classList.add("hidden");
        createGroupForm.reset();
        selectedCreateMemberIds = new Set();
        renderPicker(groupMemberPickerList, allUsers || [], selectedCreateMemberIds, "", groupPickedCount);
        createGroupModal.classList.remove("hidden");
        setTimeout(() => groupTitleInput.focus(), 20);
    }

    function closeCreateGroupModal() {
        createGroupModal.classList.add("hidden");
    }

    if (openNewGroupBtn) openNewGroupBtn.addEventListener("click", openCreateGroupModal);
    closeCreateGroupBtn.addEventListener("click", closeCreateGroupModal);
    cancelCreateGroupBtn.addEventListener("click", closeCreateGroupModal);
    createGroupModal.addEventListener("click", (e) => {
        if (e.target === createGroupModal) closeCreateGroupModal();
    });
    groupMemberSearch.addEventListener("input", () => {
        renderPicker(groupMemberPickerList, allUsers || [], selectedCreateMemberIds, groupMemberSearch.value, groupPickedCount);
    });

    createGroupForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        createGroupError.classList.add("hidden");
        const title = groupTitleInput.value.trim();
        if (!title) return;

        submitCreateGroupBtn.disabled = true;
        submitCreateGroupBtn.textContent = "Creating...";
        try {
            const g = await api("/api/groups", {
                method: "POST",
                body: JSON.stringify({
                    title,
                    description: groupDescInput.value.trim(),
                    member_ids: Array.from(selectedCreateMemberIds),
                }),
            });
            closeCreateGroupModal();
            await loadSidebarData();
            if (typeof openGroupChat === "function") {
                openGroupChat(g.id);
            }
        } catch (err) {
            createGroupError.textContent = err.message;
            createGroupError.classList.remove("hidden");
        } finally {
            submitCreateGroupBtn.disabled = false;
            submitCreateGroupBtn.textContent = "Create Group";
        }
    });

    // ---------- Join Group via Invite Code ----------
    function openJoinGroupModal() {
        if (typeof closeProfileMenu === "function") closeProfileMenu();
        joinGroupError.classList.add("hidden");
        joinGroupForm.reset();
        joinGroupModal.classList.remove("hidden");
        setTimeout(() => joinInviteCodeInput.focus(), 20);
    }

    function closeJoinGroupModal() {
        joinGroupModal.classList.add("hidden");
    }

    if (openJoinGroupBtn) openJoinGroupBtn.addEventListener("click", openJoinGroupModal);
    closeJoinGroupBtn.addEventListener("click", closeJoinGroupModal);
    cancelJoinGroupBtn.addEventListener("click", closeJoinGroupModal);
    joinGroupModal.addEventListener("click", (e) => {
        if (e.target === joinGroupModal) closeJoinGroupModal();
    });

    joinGroupForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        joinGroupError.classList.add("hidden");
        const code = joinInviteCodeInput.value.trim();
        if (!code) return;
        try {
            const res = await api(`/api/groups/join/${encodeURIComponent(code)}`, { method: "POST" });
            closeJoinGroupModal();
            await loadSidebarData();
            if (typeof openGroupChat === "function") {
                openGroupChat(res.conversation_id);
            }
        } catch (err) {
            joinGroupError.textContent = err.message;
            joinGroupError.classList.remove("hidden");
        }
    });

    // ---------- Group Info Drawer ----------
    function showGiMsg(text, isSuccess = false) {
        giMsg.textContent = text;
        giMsg.classList.remove("hidden");
        giMsg.classList.toggle("is-success", isSuccess);
        setTimeout(() => giMsg.classList.add("hidden"), 2500);
    }

    async function openGroupInfo(groupId) {
        const gid = groupId || activeConversationId;
        if (!gid) return;
        contactInfoDrawer.classList.add("hidden");
        chatApp.classList.add("with-info");
        groupInfoDrawer.classList.remove("hidden");
        giMembersList.innerHTML = `<div class="synced-empty" style="padding:18px;">Loading members...</div>`;

        try {
            const g = await api(`/api/groups/${gid}`);
            activeGroupDetails = g;
            const isAdmin = g.my_role === "admin";

            giTitle.textContent = g.title;
            giMemberCount.textContent = `${g.member_count} member${g.member_count === 1 ? "" : "s"}`;
            giDesc.textContent = g.description || "No description added.";
            giTotalMsgs.textContent = String(g.total_messages || 0);
            giInviteCode.textContent = g.invite_code || "—";

            giAdminSection.classList.toggle("hidden", !isAdmin);
            giOpenAddMemberBtn.classList.toggle("hidden", !isAdmin);
            if (isAdmin) {
                giEditTitle.value = g.title || "";
                giEditDesc.value = g.description || "";
                giOnlyAdminsToggle.checked = Boolean(g.only_admins_send);
            }

            if (typeof applyComposerLockState === "function") {
                applyComposerLockState(g.only_admins_send, g.my_role);
            }

            giMembersList.innerHTML = g.members
                .map((m) => {
                    const isMe = currentUser && m.id === currentUser.id;
                    const showDot = prefs.showOnline && m.is_online;
                    const roleBadge = m.role === "admin" ? `<span class="role-badge">Admin</span>` : "";
                    const adminControls = isAdmin && !isMe
                        ? `
                            <div class="gi-member-actions">
                                <button type="button" class="gi-mini-btn role-toggle-btn" data-uid="${m.id}" data-next-role="${m.role === "admin" ? "member" : "admin"}">
                                    ${m.role === "admin" ? "Demote" : "Make Admin"}
                                </button>
                                <button type="button" class="gi-mini-btn danger remove-member-btn" data-uid="${m.id}" data-name="${esc(m.full_name)}">
                                    Remove
                                </button>
                            </div>`
                        : "";
                    return `
                        <div class="gi-member-row">
                            <div class="avatar sm">
                                ${esc(initLetter(m.full_name))}
                                ${showDot ? '<span class="online-dot"></span>' : ""}
                            </div>
                            <div class="gi-member-meta">
                                <strong>${esc(isMe ? `${m.full_name} (You)` : m.full_name)}${roleBadge}</strong>
                                <small>@${esc(m.username)}${m.mobile_no ? " • " + esc(m.mobile_no) : ""}</small>
                            </div>
                            ${adminControls}
                        </div>`;
                })
                .join("");

            giMembersList.querySelectorAll(".role-toggle-btn").forEach((btn) => {
                btn.addEventListener("click", async () => {
                    try {
                        await api(`/api/groups/${g.id}/members/${btn.dataset.uid}/role`, {
                            method: "PUT",
                            body: JSON.stringify({ role: btn.dataset.nextRole }),
                        });
                        showGiMsg("Member role updated!", true);
                        openGroupInfo(g.id);
                    } catch (err) {
                        showGiMsg(err.message, false);
                    }
                });
            });

            giMembersList.querySelectorAll(".remove-member-btn").forEach((btn) => {
                btn.addEventListener("click", async () => {
                    try {
                        await api(`/api/groups/${g.id}/members/${btn.dataset.uid}`, { method: "DELETE" });
                        showGiMsg("Member removed.", true);
                        openGroupInfo(g.id);
                        loadSidebarData();
                    } catch (err) {
                        showGiMsg(err.message, false);
                    }
                });
            });
        } catch (err) {
            giMembersList.innerHTML = `<div class="synced-empty">${esc(err.message)}</div>`;
        }
    }

    function closeGroupInfo() {
        groupInfoDrawer.classList.add("hidden");
        if (contactInfoDrawer.classList.contains("hidden")) {
            chatApp.classList.remove("with-info");
        }
    }

    closeGroupInfoBtn.addEventListener("click", closeGroupInfo);

    giCopyInviteBtn.addEventListener("click", () => {
        const code = giInviteCode.textContent.trim();
        if (!code || code === "—") return;
        navigator.clipboard?.writeText(code).catch(() => {});
        giCopyInviteBtn.textContent = "Copied!";
        setTimeout(() => (giCopyInviteBtn.textContent = "Copy"), 1500);
    });

    giSaveInfoBtn.addEventListener("click", async () => {
        if (!activeGroupDetails) return;
        try {
            const updated = await api(`/api/groups/${activeGroupDetails.id}`, {
                method: "PUT",
                body: JSON.stringify({
                    title: giEditTitle.value.trim(),
                    description: giEditDesc.value.trim(),
                }),
            });
            peerName.textContent = updated.title;
            showGiMsg("Group updated!", true);
            await loadSidebarData();
            openGroupInfo(activeGroupDetails.id);
        } catch (err) {
            showGiMsg(err.message, false);
        }
    });

    giOnlyAdminsToggle.addEventListener("change", async () => {
        if (!activeGroupDetails) return;
        try {
            await api(`/api/groups/${activeGroupDetails.id}`, {
                method: "PUT",
                body: JSON.stringify({ only_admins_send: giOnlyAdminsToggle.checked }),
            });
            if (typeof applyComposerLockState === "function") {
                applyComposerLockState(giOnlyAdminsToggle.checked, activeGroupDetails.my_role);
            }
            showGiMsg(giOnlyAdminsToggle.checked ? "Only admins can send now." : "All members can send now.", true);
        } catch (err) {
            giOnlyAdminsToggle.checked = !giOnlyAdminsToggle.checked;
            showGiMsg(err.message, false);
        }
    });

    giLeaveGroupBtn.addEventListener("click", async () => {
        if (!activeGroupDetails || !currentUser) return;
        try {
            await api(`/api/groups/${activeGroupDetails.id}/members/${currentUser.id}`, { method: "DELETE" });
            closeGroupInfo();
            if (typeof closeActiveChat === "function") closeActiveChat();
            loadSidebarData();
        } catch (err) {
            showGiMsg(err.message, false);
        }
    });

    // ---------- Add Members Modal ----------
    function openAddMembersModal() {
        if (!activeGroupDetails) return;
        addMembersError.classList.add("hidden");
        addMembersSearch.value = "";
        selectedAddMemberIds = new Set();
        const existingIds = new Set((activeGroupDetails.members || []).map((m) => m.id));
        const candidates = (allUsers || []).filter((u) => !existingIds.has(u.id));
        renderPicker(addMembersList, candidates, selectedAddMemberIds, "", null);
        addGroupMembersModal.classList.remove("hidden");
    }

    function closeAddMembersModal() {
        addGroupMembersModal.classList.add("hidden");
    }

    giOpenAddMemberBtn.addEventListener("click", openAddMembersModal);
    closeAddGroupMembersBtn.addEventListener("click", closeAddMembersModal);
    cancelAddGroupMembersBtn.addEventListener("click", closeAddMembersModal);
    addGroupMembersModal.addEventListener("click", (e) => {
        if (e.target === addGroupMembersModal) closeAddMembersModal();
    });
    addMembersSearch.addEventListener("input", () => {
        if (!activeGroupDetails) return;
        const existingIds = new Set((activeGroupDetails.members || []).map((m) => m.id));
        const candidates = (allUsers || []).filter((u) => !existingIds.has(u.id));
        renderPicker(addMembersList, candidates, selectedAddMemberIds, addMembersSearch.value, null);
    });

    confirmAddMembersBtn.addEventListener("click", async () => {
        if (!activeGroupDetails) return;
        if (!selectedAddMemberIds.size) {
            addMembersError.textContent = "Select at least one contact to add.";
            addMembersError.classList.remove("hidden");
            return;
        }
        try {
            await api(`/api/groups/${activeGroupDetails.id}/members`, {
                method: "POST",
                body: JSON.stringify({ member_ids: Array.from(selectedAddMemberIds) }),
            });
            closeAddMembersModal();
            openGroupInfo(activeGroupDetails.id);
            loadSidebarData();
        } catch (err) {
            addMembersError.textContent = err.message;
            addMembersError.classList.remove("hidden");
        }
    });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
            if (!createGroupModal.classList.contains("hidden")) closeCreateGroupModal();
            else if (!joinGroupModal.classList.contains("hidden")) closeJoinGroupModal();
            else if (!addGroupMembersModal.classList.contains("hidden")) closeAddMembersModal();
            else if (!groupInfoDrawer.classList.contains("hidden")) closeGroupInfo();
        }
    });

    window.GossifyGroups = {
        openInfo: openGroupInfo,
        closeInfo: closeGroupInfo,
        openCreateModal: openCreateGroupModal,
        openJoinModal: openJoinGroupModal,
        isInfoOpen: () => !groupInfoDrawer.classList.contains("hidden"),
    };
})();
