# main.py (updated)
# FastAPI backend — updated per user request:
# - Removed DTW (kept MRE)
# - Added encryption success % (percentage of values changed)
# - Image uploads now convert to pixel matrix (grayscale) and return matrix info
# - No explicit file-size restriction in application code (note: reverse proxies may still limit)

import io
import csv
import re
import random
import string
import smtplib
import base64
import hashlib
import math
from email.mime.text import MIMEText
from datetime import datetime, timedelta
from typing import Optional, List

import boto3
import bcrypt
import mysql.connector
import numpy as np
import pandas as pd
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from Crypto.Cipher import AES
from PIL import Image
import pytesseract
from dotenv import load_dotenv
import os

pytesseract.pytesseract.tesseract_cmd = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

print(pytesseract.get_tesseract_version())

# ==================== CONFIG ====================


# ==================== ENCRYPTION HELPERS (AES-EAX) ====================
def _get_aes_key():
    return hashlib.sha256(SECRET_KEY.encode()).digest()

def encrypt_data(value: str) -> str:
    if not isinstance(value, str):
        value = str(value)
    try:
        key = _get_aes_key()
        cipher = AES.new(key, AES.MODE_EAX)
        ciphertext, tag = cipher.encrypt_and_digest(value.encode("utf-8"))
        payload = cipher.nonce + tag + ciphertext
        return base64.b64encode(payload).decode("utf-8")
    except Exception as e:
        print("encrypt_data error:", e)
        return value

def decrypt_data(value: str) -> str:
    if not isinstance(value, str):
        return value
    try:
        raw = base64.b64decode(value.encode("utf-8"))
        nonce = raw[:16]
        tag = raw[16:32]
        ciphertext = raw[32:]
        key = _get_aes_key()
        cipher = AES.new(key, AES.MODE_EAX, nonce=nonce)
        plaintext = cipher.decrypt_and_verify(ciphertext, tag)
        return plaintext.decode("utf-8")
    except Exception:
        return value

# ==================== SENSITIVE COLUMNS ====================
SENSITIVE_COLUMNS = ["Name", "ID", "PatientID", "Aadhaar", "Phone", "Address", "Email"]

def split_sensitive_non_sensitive(headers: List[str]):
    sens = [i for i, h in enumerate(headers) if h in SENSITIVE_COLUMNS]
    nonsens = [i for i, h in enumerate(headers) if h not in SENSITIVE_COLUMNS]
    return sens, nonsens

# ==================== S3 + DB INITIALIZATION ====================
s3 = None
try:
    if AWS_ACCESS_KEY and AWS_SECRET_KEY:
        s3 = boto3.client(
            "s3",
            aws_access_key_id=AWS_ACCESS_KEY,
            aws_secret_access_key=AWS_SECRET_KEY,
            region_name=AWS_REGION,
        )
        print("S3 client initialized")
    else:
        print("S3 credentials missing - S3 disabled")
        s3 = None
except Exception as e:
    print("S3 init error:", e)
    s3 = None

db = None
cursor = None
try:
    db = mysql.connector.connect(
        host=DB_HOST,
        user=DB_USER,
        password=DB_PASSWORD,
        database=DB_NAME,
        auth_plugin="mysql_native_password",
        connection_timeout=10,
    )
    cursor = db.cursor(dictionary=True)
    print("MySQL connected")
except Exception as e:
    print("DB connection failed:", e)
    db = None
    cursor = None

# ==================== FASTAPI INIT ====================
app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ==================== Pydantic Models ====================
class RegisterVerifyModel(BaseModel):
    name: str
    dob: str
    gender: str
    email: str
    password: str
    otp: Optional[str] = None

class PublicRegisterModel(BaseModel):
    name: str
    email: str
    password: str

class LoginModel(BaseModel):
    email: str
    password: str

class OTPModel(BaseModel):
    email: str

class ResetModel(BaseModel):
    email: str
    otp: Optional[str] = None
    new_password: str

class UploadModel(BaseModel):
    email: str
    dataset_name: str
    raw_data: List[List]
    noisy_data: List[List]
    mechanism: Optional[str] = "laplace"
    headers: Optional[List[str]] = None

class VerifyOtpModel(BaseModel):
    email: str
    otp: str
    key: str

class PublicResetModel(BaseModel):
    email: str
    new_password: str

# ==================== DEV OTP STORE ====================
otp_store = {}

# ==================== HELPERS ====================
def send_email(to_email: str, subject: str, body: str) -> bool:
    if not EMAIL_SENDER or not EMAIL_PASSWORD:
        print("Email config missing")
        return False
    msg = MIMEText(body)
    msg["Subject"] = subject
    msg["From"] = EMAIL_SENDER
    msg["To"] = to_email
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465) as server:
            server.login(EMAIL_SENDER, EMAIL_PASSWORD)
            server.sendmail(EMAIL_SENDER, [to_email], msg.as_string())
        return True
    except Exception as e:
        print("send_email error:", e)
        return False

def generate_otp(length: int = 6) -> str:
    return "".join(random.choices(string.digits, k=length))

def validate_password(password: str):
    if not isinstance(password, str):
        return False, "Password must be a string"
    if len(password) < 8:
        return False, "Password must be at least 8 characters long"
    if not re.search(r"[A-Z]", password):
        return False, "Password must contain at least one uppercase letter"
    if not re.search(r"[a-z]", password):
        return False, "Password must contain at least one lowercase letter"
    if not re.search(r"\d", password):
        return False, "Password must contain at least one digit"
    if not re.search(r"[^A-Za-z0-9]", password):
        return False, "Password must contain at least one special character"
    return True, None

# ==================== MRE Utility (keep) ====================
def mean_relative_error(true, pred):
    true_arr = np.array(true, dtype=float)
    pred_arr = np.array(pred, dtype=float)
    mask = (true_arr != 0)
    if mask.sum() == 0:
        return float("nan")
    return np.mean(np.abs((pred_arr[mask] - true_arr[mask]) / true_arr[mask]))

# ==================== NEW: Encryption Success % ====================
def encryption_success_rate(raw_values, noisy_values, tol: float = 1e-6):
    """Return percentage of values that actually changed after noising.
    Works with numpy arrays or nested lists. Uses absolute difference > tol to count as changed."""
    raw_flat = np.array(raw_values, dtype=float).flatten()
    noisy_flat = np.array(noisy_values, dtype=float).flatten()
    n = min(len(raw_flat), len(noisy_flat))
    if n == 0:
        return float("nan")
    raw_flat = raw_flat[:n]
    noisy_flat = noisy_flat[:n]
    changed = np.abs(raw_flat - noisy_flat) > tol
    changed_count = np.sum(changed)
    return round((changed_count / n) * 100.0, 2)

# ==================== ROUTES ====================
@app.get("/ping")
def ping():
    return {"status": "ok", "time": datetime.utcnow().isoformat() + "Z"}

# ---------- CSV / Image Converter ----------
@app.post("/convert-to-csv")
async def convert_to_csv(file: UploadFile = File(...), image_as_matrix: bool = True):
    """Convert an uploaded file into CSV-like rows.
    For images: if image_as_matrix=True, convert to grayscale pixel matrix and return shape + a small preview.
    Note: this endpoint does not impose an application-level file size limit. Reverse proxies (nginx) or Uvicorn/Gunicorn
    worker settings may still impose limits — configure them separately if needed.
    """
    try:
        content = await file.read()
        ext = file.filename.split(".")[-1].lower()

        if ext in ["xls", "xlsx"]:
            df = pd.read_excel(io.BytesIO(content))
            rows = df.fillna("").astype(str).values.tolist()
            headers = df.columns.tolist()
            return {"status": "success", "headers": headers, "rows": rows, "total_rows": len(rows)}

        elif ext == "json":
            df = pd.read_json(io.BytesIO(content))
            rows = df.fillna("").astype(str).values.tolist()
            headers = df.columns.tolist()
            return {"status": "success", "headers": headers, "rows": rows, "total_rows": len(rows)}

        elif ext in ["txt", "tsv"]:
            df = pd.read_csv(io.BytesIO(content), sep=None, engine="python")
            rows = df.fillna("").astype(str).values.tolist()
            headers = df.columns.tolist()
            return {"status": "success", "headers": headers, "rows": rows, "total_rows": len(rows)}

        elif ext == "csv":
            df = pd.read_csv(io.BytesIO(content))
            rows = df.fillna("").astype(str).values.tolist()
            headers = df.columns.tolist()
            return {"status": "success", "headers": headers, "rows": rows, "total_rows": len(rows)}

        elif ext in ["png", "jpg", "jpeg"]:
            # Convert image to grayscale pixel matrix
            image = Image.open(io.BytesIO(content)).convert("L")  # L = grayscale
            matrix = np.array(image, dtype=np.uint8)
            h, w = matrix.shape
            # Optionally normalize to 0-1 if needed downstream (we return raw pixels 0-255)
            preview_rows = matrix.tolist()[:10]  # limit preview to first 10 rows
            return {
                "status": "success",
                "type": "image_matrix",
                "shape": [h, w],
                "preview_rows": preview_rows,
                "total_rows": h,
                "total_cols": w,
            }

        else:
            return {"status": "error", "detail": f"Unsupported file type: {ext}"}

    except Exception as e:
        print("convert-to-csv error:", e)
        return {"status": "error", "detail": str(e)}

# ---------- OWNER: OTP & REGISTER ----------
@app.post("/register-otp")
def register_otp(data: OTPModel):
    otp = generate_otp()
    otp_store[data.email] = otp
    sent = send_email(data.email, "Registration OTP", f"Your OTP is {otp}")
    return {"status": "success" if sent else "error", "detail": None if sent else "email failed"}

@app.post("/register")
def register(data: RegisterVerifyModel):
    if otp_store.get(data.email) != (data.otp or None):
        return {"status": "error", "detail": "Invalid OTP"}
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT id FROM users WHERE email=%s", (data.email,))
        if cursor.fetchone():
            return {"status": "error", "detail": "Email already registered"}

        ok, msg = validate_password(data.password)
        if not ok:
            return {"status": "error", "detail": msg}

        hashed_pw = bcrypt.hashpw(data.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        cursor.execute(
            "INSERT INTO users (name, dob, gender, email, password, created_at) VALUES (%s,%s,%s,%s,%s,%s)",
            (data.name, data.dob, data.gender, data.email, hashed_pw, datetime.utcnow())
        )
        db.commit()
        otp_store.pop(data.email, None)
        return {"status": "success"}
    except Exception as e:
        print("register error:", e)
        return {"status": "error", "detail": str(e)}

@app.post("/login")
def login(data: LoginModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT * FROM users WHERE email=%s", (data.email,))
        user = cursor.fetchone()
        if not user:
            return {"status": "error", "detail": "Invalid credentials"}
        if not bcrypt.checkpw(data.password.encode("utf-8"), user["password"].encode("utf-8")):
            return {"status": "error", "detail": "Invalid credentials"}
        return {"status": "success"}
    except Exception as e:
        print("login error:", e)
        return {"status": "error", "detail": str(e)}

# ---------- OWNER: request OTP & reset ----------
otp_store = {}
OTP_EXPIRY_MINUTES = 5

def verify_otp(email: str, otp: str) -> bool:
    entry = otp_store.get(email)
    if not entry:
        return False
    if datetime.utcnow() > entry["expires_at"]:
        otp_store.pop(email, None)
        return False
    if entry["otp"] != otp:
        return False
    otp_store.pop(email, None)
    return True

@app.post("/request-otp")
def request_otp(data: OTPModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT id FROM users WHERE email=%s", (data.email,))
        if not cursor.fetchone():
            return {"status": "error", "detail": "Email not registered"}

        otp = generate_otp()
        expires_at = datetime.utcnow() + timedelta(minutes=OTP_EXPIRY_MINUTES)
        otp_store[data.email] = {"otp": otp, "expires_at": expires_at}

        sent = send_email(
            data.email,
            "Your OTP Code",
            f"Your OTP is {otp}. It expires in {OTP_EXPIRY_MINUTES} minutes."
        )
        return {"status": "success" if sent else "error", "detail": None if sent else "email failed"}
    except Exception as e:
        print("request-otp error:", e)
        return {"status": "error", "detail": str(e)}


@app.post("/reset-password")
def reset_password(data: ResetModel):
    if not verify_otp(data.email, data.otp or ""):
        return {"status": "error", "detail": "Invalid or expired OTP"}

    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    
    ok, msg = validate_password(data.new_password)
    if not ok:
        return {"status": "error", "detail": msg}

    try:
        hashed_pw = bcrypt.hashpw(data.new_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        cursor.execute("UPDATE users SET password=%s WHERE email=%s", (hashed_pw, data.email))
        db.commit()
        return {"status": "success"}
    except Exception as e:
        print("reset-password error:", e)
        return {"status": "error", "detail": str(e)}


# ---------- UPLOAD DATA (owner) ----------
@app.post("/upload-data")
def upload_data(data: UploadModel):
    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}

    try:
        # ✅ 1. SAFELY FIX HEADERS
        if data.headers and len(data.headers) == len(data.raw_data[0]):
            headers = data.headers
        else:
            headers = [f"col_{i+1}" for i in range(len(data.raw_data[0]))]

        # ✅ 2. CREATE DATAFRAMES WITH HEADERS
        df_raw = pd.DataFrame(data.raw_data, columns=headers)
        df_noisy = pd.DataFrame(data.noisy_data, columns=headers)

        dataset_name = data.dataset_name.replace(" ", "_")
        mechanism = (data.mechanism or "laplace").lower()

        raw_key = f"{data.email}/{dataset_name}_raw.csv"
        noisy_key = f"{data.email}/{dataset_name}_noisy_{mechanism}.csv"

        # ✅ 3. UPLOAD RAW CSV WITH HEADERS
        raw_buffer = io.StringIO()
        df_raw.to_csv(raw_buffer, index=False)
        s3.put_object(Bucket=AWS_BUCKET, Key=raw_key, Body=raw_buffer.getvalue())

        # ✅ 4. ENCRYPT ONLY SENSITIVE COLUMNS (KEEP OTHERS ORIGINAL)
        df_enc = df_noisy.copy()

        for col in df_enc.columns:
            if col in SENSITIVE_COLUMNS:
                df_enc[col] = df_enc[col].astype(str).apply(lambda x: encrypt_data(x))
            else:
                df_enc[col] = df_enc[col]  # ✅ DO NOT DESTROY NORMAL COLUMNS

        # ✅ 5. UPLOAD ENCRYPTED CSV WITH HEADERS
        noisy_buffer = io.StringIO()
        df_enc.to_csv(noisy_buffer, index=False)
        s3.put_object(Bucket=AWS_BUCKET, Key=noisy_key, Body=noisy_buffer.getvalue())

        # ✅ 6. ACCURACY METRICS (NUMERIC ONLY — FIXED)
        numeric_cols = df_noisy.select_dtypes(include=["number"]).columns.tolist()

        if numeric_cols:
            raw_numeric = df_raw[numeric_cols].fillna(0).values
            noisy_numeric = df_noisy[numeric_cols].fillna(0).values
            mre = mean_relative_error(raw_numeric, noisy_numeric)
            encryption_success = encryption_success_rate(raw_numeric, noisy_numeric)
        else:
            mre = 0
            encryption_success = 0

        # ✅ 7. PREVIEWS WITH HEADERS PRESERVED
        preview_raw = df_raw.head(5).astype(str).values.tolist()
        preview_noisy = df_enc.head(5).astype(str).values.tolist()  # ✅ USE ENCRYPTED PREVIEW

        return {
            "status": "success",
            "rows_received": int(len(df_raw)),
            "average_mre": float(mre),
            "encryption_success_percent": float(encryption_success),
            "mechanism_used": mechanism,
            "headers": headers,  # ✅ SEND HEADERS TO FRONTEND
            "preview_raw": preview_raw,
            "preview_noisy": preview_noisy
        }

    except Exception as e:
        print("upload-data error:", e)
        return {"status": "error", "detail": str(e)}



# ---------- OWNER: list datasets ----------
@app.get("/list-datasets")
def list_datasets(email: str):
    """List S3 objects for a given owner (prefix by email)."""
    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}
    try:
        response = s3.list_objects_v2(Bucket=AWS_BUCKET, Prefix=f"{email}/")
        if "Contents" not in response:
            return {"status": "success", "datasets": []}
        files = [obj["Key"] for obj in response["Contents"]]
        return {"status": "success", "datasets": sorted(files, reverse=True)}
    except Exception as e:
        print("list-datasets error:", e)
        return {"status": "error", "detail": str(e)}
    OTP_EXPIRY_MINUTES = 5  # keep same as registration/reset
otp_store = {}  # shared store for all OTPs

@app.post("/owner-request-otp")
def owner_request_otp(data: OTPModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    
    try:
        # check if user exists
        cursor.execute("SELECT id FROM users WHERE email=%s", (data.email,))
        if not cursor.fetchone():
            return {"status": "error", "detail": "Email not registered"}
        
        # generate OTP
        otp = generate_otp()
        expires_at = datetime.utcnow() + timedelta(minutes=OTP_EXPIRY_MINUTES)
        otp_store[data.email] = {"otp": otp, "expires_at": expires_at}

        sent = send_email(
            data.email,
            "Your OTP Code",
            f"Your OTP is {otp}. It expires in {OTP_EXPIRY_MINUTES} minutes."
        )
        return {"status": "success" if sent else "error", "detail": None if sent else "email failed"}
    except Exception as e:
        print("owner-request-otp error:", e)
        return {"status": "error", "detail": str(e)}

@app.post("/owner-resend-otp")
def owner_resend_otp(data: OTPModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    
    try:
        # check if user exists
        cursor.execute("SELECT id FROM users WHERE email=%s", (data.email,))
        if not cursor.fetchone():
            return {"status": "error", "detail": "Email not registered"}
        
        # generate new OTP
        otp = generate_otp()
        expires_at = datetime.utcnow() + timedelta(minutes=OTP_EXPIRY_MINUTES)
        otp_store[data.email] = {"otp": otp, "expires_at": expires_at}

        sent = send_email(
            data.email,
            "Your OTP Code (Resent)",
            f"Your new OTP is {otp}. It expires in {OTP_EXPIRY_MINUTES} minutes."
        )
        return {"status": "success" if sent else "error", "detail": None if sent else "email failed"}
    except Exception as e:
        print("owner-resend-otp error:", e)
        return {"status": "error", "detail": str(e)}


# ---------- OWNER: verify OTP -> presigned URL ----------
@app.post("/verify-otp")
def verify_otp_download(data: VerifyOtpModel):
    entry = otp_store.get(data.email)

    if not entry:
        return {"status": "error", "detail": "OTP not requested"}

    if datetime.utcnow() > entry["expires_at"]:
        otp_store.pop(data.email, None)
        return {"status": "error", "detail": "OTP expired"}

    if entry["otp"] != data.otp:
        return {"status": "error", "detail": "Invalid OTP"}

    # ✅ OTP is correct → remove after use
    otp_store.pop(data.email, None)

    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}

    try:
        url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": AWS_BUCKET, "Key": data.key},
            ExpiresIn=300
        )
        return {"status": "success", "url": url}

    except Exception as e:
        print("verify-otp-download error:", e)
        return {"status": "error", "detail": str(e)}


# ==================== PUBLIC ROUTES ====================
@app.post("/public-register")
def public_register(data: PublicRegisterModel):
    """Public users register (no OTP)."""
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT id FROM public_users WHERE email=%s", (data.email,))
        if cursor.fetchone():
            return {"status": "error", "detail": "Email already registered"}

        ok, msg = validate_password(data.password)
        if not ok:
            return {"status": "error", "detail": msg}

        hashed_pw = bcrypt.hashpw(data.password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        cursor.execute(
            "INSERT INTO public_users (name, email, password, created_at) VALUES (%s,%s,%s,%s)",
            (data.name, data.email, hashed_pw, datetime.utcnow())
        )
        db.commit()
        return {"status": "success"}
    except Exception as e:
        print("public-register error:", e)
        return {"status": "error", "detail": str(e)}

@app.post("/public-login")
def public_login(data: LoginModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT * FROM public_users WHERE email=%s", (data.email,))
        user = cursor.fetchone()
        if not user:
            return {"status": "error", "detail": "Invalid credentials"}
        if not bcrypt.checkpw(data.password.encode("utf-8"), user["password"].encode("utf-8")):
            return {"status": "error", "detail": "Invalid credentials"}
        return {"status": "success"}
    except Exception as e:
        print("public-login error:", e)
        return {"status": "error", "detail": str(e)}

@app.post("/public-reset-password")
def public_reset_password(data: PublicResetModel):
    if cursor is None:
        return {"status": "error", "detail": "DB unavailable"}
    try:
        cursor.execute("SELECT id FROM public_users WHERE email=%s", (data.email,))
        user = cursor.fetchone()
        if not user:
            return {"status": "error", "detail": "Email not registered"}
        ok, msg = validate_password(data.new_password)
        if not ok:
            return {"status": "error", "detail": msg}
        hashed_pw = bcrypt.hashpw(data.new_password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        cursor.execute("UPDATE public_users SET password=%s WHERE email=%s", (hashed_pw, data.email))
        db.commit()
        return {"status": "success"}
    except Exception as e:
        print("public-reset-password error:", e)
        return {"status": "error", "detail": str(e)}

# ---------- PUBLIC dataset listing (noisy only) ----------
@app.get("/list-noisy-datasets")
def list_noisy_datasets():
    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}
    try:
        response = s3.list_objects_v2(Bucket=AWS_BUCKET)
        if "Contents" not in response:
            return {"status": "success", "datasets": []}
        files = [obj["Key"] for obj in response["Contents"] if "_noisy_" in obj["Key"]]
        return {"status": "success", "datasets": sorted(files, reverse=True)}
    except Exception as e:
        print("list-noisy-datasets error:", e)
        return {"status": "error", "detail": str(e)}

# ---------- PUBLIC PREVIEW ----------
@app.get("/public-preview")
def public_preview(key: str, limit: int = 10):
    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}
    try:
        obj = s3.get_object(Bucket=AWS_BUCKET, Key=key)
        content = obj["Body"].read().decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(content), dtype=str)

        df = df.fillna("")

        for col in df.columns:
            if col not in SENSITIVE_COLUMNS:
                df[col] = df[col].apply(lambda v: v if v != "" else "")

        preview = df.head(limit).values.tolist()
        headers = df.columns.tolist()

        return {
            "status": "success",
            "headers": headers,
            "rows": preview,
            "rows_previewed": len(preview),
            "total_rows": df.shape[0],
        }
    except Exception as e:
        print("public-preview error:", e)
        return {"status": "error", "detail": str(e)}

# ---------- PUBLIC: download-public ----------
@app.get("/download-public")
def download_public(key: str):
    if s3 is None:
        return {"status": "error", "detail": "S3 not configured"}
    try:
        obj = s3.get_object(Bucket=AWS_BUCKET, Key=key)
        raw = obj["Body"].read().decode("utf-8", errors="replace")
        df = pd.read_csv(io.StringIO(raw), dtype=str)

        for col in df.columns:
            if col in SENSITIVE_COLUMNS:
                continue
            else:
                def safe_to_num(x):
                    try:
                        return float(x)
                    except Exception:
                        return x
                df[col] = df[col].apply(safe_to_num)

        temp_key = key.replace("_noisy_", "_publicview_")
        buffer = io.StringIO()
        df.to_csv(buffer, index=False)

        s3.put_object(Bucket=AWS_BUCKET, Key=temp_key, Body=buffer.getvalue())

        url = s3.generate_presigned_url(
            "get_object",
            Params={"Bucket": AWS_BUCKET, "Key": temp_key},
            ExpiresIn=600
        )

        return {"status": "success", "url": url}
    except Exception as e:
        print("download-public error:", e)
        return {"status": "error", "detail": str(e)}

# === End of file ===
