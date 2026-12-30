from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.dependencies import require_service_access
from app.routers import chat, context, embeddings, escalation, sentiment, suggest, triage
from app.services.openai_service import AIUnavailable
from app.services.quota import QuotaExceeded

app = FastAPI(title="AI Service")

for name, module in [("triage", triage), ("sentiment", sentiment), ("suggest", suggest),
                     ("chat", chat), ("embeddings", embeddings), ("context", context),
                     ("escalation", escalation)]:
    app.include_router(module.router, prefix="/ai", tags=[name], dependencies=[Depends(require_service_access)])


@app.exception_handler(AIUnavailable)
async def unavailable(_request: Request, error: AIUnavailable):
    return JSONResponse(status_code=503, content={"detail": str(error)})


@app.exception_handler(QuotaExceeded)
async def rate_limited(_request: Request, error: QuotaExceeded):
    return JSONResponse(status_code=429, content={"detail": str(error)},
                        headers={"Retry-After": str(error.retry_after)})


@app.get("/health")
def health():
    # Configuration readiness only; never spend credits or claim provider/balance health.
    return {"status": "ok", "provider": "openai", "ai_ready": settings.ai_ready,
            "ai_enabled": settings.ai_enabled}
