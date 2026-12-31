import asyncio
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api/scheduled", tags=["Scheduled Messages"])


class CreateScheduledRequest(BaseModel):
    conversation_id: int
    content: str
    scheduled_for: str  # Local ISO string from datetime-local, e.g. "2026-12-31T17:05" or with seconds


def _parse_local_datetime(raw: str) -> datetime:
    cleaned = (raw or "").strip().replace("Z", "")
    try:
        dt = datetime.fromisoformat(cleaned)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date/time format.")
    # Compare as naive local timestamp (matches PostgreSQL TIMESTAMP WITHOUT TIME ZONE)
    if dt.tzinfo is not None:
        dt = dt.astimezone().replace(tzinfo=None)
    return dt


async def _deliver_scheduled_row(row: dict) -> dict:
    conv_id = row["conversation_id"]
    sender_id = row["sender_id"]
    content = row["content"]

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, username, full_name FROM users WHERE id = %s", (sender_id,))
            sender = cur.fetchone()
            cur.execute(
                "SELECT user_id FROM conversation_members WHERE conversation_id = %s",
                (conv_id,),
            )
            member_ids = [r["user_id"] for r in cur.fetchall()]
            if not sender or sender_id not in member_ids:
                cur.execute(
                    "UPDATE scheduled_messages SET status = 'cancelled' WHERE id = %s",
                    (row["id"],),
                )
                conn.commit()
                return {"cancelled": True}

            recipient_online = any(mid != sender_id and manager.is_online(mid) for mid in member_ids)
            cur.execute(
                """
                INSERT INTO messages (conversation_id, sender_id, content, message_type, delivered_at)
                VALUES (%s, %s, %s, 'text', CASE WHEN %s THEN CURRENT_TIMESTAMP ELSE NULL END)
                RETURNING id, conversation_id, sender_id, content, message_type, created_at, delivered_at
                """,
                (conv_id, sender_id, content, recipient_online),
            )
            saved = cur.fetchone()

            cur.execute(
                """
                UPDATE scheduled_messages
                SET status = 'sent', sent_message_id = %s
                WHERE id = %s
                """,
                (saved["id"], row["id"]),
            )
        conn.commit()

    outbound = {
        "type": "message",
        "id": saved["id"],
        "conversation_id": saved["conversation_id"],
        "sender_id": saved["sender_id"],
        "sender_username": sender["username"],
        "sender_name": sender["full_name"],
        "content": saved["content"],
        "message_type": saved["message_type"],
        "created_at": saved["created_at"].isoformat(),
        "delivered_at": saved["delivered_at"].isoformat() if saved["delivered_at"] else None,
        "is_read": False,
        "was_scheduled": True,
    }
    for mid in member_ids:
        await manager.send_to_user(mid, outbound)

    await manager.send_to_user(
        sender_id,
        {
            "type": "scheduled_sent",
            "scheduled_id": row["id"],
            "conversation_id": conv_id,
            "message_id": saved["id"],
        },
    )
    return outbound


async def dispatch_due_scheduled_messages() -> int:
    """Claims and delivers any scheduled messages whose time has arrived."""
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, conversation_id, sender_id, content, scheduled_for
                FROM scheduled_messages
                WHERE status = 'pending' AND scheduled_for <= CURRENT_TIMESTAMP
                ORDER BY scheduled_for ASC, id ASC
                LIMIT 50
                """
            )
            due_rows = cur.fetchall()
            if due_rows:
                due_ids = [r["id"] for r in due_rows]
                cur.execute(
                    "UPDATE scheduled_messages SET status = 'sent' WHERE id = ANY(%s) AND status = 'pending' RETURNING id",
                    (due_ids,),
                )
                claimed = {r["id"] for r in cur.fetchall()}
                due_rows = [r for r in due_rows if r["id"] in claimed]
        conn.commit()

    sent_count = 0
    for row in due_rows:
        await _deliver_scheduled_row(row)
        sent_count += 1
    return sent_count


async def scheduler_loop(stop_event: asyncio.Event) -> None:
    """Background 1-second loop that fires scheduled messages at the exact time."""
    while not stop_event.is_set():
        try:
            await dispatch_due_scheduled_messages()
        except Exception as exc:
            print(f"[SCHEDULER ERROR] {exc}")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass


@router.post("", status_code=status.HTTP_201_CREATED)
def create_scheduled_message(
    body: CreateScheduledRequest,
    current_user: dict = Depends(get_current_user),
):
    content = body.content.strip()
    if not content:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    target_dt = _parse_local_datetime(body.scheduled_for)
    if target_dt <= datetime.now():
        raise HTTPException(status_code=400, detail="Scheduled time must be in the future.")

    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT role FROM conversation_members WHERE conversation_id = %s AND user_id = %s",
                (body.conversation_id, uid),
            )
            member = cur.fetchone()
            if not member:
                raise HTTPException(status_code=403, detail="You are not a member of this conversation.")

            cur.execute(
                "SELECT type, only_admins_send FROM conversations WHERE id = %s",
                (body.conversation_id,),
            )
            conv = cur.fetchone()
            if conv and conv["type"] == "group" and conv["only_admins_send"] and member["role"] != "admin":
                raise HTTPException(status_code=403, detail="Only admins can schedule messages in this group.")

            cur.execute(
                """
                INSERT INTO scheduled_messages (conversation_id, sender_id, content, scheduled_for)
                VALUES (%s, %s, %s, %s)
                RETURNING id, conversation_id, sender_id, content, scheduled_for, status, created_at
                """,
                (body.conversation_id, uid, content, target_dt),
            )
            created = cur.fetchone()
        conn.commit()

    return created


@router.get("")
def list_scheduled_messages(
    conversation_id: Optional[int] = Query(None),
    include_sent: bool = Query(False),
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            status_clause = "sm.status IN ('pending', 'sent')" if include_sent else "sm.status = 'pending'"
            params: list = [uid, uid]
            conv_clause = ""
            if conversation_id is not None:
                conv_clause = "AND sm.conversation_id = %s"
                params.append(conversation_id)

            cur.execute(
                f"""
                SELECT
                    sm.id,
                    sm.conversation_id,
                    sm.sender_id,
                    sm.content,
                    sm.scheduled_for,
                    sm.status,
                    sm.created_at,
                    c.type AS chat_type,
                    CASE
                        WHEN c.type = 'group' THEN c.title
                        ELSE COALESCE(peer.full_name, 'Direct Chat')
                    END AS chat_title
                FROM scheduled_messages sm
                JOIN conversations c ON c.id = sm.conversation_id
                LEFT JOIN conversation_members pm
                    ON pm.conversation_id = c.id AND pm.user_id <> %s AND c.type = 'direct'
                LEFT JOIN users peer ON peer.id = pm.user_id
                WHERE sm.sender_id = %s
                  AND {status_clause}
                  {conv_clause}
                ORDER BY
                    CASE WHEN sm.status = 'pending' THEN 0 ELSE 1 END,
                    sm.scheduled_for ASC,
                    sm.id DESC
                """,
                tuple(params),
            )
            return cur.fetchall()


@router.post("/{scheduled_id}/send-now")
async def send_scheduled_now(
    scheduled_id: int,
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE scheduled_messages
                SET status = 'sent'
                WHERE id = %s AND sender_id = %s AND status = 'pending'
                RETURNING id, conversation_id, sender_id, content, scheduled_for
                """,
                (scheduled_id, current_user["id"]),
            )
            row = cur.fetchone()
        conn.commit()

    if not row:
        raise HTTPException(status_code=404, detail="Pending scheduled message not found.")

    sent = await _deliver_scheduled_row(row)
    return {"status": "ok", "message": sent}


@router.delete("/{scheduled_id}")
def cancel_scheduled_message(
    scheduled_id: int,
    current_user: dict = Depends(get_current_user),
):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                DELETE FROM scheduled_messages
                WHERE id = %s AND sender_id = %s AND status = 'pending'
                RETURNING id
                """,
                (scheduled_id, current_user["id"]),
            )
            deleted = cur.fetchone()
        conn.commit()

    if not deleted:
        raise HTTPException(status_code=404, detail="Pending scheduled message not found.")
    return {"status": "ok", "cancelled_id": deleted["id"]}
