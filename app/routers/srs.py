"""Router for Focused Reading Analytics (Heatmap, Streak, Velocity/ETA) & FSRS v5 Active Recall Studio."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.auth import _ensure_authorized
from app.database import DatabaseManager
from app.dependencies import get_db
from app.models import ReadingHeartbeatRequest, SRSCardCreateRequest, SRSReviewRequest
from app.services.fsrs_service import fsrs_scheduler

router = APIRouter(prefix="/api", tags=["analytics-srs"])


async def _ensure_analytics_and_srs_tables(db: DatabaseManager) -> None:
    """Defensively ensure okuma_oturumlari and srs_kartlari exist on active connection."""
    if getattr(db.conn, "_has_srs_tables", False):
        return
    await db.conn.execute(
        """
        CREATE TABLE IF NOT EXISTS okuma_oturumlari (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            dosya_hash TEXT NOT NULL,
            tarih_gun TEXT NOT NULL,
            sure_saniye INTEGER NOT NULL DEFAULT 0,
            okunan_sayfa_sayisi INTEGER NOT NULL DEFAULT 0,
            baslangic_sayfa INTEGER DEFAULT 1,
            bitis_sayfa INTEGER DEFAULT 1,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(dosya_hash, tarih_gun)
        )
        """
    )
    await db.conn.execute(
        """
        CREATE TABLE IF NOT EXISTS srs_kartlari (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            dosya_hash TEXT NOT NULL,
            not_id TEXT,
            sayfa_no INTEGER DEFAULT 1,
            on_yuz TEXT NOT NULL,
            arka_yuz TEXT NOT NULL,
            baglam TEXT DEFAULT '',
            durum INTEGER DEFAULT 0,
            stability REAL DEFAULT 0.0,
            difficulty REAL DEFAULT 5.0,
            reps INTEGER DEFAULT 0,
            lapses INTEGER DEFAULT 0,
            scheduled_days INTEGER DEFAULT 0,
            elapsed_days INTEGER DEFAULT 0,
            last_review TEXT,
            due_at TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    db.conn._has_srs_tables = True  # type: ignore[attr-defined]


def _mask_word(quote: str, words: list[str], pick_longest: bool) -> tuple[str, str]:
    """Blank one word out of the quote; surrounding punctuation stays in the sentence."""
    word = max(words, key=len) if pick_longest else words[len(words) // 2]
    return word, quote.replace(word, "………", 1)


def _build_cloze_question(quote_text: str, note_text: str) -> tuple[str, str]:
    """Create the question and the answer of a review card from a highlight and/or note."""
    clean_quote = re.sub(r"\s+", " ", (quote_text or "")).strip()
    clean_note = re.sub(r"\s+", " ", (note_text or "")).strip()
    bare_words = (re.sub(r"^\W+|\W+$", "", w) for w in clean_quote.split())
    words = [w for w in bare_words if len(w) >= 5]

    if clean_note and clean_quote:
        if clean_note.endswith("?"):
            return clean_note, f"«{clean_quote}»"
        if words and len(clean_quote) >= 35:
            word, masked = _mask_word(clean_quote, words, pick_longest=True)
            return f"«{masked}»\n\nNotun: {clean_note}", f"**{word}**"
        return f"Bu notu hangi cümle için almıştın?\n\n{clean_note}", f"«{clean_quote}»"

    if clean_quote:
        if words:
            word, masked = _mask_word(clean_quote, words, pick_longest=False)
            return f"«{masked}»", f"**{word}**"
        return "Bu sayfada hangi cümleyi işaretlemiştin?", f"«{clean_quote}»"

    return "Bu sayfaya ne not almıştın?", clean_note or "—"


@router.post("/analytics/heartbeat")
async def record_reading_heartbeat(
    payload: ReadingHeartbeatRequest,
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Record active focused reading seconds and page progression for today."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)

    today_str = datetime.now(UTC).astimezone().strftime("%Y-%m-%d")
    await db.conn.execute(
        """
        INSERT INTO okuma_oturumlari (
            dosya_hash, tarih_gun, sure_saniye, okunan_sayfa_sayisi, baslangic_sayfa, bitis_sayfa, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(dosya_hash, tarih_gun) DO UPDATE SET
            sure_saniye = okuma_oturumlari.sure_saniye + excluded.sure_saniye,
            okunan_sayfa_sayisi = okuma_oturumlari.okunan_sayfa_sayisi + excluded.okunan_sayfa_sayisi,
            bitis_sayfa = excluded.bitis_sayfa,
            updated_at = CURRENT_TIMESTAMP
        """,
        (
            payload.dosya_hash,
            today_str,
            int(payload.delta_seconds),
            int(payload.pages_read_delta),
            int(payload.current_page),
            int(payload.current_page),
        ),
    )
    await db.conn.commit()
    return {"status": "recorded", "date": today_str}


def _measured_pages_per_hour(pages: int, seconds: int) -> float | None:
    """Reading speed from recorded sessions, or None while too little was read to tell."""
    if seconds < 120 or pages <= 0:
        return None
    return round(max(6.0, min(120.0, pages / (seconds / 3600.0))), 1)


@router.get("/analytics/continue")
async def get_continue_reading(
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return the unfinished books, last read first, with the newest highlight of the first one."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)

    cur = await db.conn.execute(
        "SELECT COUNT(*) FROM srs_kartlari WHERE due_at <= ?", (datetime.now(UTC).isoformat(),)
    )
    due_row = await cur.fetchone()
    result: dict[str, Any] = {
        "book": None,
        "others": [],
        "due_cards": int(due_row[0]) if due_row else 0,
    }

    cur = await db.conn.execute(
        """
        SELECT k.dosya_hash, k.okunulan_sayfa, k.sayfa_sayisi, k.kitap_adi, k.yazar, k.has_cover,
               k.kategori
        FROM kitaplar k
        LEFT JOIN (
            SELECT dosya_hash, MAX(updated_at) AS last_read FROM okuma_oturumlari GROUP BY dosya_hash
        ) o ON o.dosya_hash = k.dosya_hash
        WHERE COALESCE(k.sayfa_sayisi, 0) > 0
          AND k.okunulan_sayfa > 1 AND k.okunulan_sayfa < k.sayfa_sayisi
        ORDER BY o.last_read IS NULL, o.last_read DESC, k.id DESC
        LIMIT 7
        """
    )
    unfinished = list(await cur.fetchall())
    if not unfinished:
        return result
    book = unfinished[0]
    result["others"] = [str(row[0]) for row in unfinished[1:]]
    book_hash, page, total = str(book[0]), int(book[1]), int(book[2])

    cur = await db.conn.execute(
        """
        SELECT COALESCE(SUM(okunan_sayfa_sayisi), 0), COALESCE(SUM(sure_saniye), 0)
        FROM okuma_oturumlari
        """
    )
    speed_row = await cur.fetchone()
    speed = _measured_pages_per_hour(int(speed_row[0]), int(speed_row[1])) if speed_row else None

    cur = await db.conn.execute(
        """
        SELECT TRIM(secilen_metin), sayfa_no, olusturma_tarihi
        FROM kitap_notlari
        WHERE dosya_hash = ? AND LENGTH(TRIM(COALESCE(secilen_metin, ''))) BETWEEN 12 AND 240
        ORDER BY olusturma_tarihi DESC, rowid DESC
        LIMIT 1
        """,
        (book_hash,),
    )
    quote = await cur.fetchone()

    result["book"] = {
        "dosya_hash": book_hash,
        "kitap_adi": book[3] or "",
        "yazar": book[4] or "",
        "has_cover": bool(book[5]),
        "kategori": book[6] or "",
        "page": page,
        "total_pages": total,
        "eta_minutes": max(1, round((total - page) / speed * 60)) if speed else None,
        "quote": (
            {
                "text": " ".join(str(quote[0]).split()),
                "page": int(quote[1]),
                "created_at": str(quote[2] or ""),
            }
            if quote
            else None
        ),
    }
    return result


@router.get("/analytics/reading")
async def get_reading_analytics(
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Return 365-day reading heatmap, streak, reading speed (pages/hour), and active book ETAs."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)

    local_now = datetime.now(UTC).astimezone()
    today_date = local_now.date()
    start_365 = (today_date - timedelta(days=364)).strftime("%Y-%m-%d")

    cur = await db.conn.execute(
        """
        SELECT tarih_gun, SUM(sure_saniye) AS total_sec, SUM(okunan_sayfa_sayisi) AS total_pg
        FROM okuma_oturumlari
        WHERE tarih_gun >= ?
        GROUP BY tarih_gun
        ORDER BY tarih_gun ASC
        """,
        (start_365,),
    )
    day_map: dict[str, tuple[int, int]] = {}
    for d_str, sec_val, pg_val in await cur.fetchall():
        day_map[str(d_str)] = (int(sec_val or 0), int(pg_val or 0))

    # Books read on each of the last seven days, longest read first
    week_books: dict[str, list[str]] = {}
    cur = await db.conn.execute(
        """
        SELECT tarih_gun, dosya_hash
        FROM okuma_oturumlari
        WHERE tarih_gun >= ?
        GROUP BY tarih_gun, dosya_hash
        HAVING SUM(sure_saniye) > 0
        ORDER BY tarih_gun, SUM(sure_saniye) DESC
        """,
        ((today_date - timedelta(days=6)).strftime("%Y-%m-%d"),),
    )
    for d_str, book_hash in await cur.fetchall():
        week_books.setdefault(str(d_str), []).append(str(book_hash))

    heatmap: list[dict[str, Any]] = []
    total_sec_365 = 0
    total_pg_365 = 0
    week_sec = 0

    for offset in range(364, -1, -1):
        d_obj = today_date - timedelta(days=offset)
        ds = d_obj.strftime("%Y-%m-%d")
        sec, pgs = day_map.get(ds, (0, 0))
        total_sec_365 += sec
        total_pg_365 += pgs
        if offset < 7:
            week_sec += sec
        minutes = sec / 60.0
        if sec <= 0:
            lvl = 0
        elif minutes < 10:
            lvl = 1
        elif minutes < 25:
            lvl = 2
        elif minutes < 50:
            lvl = 3
        else:
            lvl = 4
        heatmap.append({"date": ds, "seconds": sec, "pages": pgs, "level": lvl})

    # Compute active streak (today or yesterday backwards)
    streak = 0
    probe = today_date
    if day_map.get(probe.strftime("%Y-%m-%d"), (0, 0))[0] <= 0:
        probe = today_date - timedelta(days=1)
    while day_map.get(probe.strftime("%Y-%m-%d"), (0, 0))[0] > 0:
        streak += 1
        probe = probe - timedelta(days=1)

    today_sec = day_map.get(today_date.strftime("%Y-%m-%d"), (0, 0))[0]
    # Until enough was read, assume a typical speed; speed_measured tells the page not to present it as real
    measured_speed = _measured_pages_per_hour(total_pg_365, total_sec_365)
    pages_per_hour = measured_speed or 28.0

    # Estimate completion ETA for books currently in progress
    eta_books: list[dict[str, Any]] = []
    try:
        cur_b = await db.conn.execute(
            """
            SELECT dosya_hash, kitap_adi, yazar, okunulan_sayfa, sayfa_sayisi
            FROM kitaplar
            WHERE COALESCE(sayfa_sayisi, 0) > 0 AND COALESCE(okunulan_sayfa, 1) > 1
              AND okunulan_sayfa < sayfa_sayisi
            ORDER BY okunulan_sayfa * 1.0 / sayfa_sayisi DESC
            LIMIT 6
            """
        )
        for bh, btitle, bauth, cur_p, tot_p in await cur_b.fetchall():
            rem_pages = max(0, int(tot_p) - int(cur_p))
            eta_min = max(1, int(round((rem_pages / max(1.0, pages_per_hour)) * 60.0)))
            pct = min(99, max(1, int(round((int(cur_p) / int(tot_p)) * 100.0))))
            eta_books.append(
                {
                    "dosya_hash": bh,
                    "kitap_adi": btitle or "İsimsiz Eser",
                    "yazar": bauth or "",
                    "okunulan_sayfa": int(cur_p),
                    "sayfa_sayisi": int(tot_p),
                    "progress_pct": pct,
                    "remaining_pages": rem_pages,
                    "eta_minutes": eta_min,
                }
            )
    except Exception:
        eta_books = []

    return {
        "status": "success",
        "streak_days": streak,
        "today_minutes": int(round(today_sec / 60.0)),
        "week_minutes": int(round(week_sec / 60.0)),
        "total_hours": round(total_sec_365 / 3600.0, 1),
        "pages_per_hour": pages_per_hour,
        "speed_measured": measured_speed is not None,
        "heatmap": heatmap,
        "week_books": week_books,
        "eta_books": eta_books,
    }


async def _sync_annotations_into_srs(db: DatabaseManager) -> int:
    """Import any unlinked highlights/notes from kitap_notlari into srs_kartlari."""
    await _ensure_analytics_and_srs_tables(db)
    now_iso = datetime.now(UTC).isoformat()

    cur = await db.conn.execute(
        """
        SELECT n.id, n.dosya_hash, n.sayfa_no, n.secilen_metin, n.not_metni,
               COALESCE(k.kitap_adi, 'Kitap') AS kitap_adi
        FROM kitap_notlari n
        LEFT JOIN kitaplar k ON k.dosya_hash = n.dosya_hash
        LEFT JOIN srs_kartlari s ON s.not_id = n.id
        WHERE s.id IS NULL AND n.id IS NOT NULL
          AND (LENGTH(TRIM(COALESCE(n.secilen_metin, ''))) >= 12 OR LENGTH(TRIM(COALESCE(n.not_metni, ''))) >= 5)
        """
    )
    rows = await cur.fetchall()
    if not rows:
        return 0

    to_insert: list[tuple[Any, ...]] = []
    for n_id, b_hash, p_no, sel_txt, note_txt, b_title in rows:
        front, back = _build_cloze_question(str(sel_txt or ""), str(note_txt or ""))
        ctx = f"{b_title}, sayfa {int(p_no or 1)}"
        to_insert.append((str(b_hash), str(n_id), int(p_no or 1), front, back, ctx, now_iso))

    # Two requests can read the same notes before either writes; the check keeps one card per note
    await db.conn.executemany(
        """
        INSERT INTO srs_kartlari (dosya_hash, not_id, sayfa_no, on_yuz, arka_yuz, baglam, due_at)
        SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
        WHERE NOT EXISTS (SELECT 1 FROM srs_kartlari WHERE not_id = ?2)
        """,
        to_insert,
    )
    await db.conn.commit()
    return len(to_insert)


@router.post("/srs/sync-from-notes")
async def sync_srs_cards_from_notes(
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Manually trigger synchronization of book highlights and notes into FSRS flashcards."""
    _ensure_authorized(request)
    added = await _sync_annotations_into_srs(db)
    return {"status": "success", "added": added}


@router.get("/srs/due")
async def get_due_srs_cards(
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Sync highlights/notes and return due FSRS v5 flashcards with interval previews."""
    _ensure_authorized(request)
    await _sync_annotations_into_srs(db)

    now_utc = datetime.now(UTC)
    now_iso = now_utc.isoformat()

    cur_counts = await db.conn.execute(
        """
        SELECT
            COUNT(*) AS total_cnt,
            SUM(CASE WHEN due_at <= ? THEN 1 ELSE 0 END) AS due_cnt,
            SUM(CASE WHEN durum = 0 THEN 1 ELSE 0 END) AS new_cnt,
            SUM(CASE WHEN durum IN (1, 3) THEN 1 ELSE 0 END) AS learn_cnt,
            SUM(CASE WHEN durum = 2 THEN 1 ELSE 0 END) AS rev_cnt
        FROM srs_kartlari
        """,
        (now_iso,),
    )
    cnt_row = await cur_counts.fetchone()

    cur_due = await db.conn.execute(
        """
        SELECT s.*, COALESCE(k.kitap_adi, 'Kitap') AS kitap_adi
        FROM srs_kartlari s
        LEFT JOIN kitaplar k ON k.dosya_hash = s.dosya_hash
        WHERE s.due_at <= ?
        ORDER BY s.durum ASC, s.due_at ASC
        LIMIT 50
        """,
        (now_iso,),
    )
    cards: list[dict[str, Any]] = []
    for r in await cur_due.fetchall():
        c_dict = dict(r)
        c_dict["intervals"] = fsrs_scheduler.preview_intervals(c_dict, now=now_utc)
        cards.append(c_dict)

    return {
        "status": "success",
        "summary": {
            "total": int(cnt_row[0] or 0) if cnt_row else 0,
            "due": int(cnt_row[1] or 0) if cnt_row else 0,
            "new": int(cnt_row[2] or 0) if cnt_row else 0,
            "learning": int(cnt_row[3] or 0) if cnt_row else 0,
            "review": int(cnt_row[4] or 0) if cnt_row else 0,
        },
        "cards": cards,
    }


@router.post("/srs/cards")
async def create_custom_srs_card(
    payload: SRSCardCreateRequest,
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Create a custom FSRS v5 flashcard."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)
    now_iso = datetime.now(UTC).isoformat()
    cur = await db.conn.execute(
        """
        INSERT INTO srs_kartlari (dosya_hash, not_id, sayfa_no, on_yuz, arka_yuz, baglam, due_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            payload.dosya_hash,
            payload.not_id,
            payload.sayfa_no,
            payload.on_yuz.strip(),
            payload.arka_yuz.strip(),
            payload.baglam.strip(),
            now_iso,
        ),
    )
    await db.conn.commit()
    return {"status": "created", "id": cur.lastrowid}


@router.post("/srs/cards/{card_id}/review")
async def review_srs_card(
    card_id: int,
    payload: SRSReviewRequest,
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Grade an FSRS v5 flashcard (1..4) and persist updated stability, difficulty, and due_at."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)

    cur = await db.conn.execute("SELECT * FROM srs_kartlari WHERE id = ?", (card_id,))
    row = await cur.fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Kart bulunamadı.")

    card = dict(row)
    updated = fsrs_scheduler.schedule(card, payload.rating)
    await db.conn.execute(
        """
        UPDATE srs_kartlari
        SET durum = ?, stability = ?, difficulty = ?, reps = ?, lapses = ?,
            scheduled_days = ?, elapsed_days = ?, last_review = ?, due_at = ?
        WHERE id = ?
        """,
        (
            updated["durum"],
            updated["stability"],
            updated["difficulty"],
            updated["reps"],
            updated["lapses"],
            updated["scheduled_days"],
            updated["elapsed_days"],
            updated["last_review"],
            updated["due_at"],
            card_id,
        ),
    )
    await db.conn.commit()
    return {"status": "reviewed", "card_id": card_id, **updated}


@router.delete("/srs/cards/{card_id}")
async def delete_srs_card(
    card_id: int,
    request: Request,
    db: DatabaseManager = Depends(get_db),
) -> dict[str, Any]:
    """Delete an FSRS flashcard."""
    _ensure_authorized(request)
    await _ensure_analytics_and_srs_tables(db)
    cur = await db.conn.execute("DELETE FROM srs_kartlari WHERE id = ?", (card_id,))
    await db.conn.commit()
    return {"status": "deleted", "deleted": bool(cur.rowcount and cur.rowcount > 0)}
