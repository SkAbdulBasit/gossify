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
let activeConversationType = "direct";
let activeGroupMeta = null;
let activePeer = null;
let typingTimer = null;
let isSendingTyping = false;

// Elements
const authScreen = document.getElementById("authScreen");
const chatApp = document.getElementById("chatApp");
const authError = document.getElementById("authError");
const loginPanel = document.getElementById("loginPanel");
const loginForm = document.getElementById("loginForm");
const otpForm = document.getElementById("otpForm");
const modePasswordBtn = document.getElementById("modePasswordBtn");
const modeOtpBtn = document.getElementById("modeOtpBtn");
const otpIdentifier = document.getElementById("otpIdentifier");
const sendOtpBtn = document.getElementById("sendOtpBtn");
const otpDevBanner = document.getElementById("otpDevBanner");
const otpVerifySection = document.getElementById("otpVerifySection");
const otpCodeInput = document.getElementById("otpCodeInput");
const otpTimerText = document.getElementById("otpTimerText");
const resendOtpBtn = document.getElementById("resendOtpBtn");
const verifyOtpBtn = document.getElementById("verifyOtpBtn");
const registerForm = document.getElementById("registerForm");
const tabLogin = document.getElementById("tabLogin");
const tabRegister = document.getElementById("tabRegister");
let otpCountdownInterval = null;
let otpResendInterval = null;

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
const editMobile = document.getElementById("editMobile");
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

const editMsgModal = document.getElementById("editMsgModal");
const editMsgForm = document.getElementById("editMsgForm");
const editMsgInput = document.getElementById("editMsgInput");
const editMsgError = document.getElementById("editMsgError");
const closeEditMsgBtn = document.getElementById("closeEditMsgBtn");
const cancelEditMsgBtn = document.getElementById("cancelEditMsgBtn");
const saveEditMsgBtn = document.getElementById("saveEditMsgBtn");
const editEmojiBtn = document.getElementById("editEmojiBtn");
const editEmojiPicker = document.getElementById("editEmojiPicker");
const editEmojiTabs = document.getElementById("editEmojiTabs");
const editEmojiGrid = document.getElementById("editEmojiGrid");
let pendingEditMsgId = null;
let activeEditEmojiCat = 0;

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
    document.documentElement.dataset.theme = prefs.theme;
    document.documentElement.dataset.wallpaper = prefs.wallpaper;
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
const ciMobile = document.getElementById("ciMobile");
const ciLastSeen = document.getElementById("ciLastSeen");
const ciJoined = document.getElementById("ciJoined");
const ciTotalMsgs = document.getElementById("ciTotalMsgs");
const ciChatStarted = document.getElementById("ciChatStarted");
const ciCloseChatBtn = document.getElementById("ciCloseChatBtn");
const messagesArea = document.getElementById("messagesArea");
const composerForm = document.getElementById("composerForm");
const composerLocked = document.getElementById("composerLocked");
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
    if (activeConversationId) {
        saveDraft(activeConversationId, messageInput.value);
    }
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
    loginPanel.classList.remove("hidden");
    registerForm.classList.add("hidden");
    clearError();
});
tabRegister.addEventListener("click", () => {
    tabRegister.classList.add("active");
    tabLogin.classList.remove("active");
    registerForm.classList.remove("hidden");
    loginPanel.classList.add("hidden");
    clearError();
});

// Login Mode Switcher: Password vs OTP
modePasswordBtn.addEventListener("click", () => {
    modePasswordBtn.classList.add("active");
    modeOtpBtn.classList.remove("active");
    loginForm.classList.remove("hidden");
    otpForm.classList.add("hidden");
    clearError();
});
modeOtpBtn.addEventListener("click", () => {
    modeOtpBtn.classList.add("active");
    modePasswordBtn.classList.remove("active");
    otpForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    clearError();
    otpIdentifier.focus();
});

function startResendCooldown(seconds = 60) {
    clearInterval(otpResendInterval);
    let remaining = seconds;
    // Hide Send OTP & Resend OTP buttons while counting down
    sendOtpBtn.classList.add("hidden");
    resendOtpBtn.classList.add("hidden");

    const updateText = () => {
        if (remaining > 0) {
            otpTimerText.textContent = `Resend available in ${remaining}s`;
        } else {
            clearInterval(otpResendInterval);
            otpResendInterval = null;
            sendOtpBtn.classList.remove("hidden");
            resendOtpBtn.classList.remove("hidden");
            sendOtpBtn.textContent = "Send OTP";
            otpTimerText.textContent = "Didn't get OTP?";
        }
    };
    updateText();
    otpResendInterval = setInterval(() => {
        remaining--;
        updateText();
    }, 1000);
}

function startOtpTimer(seconds) {
    clearInterval(otpCountdownInterval);
    let remaining = seconds;
    otpCountdownInterval = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
            clearInterval(otpCountdownInterval);
            otpTimerText.textContent = "OTP expired — resend below";
        }
    }, 1000);
}

async function requestOtp() {
    clearError();
    const idVal = otpIdentifier.value.trim();
    if (!idVal) {
        showError("Enter your mobile number or username first.");
        otpIdentifier.focus();
        return;
    }
    sendOtpBtn.disabled = true;
    resendOtpBtn.disabled = true;
    sendOtpBtn.textContent = "Sending...";
    try {
        const data = await api("/api/auth/otp/send", {
            method: "POST",
            body: JSON.stringify({ identifier: idVal }),
        });
        otpVerifySection.classList.remove("hidden");
        if (data.dev_otp) {
            otpDevBanner.innerHTML = `${escapeHtml(data.message)}<br>Dev Mode OTP: <strong>${escapeHtml(data.dev_otp)}</strong>`;
            otpDevBanner.classList.remove("hidden");
        } else {
            otpDevBanner.textContent = data.message;
            otpDevBanner.classList.remove("hidden");
        }
        startOtpTimer(data.expires_in_seconds || 300);
        startResendCooldown(data.resend_in_seconds || 60);
        otpCodeInput.value = "";
        otpCodeInput.focus();
    } catch (err) {
        showError(err.message);
        const waitMatch = err.message.match(/(\d+)s/);
        if (waitMatch) {
            startResendCooldown(Number(waitMatch[1]));
        }
    } finally {
        sendOtpBtn.disabled = false;
        resendOtpBtn.disabled = false;
        sendOtpBtn.textContent = "Send OTP";
    }
}

sendOtpBtn.addEventListener("click", requestOtp);
resendOtpBtn.addEventListener("click", requestOtp);

otpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearError();
    const idVal = otpIdentifier.value.trim();
    const code = otpCodeInput.value.trim();
    if (!idVal || !code) {
        showError("Enter both your mobile/username and 6-digit OTP.");
        return;
    }
    verifyOtpBtn.disabled = true;
    verifyOtpBtn.textContent = "Verifying...";
    try {
        const data = await api("/api/auth/otp/verify", {
            method: "POST",
            body: JSON.stringify({ identifier: idVal, otp: code }),
        });
        clearInterval(otpCountdownInterval);
        clearInterval(otpResendInterval);
        saveSession(data);
        enterApp();
    } catch (err) {
        showError(err.message);
    } finally {
        verifyOtpBtn.disabled = false;
        verifyOtpBtn.textContent = "Verify & Sign In";
    }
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
                mobile_no: document.getElementById("regMobile").value.trim(),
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
    document.documentElement.classList.add("has-session");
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
    if (activeConversationType === "group" && window.GossifyGroups) {
        window.GossifyGroups.openInfo(activeConversationId);
        return;
    }
    if (!activePeer) return;
    if (window.GossifyGroups) window.GossifyGroups.closeInfo();
    chatApp.classList.add("with-info");
    contactInfoDrawer.classList.remove("hidden");

    // Instant preview before API response
    ciAvatar.innerHTML = `${escapeHtml(initial(activePeer.full_name))}${prefs.showOnline && onlineUserIds.has(activePeer.id) ? '<span class="online-dot"></span>' : ""}`;
    ciFullName.textContent = activePeer.full_name;
    ciUsername.textContent = `@${activePeer.username}`;
    ciMobile.textContent = activePeer.mobile_no || "Loading...";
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
        ciMobile.textContent = p.mobile_no || "—";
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

const draftsByConv = new Map();
let draftSaveTimer = null;

function getDraft(convId) {
    return draftsByConv.get(Number(convId)) || "";
}

function persistDraftToDb(convId, text) {
    if (!convId || !token) return;
    api(`/api/conversations/${convId}/draft`, {
        method: "PUT",
        body: JSON.stringify({ content: text || "" }),
    }).catch(() => { });
}

function saveDraft(convId, text, immediate = false) {
    const id = Number(convId);
    if (!id) return;
    const clean = text && text.trim().length > 0 ? text : "";
    if (clean) draftsByConv.set(id, clean);
    else draftsByConv.delete(id);

    const conv = conversations.find((c) => Number(c.id) === id);
    if (conv) conv.draft_content = clean;

    clearTimeout(draftSaveTimer);
    if (immediate) {
        persistDraftToDb(id, clean);
    } else {
        draftSaveTimer = setTimeout(() => persistDraftToDb(id, clean), 300);
    }
}

function applyComposerLockState(onlyAdminsSend, myRole) {
    const locked = activeConversationType === "group" && Boolean(onlyAdminsSend) && myRole !== "admin";
    composerForm.classList.toggle("hidden", locked);
    composerLocked.classList.toggle("hidden", !locked);
}

let suppressHashUpdate = false;

function closeActiveChat() {
    if (!activeConversationId) return;
    saveDraft(activeConversationId, messageInput.value, true);
    closeEmojiPicker();
    closeContactInfo();
    if (window.GossifyGroups) window.GossifyGroups.closeInfo();
    if (window.GossifyScheduler) window.GossifyScheduler.onChatClosed();
    sendTyping(false);
    activeConversationId = null;
    activeConversationType = "direct";
    activeGroupMeta = null;
    activePeer = null;
    composerForm.classList.remove("hidden");
    composerLocked.classList.add("hidden");
    chatActive.classList.add("hidden");
    chatEmpty.classList.remove("hidden");
    chatApp.classList.remove("chat-open");
    messageInput.value = "";
    if (!suppressHashUpdate && location.hash !== "#chats") {
        history.replaceState({ gossifyRoute: "chats" }, "", "#chats");
    }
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

function renderEditEmojiPicker() {
    editEmojiTabs.innerHTML = "";
    EMOJI_CATEGORIES.forEach((cat, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `emoji-tab ${idx === activeEditEmojiCat ? "active" : ""}`;
        btn.title = cat.name;
        btn.textContent = cat.icon;
        btn.addEventListener("click", () => {
            activeEditEmojiCat = idx;
            renderEditEmojiPicker();
        });
        editEmojiTabs.appendChild(btn);
    });

    editEmojiGrid.innerHTML = "";
    EMOJI_CATEGORIES[activeEditEmojiCat].items.forEach((emoji) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "emoji-item";
        btn.textContent = emoji;
        btn.addEventListener("click", () => {
            const start = editMsgInput.selectionStart ?? editMsgInput.value.length;
            const end = editMsgInput.selectionEnd ?? editMsgInput.value.length;
            const val = editMsgInput.value;
            editMsgInput.value = val.slice(0, start) + emoji + val.slice(end);
            const pos = start + emoji.length;
            editMsgInput.focus();
            editMsgInput.setSelectionRange(pos, pos);
        });
        editEmojiGrid.appendChild(btn);
    });
}

function closeEditEmojiPicker() {
    editEmojiPicker.classList.add("hidden");
    editEmojiBtn.classList.remove("open");
}

editEmojiBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isHidden = editEmojiPicker.classList.contains("hidden");
    if (isHidden) {
        renderEditEmojiPicker();
        editEmojiPicker.classList.remove("hidden");
        editEmojiBtn.classList.add("open");
    } else {
        closeEditEmojiPicker();
    }
});

document.addEventListener("click", (e) => {
    if (!editEmojiPicker.contains(e.target) && !editEmojiBtn.contains(e.target)) {
        closeEditEmojiPicker();
    }
});

function openEditMsgModal(msgId, currentText) {
    pendingEditMsgId = msgId;
    editMsgError.classList.add("hidden");
    closeEditEmojiPicker();
    editMsgInput.value = currentText;
    editMsgModal.classList.remove("hidden");
    setTimeout(() => {
        editMsgInput.focus();
        editMsgInput.select();
    }, 20);
}

function closeEditMsgModal() {
    closeEditEmojiPicker();
    pendingEditMsgId = null;
    editMsgModal.classList.add("hidden");
}

closeEditMsgBtn.addEventListener("click", closeEditMsgModal);
cancelEditMsgBtn.addEventListener("click", closeEditMsgModal);
editMsgModal.addEventListener("click", (e) => {
    if (e.target === editMsgModal) closeEditMsgModal();
});
editMsgForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!pendingEditMsgId) return;
    const text = editMsgInput.value.trim();
    if (!text) {
        editMsgError.textContent = "Message cannot be empty.";
        editMsgError.classList.remove("hidden");
        return;
    }
    editMsgError.classList.add("hidden");
    saveEditMsgBtn.disabled = true;
    saveEditMsgBtn.textContent = "Saving...";
    try {
        await api(`/api/messages/${pendingEditMsgId}`, {
            method: "PUT",
            body: JSON.stringify({ content: text }),
        });
        closeEditMsgModal();
    } catch (err) {
        editMsgError.textContent = err.message;
        editMsgError.classList.remove("hidden");
    } finally {
        saveEditMsgBtn.disabled = false;
        saveEditMsgBtn.textContent = "Save Message";
    }
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
        if (!editEmojiPicker.classList.contains("hidden")) {
            closeEditEmojiPicker();
        } else if (leaveSiteModal && !leaveSiteModal.classList.contains("hidden")) {
            closeLeaveSiteModal();
        } else if (!emojiPicker.classList.contains("hidden")) {
            closeEmojiPicker();
        } else if (!profileDropdown.classList.contains("hidden")) {
            closeProfileMenu();
        } else if (!editProfileModal.classList.contains("hidden")) {
            closeEditProfileModal();
        } else if (!editMsgModal.classList.contains("hidden")) {
            closeEditMsgModal();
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
    meName.textContent = "Gossify";
    settingsAvatar.textContent = initial(currentUser.full_name);
    settingsFullName.textContent = currentUser.full_name;
    settingsUsername.textContent = `@${currentUser.username}`;
    settingsEmail.textContent = currentUser.mobile_no || currentUser.email || "";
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
    editMobile.value = currentUser.mobile_no || "";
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
                mobile_no: editMobile.value.trim(),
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
    draftsByConv.clear();
    clearTimeout(draftSaveTimer);
    sessionStorage.removeItem("gossify_token");
    sessionStorage.removeItem("gossify_user");
    document.documentElement.classList.remove("has-session");
    chatApp.classList.add("hidden");
    authScreen.classList.remove("hidden");
    chatEmpty.classList.remove("hidden");
    chatActive.classList.add("hidden");
    if (window.GossifyContacts) window.GossifyContacts.onLogout();
}

const leaveSiteModal = document.getElementById("leaveSiteModal");
const stayHereBtn = document.getElementById("stayHereBtn");
const confirmLeaveBtn = document.getElementById("confirmLeaveBtn");
let allowExitGossify = false;

function closeLeaveSiteModal() {
    if (leaveSiteModal) leaveSiteModal.classList.add("hidden");
}

if (stayHereBtn) {
    stayHereBtn.addEventListener("click", () => {
        closeLeaveSiteModal();
        history.pushState({ gossifyRoute: "chats" }, "", "#chats");
    });
}
if (leaveSiteModal) {
    leaveSiteModal.addEventListener("click", (e) => {
        if (e.target === leaveSiteModal) {
            closeLeaveSiteModal();
            history.pushState({ gossifyRoute: "chats" }, "", "#chats");
        }
    });
}
if (confirmLeaveBtn) {
    confirmLeaveBtn.addEventListener("click", () => {
        allowExitGossify = true;
        closeLeaveSiteModal();
        history.go(-2);
    });
}

// =========================================================
// Real URL Hash Routing (#chats, #chat/<id>, #group/<id>)
// Browser Back naturally navigates between real app screens,
// and shows the "Leave Gossify?" warning on the final Back!
// =========================================================
function applyHashRoute() {
    if (!currentUser || allowExitGossify) return;
    const h = (location.hash || "").trim();

    if (h.startsWith("#chat/")) {
        closeLeaveSiteModal();
        const uid = Number(h.replace("#chat/", ""));
        const user = allUsers.find((u) => u.id === uid);
        if (user && !(activeConversationType === "direct" && activePeer && activePeer.id === uid)) {
            suppressHashUpdate = true;
            openChatWith(user).finally(() => { suppressHashUpdate = false; });
        }
        return;
    }

    if (h.startsWith("#group/")) {
        closeLeaveSiteModal();
        const gid = Number(h.replace("#group/", ""));
        if (gid && !(activeConversationType === "group" && activeConversationId === gid)) {
            suppressHashUpdate = true;
            openGroupChat(gid).catch(() => { location.hash = "#chats"; }).finally(() => { suppressHashUpdate = false; });
        }
        return;
    }

    if (h === "#chats") {
        closeLeaveSiteModal();
        if (activeConversationId) {
            suppressHashUpdate = true;
            closeActiveChat();
            suppressHashUpdate = false;
        }
        return;
    }

    // Back stepped off the final "#chats" screen -> show "Leave Gossify?" warning!
    if (h === "#exit" || h === "") {
        if (activeConversationId) {
            suppressHashUpdate = true;
            closeActiveChat();
            suppressHashUpdate = false;
        }
        history.pushState({ gossifyRoute: "chats" }, "", "#chats");
        if (leaveSiteModal) leaveSiteModal.classList.remove("hidden");
    }
}

window.addEventListener("hashchange", applyHashRoute);

// Extra native warning if user tries to close tab/reload with unsent message
window.addEventListener("beforeunload", (e) => {
    if (currentUser && messageInput && messageInput.value.trim().length > 0) {
        e.preventDefault();
        e.returnValue = "";
    }
});

// =========================================================
// PWA Service Worker + Standalone Install Prompt
// =========================================================
let deferredInstallPrompt = null;
const rowInstallApp = document.getElementById("rowInstallApp");

if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("/sw.js").catch(() => { });
    });
}

window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (rowInstallApp) rowInstallApp.classList.remove("hidden");
});

if (rowInstallApp) {
    rowInstallApp.addEventListener("click", async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        rowInstallApp.classList.add("hidden");
    });
}

// App Init
async function enterApp() {
    authScreen.classList.add("hidden");
    chatApp.classList.remove("hidden");
    allowExitGossify = false;
    syncUserUI();
    await loadSidebarData();
    connectWebSocket();
    if (!location.hash || location.hash === "#exit") {
        history.replaceState({ gossifyRoute: "exit" }, "", "#exit");
        history.pushState({ gossifyRoute: "chats" }, "", "#chats");
    } else if (location.hash === "#chats") {
        history.replaceState({ gossifyRoute: "exit" }, "", "#exit");
        history.pushState({ gossifyRoute: "chats" }, "", "#chats");
    } else {
        applyHashRoute();
    }
    if (window.GossifyContacts) window.GossifyContacts.onLogin(currentUser);
}

async function loadSidebarData() {
    try {
        const [users, convs] = await Promise.all([
            api("/api/users"),
            api("/api/conversations"),
        ]);
        allUsers = users;
        conversations = convs;
        draftsByConv.clear();
        convs.forEach((c) => {
            if (c.draft_content && c.draft_content.trim()) {
                draftsByConv.set(Number(c.id), c.draft_content);
            }
        });
        users.forEach((u) => {
            if (u.is_online) onlineUserIds.add(u.id);
        });
        renderSidebar();
    } catch (err) {
        if (err.message.toLowerCase().includes("token")) logout();
    }
}

contactSearch.addEventListener("input", renderSidebar);

const chatFilterTabs = document.getElementById("chatFilterTabs");
const unreadTabCount = document.getElementById("unreadTabCount");
const groupsTabCount = document.getElementById("groupsTabCount");
let activeSidebarTab = "all"; // "all" | "unread" | "groups"

if (chatFilterTabs) {
    chatFilterTabs.querySelectorAll(".chat-filter-tab").forEach((btn) => {
        btn.addEventListener("click", () => {
            activeSidebarTab = btn.dataset.filter || "all";
            chatFilterTabs.querySelectorAll(".chat-filter-tab").forEach((b) => {
                const isActive = b === btn;
                b.classList.toggle("active", isActive);
                b.setAttribute("aria-selected", isActive ? "true" : "false");
            });
            renderSidebar();
        });
    });
}

const BASE_TITLE = "Gossify — Real-Time Chat";

function updatePageTitle() {
    const totalUnread = conversations.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
    document.title = totalUnread > 0 ? `(${totalUnread}) ${BASE_TITLE}` : BASE_TITLE;
}

function renderSidebar() {
    updatePageTitle();
    const q = contactSearch.value.trim().toLowerCase();
    const convByPeer = new Map();
    const groupConvs = [];
    let unreadChatsCount = 0;
    conversations.forEach((c) => {
        if (Number(c.unread_count || 0) > 0) unreadChatsCount += 1;
        if (c.type === "group") groupConvs.push(c);
        else if (c.peer_id) convByPeer.set(c.peer_id, c);
    });

    if (unreadTabCount) {
        unreadTabCount.textContent = unreadChatsCount > 99 ? "99+" : String(unreadChatsCount);
        unreadTabCount.classList.toggle("hidden", unreadChatsCount === 0);
    }
    if (groupsTabCount) {
        groupsTabCount.textContent = groupConvs.length > 99 ? "99+" : String(groupConvs.length);
        groupsTabCount.classList.toggle("hidden", groupConvs.length === 0);
    }

    const searchGroups = groupConvs.filter((g) =>
        (g.title || "").toLowerCase().includes(q)
    );

    const searchUsers = allUsers.filter(
        (u) =>
            u.full_name.toLowerCase().includes(q) ||
            u.username.toLowerCase().includes(q)
    );

    let filteredGroups = searchGroups;
    let filtered = searchUsers;
    if (activeSidebarTab === "unread") {
        filteredGroups = searchGroups.filter((g) => Number(g.unread_count || 0) > 0);
        filtered = searchUsers.filter((u) => {
            const c = convByPeer.get(u.id);
            return c && Number(c.unread_count || 0) > 0;
        });
    } else if (activeSidebarTab === "groups") {
        filtered = [];
    }

    let html = "";

    // Groups section
    if (filteredGroups.length) {
        html += `<div class="contact-section">Groups (${filteredGroups.length})</div>`;
        filteredGroups.forEach((g) => {
            const unread = Number(g.unread_count || 0);
            const draftText = getDraft(g.id).trim();
            const isActive = activeConversationType === "group" && activeConversationId === g.id;
            const previewHtml = draftText && !isActive
                ? `<span class="draft-label">Draft:</span> ${escapeHtml(draftText)}`
                : escapeHtml(g.last_message || `${g.member_count || 1} members`);
            const timeText = g.last_message_at ? formatTime(g.last_message_at) : "";
            html += `
                <div class="contact-item group-item ${isActive ? "active" : ""}" data-group-id="${g.id}">
                    <div class="avatar group-avatar">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
                            <circle cx="9" cy="7" r="4"/>
                            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
                            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
                        </svg>
                    </div>
                    <div class="contact-meta">
                        <div class="contact-top">
                            <strong>${escapeHtml(g.title || "Group")}<span class="group-pill">${g.member_count || 1}</span></strong>
                            <time class="${unread > 0 ? "unread" : ""}">${escapeHtml(timeText)}</time>
                        </div>
                        <div class="contact-bottom">
                            <div class="contact-preview ${unread > 0 ? "unread" : ""}">${previewHtml}</div>
                            ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
                        </div>
                    </div>
                </div>
            `;
        });
    }

    if (!filtered.length && !filteredGroups.length) {
        const emptyMsg = activeSidebarTab === "unread"
            ? "No unread messages"
            : activeSidebarTab === "groups"
                ? "No groups yet"
                : "No chats found";
        contactList.innerHTML = `<div class="contact-section">${emptyMsg}</div>`;
        return;
    }

    if (filtered.length) {
        html += `<div class="contact-section">Chats &amp; Contacts (${filtered.length})</div>`;
    }
    filtered.forEach((u) => {
        const conv = convByPeer.get(u.id);
        const unread = conv ? Number(conv.unread_count || 0) : 0;
        const draftText = conv ? getDraft(conv.id).trim() : "";
        const isOnline = prefs.showOnline && onlineUserIds.has(u.id);
        const isActive = activeConversationType === "direct" && activePeer && activePeer.id === u.id;
        const previewHtml = draftText && !isActive
            ? `<span class="draft-label">Draft:</span> ${escapeHtml(draftText)}`
            : escapeHtml(
                conv && conv.last_message
                    ? (conv.last_sender_id === currentUser.id ? `You: ${conv.last_message}` : conv.last_message)
                    : (isOnline ? "Online now — tap to chat" : `@${u.username}`)
            );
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
                            ${previewHtml}
                        </div>
                        ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? "99+" : unread}</span>` : ""}
                    </div>
                </div>
            </div>
        `;
    });

    contactList.innerHTML = html;
    contactList.querySelectorAll(".group-item").forEach((el) => {
        el.addEventListener("click", () => {
            openGroupChat(Number(el.dataset.groupId));
        });
    });
    contactList.querySelectorAll(".contact-item:not(.group-item)").forEach((el) => {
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

async function openGroupChat(groupId) {
    if (activeConversationId) {
        saveDraft(activeConversationId, messageInput.value, true);
    }
    const g = await api(`/api/groups/${groupId}`);
    activeConversationId = g.id;
    activeConversationType = "group";
    activeGroupMeta = g;
    activePeer = null;

    const conv = conversations.find((c) => c.id === g.id);
    if (conv) conv.unread_count = 0;

    const savedDraft = getDraft(g.id);
    messageInput.value = savedDraft;

    contactInfoDrawer.classList.add("hidden");
    chatEmpty.classList.add("hidden");
    chatActive.classList.remove("hidden");
    chatApp.classList.add("chat-open");
    peerAvatar.innerHTML = `<svg style="width:20px;height:20px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`;
    peerAvatar.classList.add("group-avatar");
    peerName.textContent = g.title;
    peerStatus.textContent = `${g.member_count} member${g.member_count === 1 ? "" : "s"} • tap for group info`;
    peerStatus.className = "peer-status";
    applyComposerLockState(g.only_admins_send, g.my_role);
    renderSidebar();

    if (!suppressHashUpdate && location.hash !== `#group/${g.id}`) {
        if (activeConversationId && location.hash === "#chats") {
            history.pushState({ gossifyRoute: "group", id: g.id }, "", `#group/${g.id}`);
        } else {
            history.replaceState({ gossifyRoute: "group", id: g.id }, "", `#group/${g.id}`);
        }
    }

    const msgs = await api(`/api/conversations/${g.id}/messages`);
    renderMessages(msgs);
    if (window.GossifyScheduler) window.GossifyScheduler.refresh(g.id);
    if (window.GossifyGroups && window.GossifyGroups.isInfoOpen()) {
        window.GossifyGroups.openInfo(g.id);
    }
    if (!composerForm.classList.contains("hidden") && window.innerWidth > 780) {
        messageInput.focus();
    }
}

async function openChatWith(user) {
    // Save any unsent draft from the previously open chat before switching
    if (activeConversationId) {
        saveDraft(activeConversationId, messageInput.value, true);
    }
    activeConversationType = "direct";
    activeGroupMeta = null;
    peerAvatar.classList.remove("group-avatar");
    composerForm.classList.remove("hidden");
    composerLocked.classList.add("hidden");
    if (window.GossifyGroups) window.GossifyGroups.closeInfo();
    activePeer = user;
    const data = await api(`/api/conversations/direct/${user.id}`, { method: "POST" });
    activeConversationId = data.conversation_id;

    // Reset unread badge immediately on open
    const conv = conversations.find((c) => c.id === activeConversationId);
    if (conv) conv.unread_count = 0;

    // Restore saved draft (if any) into the composer
    const savedDraft = getDraft(activeConversationId);
    messageInput.value = savedDraft;

    chatEmpty.classList.add("hidden");
    chatActive.classList.remove("hidden");
    chatApp.classList.add("chat-open");
    peerAvatar.innerHTML = `${escapeHtml(initial(user.full_name))}${prefs.showOnline && onlineUserIds.has(user.id) ? '<span class="online-dot"></span>' : ""}`;
    peerName.textContent = user.full_name;
    updatePeerStatus();
    renderSidebar();

    if (!suppressHashUpdate && location.hash !== `#chat/${user.id}`) {
        if (activeConversationId && location.hash === "#chats") {
            history.pushState({ gossifyRoute: "chat", id: user.id }, "", `#chat/${user.id}`);
        } else {
            history.replaceState({ gossifyRoute: "chat", id: user.id }, "", `#chat/${user.id}`);
        }
    }

    const msgs = await api(`/api/conversations/${activeConversationId}/messages`);
    renderMessages(msgs);
    if (window.GossifyScheduler) window.GossifyScheduler.refresh(activeConversationId);
    if (!contactInfoDrawer.classList.contains("hidden")) {
        openContactInfo();
    }
    if (window.innerWidth > 780) {
        messageInput.focus();
        if (savedDraft) {
            const len = messageInput.value.length;
            messageInput.setSelectionRange(len, len);
        }
    }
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

function renderTickHtml(msg) {
    if (msg.sender_id !== currentUser.id) return "";
    if (!prefs.readReceipts) {
        return `<span class="msg-tick sent" title="Sent">✓</span>`;
    }
    if (msg.is_read) {
        return `<span class="msg-tick read" title="Read">✓✓</span>`;
    }
    if (msg.delivered_at) {
        return `<span class="msg-tick delivered" title="Delivered">✓✓</span>`;
    }
    return `<span class="msg-tick sent" title="Sent (recipient offline)">✓</span>`;
}

function appendMessage(msg) {
    const emptyPill = messagesArea.querySelector(".day-pill");
    if (emptyPill) emptyPill.remove();

    const isOut = msg.sender_id === currentUser.id;
    const row = document.createElement("div");
    row.className = `msg-row ${isOut ? "out" : "in"}`;
    row.dataset.msgId = msg.id;
    row.dataset.content = msg.content;

    if (isOut) {
        const actions = document.createElement("div");
        actions.className = "msg-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "msg-act-btn edit";
        editBtn.title = "Edit message";
        editBtn.setAttribute("aria-label", "Edit message");
        editBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
        editBtn.addEventListener("click", () => openEditMsgModal(msg.id, row.dataset.content));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "msg-act-btn delete";
        delBtn.title = "Delete message";
        delBtn.setAttribute("aria-label", "Delete message");
        delBtn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>`;
        delBtn.addEventListener("click", () => openDeleteMsgModal(msg.id, row.dataset.content));

        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
        row.appendChild(actions);
    }

    const bubble = document.createElement("div");
    bubble.className = "msg-bubble";
    const senderLabel = (activeConversationType === "group" && !isOut && msg.sender_name)
        ? `<span class="msg-sender-name">${escapeHtml(msg.sender_name)}</span>`
        : "";
    const editedHtml = msg.edited_at ? `<span class="msg-edited-tag">edited</span>` : "";
    bubble.innerHTML = `
        ${senderLabel}
        ${window.GossifyMedia ? window.GossifyMedia.renderBubbleContent(msg, escapeHtml) : `<span class="msg-text">${escapeHtml(msg.content)}</span>`}
        <span class="msg-meta">${editedHtml}${formatTime(msg.created_at)}${renderTickHtml(msg)}</span>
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
        if (wsState) wsState.textContent = "Connected • Live";
    };

    socket.onclose = () => {
        if (wsState) wsState.textContent = "Reconnecting...";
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
            if (activeConversationId === msg.conversation_id) {
                if (activeConversationType === "group") {
                    peerStatus.textContent = msg.is_typing
                        ? `${msg.full_name} is typing...`
                        : `${(activeGroupMeta && activeGroupMeta.member_count) || ""} members • tap for group info`;
                    peerStatus.className = msg.is_typing ? "peer-status typing" : "peer-status";
                } else if (activePeer && msg.user_id === activePeer.id) {
                    updatePeerStatus(msg.is_typing);
                }
            }
        } else if (msg.type === "group_updated") {
            loadSidebarData().then(async () => {
                if (activeConversationType === "group" && activeConversationId === msg.conversation_id) {
                    try {
                        const g = await api(`/api/groups/${msg.conversation_id}`);
                        activeGroupMeta = g;
                        peerName.textContent = g.title;
                        peerStatus.textContent = `${g.member_count} member${g.member_count === 1 ? "" : "s"} • tap for group info`;
                        applyComposerLockState(g.only_admins_send, g.my_role);
                        if (window.GossifyGroups && window.GossifyGroups.isInfoOpen()) {
                            window.GossifyGroups.openInfo(g.id);
                        }
                    } catch (_) {
                        // Current user was removed from this group
                        closeActiveChat();
                    }
                }
            });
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
        } else if (msg.type === "messages_delivered") {
            if (activeConversationId === msg.conversation_id) {
                (msg.message_ids || []).forEach((mid) => {
                    const tick = messagesArea.querySelector(`.msg-row.out[data-msg-id="${mid}"] .msg-tick`);
                    if (tick && tick.classList.contains("sent") && prefs.readReceipts) {
                        tick.textContent = "✓✓";
                        tick.className = "msg-tick delivered";
                        tick.title = "Delivered";
                    }
                });
            }
        } else if (msg.type === "messages_read") {
            if (activeConversationId === msg.conversation_id && prefs.readReceipts) {
                const maxReadId = Number(msg.last_read_message_id || 0);
                messagesArea.querySelectorAll(".msg-row.out").forEach((row) => {
                    if (Number(row.dataset.msgId) <= maxReadId) {
                        const tick = row.querySelector(".msg-tick");
                        if (tick) {
                            tick.textContent = "✓✓";
                            tick.className = "msg-tick read";
                            tick.title = "Read";
                        }
                    }
                });
            }
        } else if (msg.type === "message_edited") {
            const row = messagesArea.querySelector(`.msg-row[data-msg-id="${msg.message_id}"]`);
            if (row) {
                row.dataset.content = msg.content;
                const textEl = row.querySelector(".msg-text");
                if (textEl) textEl.textContent = msg.content;
                const metaEl = row.querySelector(".msg-meta");
                if (metaEl && !metaEl.querySelector(".msg-edited-tag")) {
                    const tag = document.createElement("span");
                    tag.className = "msg-edited-tag";
                    tag.textContent = "edited";
                    metaEl.prepend(tag);
                }
            }
            loadSidebarData();
        } else if (msg.type === "scheduled_sent") {
            if (window.GossifyScheduler) window.GossifyScheduler.onScheduledSent(msg.conversation_id);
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
    saveDraft(activeConversationId, "", true);
    closeEmojiPicker();
    sendTyping(false);
    renderSidebar();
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
    if (activeConversationId) {
        saveDraft(activeConversationId, messageInput.value);
    }
    sendTyping(true);
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => sendTyping(false), 1200);
});

// Auto-restore session if token exists in this tab
if (token && currentUser) {
    enterApp();
}
