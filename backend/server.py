from fastapi import FastAPI, APIRouter, WebSocket, WebSocketDisconnect, HTTPException, Depends, UploadFile, File
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional, AsyncGenerator
import uuid
from datetime import datetime, timezone, timedelta
import json
import httpx
import asyncio
import io
import base64
from contextlib import asynccontextmanager

from deepgram import DeepgramClient
from elevenlabs import ElevenLabs

import firebase_admin
from firebase_admin import credentials, firestore

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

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

mongo_url = os.environ['MONGO_URL']
mongo_client = AsyncIOMotorClient(mongo_url)
db = mongo_client[os.environ['DB_NAME']]

deepgram_client = DeepgramClient(api_key=os.environ.get('DEEPGRAM_API_KEY', ''))
elevenlabs_client = ElevenLabs(api_key=os.environ.get('ELEVENLABS_API_KEY', ''))

app = FastAPI()
api_router = APIRouter(prefix="/api")

class LicenseVerifyRequest(BaseModel):
    license_key: str

class LicenseVerifyResponse(BaseModel):
    valid: bool
    remaining_time: int
    message: str

class TimerStartRequest(BaseModel):
    license_key: str

class TimerStartResponse(BaseModel):
    success: bool
    remaining_time: int
    server_time: str

class TimerStopRequest(BaseModel):
    license_key: str
    elapsed_time: int

class TimerStopResponse(BaseModel):
    success: bool
    remaining_time: int

class TimerStatusRequest(BaseModel):
    license_key: str

class TimerStatusResponse(BaseModel):
    remaining_time: int
    is_active: bool
    server_time: str

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    license_key: str
    messages: List[ChatMessage]

class TranscribeResponse(BaseModel):
    text: str
    success: bool

class SynthesizeRequest(BaseModel):
    text: str
    license_key: str

class SynthesizeResponse(BaseModel):
    audio_base64: str
    success: bool

@api_router.post("/license/verify", response_model=LicenseVerifyResponse)
async def verify_license(request: LicenseVerifyRequest):
    try:
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists:
            return LicenseVerifyResponse(
                valid=False,
                remaining_time=0,
                message="Invalid license key"
            )
        
        license_data = license_doc.to_dict()
        
        if not license_data.get("active", False):
            return LicenseVerifyResponse(
                valid=False,
                remaining_time=0,
                message="License key is inactive"
            )
        
        remaining_time = license_data.get("remaining_time", 0)
        
        if remaining_time <= 0:
            return LicenseVerifyResponse(
                valid=False,
                remaining_time=0,
                message="License time expired"
            )
        
        return LicenseVerifyResponse(
            valid=True,
            remaining_time=remaining_time,
            message="License verified successfully"
        )
    
    except Exception as e:
        logging.error(f"Error verifying license: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/timer/start", response_model=TimerStartResponse)
async def start_timer(request: TimerStartRequest):
    try:
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists or not license_doc.to_dict().get("active"):
            raise HTTPException(status_code=403, detail="Invalid license")
        
        license_data = license_doc.to_dict()
        remaining_time = license_data.get("remaining_time", 0)
        
        if remaining_time <= 0:
            raise HTTPException(status_code=403, detail="No time remaining")
        
        server_time = datetime.now(timezone.utc).isoformat()
        
        license_ref.update({
            "session_start_time": server_time,
            "is_active": True
        })
        
        return TimerStartResponse(
            success=True,
            remaining_time=remaining_time,
            server_time=server_time
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error starting timer: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/timer/stop", response_model=TimerStopResponse)
async def stop_timer(request: TimerStopRequest):
    try:
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists:
            raise HTTPException(status_code=403, detail="Invalid license")
        
        license_data = license_doc.to_dict()
        current_remaining = license_data.get("remaining_time", 0)
        new_remaining = max(0, current_remaining - request.elapsed_time)
        
        license_ref.update({
            "remaining_time": new_remaining,
            "is_active": False,
            "session_start_time": None
        })
        
        return TimerStopResponse(
            success=True,
            remaining_time=new_remaining
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error stopping timer: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/timer/status", response_model=TimerStatusResponse)
async def get_timer_status(request: TimerStatusRequest):
    try:
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists:
            raise HTTPException(status_code=403, detail="Invalid license")
        
        license_data = license_doc.to_dict()
        
        return TimerStatusResponse(
            remaining_time=license_data.get("remaining_time", 0),
            is_active=license_data.get("is_active", False),
            server_time=datetime.now(timezone.utc).isoformat()
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error getting timer status: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.websocket("/chat/stream")
async def chat_stream(websocket: WebSocket):
    await websocket.accept()
    
    try:
        while True:
            data = await websocket.receive_text()
            request_data = json.loads(data)
            
            license_key = request_data.get("license_key")
            messages = request_data.get("messages", [])
            
            license_ref = firestore_db.collection('licenses').document(license_key)
            license_doc = license_ref.get()
            
            if not license_doc.exists or license_doc.to_dict().get("remaining_time", 0) <= 0:
                await websocket.send_json({
                    "type": "error",
                    "message": "License expired or invalid"
                })
                continue
            
            openrouter_messages = [
                {"role": msg.get("role"), "content": msg.get("content")}
                for msg in messages
            ]
            
            async with httpx.AsyncClient(timeout=60.0) as client:
                try:
                    async with client.stream(
                        "POST",
                        "https://openrouter.ai/api/v1/chat/completions",
                        headers={
                            "Authorization": f"Bearer {os.environ.get('OPENROUTER_API_KEY', '')}",
                            "Content-Type": "application/json"
                        },
                        json={
                            "model": "openai/gpt-4o-mini",
                            "messages": openrouter_messages,
                            "stream": True
                        }
                    ) as response:
                        if response.status_code != 200:
                            error_text = await response.aread()
                            await websocket.send_json({
                                "type": "error",
                                "message": f"OpenRouter API error: {error_text.decode()}"
                            })
                            continue
                        
                        async for line in response.aiter_lines():
                            if line.startswith("data: "):
                                chunk_data = line[6:]
                                
                                if chunk_data == "[DONE]":
                                    await websocket.send_json({
                                        "type": "done"
                                    })
                                    break
                                
                                try:
                                    chunk_json = json.loads(chunk_data)
                                    
                                    if "choices" in chunk_json and len(chunk_json["choices"]) > 0:
                                        delta = chunk_json["choices"][0].get("delta", {})
                                        content = delta.get("content", "")
                                        
                                        if content:
                                            await websocket.send_json({
                                                "type": "chunk",
                                                "content": content
                                            })
                                
                                except json.JSONDecodeError:
                                    continue
                
                except Exception as e:
                    logging.error(f"OpenRouter streaming error: {e}")
                    await websocket.send_json({
                        "type": "error",
                        "message": str(e)
                    })
    
    except WebSocketDisconnect:
        logging.info("Client disconnected")
    except Exception as e:
        logging.error(f"WebSocket error: {e}")

@api_router.post("/voice/transcribe", response_model=TranscribeResponse)
async def transcribe_audio(audio_file: UploadFile = File(...)):
    try:
        audio_content = await audio_file.read()
        
        transcription = deepgram_client.listen.rest.v("1").transcribe_file(
            {"buffer": audio_content, "mimetype": audio_file.content_type or "audio/webm"},
            {"model": "nova-3", "smart_format": True}
        )
        
        text = ""
        if hasattr(transcription, 'results') and transcription.results:
            if hasattr(transcription.results, 'channels') and transcription.results.channels:
                if len(transcription.results.channels) > 0:
                    alternatives = transcription.results.channels[0].alternatives
                    if alternatives and len(alternatives) > 0:
                        text = alternatives[0].transcript
        
        return TranscribeResponse(
            text=text,
            success=True
        )
    
    except Exception as e:
        logging.error(f"Transcription error: {e}")
        return TranscribeResponse(
            text="",
            success=False
        )

@api_router.post("/voice/synthesize", response_model=SynthesizeResponse)
async def synthesize_speech(request: SynthesizeRequest):
    try:
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists or license_doc.to_dict().get("remaining_time", 0) <= 0:
            raise HTTPException(status_code=403, detail="License expired or invalid")
        
        audio_generator = elevenlabs_client.text_to_speech.convert(
            text=request.text,
            voice_id=os.environ.get('ELEVENLABS_VOICE_ID', 'NihRgaLj2HWAjvZ5XNxl'),
            model_id="eleven_multilingual_v2"
        )
        
        audio_data = b""
        for chunk in audio_generator:
            audio_data += chunk
        
        audio_b64 = base64.b64encode(audio_data).decode()
        
        return SynthesizeResponse(
            audio_base64=audio_b64,
            success=True
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"TTS error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

# Admin Panel Routes
class AdminLoginRequest(BaseModel):
    password: str

class AdminLoginResponse(BaseModel):
    success: bool
    message: str

class AdminGenerateKeyRequest(BaseModel):
    password: str
    days: int = 0
    hours: int = 0
    minutes: int = 0
    seconds: int = 0

class AdminGenerateKeyResponse(BaseModel):
    success: bool
    license_key: str
    total_time: int
    message: str

class AdminListKeysRequest(BaseModel):
    password: str

class LicenseKeyInfo(BaseModel):
    license_key: str
    total_time: int
    remaining_time: int
    active: bool
    is_active: bool
    created_at: str
    session_start_time: Optional[str]

class AdminListKeysResponse(BaseModel):
    success: bool
    keys: List[LicenseKeyInfo]

class AdminUpdateKeyRequest(BaseModel):
    password: str
    license_key: str
    active: bool

class AdminUpdateKeyResponse(BaseModel):
    success: bool
    message: str

class AdminDeleteKeyRequest(BaseModel):
    password: str
    license_key: str

class AdminDeleteKeyResponse(BaseModel):
    success: bool
    message: str

@api_router.post("/admin/login", response_model=AdminLoginResponse)
async def admin_login(request: AdminLoginRequest):
    try:
        admin_password = os.environ.get('ADMIN_PASSWORD', 'Prashant')
        
        if request.password == admin_password:
            return AdminLoginResponse(
                success=True,
                message="Login successful"
            )
        else:
            return AdminLoginResponse(
                success=False,
                message="Invalid password"
            )
    except Exception as e:
        logging.error(f"Admin login error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/admin/generate-key", response_model=AdminGenerateKeyResponse)
async def admin_generate_key(request: AdminGenerateKeyRequest):
    try:
        admin_password = os.environ.get('ADMIN_PASSWORD', 'Prashant')
        
        if request.password != admin_password:
            raise HTTPException(status_code=403, detail="Invalid admin password")
        
        # Calculate total time in seconds
        total_seconds = (
            request.days * 24 * 60 * 60 +
            request.hours * 60 * 60 +
            request.minutes * 60 +
            request.seconds
        )
        
        if total_seconds <= 0:
            raise HTTPException(status_code=400, detail="Time must be greater than 0")
        
        # Generate unique license key
        license_key = f"JARVIS-{uuid.uuid4().hex[:8].upper()}-{uuid.uuid4().hex[:4].upper()}"
        
        # Create license in Firestore
        license_data = {
            "license_key": license_key,
            "total_time": total_seconds,
            "remaining_time": total_seconds,
            "active": True,
            "is_active": False,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "session_start_time": None
        }
        
        firestore_db.collection('licenses').document(license_key).set(license_data)
        
        return AdminGenerateKeyResponse(
            success=True,
            license_key=license_key,
            total_time=total_seconds,
            message="License key generated successfully"
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Generate key error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/admin/list-keys", response_model=AdminListKeysResponse)
async def admin_list_keys(request: AdminListKeysRequest):
    try:
        admin_password = os.environ.get('ADMIN_PASSWORD', 'Prashant')
        
        if request.password != admin_password:
            raise HTTPException(status_code=403, detail="Invalid admin password")
        
        # Get all licenses from Firestore
        licenses_ref = firestore_db.collection('licenses')
        docs = licenses_ref.stream()
        
        keys = []
        for doc in docs:
            data = doc.to_dict()
            keys.append(LicenseKeyInfo(
                license_key=data.get('license_key', doc.id),
                total_time=data.get('total_time', 0),
                remaining_time=data.get('remaining_time', 0),
                active=data.get('active', False),
                is_active=data.get('is_active', False),
                created_at=data.get('created_at', ''),
                session_start_time=data.get('session_start_time')
            ))
        
        return AdminListKeysResponse(
            success=True,
            keys=keys
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"List keys error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/admin/update-key", response_model=AdminUpdateKeyResponse)
async def admin_update_key(request: AdminUpdateKeyRequest):
    try:
        admin_password = os.environ.get('ADMIN_PASSWORD', 'Prashant')
        
        if request.password != admin_password:
            raise HTTPException(status_code=403, detail="Invalid admin password")
        
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists:
            raise HTTPException(status_code=404, detail="License key not found")
        
        license_ref.update({
            "active": request.active
        })
        
        status = "enabled" if request.active else "disabled"
        return AdminUpdateKeyResponse(
            success=True,
            message=f"License key {status} successfully"
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Update key error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

@api_router.post("/admin/delete-key", response_model=AdminDeleteKeyResponse)
async def admin_delete_key(request: AdminDeleteKeyRequest):
    try:
        admin_password = os.environ.get('ADMIN_PASSWORD', 'Prashant')
        
        if request.password != admin_password:
            raise HTTPException(status_code=403, detail="Invalid admin password")
        
        license_ref = firestore_db.collection('licenses').document(request.license_key)
        license_doc = license_ref.get()
        
        if not license_doc.exists:
            raise HTTPException(status_code=404, detail="License key not found")
        
        license_ref.delete()
        
        return AdminDeleteKeyResponse(
            success=True,
            message="License key deleted successfully"
        )
    
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Delete key error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    mongo_client.close()