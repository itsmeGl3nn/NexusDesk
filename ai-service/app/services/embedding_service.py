from app.services.openai_service import OpenAIService


class EmbeddingService:
    def __init__(self, provider: OpenAIService | None = None):
        self.provider = provider or OpenAIService()

    def embed(self, texts: list[str]) -> list[list[float]]:
        return self.provider.embed(texts)
