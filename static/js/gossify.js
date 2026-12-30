/* =========================================================
   Gossify — Real-Time WebSocket Chat Client
   Uses sessionStorage so 2 browser tabs can sign in as
   different users (e.g. Basit & Sumaiya) at the same time!
   ========================================================= */

let token = sessionStorage.getItem("gossify_token") || null;
let currentUser = JSON.parse(sessionStorage.getItem("gossify_user") || "null");
let socket = null;
let allUsers = [];
let conversations = [];
let onlineUserIds = new Set();
let activeConversationId = null;
let activePeer = null;
let typingTimer = null;
let isSendingTyping = false;

// Elements
const authScreen = document.getElementById("authScreen");
const chatApp = document.getElementById("chatApp");
const authError = document.getElementById("authError");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");

const meAvatar = document.getElementById("meAvatar");
const meName = document.getElementById("meName");
const wsState = document.getElementById("wsState");
const profileBtn = document.getElementById("profileBtn");
const profileDropdown = document.getElementById("profileDropdown");

const editProfileModal = document.getElementById("editProfileModal");
const closeEditProfileBtn = document.getElementById("closeEditProfileBtn");
const cancelEditProfileBtn = document.getElementById("cancelEditProfileBtn");
const editProfileForm = document.getElementById("editProfileForm");
const editPreviewAvatar = document.getElementById("editPreviewAvatar");
const editPreviewName = document.getElementById("editPreviewName");
const editFullName = document.getElementById("editFullName");
const editUsername = document.getElementById("editUsername");
const editEmail = document.getElementById("editEmail");
const editProfileMsg = document.getElementById("editProfileMsg");
const saveProfileBtn = document.getElementById("saveProfileBtn");

const logoutModal = document.getElementById("logoutModal");
const cancelLogoutBtn = document.getElementById("cancelLogoutBtn");
const confirmLogoutBtn = document.getElementById("confirmLogoutBtn");

const deleteMsgModal = document.getElementById("deleteMsgModal");
const deleteMsgPreview = document.getElementById("deleteMsgPreview");
const cancelDeleteMsgBtn = document.getElementById("cancelDeleteMsgBtn");
const confirmDeleteMsgBtn = document.getElementById("confirmDeleteMsgBtn");
let pendingDeleteMsgId = null;

// Settings Drawer elements
const openSettingsBtn = document.getElementById("openSettingsBtn");
const settingsDrawer = document.getElementById("settingsDrawer");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const settingsTitle = document.getElementById("settingsTitle");
const settingsMainView = document.getElementById("settingsMainView");
const settingsPrivacyView = document.getElementById("settingsPrivacyView");
const settingsPasswordView = document.getElementById("settingsPasswordView");
const settingsAboutView = document.getElementById("settingsAboutView");
const settingsEditProfileTile = document.getElementById("settingsEditProfileTile");
const settingsAvatar = document.getElementById("settingsAvatar");
const settingsFullName = document.getElementById("settingsFullName");
const settingsUsername = document.getElementById("settingsUsername");
const settingsEmail = document.getElementById("settingsEmail");

const rowEditProfile = document.getElementById("rowEditProfile");
const rowChangePassword = document.getElementById("rowChangePassword");
const rowPrivacy = document.getElementById("rowPrivacy");
const rowAbout = document.getElementById("rowAbout");
const rowSettingsLogout = document.getElementById("rowSettingsLogout");

const settingTheme = document.getElementById("settingTheme");
const settingWallpaper = document.getElementById("settingWallpaper");
const settingSound = document.getElementById("settingSound");
const settingEnterSend = document.getElementById("settingEnterSend");
const settingReadReceipts = document.getElementById("settingReadReceipts");
const settingShowOnline = document.getElementById("settingShowOnline");

const changePasswordForm = document.getElementById("changePasswordForm");
const changePasswordMsg = document.getElementById("changePasswordMsg");
const savePasswordBtn = document.getElementById("savePasswordBtn");

// User Settings Preferences (saved in localStorage)
const defaultPrefs = {
    theme: "dark",
    wallpaper: "dots",
    sound: true,
    enterSend: true,
    readReceipts: true,
    showOnline: true,
};
let prefs = { ...defaultPrefs, ...JSON.parse(localStorage.getItem("gossify_prefs") || "{}") };
let currentSettingsView = "main";

function applyPrefs() {
    document.body.dataset.theme = prefs.theme;
    document.body.dataset.wallpaper = prefs.wallpaper;
    if (settingTheme) settingTheme.value = prefs.theme;
    if (settingWallpaper) settingWallpaper.value = prefs.wallpaper;
    if (settingSound) settingSound.checked = prefs.sound;
    if (settingEnterSend) settingEnterSend.checked = prefs.enterSend;
    if (settingReadReceipts) settingReadReceipts.checked = prefs.readReceipts;
    if (settingShowOnline) settingShowOnline.checked = prefs.showOnline;
    localStorage.setItem("gossify_prefs", JSON.stringify(prefs));
}
applyPrefs();

function playMessageChime() {
    if (!prefs.sound) return;
    try {
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.18);
    } catch (_) { }
}
const contactSearch = document.getElementById("contactSearch");
const contactList = document.getElementById("contactList");

const chatEmpty = document.getElementById("chatEmpty");
const chatActive = document.getElementById("chatActive");
const peerAvatar = document.getElementById("peerAvatar");
const peerName = document.getElementById("peerName");
const peerStatus = document.getElementById("peerStatus");
const peerProfileBtn = document.getElementById("peerProfileBtn");
const closeChatBtn = document.getElementById("closeChatBtn");
const closeChatXBtn = document.getElementById("closeChatXBtn");

// Contact Info Drawer elements
const contactInfoDrawer = document.getElementById("contactInfoDrawer");
const closeContactInfoBtn = document.getElementById("closeContactInfoBtn");
const ciAvatar = document.getElementById("ciAvatar");
const ciFullName = document.getElementById("ciFullName");
const ciUsername = document.getElementById("ciUsername");
const ciStatus = document.getElementById("ciStatus");
const ciEmail = document.getElementById("ciEmail");
const ciLastSeen = document.getElementById("ciLastSeen");
const ciJoined = document.getElementById("ciJoined");
const ciTotalMsgs = document.getElementById("ciTotalMsgs");
const ciChatStarted = document.getElementById("ciChatStarted");
const ciCloseChatBtn = document.getElementById("ciCloseChatBtn");
const messagesArea = document.getElementById("messagesArea");
const composerForm = document.getElementById("composerForm");
const messageInput = document.getElementById("messageInput");
const emojiBtn = document.getElementById("emojiBtn");
const emojiPicker = document.getElementById("emojiPicker");
const emojiTabs = document.getElementById("emojiTabs");
const emojiGrid = document.getElementById("emojiGrid");

// Emoji Picker Data (works 100% offline)
const EMOJI_CATEGORIES = [
    {
        icon: "😀",
        name: "Smileys",
        items: ["😀", "😁", "😂", "🤣", "😃", "😄", "😅", "😆", "😉", "😊", "😋", "😎", "😍", "😘", "🥰", "😗", "😙", "😚", "🙂", "🤗", "🤩", "🤔", "🤨", "😐", "😑", "😶", "🙄", "😏", "😣", "😥", "😮", "🤐", "😯", "😪", "😫", "🥱", "😴", "😌", "😛", "😜", "😝", "🤤", "😒", "😓", "😔", "😕", "🙃", "🤑", "😲", "☹️", "🙁", "😖", "😞", "😟", "😤", "😢", "😭", "😦", "😧", "😨", "😩", "🤯", "😬", "😰", "😱", "🥵", "🥶", "😳", "🤪", "😵", "🥴", "😠", "😡", "🤬", "😷", "🤒", "🤕", "🤢", "🤮", "🤧", "😇", "🥳", "🥺", "🤠", "🤡", "🤫", "🤭", "🧐", "🤓", "😈"],
    },
    {
        icon: "❤️",
        name: "Hearts & Gestures",
        items: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "🤎", "💔", "❣️", "💕", "💞", "💓", "💗", "💖", "💘", "💝", "💟", "💯", "👍", "👎", "👌", "🤌", "✌️", "🤞", "🤟", "🤘", "🤙", "👈", "👉", "👆", "👇", "☝️", "✋", "🤚", "🖐️", "🖖", "👋", "🤝", "👏", "🙌", "👐", "🤲", "🙏", "💪", "🫂", "🫶", "👀", "💋"],
    },
    {
        icon: "🎉",
        name: "Celebration",
        items: ["🎉", "🎊", "🎈", "🎁", "🎂", "🍰", "🧁", "🥂", "🍻", "☕", "🍵", "🍕", "🍔", "🍟", "🌮", "🍦", "🍩", "🍪", "🍫", "🍿", "🌹", "🌸", "🌺", "🌻", "💐", "⭐", "🌟", "✨", "💫", "🔥", "⚡", "☀️", "🌙", "🌈", "☔", "❄️", "🎵", "🎶", "🎧", "🎮", "🏆", "🥇", "🚀", "💎", "👑"],
    },
    {
        icon: "🏠",
        name: "Daily",
        items: ["🏠", "🏢", "💻", "📱", "📞", "📧", "📅", "⏰", "⌚", "📍", "🚗", "✈️", "🚂", "🛵", "🏖️", "📸", "🎬", "📚", "✏️", "📌", "🔒", "🔑", "💡", "💰", "📦", "🛒", "✅", "❌", "⚠️", "❓", "❗", "💤", "💬", "🔔", "🔕"],
    },
    {
        icon: "✨",
        name: "Symbols",
        items: ["✔️", "☑️", "➡️", "⬅️", "⬆️", "⬇️", "🔄", "➕", "➖", "♾️", "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪", "🔶", "🔷", "🔺", "🔻", "🏁", "🚩", "🇮🇳", "☮️", "☯️", "♻️", "🆕", "🆒", "🆓", "🆗"],
    },
];
let activeEmojiCat = 0;

function renderEmojiPicker() {
    emojiTabs.innerHTML = "";
    EMOJI_CATEGORIES.forEach((cat, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `emoji-tab ${idx === activeEmojiCat ? "active" : ""}`;
        btn.title = cat.name;
        btn.textContent = cat.icon;
        btn.addEventListener("click", () => {
            activeEmojiCat = idx;
            renderEmojiPicker();
        });
        emojiTabs.appendChild(btn);
    });

    emojiGrid.innerHTML = "";
    EMOJI_CATEGORIES[activeEmojiCat].items.forEach((emoji) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "emoji-item";
        btn.textContent = emoji;
        btn.addEventListener("click", () => insertEmoji(emoji));
        emojiGrid.appendChild(btn);
    });
}

function insertEmoji(emoji) {
    const start = messageInput.selectionStart ?? messageInput.value.length;
    const end = messageInput.selectionEnd ?? messageInput.value.length;
    const val = messageInput.value;
    messageInput.value = val.slice(0, start) + emoji + val.slice(end);
    const pos = start + emoji.length;
    messageInput.focus();
    messageInput.setSelectionRange(pos, pos);
    sendTyping(true);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => sendTyping(false), 1200);
}

function closeEmojiPicker() {
    emojiPicker.classList.add("hidden");
    emojiBtn.classList.remove("open");
}

emojiBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = emojiPicker.classList.contains("hidden");
    if (isHidden) {
        renderEmojiPicker();
        emojiPicker.classList.remove("hidden");
        emojiBtn.classList.add("open");
    } else {
        closeEmojiPicker();
    }
});

document.addEventListener("click", (e) => {
    if (!emojiPicker.contains(e.target) && !emojiBtn.contains(e.target)) {
        closeEmojiPicker();
    }
});

// Helpers
function showError(msg) {
    authError.textContent = msg;
    authError.classList.remove("hidden");
}
function clearError() {
    authError.classList.add("hidden");
    authError.textContent = "";
}
function initial(name) {
    return (name || "U").trim().charAt(0).toUpperCase();
}
function formatTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}

async function api(path, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "Request failed");
    return data;
}

// Auth Tabs
tabLogin.addEventListener("click", () => {
    tabLogin.classList.add("active");
    tabRegister.classList.remove("active");
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    clearError();
});
tabRegister.addEventListener("click", () => {
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    clearError();
});

// Login
loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    try {
        const data = await api("/api/auth/login", {
            method: "POST",
            body: JSON.stringify({
                username: document.getElementById("loginUsername").value.trim(),
                password: document.getElementById("loginPassword").value,
            }),
        });
        saveSession(data);
        enterApp();
    } catch (err) {
        showError(err.message);
    }
});

// Register
registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    try {
        const data = await api("/api/auth/register", {
            method: "POST",
            body: JSON.stringify({
                full_name: document.getElementById("regFullName").value.trim(),
                username: document.getElementById("regUsername").value.trim(),
                email: document.getElementById("regEmail").value.trim(),
                password: document.getElementById("regPassword").value,
            }),
        });
        saveSession(data);
        enterApp();
    } catch (err) {
        showError(err.message);
    }
});

function saveSession(data) {
    token = data.access_token;
    currentUser = data.user;
    sessionStorage.setItem("gossify_token", token);
    sessionStorage.setItem("gossify_user", JSON.stringify(currentUser));
}

function closeProfileMenu() {
    profileDropdown.classList.add("hidden");
    profileBtn.classList.remove("open");
    profileBtn.setAttribute("aria-expanded", "false");
}

profileBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = profileDropdown.classList.contains("hidden");
    if (isHidden) {
        profileDropdown.classList.remove("hidden");
        profileBtn.classList.add("open");
        profileBtn.setAttribute("aria-expanded", "true");
    } else {
        closeProfileMenu();
    }
});

document.addEventListener("click", (e) => {
    if (!profileDropdown.contains(e.target) && !profileBtn.contains(e.target)) {
        closeProfileMenu();
    }
});

function formatDateShort(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });
}
function formatDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return `${d.toLocaleDateString([], { day: "2-digit", month: "short" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

async function openContactInfo() {
    if (!activePeer) return;
    chatApp.classList.add("with-info");
    contactInfoDrawer.classList.remove("hidden");

    // Instant preview before API response
    ciAvatar.innerHTML = `${escapeHtml(initial(activePeer.full_name))}${prefs.showOnline && onlineUserIds.has(activePeer.id) ? '<span class="online-dot"></span>' : ""}`;
    ciFullName.textContent = activePeer.full_name;
    ciUsername.textContent = `@${activePeer.username}`;
    ciEmail.textContent = "Loading...";
    ciLastSeen.textContent = "Loading...";
    ciJoined.textContent = "Loading...";
    ciTotalMsgs.textContent = "—";
    ciChatStarted.textContent = "—";

    try {
        const p = await api(`/api/users/${activePeer.id}/profile`);
        const showLiveOnline = prefs.showOnline && (p.is_online || onlineUserIds.has(p.id));
        ciAvatar.innerHTML = `${escapeHtml(initial(p.full_name))}${showLiveOnline ? '<span class="online-dot"></span>' : ""}`;
        ciFullName.textContent = p.full_name;
        ciUsername.textContent = `@${p.username}`;
        ciStatus.textContent = showLiveOnline ? "online" : (prefs.showOnline ? `last seen ${formatDateTime(p.last_seen)}` : "");
        ciStatus.className = `ci-status ${showLiveOnline ? "online" : ""}`;
        ciEmail.textContent = p.email || "—";
        ciLastSeen.textContent = showLiveOnline ? "Online now" : formatDateTime(p.last_seen);
        ciJoined.textContent = formatDateShort(p.created_at);
        ciTotalMsgs.textContent = String(p.total_messages || 0);
        ciChatStarted.textContent = p.first_message_at ? formatDateShort(p.first_message_at) : "—";
    } catch (err) {
        ciEmail.textContent = "Could not load";
    }
}

function closeContactInfo() {
    contactInfoDrawer.classList.add("hidden");
    chatApp.classList.remove("with-info");
}

peerProfileBtn.addEventListener("click", openContactInfo);
closeContactInfoBtn.addEventListener("click", closeContactInfo);
ciCloseChatBtn.addEventListener("click", () => {
    closeContactInfo();
    closeActiveChat();
});

function closeActiveChat() {
    if (!activeConversationId) return;
    closeEmojiPicker();
    closeContactInfo();
    sendTyping(false);
    activeConversationId = null;
    activePeer = null;
    chatActive.classList.add("hidden");
    chatEmpty.classList.remove("hidden");
    messageInput.value = "";
    renderSidebar();
}

closeChatBtn.addEventListener("click", closeActiveChat);
closeChatXBtn.addEventListener("click", closeActiveChat);

function openDeleteMsgModal(msgId, content) {
    pendingDeleteMsgId = msgId;
    const short = content.length > 60 ? `${content.slice(0, 60)}…` : content;
    deleteMsgPreview.textContent = `Delete "${short}" for everyone in this chat?`;
    deleteMsgModal.classList.remove("hidden");
}

function closeDeleteMsgModal() {
    pendingDeleteMsgId = null;
    deleteMsgModal.classList.add("hidden");
}

cancelDeleteMsgBtn.addEventListener("click", closeDeleteMsgModal);
deleteMsgModal.addEventListener("click", (e) => {
    if (e.target === deleteMsgModal) closeDeleteMsgModal();
});
confirmDeleteMsgBtn.addEventListener("click", async () => {
    if (!pendingDeleteMsgId) return;
    const id = pendingDeleteMsgId;
    confirmDeleteMsgBtn.disabled = true;
    confirmDeleteMsgBtn.textContent = "Deleting...";
    try {
        await api(`/api/messages/${id}`, { method: "DELETE" });
        closeDeleteMsgModal();
    } catch (err) {
        deleteMsgPreview.textContent = err.message;
    } finally {
        confirmDeleteMsgBtn.disabled = false;
        confirmDeleteMsgBtn.textContent = "Delete";
    }
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        if (!emojiPicker.classList.contains("hidden")) {
            closeEmojiPicker();
        } else if (!profileDropdown.classList.contains("hidden")) {
            closeProfileMenu();
        } else if (!editProfileModal.classList.contains("hidden")) {
            closeEditProfileModal();
        } else if (!deleteMsgModal.classList.contains("hidden")) {
            closeDeleteMsgModal();
        } else if (!logoutModal.classList.contains("hidden")) {
            closeLogoutModal();
        } else if (!contactInfoDrawer.classList.contains("hidden")) {
            closeContactInfo();
        } else if (!settingsDrawer.classList.contains("hidden")) {
            handleSettingsBack();
        } else if (activeConversationId) {
            closeActiveChat();
        }
    }
});

// Settings Drawer Logic
function showSettingsView(view) {
    currentSettingsView = view;
    settingsMainView.classList.toggle("hidden", view !== "main");
    settingsPrivacyView.classList.toggle("hidden", view !== "privacy");
    settingsPasswordView.classList.toggle("hidden", view !== "password");
    settingsAboutView.classList.toggle("hidden", view !== "about");

    const titles = {
        main: "Settings",
        privacy: "Privacy & Security",
        password: "Change Password",
        about: "About Gossify",
    };
    settingsTitle.textContent = titles[view] || "Settings";
}

function openSettingsDrawer() {
    closeProfileMenu();
    showSettingsView("main");
    settingsDrawer.classList.remove("hidden");
}

function handleSettingsBack() {
    if (currentSettingsView !== "main") {
        showSettingsView("main");
    } else {
        settingsDrawer.classList.add("hidden");
    }
}

openSettingsBtn.addEventListener("click", openSettingsDrawer);
closeSettingsBtn.addEventListener("click", handleSettingsBack);
settingsEditProfileTile.addEventListener("click", openEditProfileModal);
rowEditProfile.addEventListener("click", openEditProfileModal);
rowPrivacy.addEventListener("click", () => showSettingsView("privacy"));
rowChangePassword.addEventListener("click", () => {
    changePasswordMsg.classList.add("hidden");
    changePasswordForm.reset();
    showSettingsView("password");
});
rowAbout.addEventListener("click", () => showSettingsView("about"));
rowSettingsLogout.addEventListener("click", openLogoutModal);

settingTheme.addEventListener("change", () => {
    prefs.theme = settingTheme.value;
    applyPrefs();
});
settingWallpaper.addEventListener("change", () => {
    prefs.wallpaper = settingWallpaper.value;
    applyPrefs();
});
settingSound.addEventListener("change", () => {
    prefs.sound = settingSound.checked;
    applyPrefs();
    if (prefs.sound) playMessageChime();
});
settingEnterSend.addEventListener("change", () => {
    prefs.enterSend = settingEnterSend.checked;
    applyPrefs();
});
settingReadReceipts.addEventListener("change", () => {
    prefs.readReceipts = settingReadReceipts.checked;
    applyPrefs();
    if (activeConversationId) {
        api(`/api/conversations/${activeConversationId}/messages`).then(renderMessages).catch(() => { });
    }
});
settingShowOnline.addEventListener("change", () => {
    prefs.showOnline = settingShowOnline.checked;
    applyPrefs();
    renderSidebar();
    updatePeerStatus();
});

changePasswordForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    changePasswordMsg.classList.add("hidden");
    const curPw = document.getElementById("curPassword").value;
    const newPw = document.getElementById("newPassword").value;
    const confirmPw = document.getElementById("confirmNewPassword").value;
    if (newPw !== confirmPw) {
        changePasswordMsg.textContent = "New passwords do not match.";
        changePasswordMsg.classList.remove("hidden", "is-success");
        return;
    }
    savePasswordBtn.disabled = true;
    savePasswordBtn.textContent = "Updating...";
    try {
        await api("/api/auth/password", {
            method: "PUT",
            body: JSON.stringify({ current_password: curPw, new_password: newPw }),
        });
        changePasswordForm.reset();
        changePasswordMsg.textContent = "Password updated successfully!";
        changePasswordMsg.classList.remove("hidden");
        changePasswordMsg.classList.add("is-success");
    } catch (err) {
        changePasswordMsg.textContent = err.message;
        changePasswordMsg.classList.remove("hidden", "is-success");
    } finally {
        savePasswordBtn.disabled = false;
        savePasswordBtn.textContent = "Update Password";
    }
});

// Edit Profile Modal
function syncUserUI() {
    if (!currentUser) return;
    meAvatar.textContent = initial(currentUser.full_name);
    meName.textContent = currentUser.full_name;
    settingsAvatar.textContent = initial(currentUser.full_name);
    settingsFullName.textContent = currentUser.full_name;
    settingsUsername.textContent = `@${currentUser.username}`;
    settingsEmail.textContent = currentUser.email || "";
}

function showEditMsg(text, isSuccess = false) {
    editProfileMsg.textContent = text;
    editProfileMsg.classList.remove("hidden");
    editProfileMsg.classList.toggle("is-success", isSuccess);
}

function openEditProfileModal() {
    closeProfileMenu();
    editProfileMsg.classList.add("hidden");
    editFullName.value = currentUser.full_name || "";
    editUsername.value = currentUser.username || "";
    editEmail.value = currentUser.email || "";
    editPreviewAvatar.textContent = initial(currentUser.full_name);
    editPreviewName.textContent = currentUser.full_name || "User";
    editProfileModal.classList.remove("hidden");
    editFullName.focus();
}

function closeEditProfileModal() {
    editProfileModal.classList.add("hidden");
}

closeEditProfileBtn.addEventListener("click", closeEditProfileModal);
cancelEditProfileBtn.addEventListener("click", closeEditProfileModal);
editProfileModal.addEventListener("click", (e) => {
    if (e.target === editProfileModal) closeEditProfileModal();
});

editFullName.addEventListener("input", () => {
    const val = editFullName.value.trim() || "User";
    editPreviewAvatar.textContent = initial(val);
    editPreviewName.textContent = val;
});

editProfileForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    editProfileMsg.classList.add("hidden");
    saveProfileBtn.disabled = true;
    saveProfileBtn.textContent = "Saving...";
    try {
        const updated = await api("/api/auth/me", {
            method: "PUT",
            body: JSON.stringify({
                full_name: editFullName.value.trim(),
                username: editUsername.value.trim(),
                email: editEmail.value.trim(),
            }),
        });
        currentUser = { ...currentUser, ...updated };
        sessionStorage.setItem("gossify_user", JSON.stringify(currentUser));
        syncUserUI();
        showEditMsg("Profile updated successfully!", true);
        setTimeout(closeEditProfileModal, 700);
    } catch (err) {
        showEditMsg(err.message, false);
    } finally {
        saveProfileBtn.disabled = false;
        saveProfileBtn.textContent = "Save Changes";
    }
});

// Custom Sign Out Modal
function openLogoutModal() {
    closeProfileMenu();
    logoutModal.classList.remove("hidden");
}

function closeLogoutModal() {
    logoutModal.classList.add("hidden");
}

cancelLogoutBtn.addEventListener("click", closeLogoutModal);
logoutModal.addEventListener("click", (e) => {
    if (e.target === logoutModal) closeLogoutModal();
});
confirmLogoutBtn.addEventListener("click", () => {
    closeLogoutModal();
    logout();
});

function logout() {
    closeProfileMenu();
    if (socket) socket.close();
    socket = null;
    token = null;
    currentUser = null;
    activeConversationId = null;
    activePeer = null;
    sessionStorage.removeItem("gossify_token");
    sessionStorage.removeItem("gossify_user");
    chatApp.classList.add("hidden");
    authScreen.classList.remove("hidden");
    chatEmpty.classList.remove("hidden");
    chatActive.classList.add("hidden");
}

// App Init
async function enterApp() {
    authScreen.classList.add("hidden");
    chatApp.classList.remove("hidden");
    syncUserUI();
    await loadSidebarData();
    connectWebSocket();
}

async function loadSidebarData() {
    try {
        const [users, convs] = await Promise.all([
            api("/api/users"),
            api("/api/conversations"),
        ]);
        allUsers = users;
        conversations = convs;
        users.forEach((u) => {
            if (u.is_online) onlineUserIds.add(u.id);
        });
        renderSidebar();
    } catch (err) {
        if (err.message.toLowerCase().includes("token")) logout();
    }
}

contactSearch.addEventListener("input", renderSidebar);

const BASE_TITLE = "Gossify — Real-Time Chat";

function updatePageTitle() {
    const totalUnread = conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
    document.title = totalUnread > 0 ? `(${totalUnread}) ${BASE_TITLE}` : BASE_TITLE;
}

function renderSidebar() {
    updatePageTitle();
    const q = contactSearch.value.trim().toLowerCase();
    const convByPeer = new Map();
    conversations.forEach((c) => {
        if (c.peer_id) convByPeer.set(c.peer_id, c);
    });

    const filtered = allUsers.filter(
        (u) =>
            u.full_name.toLowerCase().includes(q) ||
            u.username.toLowerCase().includes(q)
    );

    if (!filtered.length) {
        contactList.innerHTML = `<div class="contact-section">No users found</div>`;
        return;
    }

    let html = `<div class="contact-section">Chats &amp; Contacts (${filtered.length})</div>`;
    filtered.forEach((u) => {
        const conv = convByPeer.get(u.id);
        const unread = conv ? Number(conv.unread_count || 0) : 0;
        const isOnline = prefs.showOnline && onlineUserIds.has(u.id);
        const isActive = activePeer && activePeer.id === u.id;
        const preview = conv && conv.last_message
            ? (conv.last_sender_id === currentUser.id ? `You: ${conv.last_message}` : conv.last_message)
            : (isOnline ? "Online now — tap to chat" : `@${u.username}`);
        const timeText = conv && conv.last_message_at ? formatTime(conv.last_message_at) : "";

        html += `
            <div class="contact-item ${isActive ? "active" : ""}" data-user-id="${u.id}">
                <div class="avatar">
                    ${escapeHtml(initial(u.full_name))}
                    ${isOnline ? '<span class="online-dot"></span>' : ""}
                </div>
                <div class="contact-meta">
                    <div class="contact-top">
                        <strong>${escapeHtml(u.full_name)}</strong>
                        <time class="${unread > 0 ? "unread" : ""}">${escapeHtml(timeText)}</time>
                    </div>
                    <div class="contact-bottom">
                        <div class="contact-preview ${unread > 0 ? "unread" : (!conv && isOnline ? "online-txt" : "")}">
                            ${escapeHtml(preview)}
                        </div>
                        ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
                    </div>
                </div>
            </div>
        `;
    });

    contactList.innerHTML = html;
    contactList.querySelectorAll(".contact-item").forEach((el) => {
        el.addEventListener("click", () => {
            const uid = Number(el.dataset.userId);
            const user = allUsers.find((u) => u.id === uid);
            if (user) openChatWith(user);
        });
    });
}

function markActiveRead() {
    if (!activeConversationId) return;
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (conv) conv.unread_count = 0;
    api(`/api/conversations/${activeConversationId}/read`, { method: "POST" }).catch(() => { });
    renderSidebar();
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeConversationId) {
        const conv = conversations.find((c) => c.id === activeConversationId);
        if (conv && Number(conv.unread_count || 0) > 0) {
            markActiveRead();
        }
    }
});

async function openChatWith(user) {
    activePeer = user;
    const data = await api(`/api/conversations/direct/${user.id}`, { method: "POST" });
    activeConversationId = data.conversation_id;

    // Reset unread badge immediately on open
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (conv) conv.unread_count = 0;

    chatEmpty.classList.add("hidden");
    chatActive.classList.remove("hidden");
    peerAvatar.innerHTML = `${escapeHtml(initial(user.full_name))}${prefs.showOnline && onlineUserIds.has(user.id) ? '<span class="online-dot"></span>' : ""}`;
    peerName.textContent = user.full_name;
    updatePeerStatus();
    renderSidebar();

    const msgs = await api(`/api/conversations/${activeConversationId}/messages`);
    renderMessages(msgs);
    if (!contactInfoDrawer.classList.contains("hidden")) {
        openContactInfo();
    }
    messageInput.focus();
}

function updatePeerStatus(typing = false) {
    if (!activePeer) return;
    if (typing) {
        peerStatus.textContent = "typing...";
        peerStatus.className = "peer-status typing";
    } else if (prefs.showOnline && onlineUserIds.has(activePeer.id)) {
        peerStatus.textContent = "online";
        peerStatus.className = "peer-status online";
    } else {
        peerStatus.textContent = prefs.showOnline ? "offline" : "";
        peerStatus.className = "peer-status";
    }
    peerAvatar.innerHTML = `${escapeHtml(initial(activePeer.full_name))}${prefs.showOnline && onlineUserIds.has(activePeer.id) ? '<span class="online-dot"></span>' : ""}`;
}

function renderMessages(msgs) {
    messagesArea.innerHTML = "";
    if (!msgs.length) {
        messagesArea.innerHTML = `<div class="day-pill">Say hi to ${escapeHtml(activePeer.full_name)}! 👋</div>`;
        return;
    }
    msgs.forEach(appendMessage);
    scrollToBottom();
}

function appendMessage(msg) {
    const emptyPill = messagesArea.querySelector(".day-pill");
    if (emptyPill) emptyPill.remove();

    const isOut = msg.sender_id === currentUser.id;
    const row = document.createElement("div");
    row.className = `msg-row ${isOut ? "out" : "in"}`;
    row.dataset.msgId = msg.id;

    if (isOut) {
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "msg-del-btn";
        delBtn.title = "Delete message";
        delBtn.setAttribute("aria-label", "Delete message");
        delBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
        delBtn.addEventListener("click", () => openDeleteMsgModal(msg.id, msg.content));
        row.appendChild(delBtn);
    }

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    bubble.innerHTML = `
        <span>${escapeHtml(msg.content)}</span>
        <span class="msg-meta">${formatTime(msg.created_at)}${isOut && prefs.readReceipts ? " ✓✓" : ""}</span>
    `;
    row.appendChild(bubble);
    messagesArea.appendChild(row);
}

function scrollToBottom() {
    messagesArea.scrollTop = messagesArea.scrollHeight;
}

// WebSocket Connection
function connectWebSocket() {
    if (!token) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${location.host}/ws/chat?token=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);

    socket.onopen = () => {
        wsState.textContent = "Connected • Live";
    };

    socket.onclose = () => {
        wsState.textContent = "Reconnecting...";
        if (token) setTimeout(connectWebSocket, 2000);
    };

    socket.onmessage = (event) => {
        const msg = JSON.parse(event.data);

        if (msg.type === "connected") {
            onlineUserIds = new Set(msg.online_users || []);
            renderSidebar();
            updatePeerStatus();
        } else if (msg.type === "presence") {
            if (msg.is_online) onlineUserIds.add(msg.user_id);
            else onlineUserIds.delete(msg.user_id);
            renderSidebar();
            if (activePeer && activePeer.id === msg.user_id) updatePeerStatus();
        } else if (msg.type === "typing") {
            if (activeConversationId === msg.conversation_id && activePeer && msg.user_id === activePeer.id) {
                updatePeerStatus(msg.is_typing);
            }
        } else if (msg.type === "message") {
            const isIncoming = msg.sender_id !== currentUser.id;
            const isViewingThisChat =
                activeConversationId === msg.conversation_id && !document.hidden;

            // Update or reload sidebar conversation preview + unread counter
            let conv = conversations.find((c) => c.id === msg.conversation_id);
            if (conv) {
                conv.last_message = msg.content;
                conv.last_sender_id = msg.sender_id;
                conv.last_message_at = msg.created_at;
                if (isIncoming) {
                    if (isViewingThisChat) {
                        conv.unread_count = 0;
                        api(`/api/conversations/${msg.conversation_id}/read`, { method: "POST" }).catch(() => { });
                    } else {
                        conv.unread_count = Number(conv.unread_count || 0) + 1;
                    }
                }
            } else {
                loadSidebarData();
            }

            if (activeConversationId === msg.conversation_id) {
                appendMessage(msg);
                scrollToBottom();
                if (activePeer && msg.sender_id === activePeer.id) updatePeerStatus(false);
            }
            if (isIncoming) playMessageChime();
            renderSidebar();
        } else if (msg.type === "message_deleted") {
            const row = messagesArea.querySelector(`.msg-row[data-msg-id="${msg.message_id}"]`);
            if (row) {
                row.classList.add("removing");
                setTimeout(() => {
                    row.remove();
                    if (activeConversationId === msg.conversation_id && !messagesArea.querySelector(".msg-row")) {
                        messagesArea.innerHTML = `<div class="day-pill">No messages yet. Say hi! 👋</div>`;
                    }
                }, 180);
            }
            loadSidebarData();
        }
    };
}

// Sending messages
composerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const content = messageInput.value.trim();
    if (!content || !activeConversationId || !socket || socket.readyState !== WebSocket.OPEN) return;

    socket.send(JSON.stringify({
        type: "message",
        conversation_id: activeConversationId,
        content,
    }));
    messageInput.value = "";
    closeEmojiPicker();
    sendTyping(false);
});

messageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !prefs.enterSend && !e.ctrlKey) {
        e.preventDefault();
    }
});

// Typing indicator
function sendTyping(state) {
    if (!activeConversationId || !socket || socket.readyState !== WebSocket.OPEN) return;
    if (isSendingTyping === state) return;
    isSendingTyping = state;
    socket.send(JSON.stringify({
        type: "typing",
        conversation_id: activeConversationId,
        is_typing: state,
    }));
}

messageInput.addEventListener("input", () => {
    sendTyping(true);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => sendTyping(false), 1200);
});

// Auto-restore session if token exists in this tab
if (token && currentUser) {
    enterApp();
}
