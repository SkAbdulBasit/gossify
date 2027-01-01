from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api", tags=["Chats"])


class EditMessageRequest(BaseModel):
    content: str


class DraftRequest(BaseModel):
    content: str


def _ensure_member(cur, conversation_id: int, user_id: int) -> None:
    cur.execute(
        "SELECT 1 FROM conversation_members WHERE conversation_id = %s AND user_id = %s",
        (conversation_id, user_id),
    )
    if not cur.fetchone():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this conversation.",
        )


@router.get("/users")
def list_users(current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT u.id, u.username, u.email, u.mobile_no,
                       COALESCE(uc.display_name, u.full_name) AS full_name,
                       u.full_name AS account_name,
                       u.avatar_url, u.last_seen
                FROM users u
                LEFT JOIN user_contacts uc
                    ON uc.owner_id = %s AND uc.contact_user_id = u.id
                WHERE u.id <> %s
                ORDER BY LOWER(COALESCE(uc.display_name, u.full_name)) ASC
                """,
                (uid, uid),
            )
            users = cur.fetchall()

    for u in users:
        u["is_online"] = manager.is_online(u["id"])
    return users


@router.get("/users/{target_user_id}/profile")
def get_user_profile(target_user_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, username, email, mobile_no, full_name, avatar_url, last_seen, created_at
                FROM users
                WHERE id = %s
                """,
                (target_user_id,),
            )
            user = cur.fetchone()
            if not user:
                raise HTTPException(status_code=404, detail="User not found.")

            cur.execute(
                """
                SELECT COUNT(m.id) AS total_messages, MIN(m.created_at) AS first_message_at
                FROM conversations c
                JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = %s
                JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = %s
                LEFT JOIN messages m ON m.conversation_id = c.id
                WHERE c.type = 'direct'
                """,
                (current_user["id"], target_user_id),
            )
            stats = cur.fetchone()

    user["is_online"] = manager.is_online(user["id"])
    user["total_messages"] = stats["total_messages"] if stats else 0
    user["first_message_at"] = stats["first_message_at"] if stats else None
    return user


@router.get("/conversations")
def list_conversations(current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    c.id,
                    c.type,
                    c.title,
                    c.description,
                    c.invite_code,
                    c.only_admins_send,
                    me.role AS my_role,
                    (SELECT COUNT(*) FROM conversation_members cmc WHERE cmc.conversation_id = c.id) AS member_count,
                    peer.id AS peer_id,
                    peer.username AS peer_username,
                    COALESCE(puc.display_name, peer.full_name) AS peer_name,
                    peer.last_seen AS peer_last_seen,
                    lm.content AS last_message,
                    lm.sender_id AS last_sender_id,
                    lm.created_at AS last_message_at,
                    COALESCE(d.content, '') AS draft_content,
                    (
                        SELECT COUNT(*)
                        FROM messages umsg
                        WHERE umsg.conversation_id = c.id
                          AND umsg.sender_id <> %s
                          AND umsg.id > me.last_read_message_id
                    ) AS unread_count
                FROM conversations c
                JOIN conversation_members me
                    ON me.conversation_id = c.id AND me.user_id = %s
                LEFT JOIN message_drafts d
                    ON d.conversation_id = c.id AND d.user_id = %s
                LEFT JOIN conversation_members pm
                    ON pm.conversation_id = c.id AND pm.user_id <> %s AND c.type = 'direct'
                LEFT JOIN users peer
                    ON peer.id = pm.user_id
                LEFT JOIN user_contacts puc
                    ON puc.owner_id = %s AND puc.contact_user_id = peer.id
                LEFT JOIN LATERAL (
                    SELECT content, sender_id, created_at
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) lm ON TRUE
                ORDER BY COALESCE(lm.created_at, c.created_at) DESC
                """,
                (uid, uid, uid, uid, uid),
            )
            rows = cur.fetchall()

    for r in rows:
        r["peer_online"] = manager.is_online(r["peer_id"]) if r.get("peer_id") else False
    return rows


@router.post("/conversations/direct/{target_user_id}")
def get_or_create_direct(target_user_id: int, current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    if target_user_id == uid:
        raise HTTPException(status_code=400, detail="Cannot start a chat with yourself.")

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, username, full_name, last_seen FROM users WHERE id = %s",
                (target_user_id,),
            )
            target = cur.fetchone()
            if not target:
                raise HTTPException(status_code=404, detail="User not found.")

            cur.execute(
                """
                SELECT c.id
                FROM conversations c
                JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = %s
                JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = %s
                WHERE c.type = 'direct'
                LIMIT 1
                """,
                (uid, target_user_id),
            )
            existing = cur.fetchone()

            if existing:
                conv_id = existing["id"]
            else:
                cur.execute(
                    "INSERT INTO conversations (type, created_by) VALUES ('direct', %s) RETURNING id",
                    (uid,),
                )
                conv_id = cur.fetchone()["id"]
                cur.execute(
                    """
                    INSERT INTO conversation_members (conversation_id, user_id, role)
                    VALUES (%s, %s, 'member'), (%s, %s, 'member')
                    """,
                    (conv_id, uid, conv_id, target_user_id),
                )
        conn.commit()

    target["is_online"] = manager.is_online(target["id"])
    return {"conversation_id": conv_id, "type": "direct", "peer": target}


@router.get("/conversations/{conversation_id}/messages")
async def get_messages(conversation_id: int, current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            _ensure_member(cur, conversation_id, uid)

            # Peer read progress (to show real read vs delivered ticks on own sent messages)
            cur.execute(
                """
                SELECT user_id, last_read_message_id
                FROM conversation_members
                WHERE conversation_id = %s
                """,
                (conversation_id,),
            )
            members = cur.fetchall()
            other_member_ids = [m["user_id"] for m in members if m["user_id"] != uid]
            peer_read_ids = [m["last_read_message_id"] for m in members if m["user_id"] != uid]
            peer_last_read = max(peer_read_ids) if peer_read_ids else 0

            # Also mark incoming messages delivered now that user opened the chat
            cur.execute(
                """
                UPDATE messages
                SET delivered_at = CURRENT_TIMESTAMP
                WHERE conversation_id = %s AND sender_id <> %s AND delivered_at IS NULL
                """,
                (conversation_id, uid),
            )

            cur.execute(
                """
                SELECT m.id, m.conversation_id, m.sender_id, u.username AS sender_username,
                       u.full_name AS sender_name, m.content, m.message_type,
                       m.media_url, m.file_name, m.file_size,
                       m.created_at, m.edited_at, m.delivered_at
                FROM messages m
                JOIN users u ON u.id = m.sender_id
                WHERE m.conversation_id = %s
                ORDER BY m.created_at ASC, m.id ASC
                LIMIT 200
                """,
                (conversation_id,),
            )
            messages = cur.fetchall()

            for m in messages:
                m["is_read"] = bool(m["sender_id"] == uid and m["id"] <= peer_last_read)

            new_last_read = None
            if messages:
                max_id = messages[-1]["id"]
                cur.execute(
                    """
                    UPDATE conversation_members
                    SET last_read_message_id = GREATEST(last_read_message_id, %s)
                    WHERE conversation_id = %s AND user_id = %s
                    RETURNING last_read_message_id
                    """,
                    (max_id, conversation_id, uid),
                )
                row = cur.fetchone()
                new_last_read = row["last_read_message_id"] if row else max_id
        conn.commit()

    if new_last_read is not None:
        for mid in other_member_ids:
            await manager.send_to_user(
                mid,
                {
                    "type": "messages_read",
                    "conversation_id": conversation_id,
                    "last_read_message_id": new_last_read,
                },
            )
    return messages


@router.post("/conversations/{conversation_id}/read")
async def mark_conversation_read(conversation_id: int, current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            _ensure_member(cur, conversation_id, uid)
            cur.execute(
                "SELECT user_id FROM conversation_members WHERE conversation_id = %s AND user_id <> %s",
                (conversation_id, uid),
            )
            other_member_ids = [r["user_id"] for r in cur.fetchall()]

            cur.execute(
                """
                UPDATE messages
                SET delivered_at = CURRENT_TIMESTAMP
                WHERE conversation_id = %s AND sender_id <> %s AND delivered_at IS NULL
                """,
                (conversation_id, uid),
            )
            cur.execute(
                """
                UPDATE conversation_members cm
                SET last_read_message_id = GREATEST(
                    cm.last_read_message_id,
                    COALESCE((SELECT MAX(id) FROM messages WHERE conversation_id = %s), 0)
                )
                WHERE cm.conversation_id = %s AND cm.user_id = %s
                RETURNING last_read_message_id
                """,
                (conversation_id, conversation_id, uid),
            )
            row = cur.fetchone()
        conn.commit()

    last_read = row["last_read_message_id"] if row else 0
    for mid in other_member_ids:
        await manager.send_to_user(
            mid,
            {
                "type": "messages_read",
                "conversation_id": conversation_id,
                "last_read_message_id": last_read,
            },
        )
    return {"status": "ok", "last_read_message_id": last_read}


@router.delete("/messages/{message_id}")
async def delete_message(message_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, conversation_id, sender_id FROM messages WHERE id = %s",
                (message_id,),
            )
            msg = cur.fetchone()
            if not msg:
                raise HTTPException(status_code=404, detail="Message not found.")
            if msg["sender_id"] != current_user["id"]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only delete your own messages.",
                )

            conv_id = msg["conversation_id"]
            cur.execute(
                "SELECT user_id FROM conversation_members WHERE conversation_id = %s",
                (conv_id,),
            )
            member_ids = [r["user_id"] for r in cur.fetchall()]

            cur.execute("DELETE FROM messages WHERE id = %s", (message_id,))
        conn.commit()

    payload = {
        "type": "message_deleted",
        "message_id": message_id,
        "conversation_id": conv_id,
    }
    for mid in member_ids:
        await manager.send_to_user(mid, payload)

    return {"status": "ok", "deleted_id": message_id}


@router.put("/messages/{message_id}")
async def edit_message(
    message_id: int,
    body: EditMessageRequest,
    current_user: dict = Depends(get_current_user),
):
    new_content = body.content.strip()
    if not new_content:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, conversation_id, sender_id FROM messages WHERE id = %s",
                (message_id,),
            )
            msg = cur.fetchone()
            if not msg:
                raise HTTPException(status_code=404, detail="Message not found.")
            if msg["sender_id"] != current_user["id"]:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="You can only edit your own messages.",
                )

            conv_id = msg["conversation_id"]
            cur.execute(
                "SELECT user_id FROM conversation_members WHERE conversation_id = %s",
                (conv_id,),
            )
            member_ids = [r["user_id"] for r in cur.fetchall()]

            cur.execute(
                """
                UPDATE messages
                SET content = %s, edited_at = CURRENT_TIMESTAMP
                WHERE id = %s
                RETURNING id, conversation_id, content, edited_at
                """,
                (new_content, message_id),
            )
            updated = cur.fetchone()
        conn.commit()

    payload = {
        "type": "message_edited",
        "message_id": updated["id"],
        "conversation_id": updated["conversation_id"],
        "content": updated["content"],
        "edited_at": updated["edited_at"].isoformat(),
    }
    for mid in member_ids:
        await manager.send_to_user(mid, payload)

    return payload


@router.put("/conversations/{conversation_id}/draft")
def save_draft(
    conversation_id: int,
    body: DraftRequest,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    text = body.content or ""

    with get_db() as conn:
        with conn.cursor() as cur:
            _ensure_member(cur, conversation_id, uid)
            if text.strip():
                cur.execute(
                    """
                    INSERT INTO message_drafts (conversation_id, user_id, content, updated_at)
                    VALUES (%s, %s, %s, CURRENT_TIMESTAMP)
                    ON CONFLICT (conversation_id, user_id)
                    DO UPDATE SET content = EXCLUDED.content, updated_at = CURRENT_TIMESTAMP
                    """,
                    (conversation_id, uid, text),
                )
            else:
                cur.execute(
                    "DELETE FROM message_drafts WHERE conversation_id = %s AND user_id = %s",
                    (conversation_id, uid),
                )
        conn.commit()

    return {"status": "ok", "conversation_id": conversation_id, "draft_content": text if text.strip() else ""}
