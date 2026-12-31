import os
import secrets
from datetime import datetime, timedelta
import psycopg
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from app.db import get_db
from app.auth import hash_password, verify_password, create_access_token, get_current_user

APP_ENV = os.getenv("APP_ENV", "dev").lower()
OTP_EXPIRE_MINUTES = 5
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60

router = APIRouter(prefix="/api/auth", tags=["Auth"])

def _normalize_mobile(raw: str) -> str:
    digits = "".join(ch for ch in (raw or "") if ch.isdigit())
    if len(digits) < 10 or len(digits) > 15:
        raise HTTPException(status_code=400, detail="Enter a valid mobile number (10 to 15 digits).")
    return digits

class RegisterRequest(BaseModel):
    username: str
    email: str
    mobile_no: str
    full_name: str
    password: str

class LoginRequest(BaseModel):
    username: str  # accepts username OR mobile number
    password: str

class UpdateProfileRequest(BaseModel):
    full_name: str
    username: str
    email: str
    mobile_no: str

class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

class OtpSendRequest(BaseModel):
    identifier: str  # mobile number OR username

class OtpVerifyRequest(BaseModel):
    identifier: str
    otp: str

def _find_user_by_identifier(cur, identifier: str):
    cleaned = (identifier or "").strip()
    username_key = cleaned.lower()
    digits_key = "".join(ch for ch in cleaned if ch.isdigit()) or "__none__"
    cur.execute(
        "SELECT * FROM users WHERE username = %s OR mobile_no = %s LIMIT 1",
        (username_key, digits_key),
    )
    return cur.fetchone()

@router.post("/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterRequest):
    username = body.username.strip().lower()
    email = body.email.strip().lower()
    mobile_no = _normalize_mobile(body.mobile_no)
    full_name = body.full_name.strip()

    if len(body.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters.")

    try:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users (username, email, mobile_no, full_name, password_hash)
                    VALUES (%s, %s, %s, %s, %s)
                    RETURNING id, username, email, mobile_no, full_name
                    """,
                    (username, email, mobile_no, full_name, hash_password(body.password)),
                )
                user = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username, email, or mobile number already exists.")

    token = create_access_token(user["id"], user["username"])
    return {"access_token": token, "token_type": "bearer", "user": user}

@router.post("/login")
def login(body: LoginRequest):
    identifier = body.username.strip()
    username_key = identifier.lower()
    digits_key = "".join(ch for ch in identifier if ch.isdigit()) or "__none__"

    with get_db() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM users WHERE username = %s OR mobile_no = %s LIMIT 1",
                (username_key, digits_key),
            )
            user = cur.fetchone()

    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username/mobile number or password.")

    token = create_access_token(user["id"], user["username"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "username": user["username"],
            "email": user["email"],
            "mobile_no": user["mobile_no"],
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
    mobile_no = _normalize_mobile(body.mobile_no)

    if not full_name or not username or not email:
        raise HTTPException(status_code=400, detail="Full name, username, email, and mobile number are required.")

    try:
        with get_db() as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE users
                    SET full_name = %s, username = %s, email = %s, mobile_no = %s
                    WHERE id = %s
                    RETURNING id, username, email, mobile_no, full_name, avatar_url, last_seen
                    """,
                    (full_name, username, email, mobile_no, current_user["id"]),
                )
                updated = cur.fetchone()
            conn.commit()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username, email, or mobile number is already taken.")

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


@router.post("/otp/send")
def send_otp(body: OtpSendRequest):
    with get_db() as conn:
        with conn.cursor() as cur:
            user = _find_user_by_identifier(cur, body.identifier)
            if not user:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="No account found with that mobile number or username.",
                )

            # Enforce 60-second resend cooldown
            cur.execute(
                "SELECT created_at FROM otp_codes WHERE user_id = %s ORDER BY id DESC LIMIT 1",
                (user["id"],),
            )
            last_otp = cur.fetchone()
            if last_otp and last_otp["created_at"]:
                elapsed = (datetime.now() - last_otp["created_at"]).total_seconds()
                if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
                    wait_sec = int(OTP_RESEND_COOLDOWN_SECONDS - elapsed) + 1
                    raise HTTPException(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        detail=f"Please wait {wait_sec}s before requesting another OTP.",
                    )

            # Invalidate any older unused OTPs for this user
            cur.execute("UPDATE otp_codes SET used = TRUE WHERE user_id = %s AND used = FALSE", (user["id"],))

            otp = f"{secrets.randbelow(1_000_000):06d}"
            expires_at = datetime.now() + timedelta(minutes=OTP_EXPIRE_MINUTES)
            cur.execute(
                """
                INSERT INTO otp_codes (user_id, mobile_no, otp_hash, expires_at)
                VALUES (%s, %s, %s, %s)
                """,
                (user["id"], user["mobile_no"] or "", hash_password(otp), expires_at),
            )
        conn.commit()

    masked = f"******{(user['mobile_no'] or '')[-4:]}" if user.get("mobile_no") else user["username"]
    print(f"[GOSSIFY DEV OTP] User={user['username']} Mobile={user.get('mobile_no')} OTP={otp} (expires in {OTP_EXPIRE_MINUTES}m)")

    resp = {
        "status": "ok",
        "message": f"OTP sent to {masked}",
        "expires_in_seconds": OTP_EXPIRE_MINUTES * 60,
        "resend_in_seconds": OTP_RESEND_COOLDOWN_SECONDS,
    }
    # In local dev (no SMS gateway configured), include OTP for easy testing
    if APP_ENV != "prod":
        resp["dev_otp"] = otp
    return resp


@router.post("/otp/verify")
def verify_otp(body: OtpVerifyRequest):
    otp_input = "".join(ch for ch in (body.otp or "") if ch.isdigit())
    if len(otp_input) != 6:
        raise HTTPException(status_code=400, detail="Enter the 6-digit OTP.")

    with get_db() as conn:
        with conn.cursor() as cur:
            user = _find_user_by_identifier(cur, body.identifier)
            if not user:
                raise HTTPException(status_code=401, detail="Invalid account or OTP.")

            cur.execute(
                """
                SELECT * FROM otp_codes
                WHERE user_id = %s AND used = FALSE
                ORDER BY id DESC
                LIMIT 1
                """,
                (user["id"],),
            )
            record = cur.fetchone()
            if not record:
                raise HTTPException(status_code=400, detail="No active OTP found. Please request a new OTP.")

            if record["expires_at"] < datetime.now():
                cur.execute("UPDATE otp_codes SET used = TRUE WHERE id = %s", (record["id"],))
                conn.commit()
                raise HTTPException(status_code=400, detail="OTP has expired. Please request a new OTP.")

            if record["attempts"] >= OTP_MAX_ATTEMPTS:
                cur.execute("UPDATE otp_codes SET used = TRUE WHERE id = %s", (record["id"],))
                conn.commit()
                raise HTTPException(status_code=429, detail="Too many wrong attempts. Please request a new OTP.")

            if not verify_password(otp_input, record["otp_hash"]):
                cur.execute("UPDATE otp_codes SET attempts = attempts + 1 WHERE id = %s", (record["id"],))
                conn.commit()
                left = max(0, OTP_MAX_ATTEMPTS - (record["attempts"] + 1))
                raise HTTPException(status_code=401, detail=f"Incorrect OTP. {left} attempt(s) left.")

            # Success — mark single-use OTP consumed
            cur.execute("UPDATE otp_codes SET used = TRUE WHERE id = %s", (record["id"],))
        conn.commit()

    token = create_access_token(user["id"], user["username"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user["id"],
            "username": user["username"],
            "email": user["email"],
            "mobile_no": user["mobile_no"],
            "full_name": user["full_name"],
        },
    }