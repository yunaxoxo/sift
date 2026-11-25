"""Retrieval-quality metrics used by ``eval/benchmark.py``.

Every function body that computes a metric is yours to write. Definitions,
input domains and error conditions: the specification

``ranked``
    Document identifiers (file names), best first.

``relevance``
    Ground truth for one query: ``{doc_id: grade}``.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence


def recall_at_k(ranked: Sequence[str], relevance: Mapping[str, int], k: int) -> float:
    """Recall@K for one query."""
    raise NotImplementedError("eval/ir_metrics.py: recall_at_k")


def reciprocal_rank(ranked: Sequence[str], relevance: Mapping[str, int]) -> float:
    """Reciprocal rank for one query; its mean over queries is MRR."""
    raise NotImplementedError(
        "eval/ir_metrics.py: reciprocal_rank"
    )


def ndcg_at_k(ranked: Sequence[str], relevance: Mapping[str, int], k: int) -> float:
    """NDCG@K for one query."""
    raise NotImplementedError("eval/ir_metrics.py: ndcg_at_k")


def mean(values: Sequence[float]) -> float:
    """Arithmetic mean. Raises ``ValueError`` for an empty sequence."""
    if not values:
        raise ValueError("mean() of an empty sequence")
    return sum(values) / len(values)
