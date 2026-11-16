from collections.abc import Callable
from hashlib import sha256
from typing import Any
from urllib.parse import urlsplit

import chromadb

from app.config import settings
from app.services.openai_service import AIUnavailable


class ChromaService:
	def __init__(
		self,
		client_factory: Callable[..., Any] = chromadb.HttpClient,
	) -> None:
		try:
			url = urlsplit(settings.chroma_host)
			if url.scheme not in {"http", "https"} or not url.hostname:
				raise ValueError("Invalid Chroma URL")
			self._client = client_factory(host=url.hostname, port=url.port or (443 if url.scheme == "https" else 80), ssl=url.scheme == "https")
			model_id = sha256(settings.openai_embedding_model.encode()).hexdigest()[:16]
			self.resolved_tickets = self._client.get_or_create_collection(
				name=f"resolved_openai_{model_id}_v1",
				embedding_function=None,
				metadata={"hnsw:space": "cosine", "embedding_model": settings.openai_embedding_model, "document_version": "v1"},
			)
		except Exception as error:
			raise AIUnavailable("AI retrieval storage is unavailable") from error
