import asyncio
from motor.motor_asyncio import AsyncIOMotorClient
import os
from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

async def create_sample_license():
    mongo_url = os.environ['MONGO_URL']
    client = AsyncIOMotorClient(mongo_url)
    db = client[os.environ['DB_NAME']]
    
    sample_license = {
        "key": "DEMO-TEST-ABCD-1234",
        "active": True,
        "remaining_time": 3600,
        "is_active": False,
        "session_start_time": None,
        "created_at": "2025-01-01T00:00:00Z"
    }
    
    existing = await db.licenses.find_one({"key": sample_license["key"]})
    
    if existing:
        print(f"License key already exists: {sample_license['key']}")
    else:
        await db.licenses.insert_one(sample_license)
        print(f"Created sample license key: {sample_license['key']}")
        print(f"Remaining time: {sample_license['remaining_time']} seconds (1 hour)")
    
    client.close()

if __name__ == "__main__":
    asyncio.run(create_sample_license())
