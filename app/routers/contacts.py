from typing import Optional
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import get_db
from app.ws_manager import manager

router = APIRouter(prefix="/api/contacts", tags=["Contacts"])


class DeviceContact(BaseModel):
    name: str
    phone: Optional[str] = None
    email: Optional[str] = None


class SyncContactsRequest(BaseModel):
    device_contacts: list[DeviceContact] = []


class AddContactRequest(BaseModel):
    display_name: str
    identifier: str  # mobile number OR username


@router.get("")
def list_synced_contacts(current_user: dict = Depends(get_current_user)):
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                    uc.id,
                    uc.contact_user_id,
                    uc.display_name,
                    COALESCE(u.mobile_no, uc.phone) AS phone,
                    COALESCE(u.email, uc.email) AS email,
                    u.username,
                    u.full_name,
                    u.last_seen,
                    uc.source,
                    uc.synced_at
                FROM user_contacts uc
                LEFT JOIN users u ON u.id = uc.contact_user_id
                WHERE uc.owner_id = %s
                ORDER BY LOWER(uc.display_name) ASC
                """,
                (current_user["id"],),
            )
            rows = cur.fetchall()

    for r in rows:
        uid = r.get("contact_user_id")
        r["is_online"] = manager.is_online(uid) if uid else False
    return rows


@router.post("/sync")
def sync_contacts(
    body: SyncContactsRequest,
    current_user: dict = Depends(get_current_user),
):
    owner_id = current_user["id"]
    device_by_email: dict[str, DeviceContact] = {}
    device_by_phone: dict[str, DeviceContact] = {}
    for dc in body.device_contacts:
        if dc.phone:
            digits = "".join(ch for ch in dc.phone if ch.isdigit())
            if len(digits) >= 10:
                device_by_phone[digits[-10:]] = dc
        if dc.email:
            device_by_email[dc.email.strip().lower()] = dc

    with get_db() as conn:
        with conn.cursor() as cur:
            # 1. Sync all registered Gossify users (except current user)
            cur.execute(
                """
                SELECT id, username, full_name, email, mobile_no
                FROM users
                WHERE id <> %s
                ORDER BY LOWER(full_name) ASC
                """,
                (owner_id,),
            )
            all_users = cur.fetchall()

            for u in all_users:
                u_digits = "".join(ch for ch in (u["mobile_no"] or "") if ch.isdigit())
                matched = (
                    device_by_phone.get(u_digits[-10:]) if len(u_digits) >= 10 else None
                ) or device_by_email.get((u["email"] or "").lower())
                display_name = matched.name.strip() if (matched and matched.name.strip()) else u["full_name"]
                phone = u["mobile_no"] or (matched.phone.strip() if (matched and matched.phone) else None)
                source = "device" if matched else "gossify"

                cur.execute(
                    """
                    INSERT INTO user_contacts (owner_id, contact_user_id, display_name, phone, email, source, synced_at)
                    VALUES (%s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                    ON CONFLICT (owner_id, contact_user_id)
                    DO UPDATE SET
                        display_name = EXCLUDED.display_name,
                        phone = COALESCE(EXCLUDED.phone, user_contacts.phone),
                        email = EXCLUDED.email,
                        source = EXCLUDED.source,
                        synced_at = CURRENT_TIMESTAMP
                    """,
                    (owner_id, u["id"], display_name, phone, u["email"], source),
                )

        conn.commit()

    synced = list_synced_contacts(current_user=current_user)
    return {
        "status": "ok",
        "synced_count": len(synced),
        "contacts": synced,
    }


@router.get("/lookup")
def lookup_contact(q: str, current_user: dict = Depends(get_current_user)):
    identifier = (q or "").strip()
    if len(identifier) < 3:
        return {"found": False, "reason": "too_short", "user": None}

    username_key = identifier.lower()
    digits_key = "".join(ch for ch in identifier if ch.isdigit()) or "__none__"
    phone_tail = digits_key[-10:] if digits_key != "__none__" and len(digits_key) >= 10 else None

    with get_db() as conn:
        with conn.cursor() as cur:
            if phone_tail:
                cur.execute(
                    """
                    SELECT id, username, full_name, mobile_no, last_seen
                    FROM users
                    WHERE username = %s OR mobile_no = %s OR RIGHT(COALESCE(mobile_no, ''), 10) = %s
                    LIMIT 1
                    """,
                    (username_key, digits_key, phone_tail),
                )
            else:
                cur.execute(
                    """
                    SELECT id, username, full_name, mobile_no, last_seen
                    FROM users
                    WHERE username = %s OR mobile_no = %s
                    LIMIT 1
                    """,
                    (username_key, digits_key),
                )
            target = cur.fetchone()

    if not target:
        return {"found": False, "reason": "not_found", "user": None}
    if target["id"] == current_user["id"]:
        return {"found": False, "reason": "self", "user": None}

    target["is_online"] = manager.is_online(target["id"])
    return {"found": True, "reason": "ok", "user": target}


@router.post("/add")
def add_contact(
    body: AddContactRequest,
    current_user: dict = Depends(get_current_user),
):
    from fastapi import HTTPException, status

    display_name = body.display_name.strip()
    identifier = body.identifier.strip()
    if not display_name or not identifier:
        raise HTTPException(status_code=400, detail="Name and mobile number/username are required.")

    username_key = identifier.lower()
    digits_key = "".join(ch for ch in identifier if ch.isdigit()) or "__none__"
    phone_tail = digits_key[-10:] if digits_key != "__none__" and len(digits_key) >= 10 else None

    with get_db() as conn:
        with conn.cursor() as cur:
            if phone_tail:
                cur.execute(
                    """
                    SELECT id, username, full_name, email, mobile_no, last_seen
                    FROM users
                    WHERE username = %s OR mobile_no = %s OR RIGHT(COALESCE(mobile_no, ''), 10) = %s
                    LIMIT 1
                    """,
                    (username_key, digits_key, phone_tail),
                )
            else:
                cur.execute(
                    """
                    SELECT id, username, full_name, email, mobile_no, last_seen
                    FROM users
                    WHERE username = %s OR mobile_no = %s
                    LIMIT 1
                    """,
                    (username_key, digits_key),
                )
            target = cur.fetchone()
            if not target:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="No Gossify user found with that mobile number or username.",
                )
            if target["id"] == current_user["id"]:
                raise HTTPException(status_code=400, detail="You cannot add yourself as a contact.")

            cur.execute(
                """
                INSERT INTO user_contacts (owner_id, contact_user_id, display_name, phone, email, source, synced_at)
                VALUES (%s, %s, %s, %s, %s, 'manual', CURRENT_TIMESTAMP)
                ON CONFLICT (owner_id, contact_user_id)
                DO UPDATE SET
                    display_name = EXCLUDED.display_name,
                    phone = EXCLUDED.phone,
                    email = EXCLUDED.email,
                    source = 'manual',
                    synced_at = CURRENT_TIMESTAMP
                RETURNING id, contact_user_id, display_name, phone, email, source, synced_at
                """,
                (current_user["id"], target["id"], display_name, target["mobile_no"], target["email"]),
            )
            saved = cur.fetchone()
        conn.commit()

    target["is_online"] = manager.is_online(target["id"])
    return {
        "status": "ok",
        "contact": {
            **saved,
            "username": target["username"],
            "full_name": target["full_name"],
            "last_seen": target["last_seen"],
            "is_online": target["is_online"],
        },
        "user": target,
    }
