import os
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api/messages", tags=["Media"])

UPLOAD_DIR = Path("static/uploads")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

MAX_BYTES = 15 * 1024 * 1024  # 15 MB limit
ALLOWED_IMAGE_EXT = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
ALLOWED_DOC_EXT = {
    ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
    ".txt", ".csv", ".zip", ".jpg", ".jpeg", ".png", ".webp", ".gif",
}

@router.post("/upload", status_code=status.HTTP_201_CREATED)
async def upload_media_message(
    conversation_id: int = Form(...),
    mode: str = Form("image"),          # "image" (Photo) or "file" (Document)
    caption: str = Form(""),
    file: UploadFile = File(...),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    if mode not in ("image", "file"):
        raise HTTPException(status_code=400, detail="Mode must be 'image' or 'file'.")

    original_name = os.path.basename(file.filename or "file")
    ext = Path(original_name).suffix.lower()

    if mode == "image" and ext not in ALLOWED_IMAGE_EXT:
        raise HTTPException(status_code=400, detail="Only JPG, PNG, GIF, or WEBP photos are allowed.")
    if mode == "file" and ext not in ALLOWED_DOC_EXT:
        raise HTTPException(status_code=400, detail=f"File type '{ext}' is not allowed.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=400, detail="File is too large (max 15 MB).")

    # Verify membership & group admin-only lock
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT user_id, role FROM conversation_members WHERE conversation_id = %s",
                (conversation_id,),
            )
            members = cur.fetchall()
            member_ids = [m["user_id"] for m in members]
            if uid not in member_ids:
                raise HTTPException(status_code=403, detail="Not a member of this conversation.")

            cur.execute("SELECT type, only_admins_send FROM conversations WHERE id = %s", (conversation_id,))
            conv = cur.fetchone()
            my_role = next((m["role"] for m in members if m["user_id"] == uid), "member")
            if conv and conv["type"] == "group" and conv["only_admins_send"] and my_role != "admin":
                raise HTTPException(status_code=403, detail="Only admins can send in this group.")

            # Save file with safe random UUID filename
            stored_name = f"{uuid.uuid4().hex}{ext}"
            (UPLOAD_DIR / stored_name).write_bytes(data)
            media_url = f"/static/uploads/{stored_name}"

            recipient_online = any(mid != uid and manager.is_online(mid) for mid in member_ids)
            cur.execute(
                """
                INSERT INTO messages
                    (conversation_id, sender_id, content, message_type, media_url, file_name, file_size, delivered_at)
                VALUES
                    (%s, %s, %s, %s, %s, %s, %s, CASE WHEN %s THEN CURRENT_TIMESTAMP ELSE NULL END)
                RETURNING id, conversation_id, sender_id, content, message_type,
                          media_url, file_name, file_size, created_at, delivered_at
                """,
                (
                    conversation_id, uid, caption.strip() or original_name, mode,
                    media_url, original_name, len(data), recipient_online,
                ),
            )
            saved = cur.fetchone()
        conn.commit()

    outbound = {
        "type": "message",
        "id": saved["id"],
        "conversation_id": saved["conversation_id"],
        "sender_id": saved["sender_id"],
        "sender_username": current_user["username"],
        "sender_name": current_user["full_name"],
        "content": saved["content"],
        "message_type": saved["message_type"],
        "media_url": saved["media_url"],
        "file_name": saved["file_name"],
        "file_size": saved["file_size"],
        "created_at": saved["created_at"].isoformat(),
        "delivered_at": saved["delivered_at"].isoformat() if saved["delivered_at"] else None,
        "is_read": False,
    }
    for mid in member_ids:
        await manager.send_to_user(mid, outbound)

    return outbound