(function () {
    const attachBtn = document.getElementById("attachBtn");
    const attachMenu = document.getElementById("attachMenu");
    const pickPhotoBtn = document.getElementById("pickPhotoBtn");
    const pickDocBtn = document.getElementById("pickDocBtn");
    const photoFileInput = document.getElementById("photoFileInput");
    const docFileInput = document.getElementById("docFileInput");
    const lightbox = document.getElementById("mediaLightbox");
    const lightboxImg = document.getElementById("lightboxImg");

    function closeAttachMenu() {
        attachMenu.classList.add("hidden");
    }

    attachBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        attachMenu.classList.toggle("hidden");
    });
    document.addEventListener("click", (e) => {
        if (!attachMenu.contains(e.target) && !attachBtn.contains(e.target)) closeAttachMenu();
    });

    pickPhotoBtn.addEventListener("click", () => {
        closeAttachMenu();
        photoFileInput.value = "";
        photoFileInput.click();
    });
    pickDocBtn.addEventListener("click", () => {
        closeAttachMenu();
        docFileInput.value = "";
        docFileInput.click();
    });

    async function uploadFile(file, mode) {
        if (!file || !activeConversationId || !token) return;
        const formData = new FormData();
        formData.append("conversation_id", activeConversationId);
        formData.append("mode", mode); // "image" or "file"
        formData.append("caption", messageInput.value.trim());
        formData.append("file", file);

        const res = await fetch("/api/messages/upload", {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            body: formData,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            alert(data.detail || "Upload failed");
            return;
        }
        messageInput.value = "";
        if (typeof saveDraft === "function") saveDraft(activeConversationId, "", true);
    }

    photoFileInput.addEventListener("change", () => {
        if (photoFileInput.files[0]) uploadFile(photoFileInput.files[0], "image");
    });
    docFileInput.addEventListener("change", () => {
        if (docFileInput.files[0]) uploadFile(docFileInput.files[0], "file");
    });

    function formatBytes(bytes) {
        if (!bytes) return "";
        if (bytes < 1024) return `${bytes} B`;
        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }

    window.GossifyMedia = {
        renderBubbleContent(msg, escapeFn) {
            if (msg.message_type === "image" && msg.media_url) {
                const cap = msg.content && msg.content !== msg.file_name
                    ? `<span class="msg-text">${escapeFn(msg.content)}</span>` : "";
                return `<div class="msg-photo-wrap">
                    <img src="${escapeFn(msg.media_url)}" class="msg-photo" alt="${escapeFn(msg.file_name || "Photo")}" onclick="window.GossifyMedia.openLightbox(this.src)">
                </div>${cap}`;
            }
            if (msg.message_type === "file" && msg.media_url) {
                const name = msg.file_name || msg.content || "Document";
                return `<a class="msg-doc-card" href="${escapeFn(msg.media_url)}" download="${escapeFn(name)}">
                    <span>📄</span>
                    <div class="msg-doc-meta">
                        <strong>${escapeFn(name)}</strong>
                        <small>${formatBytes(msg.file_size)} &bull; Click to download</small>
                    </div>
                </a>`;
            }
            return `<span class="msg-text">${escapeFn(msg.content)}</span>`;
        },
        openLightbox(src) {
            lightboxImg.src = src;
            lightbox.classList.remove("hidden");
        },
    };

    if (lightbox) {
        lightbox.addEventListener("click", () => lightbox.classList.add("hidden"));
    }
})();