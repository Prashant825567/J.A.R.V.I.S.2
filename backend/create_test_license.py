#!/usr/bin/env python3
import os
from dotenv import load_dotenv
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, firestore
from datetime import datetime, timezone

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Initialize Firebase if not already initialized
if not firebase_admin._apps:
    cred = credentials.Certificate({
        "type": "service_account",
        "project_id": os.environ.get('FIREBASE_PROJECT_ID', 'jarvis-f61ca'),
        "private_key_id": os.environ.get('FIREBASE_PRIVATE_KEY_ID'),
        "private_key": os.environ.get('FIREBASE_PRIVATE_KEY', '').replace('\\n', '\n'),
        "client_email": os.environ.get('FIREBASE_CLIENT_EMAIL'),
        "client_id": os.environ.get('FIREBASE_CLIENT_ID'),
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
        "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs"
    })
    firebase_admin.initialize_app(cred)

firestore_db = firestore.client()

# Create a test license key with 1 hour (3600 seconds)
license_key = "JARVIS-TEST-DEMO-0001"
license_data = {
    "license_key": license_key,
    "total_time": 3600,  # 1 hour
    "remaining_time": 3600,
    "active": True,
    "is_active": False,
    "created_at": datetime.now(timezone.utc).isoformat(),
    "session_start_time": None
}

try:
    firestore_db.collection('licenses').document(license_key).set(license_data)
    print(f"✅ Test license key created successfully!")
    print(f"License Key: {license_key}")
    print(f"Time: 1 hour (3600 seconds)")
    print(f"\nYou can now use this key to test the application.")
except Exception as e:
    print(f"❌ Error creating license key: {e}")
