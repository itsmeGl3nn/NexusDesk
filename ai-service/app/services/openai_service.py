"""Bounded OpenAI calls. Constructing the service never contacts a provider."""
from contextlib import nullcontext
from math import isfinite
from sqlite3 import Error as SQLiteError
from typing import TypeVar

import tiktoken
from openai import OpenAI, OpenAIError
from pydantic import BaseModel, ValidationError

from app.config import Settings, settings
from app.services.quota import reserve_request

Result = TypeVar("Result", bound=BaseModel)


class AIUnavailable(Exception):
    """Safe message suitable for an internal HTTP response."""


class OpenAIService:
    def __init__(self, config: Settings = settings, client: OpenAI | None = None):
        self.config = config
        self._client = client

    def _session(self):
        if not self.config.ai_ready:
            raise AIUnavailable("AI is disabled or not configured")
        if self._client is not None:
            return nullcontext(self._client)
        return OpenAI(
            api_key=self.config.openai_api_key,
            timeout=self.config.ai_timeout_seconds,
            max_retries=0,
        )

    def _reserve(self) -> None:
        try:
            reserve_request(self.config)
        except (OSError, SQLiteError) as error:
            raise AIUnavailable("AI quota storage is unavailable") from error

    def generate(self, instructions: str, text: str, schema: type[Result]) -> Result:
        try:
            with self._session() as client:
                self._reserve()
                response = client.responses.parse(
                    model=self.config.openai_model,
                    instructions=instructions,
                    input=text,
                    text_format=schema,
                    max_output_tokens=self.config.ai_max_output_tokens,
                    store=False,
                )
            if response.status != "completed" or response.output_parsed is None:
                raise AIUnavailable("AI did not return a complete supported result")
            return response.output_parsed
        except (OpenAIError, ValidationError, ValueError, TypeError, AttributeError) as error:
            raise AIUnavailable("AI provider is unavailable or returned an invalid result") from error

    def embed(self, texts: list[str]) -> list[list[float]]:
        try:
            with self._session() as client:
                encoding = tiktoken.get_encoding("cl100k_base")
                inputs = []
                for text in texts:
                    tokens = encoding.encode(text, disallowed_special=())
                    # Preserve the subject/start and resolution/end. Submit exact token IDs
                    # so Unicode boundaries cannot increase the count when re-encoded.
                    if len(tokens) > 8191:
                        tokens = tokens[:4095] + tokens[-4096:]
                    inputs.append(tokens)
                self._reserve()
                result = client.embeddings.create(
                    model=self.config.openai_embedding_model,
                    input=inputs,
                    encoding_format="float",
                )
            data = sorted(result.data, key=lambda item: item.index)
            if [item.index for item in data] != list(range(len(texts))) or any(not item.embedding for item in data):
                raise AIUnavailable("AI provider returned invalid embeddings")
            if any(not isfinite(value) for item in data for value in item.embedding):
                raise AIUnavailable("AI provider returned invalid embeddings")
            return [item.embedding for item in data]
        except (OpenAIError, ValidationError, ValueError, TypeError, AttributeError) as error:
            raise AIUnavailable("AI provider is unavailable or returned invalid embeddings") from error
