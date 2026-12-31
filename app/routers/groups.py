import secrets
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api/groups", tags=["Groups"])


class CreateGroupRequest(BaseModel):
    title: str
    description: Optional[str] = None
    member_ids: list[int] = []


class UpdateGroupRequest(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    only_admins_send: Optional[bool] = None


class AddMembersRequest(BaseModel):
    member_ids: list[int]


class UpdateRoleRequest(BaseModel):
    role: str  # 'admin' or 'member'


def _gen_invite_code() -> str:
    return secrets.token_urlsafe(8).replace("_", "").replace("-", "")[:12]


def _get_group_member_ids(cur, group_id: int) -> list[int]:
    cur.execute(
        "SELECT user_id FROM conversation_members WHERE conversation_id = %s",
        (group_id,),
    )
    return [r["user_id"] for r in cur.fetchall()]


def _require_group_member(cur, group_id: int, user_id: int) -> dict:
    cur.execute(
        """
        SELECT c.id, c.type, c.title, c.description, c.invite_code, c.only_admins_send, cm.role
        FROM conversations c
        JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = %s
        WHERE c.id = %s AND c.type = 'group'
        """,
        (user_id, group_id),
    )
    row = cur.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Group not found or you are not a member.")
    return row


def _require_admin(group_row: dict) -> None:
    if group_row["role"] != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only group admins can perform this action.",
        )


async def _notify_members(member_ids: list[int], group_id: int, action: str) -> None:
    payload = {
        "type": "group_updated",
        "conversation_id": group_id,
        "action": action,
    }
    for mid in set(member_ids):
        await manager.send_to_user(mid, payload)


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_group(body: CreateGroupRequest, current_user: dict = Depends(get_current_user)):
    title = body.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Group name is required.")
    description = (body.description or "").strip() or None
    creator_id = current_user["id"]

    # Unique member IDs excluding creator (creator added as admin separately)
    extra_ids = sorted({int(uid) for uid in body.member_ids if int(uid) != creator_id})

    invite_code = _gen_invite_code()
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO conversations (type, title, description, invite_code, only_admins_send, created_by)
                VALUES ('group', %s, %s, %s, FALSE, %s)
                RETURNING id, type, title, description, invite_code, only_admins_send, created_at
                """,
                (title, description, invite_code, creator_id),
            )
            group = cur.fetchone()
            group_id = group["id"]

            # Creator is always admin
            cur.execute(
                "INSERT INTO conversation_members (conversation_id, user_id, role) VALUES (%s, %s, 'admin')",
                (group_id, creator_id),
            )

            # Verify and insert valid extra members
            valid_member_ids = [creator_id]
            if extra_ids:
                cur.execute("SELECT id FROM users WHERE id = ANY(%s)", (extra_ids,))
                existing_ids = [r["id"] for r in cur.fetchall()]
                for uid in existing_ids:
                    cur.execute(
                        """
                        INSERT INTO conversation_members (conversation_id, user_id, role)
                        VALUES (%s, %s, 'member')
                        ON CONFLICT (conversation_id, user_id) DO NOTHING
                        """,
                        (group_id, uid),
                    )
                    valid_member_ids.append(uid)

            # System welcome message
            cur.execute(
                """
                INSERT INTO messages (conversation_id, sender_id, content, message_type, delivered_at)
                VALUES (%s, %s, %s, 'text', CURRENT_TIMESTAMP)
                """,
                (group_id, creator_id, f"Created group \"{title}\""),
            )
        conn.commit()

    await _notify_members(valid_member_ids, group_id, "created")
    group["my_role"] = "admin"
    group["member_count"] = len(valid_member_ids)
    return group


@router.get("/{group_id}")
def get_group_details(group_id: int, current_user: dict = Depends(get_current_user)):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            _require_group_member(cur, group_id, uid)
            cur.execute(
                """
                SELECT id, type, title, description, invite_code, only_admins_send, created_by, created_at
                FROM conversations
                WHERE id = %s
                """,
                (group_id,),
            )
            group = cur.fetchone()

            cur.execute(
                """
                SELECT u.id, u.username, u.full_name, u.mobile_no, u.email, u.last_seen,
                       cm.role, cm.joined_at
                FROM conversation_members cm
                JOIN users u ON u.id = cm.user_id
                WHERE cm.conversation_id = %s
                ORDER BY CASE WHEN cm.role = 'admin' THEN 0 ELSE 1 END, LOWER(u.full_name) ASC
                """,
                (group_id,),
            )
            members = cur.fetchall()

            cur.execute("SELECT COUNT(*) AS total FROM messages WHERE conversation_id = %s", (group_id,))
            total_messages = cur.fetchone()["total"]

    my_role = "member"
    for m in members:
        m["is_online"] = manager.is_online(m["id"])
        if m["id"] == uid:
            my_role = m["role"]

    group["my_role"] = my_role
    group["member_count"] = len(members)
    group["total_messages"] = total_messages
    group["members"] = members
    return group


@router.put("/{group_id}")
async def update_group(
    group_id: int,
    body: UpdateGroupRequest,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            g = _require_group_member(cur, group_id, uid)
            _require_admin(g)

            new_title = body.title.strip() if body.title is not None else g["title"]
            if not new_title:
                raise HTTPException(status_code=400, detail="Group name cannot be empty.")
            new_desc = body.description.strip() if body.description is not None else g["description"]
            new_only_admins = body.only_admins_send if body.only_admins_send is not None else g["only_admins_send"]

            cur.execute(
                """
                UPDATE conversations
                SET title = %s, description = %s, only_admins_send = %s
                WHERE id = %s
                RETURNING id, title, description, invite_code, only_admins_send
                """,
                (new_title, new_desc or None, bool(new_only_admins), group_id),
            )
            updated = cur.fetchone()
            member_ids = _get_group_member_ids(cur, group_id)
        conn.commit()

    await _notify_members(member_ids, group_id, "updated")
    return updated


@router.post("/{group_id}/members")
async def add_group_members(
    group_id: int,
    body: AddMembersRequest,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    ids_to_add = sorted({int(x) for x in body.member_ids if int(x) != uid})
    if not ids_to_add:
        raise HTTPException(status_code=400, detail="Select at least one user to add.")

    with get_db() as conn:
        with conn.cursor() as cur:
            g = _require_group_member(cur, group_id, uid)
            _require_admin(g)

            cur.execute("SELECT id, full_name FROM users WHERE id = ANY(%s)", (ids_to_add,))
            valid_users = cur.fetchall()
            added_names = []
            for vu in valid_users:
                cur.execute(
                    """
                    INSERT INTO conversation_members (conversation_id, user_id, role)
                    VALUES (%s, %s, 'member')
                    ON CONFLICT (conversation_id, user_id) DO NOTHING
                    RETURNING user_id
                    """,
                    (group_id, vu["id"]),
                )
                if cur.fetchone():
                    added_names.append(vu["full_name"])

            member_ids = _get_group_member_ids(cur, group_id)
        conn.commit()

    if added_names:
        await _notify_members(member_ids, group_id, "members_added")
    return {"status": "ok", "added_count": len(added_names), "added_names": added_names}


@router.put("/{group_id}/members/{target_user_id}/role")
async def update_member_role(
    group_id: int,
    target_user_id: int,
    body: UpdateRoleRequest,
    current_user: dict = Depends(get_current_user),
):
    if body.role not in ("admin", "member"):
        raise HTTPException(status_code=400, detail="Role must be 'admin' or 'member'.")

    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            g = _require_group_member(cur, group_id, uid)
            _require_admin(g)

            cur.execute(
                """
                UPDATE conversation_members
                SET role = %s
                WHERE conversation_id = %s AND user_id = %s
                RETURNING user_id, role
                """,
                (body.role, group_id, target_user_id),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Member not found in this group.")
            member_ids = _get_group_member_ids(cur, group_id)
        conn.commit()

    await _notify_members(member_ids, group_id, "role_updated")
    return {"status": "ok", "user_id": row["user_id"], "role": row["role"]}


@router.delete("/{group_id}/members/{target_user_id}")
async def remove_or_leave_group(
    group_id: int,
    target_user_id: int,
    current_user: dict = Depends(get_current_user),
):
    uid = current_user["id"]
    with get_db() as conn:
        with conn.cursor() as cur:
            g = _require_group_member(cur, group_id, uid)
            if target_user_id != uid:
                _require_admin(g)

            all_before = _get_group_member_ids(cur, group_id)
            cur.execute(
                "DELETE FROM conversation_members WHERE conversation_id = %s AND user_id = %s RETURNING user_id",
                (group_id, target_user_id),
            )
            if not cur.fetchone():
                raise HTTPException(status_code=404, detail="Member not found in this group.")

            # If no admins remain, promote the oldest remaining member automatically
            cur.execute(
                "SELECT COUNT(*) AS cnt FROM conversation_members WHERE conversation_id = %s AND role = 'admin'",
                (group_id,),
            )
            if cur.fetchone()["cnt"] == 0:
                cur.execute(
                    """
                    UPDATE conversation_members
                    SET role = 'admin'
                    WHERE conversation_id = %s AND user_id = (
                        SELECT user_id FROM conversation_members
                        WHERE conversation_id = %s
                        ORDER BY joined_at ASC
                        LIMIT 1
                    )
                    """,
                    (group_id, group_id),
                )
        conn.commit()

    await _notify_members(all_before, group_id, "member_removed")
    return {"status": "ok", "removed_user_id": target_user_id}


@router.post("/join/{invite_code}")
async def join_group_by_invite(invite_code: str, current_user: dict = Depends(get_current_user)):
    code = (invite_code or "").strip()
    uid = current_user["id"]

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, title FROM conversations WHERE type = 'group' AND invite_code = %s LIMIT 1",
                (code,),
            )
            group = cur.fetchone()
            if not group:
                raise HTTPException(status_code=404, detail="Invalid invite code.")

            cur.execute(
                """
                INSERT INTO conversation_members (conversation_id, user_id, role)
                VALUES (%s, %s, 'member')
                ON CONFLICT (conversation_id, user_id) DO NOTHING
                """,
                (group["id"], uid),
            )
            member_ids = _get_group_member_ids(cur, group["id"])
        conn.commit()

    await _notify_members(member_ids, group["id"], "member_joined")
    return {"status": "ok", "conversation_id": group["id"], "title": group["title"]}
