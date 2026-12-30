import psycopg
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.db import get_db
from app.auth import hash_password, verify_password, create_access_token, get_current_user

router = APIRouter(prefix="/api/auth", tags=["Auth"])

class RegisterRequest(BaseModel):
    username: str
    email: str
    full_name: str
    password: str

class LoginRequest(BaseModel):
    username: str
    password: str

class UpdateProfileRequest(BaseModel):
    full_name: str
    username: str
    email: str

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest):
    username = body.username.strip().lower()
    email = body.email.strip().lower()
    full_name = body.full_name.strip()

    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    try:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (username, email, full_name, password_hash)
                    VALUES (%s, %s, %s, %s)
                    RETURNING id, username, email, full_name
                    """,
                    (username, email, full_name, hash_password(body.password)),
                )
                user = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username or email already exists.")

    token = create_access_token(user["id"], user["username"])
    return {"access_token": token, "token_type": "bearer", "user": user}

@router.post("/login")
def login(body: LoginRequest):
    username = body.username.strip().lower()

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM users WHERE username = %s", (username,))
            user = cur.fetchone()

    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password.")

    token = create_access_token(user["id"], user["username"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "username": user["username"],
            "email": user["email"],
            "full_name": user["full_name"],
        },
    }

@router.get("/me")
def me(current_user: dict = Depends(get_current_user)):
    return current_user

@router.put("/me")
def update_profile(body: UpdateProfileRequest, current_user: dict = Depends(get_current_user)):
    full_name = body.full_name.strip()
    username = body.username.strip().lower()
    email = body.email.strip().lower()

    if not full_name or not username or not email:
        raise HTTPException(status_code=400, detail="Full name, username, and email are required.")

    try:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE users
                    SET full_name = %s, username = %s, email = %s
                    WHERE id = %s
                    RETURNING id, username, email, full_name, avatar_url, last_seen
                    """,
                    (full_name, username, email, current_user["id"]),
                )
                updated = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username or email is already taken by another user.")

    return updated

@router.put("/password")
def change_password(body: ChangePasswordRequest, current_user: dict = Depends(get_current_user)):
    if len(body.new_password) < 6:
        raise HTTPException(status_code=400, detail="New password must be at least 6 characters.")

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT password_hash FROM users WHERE id = %s", (current_user["id"],))
            row = cur.fetchone()
            if not row or not verify_password(body.current_password, row["password_hash"]):
                raise HTTPException(status_code=400, detail="Current password is incorrect.")

            cur.execute(
                "UPDATE users SET password_hash = %s WHERE id = %s",
                (hash_password(body.new_password), current_user["id"]),
            )
        conn.commit()

    return {"status": "ok", "message": "Password updated successfully."}