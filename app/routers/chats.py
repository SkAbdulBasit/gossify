from fastapi import APIRouter, Depends, HTTPException, status
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api", tags=["Chats"])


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
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, username, email, full_name, avatar_url, last_seen
                FROM users
                WHERE id <> %s
                ORDER BY full_name ASC
                """,
                (current_user["id"],),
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
                SELECT id, username, email, full_name, avatar_url, last_seen, created_at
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
                    peer.id AS peer_id,
                    peer.username AS peer_username,
                    peer.full_name AS peer_name,
                    peer.last_seen AS peer_last_seen,
                    lm.content AS last_message,
                    lm.sender_id AS last_sender_id,
                    lm.created_at AS last_message_at,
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
                LEFT JOIN conversation_members pm
                    ON pm.conversation_id = c.id AND pm.user_id <> %s AND c.type = 'direct'
                LEFT JOIN users peer
                    ON peer.id = pm.user_id
                LEFT JOIN LATERAL (
                    SELECT content, sender_id, created_at
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) lm ON TRUE
                ORDER BY COALESCE(lm.created_at, c.created_at) DESC
                """,
                (uid, uid, uid),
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
def get_messages(conversation_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor() as cur:
            _ensure_member(cur, conversation_id, current_user["id"])
            cur.execute(
                """
                SELECT m.id, m.conversation_id, m.sender_id, u.username AS sender_username,
                       u.full_name AS sender_name, m.content, m.message_type, m.created_at
                FROM messages m
                JOIN users u ON u.id = m.sender_id
                WHERE m.conversation_id = %s
                ORDER BY m.created_at ASC, m.id ASC
                LIMIT 200
                """,
                (conversation_id,),
            )
            messages = cur.fetchall()
            if messages:
                max_id = messages[-1]["id"]
                cur.execute(
                    """
                    UPDATE conversation_members
                    SET last_read_message_id = GREATEST(last_read_message_id, %s)
                    WHERE conversation_id = %s AND user_id = %s
                    """,
                    (max_id, conversation_id, current_user["id"]),
                )
        conn.commit()
    return messages


@router.post("/conversations/{conversation_id}/read")
def mark_conversation_read(conversation_id: int, current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor() as cur:
            _ensure_member(cur, conversation_id, current_user["id"])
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
                (conversation_id, conversation_id, current_user["id"]),
            )
            row = cur.fetchone()
        conn.commit()
    return {"status": "ok", "last_read_message_id": row["last_read_message_id"] if row else 0}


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
