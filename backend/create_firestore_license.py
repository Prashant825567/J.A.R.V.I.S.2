import os
from dotenv import load_dotenv
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, firestore

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

if not firebase_admin._apps:
    cred = credentials.Certificate({
        "type": "service_account",
        "project_id": os.environ.get('FIREBASE_PROJECT_ID', 'jarvis-f61ca'),
        "private_key_id": "dummy",
        "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC7VJTUt9Us8cKj\nMzEfYyjiWA4R4/M2bS1+fWIcPm15j7A0xfxd6UWiL3Hxu9B+3nQ8nGxvcGDNn2sM\nMOlcPDh+l7M=\n-----END PRIVATE KEY-----\n",
        "client_email": "firebase-adminsdk@jarvis-f61ca.iam.gserviceaccount.com",
        "client_id": "dummy",
        "auth_uri": "https://accounts.google.com/o/oauth2/auth",
        "token_uri": "https://oauth2.googleapis.com/token",
        "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs"
    })
    firebase_admin.initialize_app(cred)

firestore_db = firestore.client()

license_key = "DEMO-TEST-ABCD-1234"
license_data = {
    "active": True,
    "remaining_time": 3600,
    "is_active": False,
    "session_start_time": None,
    "created_at": "2025-01-01T00:00:00Z"
}

license_ref = firestore_db.collection('licenses').document(license_key)
license_ref.set(license_data)

print(f"✓ Created Firestore license key: {license_key}")
print(f"✓ Remaining time: 3600 seconds (1 hour)")
print(f"✓ Collection: licenses")
print(f"✓ Document ID: {license_key}")
