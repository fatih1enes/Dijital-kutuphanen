"""Full-Text Search Engine backed by SQLite FTS5 (BM25)."""

import html
import re
from typing import Any

from app.database import DatabaseManager
from app.logger import log_event


def _extract_fts5_tokens(query: str) -> list[str]:
    """Extract clean alphanumeric tokens (>1 char) from user query."""
    cleaned = re.sub(r"[^\w\s]", " ", query, flags=re.UNICODE)
    return [t.strip() for t in cleaned.split() if len(t.strip()) > 1]


def _clean_fts5_query(query: str) -> str:
    """Sanitize user query for SQLite FTS5 full-text matching."""
    # Remove FTS5 control characters (*, ", :, ^, OR, NOT, AND)
    tokens = _extract_fts5_tokens(query)
    if not tokens:
        return ""
    # Combine tokens with OR
    return " OR ".join(f'"{t}"' for t in tokens)


def _build_fts5_prefix_query(query: str) -> str:
    """Build Turkish-friendly FTS5 prefix query matching root words and suffixes."""
    tokens = _extract_fts5_tokens(query)
    if not tokens:
        return ""
    parts: list[str] = []
    for t in tokens:
        if len(t) >= 3:
            parts.append(f'"{t}"*')
        else:
            parts.append(f'"{t}"')
    return " OR ".join(parts)


def _build_fts5_stem_fallback_query(query: str) -> str:
    """Build 5-char stem prefix fallback query when inflected Turkish query terms miss."""
    tokens = _extract_fts5_tokens(query)
    stems = {t[:5] for t in tokens if len(t) >= 6}
    if not stems:
        return ""
    return " OR ".join(f'"{s}"*' for s in sorted(stems))


class HybridSearchEngine:
    """Page-level lexical search engine powered by SQLite FTS5 BM25 ranking."""

    @staticmethod
    async def search_bm25(
        db: DatabaseManager,
        query: str,
        file_hash: str | None = None,
        exclude_hash: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """Perform BM25 full-text keyword search on kitap_chunks_fts."""
        fts_query = _build_fts5_prefix_query(query)
        if not fts_query:
            return []

        try:
            base_sql = """
                SELECT rowid, dosya_hash, sayfa_no, chunk_index, metin, bm25(kitap_chunks_fts) as rank
                FROM kitap_chunks_fts
                WHERE kitap_chunks_fts MATCH ?
            """
            filter_sql = ""
            filter_params: list[Any] = []
            if file_hash:
                filter_sql = " AND dosya_hash = ?"
                filter_params.append(file_hash)
            elif exclude_hash:
                filter_sql = " AND dosya_hash != ?"
                filter_params.append(exclude_hash)

            sql = base_sql + filter_sql + " ORDER BY rank ASC LIMIT ?"
            cursor = await db.conn.execute(sql, [fts_query, *filter_params, limit])
            rows = await cursor.fetchall()

            if not rows:
                stem_q = _build_fts5_stem_fallback_query(query)
                if stem_q:
                    cursor = await db.conn.execute(sql, [stem_q, *filter_params, limit])
                    rows = await cursor.fetchall()

            results = []
            for r in rows:
                results.append(
                    {
                        "id": r[0],
                        "dosya_hash": r[1],
                        "sayfa_no": r[2],
                        "chunk_index": r[3],
                        "metin": r[4],
                        "bm25_score": abs(float(r[5])),
                    }
                )
            return results
        except Exception as e:
            log_event("database", "WARNING", f"BM25 FTS5 arama uyarısı: {e}")
            return []

    @staticmethod
    async def deep_search_pages(
        db: DatabaseManager,
        query: str,
        limit: int = 30,
    ) -> list[dict[str, Any]]:
        """Perform deep page-level BM25 search across all book chunks in the library.

        Returns highlighted snippets, exact page numbers, book titles, and hashes
        for instant 1-click teleportation to the exact page in the PDF reader.
        """
        fts_query = _build_fts5_prefix_query(query)
        if not fts_query:
            return []

        try:
            sql = """
                SELECT
                    fts.dosya_hash,
                    fts.sayfa_no,
                    fts.chunk_index,
                    snippet(kitap_chunks_fts, 3, '\x01', '\x02', ' … ', 24) AS snippet_text,
                    bm25(kitap_chunks_fts) AS bm25_rank,
                    COALESCE(k.kitap_adi, k.dosya_adi, 'İsimsiz') AS kitap_adi,
                    COALESCE(k.yazar, 'Bilinmiyor') AS yazar,
                    k.kategori,
                    k.has_cover
                FROM kitap_chunks_fts fts
                JOIN kitaplar k ON k.dosya_hash = fts.dosya_hash
                WHERE kitap_chunks_fts MATCH ?
                ORDER BY bm25_rank ASC
                LIMIT ?
            """
            cursor = await db.conn.execute(sql, (fts_query, limit))
            rows = await cursor.fetchall()
            if not rows:
                stem_q = _build_fts5_stem_fallback_query(query)
                if stem_q:
                    cursor = await db.conn.execute(sql, (stem_q, limit))
                    rows = await cursor.fetchall()
            results = []
            for r in rows:
                raw_snip = html.escape(r[3] or "")
                safe_snip = raw_snip.replace("\x01", '<mark class="deep-hl">').replace(
                    "\x02", "</mark>"
                )
                results.append(
                    {
                        "dosya_hash": r[0],
                        "sayfa_no": r[1],
                        "chunk_index": r[2],
                        "snippet": safe_snip,
                        "rank": abs(float(r[4])),
                        "kitap_adi": r[5],
                        "yazar": r[6],
                        "kategori": r[7],
                        "has_cover": bool(r[8]),
                    }
                )
            return results
        except Exception as e:
            log_event("database", "WARNING", f"Deep search hatası: {e}")
            return []

    @classmethod
    async def hybrid_search(
        cls,
        db: DatabaseManager,
        query: str,
        file_hash: str | None = None,
        exclude_hash: str | None = None,
        limit: int = 5,
        rrf_k: int = 60,
    ) -> list[dict[str, Any]]:
        """Retrieve top relevant passages using SQLite FTS5 BM25 ranking."""
        if not query or not query.strip():
            return []

        bm25_candidates = await cls.search_bm25(
            db, query, file_hash=file_hash, exclude_hash=exclude_hash, limit=limit
        )
        results: list[dict[str, Any]] = []
        for rank, item in enumerate(bm25_candidates):
            results.append(
                {
                    "dosya_hash": item["dosya_hash"],
                    "sayfa_no": item["sayfa_no"],
                    "chunk_index": item["chunk_index"],
                    "metin": item["metin"],
                    "rrf_score": 1.0 / (rrf_k + rank + 1),
                    "bm25_rank": rank + 1,
                    "bm25_score": item.get("bm25_score", 0.0),
                }
            )
        return results


# Global instance
hybrid_search_engine = HybridSearchEngine()
