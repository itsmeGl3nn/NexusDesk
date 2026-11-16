"""Real local vector-store behavior; embeddings are deterministic test vectors."""
from uuid import uuid4

import chromadb
from chromadb.config import Settings

from app.models.schemas import ResolvedTicket, TicketContext
from app.services.rag_service import RagService
from tests.test_rag import FakeEmbeddings


def test_real_chroma_filters_tenants_and_upserts_idempotently():
    client = chromadb.EphemeralClient(settings=Settings(anonymized_telemetry=False))
    collection = client.create_collection(f"test_{uuid4().hex}", embedding_function=None)
    rag = RagService(collection, embeddings=FakeEmbeddings())
    try:
        for tenant, ticket_id, email in [("a", "old", "same@example.com"), ("b", "secret", "same@example.com"), ("a", "other", "other@example.com")]:
            ticket = ResolvedTicket(tenant_id=tenant, ticket_id=ticket_id, customer_email=email,
                                    subject="Issue", description="Problem", resolution="Original", resolved_at="2026-11-16")
            rag.index_resolved_ticket(ticket)
            rag.index_resolved_ticket(ticket.model_copy(update={"resolution":"Updated"}))
        assert collection.count() == 3
        request = TicketContext(tenant_id="a", ticket_id="current", customer_email="same@example.com", subject="Issue", description="Problem")
        context = rag.get_customer_context(request)
        assert [item.ticket_id for item in context.customer_history] == ["old"]
        assert [item.ticket_id for item in context.similar_resolutions] == ["other"]
        assert context.customer_history[0].resolution == "Updated"
        empty = rag.get_customer_context(request.model_copy(update={"tenant_id":"empty"}))
        assert empty.customer_history == [] and empty.similar_resolutions == []
        rag.delete_resolved_ticket("a", "old")
        rag.delete_resolved_ticket("a", "old")
        assert collection.count() == 2
        assert rag.get_customer_context(request).customer_history == []
        other_tenant = rag.get_customer_context(request.model_copy(update={"tenant_id":"b"}))
        assert [item.ticket_id for item in other_tenant.customer_history] == ["secret"]
    finally:
        client.delete_collection(collection.name)
