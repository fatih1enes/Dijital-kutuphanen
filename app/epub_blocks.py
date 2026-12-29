"""Turn one EPUB XHTML file into ordered reader blocks.

Every block carries its plain ``text`` (used for pagination, search and speech). Blocks with
inline formatting, links or footnote marks also carry ``runs``: pieces whose joined ``t`` values
equal ``text``. The reader escapes each piece itself, so no HTML from the book reaches the page.
"""

import re
from collections.abc import Callable
from html.parser import HTMLParser
from typing import Any

_SKIP_TAGS = frozenset({"head", "script", "style", "template", "title", "desc", "metadata"})
_VOID_TAGS = frozenset({"br", "img", "image", "hr", "input", "meta", "link", "col", "wbr", "source"})
_HEADINGS = {"h1": "h1", "h2": "h2", "h3": "h3", "h4": "h4", "h5": "h4", "h6": "h4"}
_BLOCK_TAGS = frozenset(
    {
        "body", "p", "div", "section", "article", "main", "header", "footer", "nav", "aside",
        "blockquote", "li", "ul", "ol", "dl", "dt", "dd", "pre", "figure", "figcaption", "address",
        "center", "table", "caption", "thead", "tbody", "tfoot", "tr", "td", "th", *_HEADINGS,
    }
)  # fmt: skip
_INLINE_MARKS = {
    "b": "b", "strong": "b", "i": "i", "em": "i", "cite": "i", "dfn": "i", "var": "i",
    "u": "u", "ins": "u", "s": "s", "strike": "s", "del": "s", "sup": "sup", "sub": "sub",
    "code": "code", "tt": "code", "kbd": "code", "samp": "code",
}  # fmt: skip
_NOTE_WORDS = ("footnote", "endnote", "rearnote")
# A table whose cells are this long is page layout, not tabular data.
_LAYOUT_CELL_CHARS = 600
_CSS_RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
_CSS_CLASS = re.compile(r"^(?:[a-z][a-z0-9]*)?\.([\w-]+)$", re.I)


def marks_from_css(css: str) -> set[str]:
    """Return the formatting marks a CSS declaration list asks for."""
    marks: set[str] = set()
    lowered = css.lower()
    if re.search(r"font-style\s*:\s*(?:italic|oblique)", lowered):
        marks.add("i")
    if re.search(r"font-weight\s*:\s*(?:bold|bolder|[6-9]00)", lowered):
        marks.add("b")
    if re.search(r"text-align\s*:\s*center", lowered):
        marks.add("center")
    return marks


def parse_css_class_marks(css_text: str) -> dict[str, set[str]]:
    """Map simple ``.class`` selectors to marks; many books set italics only through CSS."""
    result: dict[str, set[str]] = {}
    clean = re.sub(r"/\*.*?\*/", "", css_text, flags=re.DOTALL)
    for rule in _CSS_RULE.finditer(clean):
        marks = marks_from_css(rule.group(2))
        if not marks:
            continue
        for selector in rule.group(1).split(","):
            found = _CSS_CLASS.match(selector.strip())
            if found:
                result.setdefault(found.group(1), set()).update(marks)
    return result


def slice_runs(
    runs: list[dict[str, Any]], start: int, end: int, notes_after: int, notes_until: int
) -> list[dict[str, Any]]:
    """Return the runs covering ``text[start:end]``.

    Footnote marks have no width, so the caller says which positions belong to this slice; that
    keeps a mark that stands after the trimmed space at the end of a sentence.
    """
    out: list[dict[str, Any]] = []
    pos = 0
    for run in runs:
        if "fn" in run:
            if notes_after < pos <= notes_until:
                out.append(dict(run))
            continue
        size = len(run["t"])
        lo, hi = max(start, pos), min(end, pos + size)
        if lo < hi:
            out.append({**run, "t": run["t"][lo - pos : hi - pos]})
        pos += size
    return out


def _link_target(href: str) -> dict[str, str]:
    """Allow web links and links inside the book; anything else stays plain text."""
    href = href.strip()
    if re.match(r"^https?://", href, re.I):
        return {"href": href}
    if not href or re.match(r"^[a-z][a-z0-9+.-]*:", href, re.I):
        return {}
    return {"_link": href}


class _BlockBuilder(HTMLParser):
    def __init__(
        self,
        resolve_image: Callable[[str], str | None],
        footnotes: dict[str, str],
        hidden_note_ids: set[str],
        class_marks: dict[str, set[str]],
    ) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[dict[str, Any]] = []
        self._out = self.blocks
        self._resolve_image = resolve_image
        self._footnotes = footnotes
        self._hidden_note_ids = hidden_note_ids
        self._class_marks = class_marks
        self._stack: list[dict[str, Any]] = []
        self._runs: list[dict[str, Any]] = []
        self._notes: list[dict[str, str]] = []
        self._pending_ids: list[str] = []
        self._skip_tag = ""
        self._skip_depth = 0
        self._tables: list[dict[str, Any]] = []
        self._link_count = 0

    # --- tags ---------------------------------------------------------------------------------
    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _SKIP_TAGS or self._skip_depth:
            return
        self.handle_starttag(tag, attrs)
        if tag not in _VOID_TAGS:
            self.handle_endtag(tag)

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._skip_depth:
            if tag == self._skip_tag:
                self._skip_depth += 1
            return
        a = {k: v or "" for k, v in attrs}
        el_id = a.get("id") or (a.get("name", "") if tag == "a" else "")
        if tag in _SKIP_TAGS or self._is_note_body(tag, el_id, a):
            self._skip_tag, self._skip_depth = tag, 1
            return
        if tag in _BLOCK_TAGS:
            self._flush()
        if el_id:
            self._pending_ids.append(el_id)
        if tag == "br":
            self._add_break()
            return
        if tag in ("img", "image"):
            self._add_image(a)
            return
        if tag == "hr":
            self._flush()
            self._emit({"type": "hr", "tag": "hr", "text": ""})
            return
        if tag in _VOID_TAGS:
            return

        marks = set(self._class_marks_for(a))
        if tag in _INLINE_MARKS:
            marks.add(_INLINE_MARKS[tag])
        if tag == "center":
            marks.add("center")
        frame: dict[str, Any] = {"tag": tag, "marks": marks}
        if tag == "a":
            self._link_count += 1
            frame.update(no=self._link_count, target=_link_target(a.get("href", "")), attrs=a)
        elif tag in ("ol", "ul"):
            start = a.get("start", "")
            frame["next"] = int(start) if start.isdigit() else 1
        elif tag == "li":
            frame["marker"] = self._next_marker()
        elif tag == "table":
            self._tables.append({"out": self._out, "rows": [], "nested": bool(self._tables)})
        elif tag == "tr" and self._tables:
            self._tables[-1]["rows"].append([])
        elif tag in ("td", "th") and self._tables:
            table = self._tables[-1]
            if not table["rows"]:
                table["rows"].append([])
            cell: dict[str, Any] = {"blocks": [], "head": tag == "th"}
            for key in ("colspan", "rowspan"):
                if a.get(key, "").isdigit() and 1 < int(a[key]) <= 50:
                    cell[key] = int(a[key])
            table["rows"][-1].append(cell)
            self._out = cell["blocks"]
        self._stack.append(frame)

    def handle_endtag(self, tag: str) -> None:
        if self._skip_depth:
            if tag == self._skip_tag:
                self._skip_depth -= 1
            return
        if tag in _VOID_TAGS or not any(f["tag"] == tag for f in self._stack):
            return
        if tag in _BLOCK_TAGS:
            self._flush()
        while self._stack:
            frame = self._stack.pop()
            if frame["tag"] == "a":
                self._close_link(frame)
            elif frame["tag"] in ("td", "th") and self._tables:
                self._out = self._tables[-1]["out"]
            elif frame["tag"] == "table" and self._tables:
                self._close_table()
            if frame["tag"] == tag:
                break

    def handle_data(self, data: str) -> None:
        if self._skip_depth or not data:
            return
        if not self._inside("pre"):
            data = re.sub(r"[ \t\r\n\f]+", " ", data)
            if data[0] == " " and (not self._last_char() or self._last_char() in " \n"):
                data = data[1:]
        if data:
            self._add_run(data)

    def close(self) -> None:
        super().close()
        self._flush()
        while self._tables:
            self._out = self._tables[-1]["out"]
            self._close_table()
        if self._pending_ids and self.blocks:
            self.blocks[-1].setdefault("_ids", []).extend(self._pending_ids)

    # --- inline content -----------------------------------------------------------------------
    def _inside(self, tag: str) -> bool:
        return any(f["tag"] == tag for f in self._stack)

    def _class_marks_for(self, a: dict[str, str]) -> set[str]:
        marks = marks_from_css(a["style"]) if a.get("style") else set()
        for name in a.get("class", "").split():
            marks |= self._class_marks.get(name, set())
        return marks

    def _last_char(self) -> str:
        for run in reversed(self._runs):
            if run["t"]:
                return str(run["t"][-1])
        return ""

    def _add_run(self, text: str) -> None:
        marks = sorted({m for f in self._stack for m in f["marks"] if m != "center"})
        link = next((f for f in reversed(self._stack) if f["tag"] == "a"), None)
        link_no = link["no"] if link else 0
        last = self._runs[-1] if self._runs else None
        if last and "fn" not in last and last.get("m", []) == marks and last["l"] == link_no:
            last["t"] += text
            return
        # "l" says which <a> a run came from; it is dropped when the block is built.
        run: dict[str, Any] = {"t": text, "l": link_no}
        if marks:
            run["m"] = marks
        if link:
            run.update(link["target"])
        self._runs.append(run)

    def _add_break(self) -> None:
        for run in reversed(self._runs):
            if run["t"]:
                run["t"] = run["t"].rstrip(" ")
                break
        if self._last_char():
            self._add_run("\n")

    def _add_image(self, a: dict[str, str]) -> None:
        src = a.get("src") or a.get("xlink:href") or a.get("href") or ""
        resolved = self._resolve_image(src.strip()) if src.strip() else None
        if resolved:
            alt = a.get("alt", "").strip()
            self._emit({"type": "image", "tag": "img", "src": resolved, "alt": alt, "text": alt})

    def _close_link(self, frame: dict[str, Any]) -> None:
        """Turn a link to a known footnote into a mark; its label is not part of the text."""
        href = frame["attrs"].get("href", "")
        fragment = href.split("#", 1)[1].strip() if "#" in href else ""
        note = self._footnotes.get(fragment, "")
        label = "".join(r["t"] for r in self._runs if r["l"] == frame["no"]).strip()
        if not note or not label:
            return
        self._runs = [r for r in self._runs if r["l"] != frame["no"]]
        clean = re.sub(r"^[(\[.]?\s*|\s*[)\].]?$", "", label) or "*"
        self._runs.append({"t": "", "l": 0, "fn": len(self._notes)})
        self._notes.append({"id": fragment, "label": clean, "content": note})

    # --- blocks -------------------------------------------------------------------------------
    def _is_note_body(self, tag: str, el_id: str, a: dict[str, str]) -> bool:
        attrs = " ".join(f"{k}={v}" for k, v in a.items()).lower()
        is_note = any(w in attrs for w in _NOTE_WORDS)
        if tag == "aside" and is_note:
            return True
        return el_id in self._hidden_note_ids and (
            tag == "li" or (tag in ("p", "div") and "footnote" in attrs)
        )

    def _next_marker(self) -> dict[str, Any]:
        lists = [f for f in self._stack if f["tag"] in ("ol", "ul")]
        marker: dict[str, Any] = {"level": max(1, len(lists)), "marker": "•"}
        if lists and lists[-1]["tag"] == "ol":
            marker["marker"] = f"{lists[-1]['next']}."
            lists[-1]["next"] += 1
        return marker

    def _emit(self, block: dict[str, Any]) -> None:
        if self._pending_ids:
            block["_ids"] = self._pending_ids
            self._pending_ids = []
        self._out.append(block)

    def _flush(self) -> None:
        runs, notes = self._runs, self._notes
        self._runs, self._notes = [], []
        if self._inside("pre"):
            text = "".join(r["t"] for r in runs).strip("\n")
            if text.strip():
                self._emit({"type": "pre", "tag": "pre", "text": text})
            return
        full = "".join(r["t"] for r in runs)
        if not full.strip():
            return
        kind, extra = self._block_kind()
        # Some books put a whole chapter in one element and separate paragraphs with double <br>.
        spans = [(0, len(full))]
        if kind == "p" and "\n\n" in full:
            spans, pos = [], 0
            for gap in re.finditer(r"\n{2,}", full):
                spans.append((pos, gap.start()))
                pos = gap.end()
            spans.append((pos, len(full)))
        next_starts = [lo for lo, _ in spans[1:]] + [len(full) + 1]
        for (lo, hi), next_lo in zip(spans, next_starts, strict=True):
            notes_after = lo - 1
            piece = full[lo:hi]
            text = piece.strip()
            if not text:
                continue
            lo += len(piece) - len(piece.lstrip())
            part = slice_runs(runs, lo, lo + len(text), notes_after, next_lo - 1)
            self._emit(build_block(kind, text, part, notes, extra))

    def _block_kind(self) -> tuple[str, dict[str, Any]]:
        extra: dict[str, Any] = {}
        if any("center" in f["marks"] for f in self._stack):
            extra["align"] = "center"
        kind = "p"
        for frame in self._stack:
            tag = frame["tag"]
            if tag in ("td", "th"):
                kind = "p"
            elif tag in _HEADINGS:
                return _HEADINGS[tag], extra
            elif tag == "blockquote":
                kind = "blockquote"
            elif tag == "li":
                kind = "li"
            elif tag in ("dt", "dd", "figcaption", "caption"):
                kind = {"dt": "dt", "dd": "dd"}.get(tag, "caption")
        if kind == "li":
            item = next(f for f in reversed(self._stack) if f["tag"] == "li")
            extra["level"] = item["marker"]["level"]
            # Only the first paragraph of an item gets its bullet or number.
            extra["marker"] = item["marker"].pop("marker", "")
        return kind, extra

    def _close_table(self) -> None:
        table = self._tables.pop()
        self._out = table["out"]
        rows = [[c for c in row if c["blocks"] or len(row) > 1] for row in table["rows"]]
        rows = [r for r in rows if any(c["blocks"] for c in r)]
        cells = [c for r in rows for c in r]
        is_data = max((len(r) for r in rows), default=0) > 1 and all(
            b["type"] not in ("image", "table", "pre") and len(b["text"]) <= _LAYOUT_CELL_CHARS
            for c in cells
            for b in c["blocks"]
        )
        if not is_data:
            for cell in cells:
                self._out.extend(cell["blocks"])
            return
        ids = [i for c in cells for b in c["blocks"] for i in b.pop("_ids", [])]
        out_rows = [[_flatten_cell(c) for c in r] for r in rows]
        block = {"type": "table", "tag": "table", "rows": out_rows, "text": table_text(out_rows)}
        self._pending_ids = ids + self._pending_ids
        self._emit(block)


def build_block(
    kind: str,
    text: str,
    runs: list[dict[str, Any]],
    notes: list[dict[str, str]],
    extra: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble a text block, keeping ``runs`` only when they say more than ``text`` does."""
    block: dict[str, Any] = {"type": kind, "tag": kind, "text": text, **(extra or {})}
    used: list[dict[str, str]] = []
    clean: list[dict[str, Any]] = []
    for run in runs:
        run = {k: v for k, v in run.items() if k != "l"}
        if "fn" in run:
            used.append(notes[run["fn"]])
            run["fn"] = len(used) - 1
        elif kind in ("h1", "h2", "h3", "h4") and "b" in run.get("m", []):
            run["m"] = [m for m in run["m"] if m != "b"]
        if not run.get("m"):
            run.pop("m", None)
        clean.append(run)
    if any(len(r) > 1 for r in clean):
        block["runs"] = clean
    if used:
        block["footnotes"] = used
    return block


def _flatten_cell(cell: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"text": "\n".join(b["text"] for b in cell["blocks"])}
    if len(cell["blocks"]) == 1 and cell["blocks"][0].get("runs"):
        out["runs"] = cell["blocks"][0]["runs"]
    notes = [n for b in cell["blocks"] for n in b.get("footnotes", [])]
    if notes:
        out["footnotes"] = notes
    out.update({k: cell[k] for k in ("colspan", "rowspan") if k in cell})
    if cell["head"]:
        out["head"] = True
    return out


def table_text(rows: list[list[dict[str, Any]]]) -> str:
    """Plain text of a table: one line per row, cells separated by tabs."""
    return "\n".join("\t".join(c["text"] for c in row) for row in rows)


def parse_blocks(
    raw_html: str,
    resolve_image: Callable[[str], str | None],
    footnotes: dict[str, str],
    hidden_note_ids: set[str],
    class_marks: dict[str, set[str]],
) -> list[dict[str, Any]]:
    """Parse one XHTML document into reader blocks in reading order."""
    builder = _BlockBuilder(resolve_image, footnotes, hidden_note_ids, class_marks)
    builder.feed(raw_html)
    builder.close()
    return builder.blocks
