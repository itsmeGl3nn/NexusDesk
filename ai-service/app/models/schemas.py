from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class TicketContext(BaseModel):
	tenant_id: str = Field(min_length=1)
	ticket_id: str = Field(min_length=1)
	customer_email: str = Field(min_length=3)
	subject: str = Field(min_length=1)
	description: str = Field(min_length=1)

	@field_validator("customer_email")
	@classmethod
	def normalize_customer_email(cls, value: str) -> str:
		return value.strip().lower()


class ResolvedTicket(TicketContext):
	resolution: str = Field(min_length=1)
	resolved_at: str


class HistoryItem(BaseModel):
	ticket_id: str
	subject: str
	resolution: str
	resolved_at: str
	distance: float | None = None


class CustomerContext(BaseModel):
	customer_history: list[HistoryItem] = Field(default_factory=list)
	similar_resolutions: list[HistoryItem] = Field(default_factory=list)


class SuggestionRequest(BaseModel):
	ticket: TicketContext
	customer_history_limit: int = Field(default=5, ge=1, le=20)
	similar_resolution_limit: int = Field(default=3, ge=0, le=10)


class ModelResult(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TriageResult(ModelResult):
    priority: Literal["low", "medium", "high", "urgent"]
    category: Literal["technical", "billing", "account", "general"]
    reason: str


class SentimentResult(ModelResult):
    sentiment: Literal["positive", "neutral", "negative"]
    score: int = Field(ge=0, le=100, description="Frustration or urgency, 0 lowest, 100 highest")
    reason: str


class ResponseSuggestion(ModelResult):
    reply: str
    insufficient_evidence: bool
    source_ticket_ids: list[str]


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)


class ChatResponse(ModelResult):
    reply: str
