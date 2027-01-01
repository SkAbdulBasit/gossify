import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from app.auth import decode_access_token
from app.config import APP_NAME
from app.db import get_db
from app.routers.auth import router as auth_router
from app.routers.chats import router as chats_router
from app.routers.contacts import router as contacts_router
from app.routers.groups import router as groups_router
from app.routers.scheduled import router as scheduled_router, scheduler_loop
from app.routers.media import router as media_router
from app.ws_manager import manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    stop_event = asyncio.Event()
    task = asyncio.create_task(scheduler_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(title=APP_NAME, version="1.0.0", lifespan=lifespan)

# Static assets (CSS / JS / uploads)
app.mount("/static", StaticFiles(directory="static"), name="static")

# API Routers
app.include_router(auth_router)
app.include_router(chats_router)
app.include_router(contacts_router)
app.include_router(groups_router)
app.include_router(scheduled_router)
app.include_router(media_router)


@app.get("/")
def web_ui():
    return FileResponse("templates/index.html")


@app.get("/manifest.json")
def pwa_manifest():
    return FileResponse("static/manifest.json", media_type="application/manifest+json")


@app.get("/sw.js")
def pwa_service_worker():
    return FileResponse("static/sw.js", media_type="application/javascript")


@app.get("/api/health")
def health_check():
    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT current_database() AS db, COUNT(*) AS users FROM users")
            row = cur.fetchone()
    return {
        "status": "ok",
        "database": row["db"],
        "users_count": row["users"],
        "online_users": len(manager.online_user_ids()),
    }


@app.websocket("/ws/chat")
async def ws_chat(websocket: WebSocket, token: str = Query(...)):
    # 1. Authenticate JWT token before accepting socket
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except (HTTPException, KeyError, ValueError):
        await websocket.close(code=1008)
        return

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, username, full_name FROM users WHERE id = %s", (user_id,))
            user = cur.fetchone()
    if not user:
        await websocket.close(code=1008)
        return

    # 2. Register live connection & notify others user is online
    just_came_online = await manager.connect(user_id, websocket)
    await websocket.send_json({"type": "connected", "online_users": manager.online_user_ids()})
    if just_came_online:
        await manager.broadcast(
            {"type": "presence", "user_id": user_id, "is_online": True},
            exclude_user_id=user_id,
        )

        # Mark any undelivered messages sent TO this user as delivered now, and notify senders live!
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE messages m
                    SET delivered_at = CURRENT_TIMESTAMP
                    FROM conversation_members cm
                    WHERE cm.conversation_id = m.conversation_id
                      AND cm.user_id = %s
                      AND m.sender_id <> %s
                      AND m.delivered_at IS NULL
                    RETURNING m.id, m.conversation_id, m.sender_id, m.delivered_at
                    """,
                    (user_id, user_id),
                )
                delivered_rows = cur.fetchall()
            conn.commit()

        by_sender_conv: dict[tuple[int, int], list[int]] = {}
        for dr in delivered_rows:
            by_sender_conv.setdefault((dr["sender_id"], dr["conversation_id"]), []).append(dr["id"])
        for (sender_id, conv_id), msg_ids in by_sender_conv.items():
            await manager.send_to_user(
                sender_id,
                {
                    "type": "messages_delivered",
                    "conversation_id": conv_id,
                    "message_ids": msg_ids,
                },
            )

    # 3. Listen for live chat & typing events
    try:
        while True:
            data = await websocket.receive_json()
            event_type = data.get("type")

            if event_type == "typing":
                conv_id = int(data.get("conversation_id", 0))
                is_typing = bool(data.get("is_typing", False))
                with get_db() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT user_id FROM conversation_members WHERE conversation_id = %s",
                            (conv_id,),
                        )
                        member_ids = [r["user_id"] for r in cur.fetchall()]
                if user_id in member_ids:
                    for mid in member_ids:
                        if mid != user_id:
                            await manager.send_to_user(
                                mid,
                                {
                                    "type": "typing",
                                    "conversation_id": conv_id,
                                    "user_id": user_id,
                                    "full_name": user["full_name"],
                                    "is_typing": is_typing,
                                },
                            )

            elif event_type == "message":
                conv_id = int(data.get("conversation_id", 0))
                content = str(data.get("content", "")).strip()
                if not content or not conv_id:
                    continue

                with get_db() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT user_id, role FROM conversation_members WHERE conversation_id = %s",
                            (conv_id,),
                        )
                        member_rows = cur.fetchall()
                        member_ids = [r["user_id"] for r in member_rows]
                        if user_id not in member_ids:
                            await websocket.send_json(
                                {"type": "error", "detail": "Not a member of this conversation."}
                            )
                            continue

                        cur.execute(
                            "SELECT type, only_admins_send FROM conversations WHERE id = %s",
                            (conv_id,),
                        )
                        conv_meta = cur.fetchone()
                        my_role = next((r["role"] for r in member_rows if r["user_id"] == user_id), "member")
                        if conv_meta and conv_meta["type"] == "group" and conv_meta["only_admins_send"] and my_role != "admin":
                            await websocket.send_json(
                                {"type": "error", "detail": "Only admins can send messages in this group."}
                            )
                            continue

                        recipient_online = any(
                            mid != user_id and manager.is_online(mid) for mid in member_ids
                        )
                        cur.execute(
                            """
                            INSERT INTO messages (conversation_id, sender_id, content, message_type, delivered_at)
                            VALUES (%s, %s, %s, 'text', CASE WHEN %s THEN CURRENT_TIMESTAMP ELSE NULL END)
                            RETURNING id, conversation_id, sender_id, content, message_type, created_at, delivered_at
                            """,
                            (conv_id, user_id, content, recipient_online),
                        )
                        saved = cur.fetchone()
                        cur.execute(
                            "DELETE FROM message_drafts WHERE conversation_id = %s AND user_id = %s",
                            (conv_id, user_id),
                        )
                    conn.commit()

                outbound = {
                    "type": "message",
                    "id": saved["id"],
                    "conversation_id": saved["conversation_id"],
                    "sender_id": saved["sender_id"],
                    "sender_username": user["username"],
                    "sender_name": user["full_name"],
                    "content": saved["content"],
                    "message_type": saved["message_type"],
                    "created_at": saved["created_at"].isoformat(),
                    "delivered_at": saved["delivered_at"].isoformat() if saved["delivered_at"] else None,
                    "is_read": False,
                }
                for mid in member_ids:
                    await manager.send_to_user(mid, outbound)

    except WebSocketDisconnect:
        pass
    finally:
        went_offline = manager.disconnect(user_id, websocket)
        if went_offline:
            with get_db() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = %s",
                        (user_id,),
                    )
                conn.commit()
            await manager.broadcast(
                {"type": "presence", "user_id": user_id, "is_online": False},
                exclude_user_id=user_id,
            )
