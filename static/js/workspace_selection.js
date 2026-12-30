/* ════════════════════════════════════════════════════════════════════════════════
 * workspace_selection.js — Metin seçimi ve seçim çubuğu
 *
 * PDF'te fareyle seçim tek yoldan yürür: imleç nerede olursa olsun en yakın satır ve harf bulunur
 * (caretAt), seçim basılan yer ile orası arasında kurulur (extendTextDrag), boyası satır satır
 * kendi katmanına çizilir (paintSelection). Tarayıcıya bırakılmaz: PDF'in metni sayfaya tek tek
 * yerleştirilmiş parçalardır, imleç aralarındaki boşluğa gelince tarayıcı sayfanın kalanını da seçer.
 *
 * Dokunmatikte telefonun kendi tutamaçları, EPUB ve TXT'de tarayıcının seçimi kullanılır.
 * ════════════════════════════════════════════════════════════════════════════════ */

    const pdfTextLayers = new Map(); // metin katmanı → sonundaki boş öğe (steadyNativeSelection)
    const pageLinesCache = new WeakMap();
    let textDrag = null; // { unit, from: [baş, son], x, y, moved, frame }
    let lastPointerType = 'mouse';
    let selectionPaintFrame = 0;
    let steadiedRange = null;

    const heightOf = box => box.bottom - box.top;
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

    // Aynı satırdalarsa kısa olanın en az yarısı ötekinin hizasındadır (üs ve dipnot sayıları da)
    function onSameRow(a, b) {
      return Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > Math.min(heightOf(a), heightOf(b)) / 2;
    }

    function readSpans(textLayer) {
      const page = textLayer.getBoundingClientRect();
      const spans = [];
      for (const el of textLayer.querySelectorAll('span')) {
        const node = el.firstChild;
        if (node?.nodeType !== Node.TEXT_NODE || !node.data.trim()) continue;
        if (Math.abs(Number.parseFloat(el.style.transform.split('rotate(')[1]) || 0) > 10) continue; // dikey yazı
        const r = el.getBoundingClientRect();
        if (r.width < 0.5 || r.height < 0.5) continue;
        spans.push({ el, node, left: r.left - page.left, right: r.right - page.left, top: r.top - page.top, bottom: r.bottom - page.top });
      }
      return spans;
    }

    // Yan yana gelen parçalar bir satır olur; sütunlar ve tablo hücreleri ayrı satır sayılır.
    // Satırın boyu en geniş parçasınınkidir, üs ya da büyük baş harf onu değiştirmez.
    function joinSpansIntoLines(spans) {
      const lines = [];
      for (const span of spans) {
        const line = lines.at(-1);
        const height = Math.max(heightOf(span), line ? heightOf(line) : 0);
        if (line && onSameRow(line, span) && span.left > line.right - height && span.left < line.right + height * 2) {
          line.spans.push(span);
          line.right = Math.max(line.right, span.right);
          if (span.right - span.left > line.widest) {
            Object.assign(line, { widest: span.right - span.left, top: span.top, bottom: span.bottom });
          }
        } else {
          const { left, right, top, bottom } = span;
          lines.push({ spans: [span], left, right, top, bottom, widest: right - left });
        }
      }
      return lines;
    }

    // Yukarıdan aşağı kesintisiz akan satırlar bir bölümdür; akış yukarı dönünce ya da uzağa atlayınca yenisi başlar
    function groupLinesIntoFlows(lines) {
      const flows = [];
      lines.forEach((line, i) => {
        const before = lines[i - 1];
        if (!before || line.bottom <= before.top + 1 || line.top - before.bottom > heightOf(line) * 3) flows.push({ lines: [], left: Infinity, right: 0, top: Infinity, bottom: 0 });
        const flow = flows.at(-1);
        flow.lines.push(line);
        flow.left = Math.min(flow.left, line.left);
        flow.right = Math.max(flow.right, line.right);
        flow.top = Math.min(flow.top, line.top);
        flow.bottom = Math.max(flow.bottom, line.bottom);
      });
      return flows;
    }

    // Bazı PDF'lerde önce alt bilgi, sonra gövde yazılıdır. Seçim yazılış sırasını izlediği için
    // bütünüyle yukarıda duran bölüm öne alınır; sayfada hiçbir şeyin yeri değişmez.
    function putTextLayerInReadingOrder(textLayer) {
      delete textLayer.writtenOrder;
      const flows = groupLinesIntoFlows(joinSpansIntoLines(readSpans(textLayer)));
      const { height } = textLayer.getBoundingClientRect();
      const margin = height * 0.1;
      const isHeader = flow => flow.lines.length < 3 && flow.bottom < margin;
      const isFooter = flow => flow.lines.length < 3 && flow.top > height - margin;
      // Yan yana sütunların sırasına karışılmaz: hizaları örtüşmeyen iki bölümden biri alt ya da üst bilgi olmalı
      const goesBefore = (flow, other) => other.top >= flow.bottom - 1
        && ((other.left < flow.right && flow.left < other.right) || isHeader(flow) || isFooter(other));
      const ordered = [];
      for (const flow of flows) {
        let at = ordered.length;
        while (at > 0 && goesBefore(flow, ordered[at - 1])) at--;
        ordered.splice(at, 0, flow);
      }
      if (ordered.every((flow, i) => flow === flows[i])) return;

      const flowStarting = new Map(flows.map(flow => [flow.lines[0].spans[0].el, flow]));
      const nodes = new Map(flows.map(flow => [flow, []]));
      let current = flows[0];
      textLayer.writtenOrder = [...textLayer.childNodes]; // kitap içi arama eşleşmeleri bu sırayla sayar
      for (const node of textLayer.writtenOrder) {
        current = flowStarting.get(node) || current;
        nodes.get(current).push(node);
      }
      for (const flow of ordered) {
        textLayer.append(...nodes.get(flow));
        if (textLayer.lastChild.nodeName !== 'BR') textLayer.append(document.createElement('br'));
      }
    }

    const sharesColumn = (a, b) => a.left < b.right && b.left < a.right;

    function getPageLines(textLayer) {
      const cached = pageLinesCache.get(textLayer);
      if (cached) return cached;
      const lines = joinSpansIntoLines(readSpans(textLayer));
      // Kısa bir satırın yanındaki boşluk da sütunun sonuna kadar o satırındır
      const walls = new Map(lines.map(line => {
        const beside = lines.filter(other => other !== line && other.top < line.bottom && other.bottom > line.top);
        return [line, {
          left: Math.max(...beside.filter(other => other.right <= line.left).map(other => other.right)),
          right: Math.min(...beside.filter(other => other.left >= line.right).map(other => other.left))
        }];
      }));
      for (const flow of groupLinesIntoFlows(lines)) {
        for (const line of flow.lines) {
          const column = flow.lines.filter(other => sharesColumn(line, other));
          const wallLeft = Math.max(...column.map(other => walls.get(other).left).filter(wall => wall <= line.left));
          const wallRight = Math.min(...column.map(other => walls.get(other).right).filter(wall => wall >= line.right));
          // Sayfa numarası ya da ortadaki kısa başlık sütunun genişliğini belirlemez
          const widest = Math.max(...column.map(other => other.right - other.left));
          const wide = column.filter(other => other.right - other.left > widest / 2);
          line.reachLeft = Math.min(line.left, ...wide.filter(other => other.left >= wallLeft).map(other => other.left));
          line.reachRight = Math.max(line.right, ...wide.filter(other => other.right <= wallRight).map(other => other.right));
        }
      }
      pageLinesCache.set(textLayer, lines);
      return lines;
    }

    // İmlecin en yakınındaki satır. Yandaki uzun boşlukta asıl belirleyici imlecin yüksekliğidir
    function findNearestLine(lines, x, y) {
      let nearest = null;
      let shortest = Infinity;
      for (const line of lines) {
        const across = Math.max(line.reachLeft - x, x - line.reachRight, 0);
        const down = Math.max(line.top - y, y - line.bottom, 0);
        const aside = Math.min(across, heightOf(line)) + Math.max(0, across - heightOf(line)) / 4;
        // Eşitlikte ortası ve kendisi daha yakın olan
        const tie = Math.abs(y - (line.top + line.bottom) / 2) + Math.max(line.left - x, x - line.right, 0);
        const distance = Math.hypot(aside, down) + tie / 1000;
        if (distance < shortest) {
          shortest = distance;
          nearest = line;
        }
      }
      return nearest;
    }

    // Sürüklerken seçim, öbür sütunun yazısına girilene kadar kendi sütununda kalır
    function findLineInDrag(lines, x, y) {
      const nearest = findNearestLine(lines, x, y);
      const last = textDrag?.line;
      if (!lines.includes(last)) return nearest;
      const own = findNearestLine(lines.filter(line => sharesColumn(line, last)), x, y);
      const notThereYet = (x < nearest.reachLeft && own.reachLeft <= x) || (x > nearest.reachRight && own.reachRight >= x);
      return notThereYet ? own : nearest;
    }

    function charBox(node, offset) {
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return range.getBoundingClientRect();
    }

    // İmlecin solunda kalan harf sayısı; `whole` verilirse yarısı geçilen harf de imlecin altında sayılır
    function countCharsBefore(span, clientX, whole) {
      const rtl = span.el.dir === 'rtl';
      let low = 0;
      let high = span.node.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        const box = charBox(span.node, mid);
        const edge = whole ? (rtl ? box.left : box.right) : (box.left + box.right) / 2;
        if (rtl ? edge > clientX : edge < clientX) low = mid + 1;
        else high = mid;
      }
      return low;
    }

    const lineStart = line => ({ node: line.spans[0].node, offset: 0, line });
    const lineEnd = line => ({ node: line.spans.at(-1).node, offset: line.spans.at(-1).node.length, line });

    // Ekrandaki bir noktaya en yakın harf arası. `whole`: noktanın altındaki harfin başı
    function caretAt(clientX, clientY, whole = false) {
      const container = document.getElementById('pdf-canvas-container');
      const view = container.getBoundingClientRect();
      const x = clamp(clientX, view.left, view.left + container.clientWidth - 1);
      const y = clamp(clientY, view.top, view.top + container.clientHeight - 1);
      const textLayer = findPageWrapperAtPoint(x, y)?.querySelector('.textLayer');
      const lines = textLayer ? getPageLines(textLayer) : [];
      if (lines.length === 0) return null;

      const page = textLayer.getBoundingClientRect();
      const line = findLineInDrag(lines, x - page.left, y - page.top);
      const far = heightOf(line) * 1.5;
      if (y - page.top < line.top - far) return lineStart(line);
      if (y - page.top > line.bottom + far) return lineEnd(line);
      const gap = span => Math.max(span.left - (x - page.left), x - page.left - span.right, 0);
      const span = line.spans.reduce((best, other) => (gap(other) < gap(best) ? other : best));
      return { node: span.node, offset: countCharsBefore(span, x, whole), line };
    }

    // İmlecin üstünde olduğu, kenar boşluğunda ya da iki sayfa arasındaysa en yakınındaki sayfa
    function findPageWrapperAtPoint(clientX, clientY) {
      const under = document.elementsFromPoint(clientX, clientY).map(el => el.closest('.pdf-page-wrapper')).find(Boolean);
      if (under) return under;
      const rowOf = page => {
        const wrapper = document.getElementById(`pdf-page-wrapper-${page}`);
        return wrapper?.closest('.pdf-spread-row') || wrapper;
      };
      let low = 1;
      let high = pdfPageCount;
      while (low < high) {
        const mid = (low + high) >> 1;
        const row = rowOf(mid);
        if (!row) return null;
        if (row.getBoundingClientRect().bottom < clientY) low = mid + 1;
        else high = mid;
      }
      let row = rowOf(low);
      const above = low > 1 ? rowOf(low - 1) : null;
      if (row && above && clientY - above.getBoundingClientRect().bottom < row.getBoundingClientRect().top - clientY) row = above;
      if (!row?.classList.contains('pdf-spread-row')) return row;
      const away = page => {
        const box = page.getBoundingClientRect();
        return Math.max(box.left - clientX, clientX - box.right, 0);
      };
      return [...row.querySelectorAll('.pdf-page-wrapper')].reduce((best, page) => (away(page) < away(best) ? page : best));
    }

    // ── Fareyle seçme ──────────────────────────────────────────────────────────────

    const isWordChar = ch => /[\p{L}\p{M}\p{N}'’\u00AD-]/u.test(ch);

    function wordAround(caret) {
      const chars = [];
      caret.line.spans.forEach((span, i) => {
        const before = caret.line.spans[i - 1];
        if (before && span.left - before.right > heightOf(span) * 0.15) chars.push(null); // kelime arası
        for (let offset = 0; offset < span.node.length; offset++) chars.push({ node: span.node, offset });
      });
      const inWord = at => Boolean(at) && isWordChar(at.node.data[at.offset]);
      let start = chars.findIndex(at => at?.node === caret.node && at.offset === Math.min(caret.offset, caret.node.length - 1));
      let end = start;
      while (inWord(chars[start]) && inWord(chars[start - 1])) start--;
      while (inWord(chars[end]) && inWord(chars[end + 1])) end++;
      return [{ ...chars[start], line: caret.line }, { node: chars[end].node, offset: chars[end].offset + 1, line: caret.line }];
    }

    // Tek basış harf harf, çift basış kelime kelime, üç basış satır satır seçer
    function unitAt(clientX, clientY, unit) {
      const caret = caretAt(clientX, clientY, unit === 'word');
      if (!caret) return null;
      if (unit === 'word') return wordAround(caret);
      if (unit === 'line') return [lineStart(caret.line), lineEnd(caret.line)];
      return [caret, caret];
    }

    function comesBefore(a, b) {
      if (a.node === b.node) return a.offset < b.offset;
      return Boolean(a.node.compareDocumentPosition(b.node) & Node.DOCUMENT_POSITION_FOLLOWING);
    }

    function extendTextDrag() {
      const [start, end] = textDrag.from;
      const to = start.node.isConnected && unitAt(textDrag.x, textDrag.y, textDrag.unit);
      if (!to) return;
      textDrag.line = to[0].line;
      const [base, tip] = comesBefore(to[0], start) ? [end, to[0]] : [start, to[1]];
      window.getSelection().setBaseAndExtent(base.node, base.offset, tip.node, tip.offset);
    }

    function startTextDrag(evt) {
      const container = document.getElementById('pdf-canvas-container');
      if (evt.button !== 0 || lastPointerType === 'touch' || isDocReaderMode || !container?.contains(evt.target)) return;
      if (evt.target.closest('button, a, input, textarea, .sticky-note-marker')) return;
      const view = container.getBoundingClientRect();
      if (evt.clientX >= view.left + container.clientWidth || evt.clientY >= view.top + container.clientHeight) return; // kaydırma çubuğu

      const unit = ['char', 'word', 'line'][clamp(evt.detail, 1, 3) - 1];
      let from = unitAt(evt.clientX, evt.clientY, unit);
      if (!from) return;
      evt.preventDefault();
      container.focus({ preventScroll: true });
      hideFloatingBar();

      const selection = window.getSelection();
      const extend = evt.shiftKey && !selection.isCollapsed && container.contains(selection.anchorNode)
        && selection.anchorNode.nodeType === Node.TEXT_NODE;
      if (extend) {
        const anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
        from = [anchor, anchor];
      }
      textDrag = { unit, from, line: from[0].line, startX: evt.clientX, startY: evt.clientY, x: evt.clientX, y: evt.clientY, moved: extend || unit !== 'char', frame: 0 };
      if (textDrag.moved) extendTextDrag();
      else selection.removeAllRanges();
    }

    function scheduleTextDrag() {
      textDrag.frame ||= requestAnimationFrame(stepTextDrag);
    }

    function stepTextDrag(now) {
      if (!textDrag) return;
      textDrag.frame = 0;
      // İmleç kenara yaklaşınca sayfa kayar, seçim sürer; ne kadar taşarsa o kadar hızlı
      const elapsed = Math.min(50, now - (textDrag.lastStep || now - 16));
      textDrag.lastStep = now;
      const container = document.getElementById('pdf-canvas-container');
      const view = container.getBoundingClientRect();
      const push = (at, low, high) => {
        const past = at < low ? at - low : Math.max(0, at - high);
        return clamp(past * 0.02, -1.8, 1.8) * elapsed;
      };
      const { scrollLeft, scrollTop } = container;
      container.scrollBy(
        push(textDrag.x, view.left + 8, view.left + container.clientWidth - 8),
        push(textDrag.y, view.top + 32, view.top + container.clientHeight - 32)
      );
      extendTextDrag();
      if (container.scrollTop !== scrollTop || container.scrollLeft !== scrollLeft) scheduleTextDrag();
    }

    function finishTextDrag() {
      if (!textDrag) return;
      cancelAnimationFrame(textDrag.frame);
      if (textDrag.moved) {
        extendTextDrag();
        handleTextSelection();
      } else {
        clearSelection();
      }
      textDrag = null;
      isUserSelectingText = false;
    }

    document.addEventListener('pointerdown', evt => { lastPointerType = evt.pointerType; }, true);
    document.addEventListener('mousedown', startTextDrag);
    document.addEventListener('pointermove', evt => {
      if (!textDrag) return;
      if (!(evt.buttons & 1)) { // düğme pencerenin dışında bırakılmış
        finishTextDrag();
        return;
      }
      textDrag.x = evt.clientX;
      textDrag.y = evt.clientY;
      textDrag.moved ||= Math.hypot(evt.clientX - textDrag.startX, evt.clientY - textDrag.startY) >= 4;
      if (!textDrag.moved) return;
      isUserSelectingText = true;
      scheduleTextDrag();
    });
    document.addEventListener('pointerup', () => {
      finishTextDrag();
      pdfTextLayers.forEach(resetTextLayerEnd);
    });
    document.addEventListener('pointercancel', finishTextDrag);
    document.addEventListener('scroll', () => { if (textDrag?.moved) scheduleTextDrag(); }, true);
    document.addEventListener('click', evt => openDrawnHighlight(evt), true);
    document.addEventListener('selectionchange', () => {
      if (pdfTextLayers.size === 0) return;
      selectionPaintFrame ||= requestAnimationFrame(paintSelection);
      if (!textDrag) steadyNativeSelection();
    });

    // ── Seçimin boyası ─────────────────────────────────────────────────────────────

    // Sıralı bir listede koşulu sağlayan ilk öğenin yeri
    function firstWhere(list, test) {
      let low = 0;
      let high = list.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (test(list[mid])) high = mid;
        else low = mid + 1;
      }
      return low;
    }

    // Seçimin bu sayfadaki satırları, sayfanın sol üst köşesine göre
    function getSelectedLineBoxes(range, textLayer) {
      const endsBefore = ({ node }) => range.comparePoint(node, node.length) < 0;
      const startsAfter = ({ node }) => range.comparePoint(node, 0) > 0;
      const page = textLayer.getBoundingClientRect();
      const lines = getPageLines(textLayer);
      const first = firstWhere(lines, line => !endsBefore(line.spans.at(-1)));
      const last = firstWhere(lines, line => startsAfter(line.spans[0])) - 1;
      const boxes = [];
      for (let i = first; i <= last; i++) {
        const line = lines[i];
        let { left, right } = line;
        if (i === first || i === last) { // ucu ortada kalabilir
          const parts = line.spans.slice(firstWhere(line.spans, span => !endsBefore(span)), firstWhere(line.spans, startsAfter));
          left = Infinity;
          right = -Infinity;
          for (const { node } of parts) {
            const part = document.createRange();
            part.setStart(node, node === range.startContainer ? range.startOffset : 0);
            part.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
            if (!part.toString().trim()) continue;
            const box = part.getBoundingClientRect();
            left = Math.min(left, box.left - page.left);
            right = Math.max(right, box.right - page.left);
          }
        }
        if (right - left > 1) boxes.push({ left, top: line.top, width: right - left, height: heightOf(line) });
      }
      return boxes;
    }

    function paintSelection() {
      selectionPaintFrame = 0;
      const selection = window.getSelection();
      const range = selection.isCollapsed || selection.rangeCount === 0 ? null : selection.getRangeAt(0);
      // Önce hepsi ölçülür, sonra hepsi çizilir; sırası karışırsa tarayıcı sayfayı her seferinde baştan dizer
      const drawings = [...pdfTextLayers.keys()].map(textLayer => ({
        textLayer,
        boxes: range?.intersectsNode(textLayer) ? getSelectedLineBoxes(range, textLayer) : []
      }));
      for (const { textLayer, boxes } of drawings) {
        let paint = textLayer.previousElementSibling;
        if (!paint?.classList.contains('pdf-selection-layer')) {
          paint = document.createElement('div');
          paint.className = 'pdf-selection-layer';
          textLayer.before(paint);
        }
        if (boxes.length === 0 && paint.childElementCount === 0) continue;
        paint.replaceChildren(...boxes.map(box => {
          const mark = document.createElement('i');
          for (const side in box) mark.style[side] = `${box[side]}px`;
          return mark;
        }));
      }
    }

    // ── Metin katmanlarının kaydı ve dokunmatik seçim ──────────────────────────────

    function registerTextLayerForSelection(textLayer) {
      putTextLayerInReadingOrder(textLayer);
      const end = document.createElement('div');
      end.className = 'endOfContent';
      textLayer.append(end);
      pdfTextLayers.set(textLayer, end);
    }

    function unregisterTextLayerForSelection(textLayer) {
      pageLinesCache.delete(textLayer);
      pdfTextLayers.get(textLayer)?.remove();
      pdfTextLayers.delete(textLayer);
      textLayer?.parentElement?.querySelector('.pdf-selection-layer')?.replaceChildren();
    }

    function resetTextSelection() {
      if (textDrag) cancelAnimationFrame(textDrag.frame);
      textDrag = null;
      steadiedRange = null;
      isUserSelectingText = false;
      pdfTextLayers.clear();
    }

    function resetTextLayerEnd(end, textLayer) {
      end.classList.remove('active');
      end.style.userSelect = '';
      textLayer.append(end);
      steadiedRange = null;
    }

    // Tarayıcının kendi seçiminde boşluğa gelince sayfa sonuna sıçramayı PDF.js'in yöntemi önler:
    // boş öğe bütün sayfayı kaplar ve seçimin o an uzayan ucunun hemen yanında durur.
    function steadyNativeSelection() {
      const selection = window.getSelection();
      const range = selection.isCollapsed || selection.rangeCount === 0 ? null : selection.getRangeAt(0);
      pdfTextLayers.forEach((end, textLayer) => {
        if (range?.intersectsNode(textLayer)) end.classList.add('active');
        else resetTextLayerEnd(end, textLayer);
      });
      if (!range) return;

      const movesStart = steadiedRange
        && (range.compareBoundaryPoints(Range.END_TO_END, steadiedRange) === 0
          || range.compareBoundaryPoints(Range.START_TO_END, steadiedRange) === 0);
      let tip = movesStart ? range.startContainer : range.endContainer;
      if (tip.nodeType === Node.TEXT_NODE) tip = tip.parentElement;
      if (!movesStart && range.endOffset === 0) {
        // Seçim bir öncekinin sonunda bitiyor; satır sonları ve boş öğe atlanır
        let before = tip.previousElementSibling;
        while (before && before.childNodes.length === 0) before = before.previousElementSibling;
        tip = before || tip;
      }
      const end = pdfTextLayers.get(tip.parentElement?.closest('.textLayer'));
      if (end && tip !== end) {
        end.style.userSelect = 'text';
        tip.parentElement.insertBefore(end, movesStart ? tip : tip.nextSibling);
      }
      steadiedRange = range.cloneRange();
    }

    function getPageWrapperFromRange(range) {
      const startNode = range.commonAncestorContainer;
      let pageWrapper = startNode.nodeType === Node.TEXT_NODE ? 
                          startNode.parentNode.closest('.pdf-page-wrapper') : 
                          startNode.closest('.pdf-page-wrapper');
      if (!pageWrapper) {
        const sc = range.startContainer;
        pageWrapper = sc.nodeType === Node.TEXT_NODE ? sc.parentNode.closest('.pdf-page-wrapper') : sc.closest('.pdf-page-wrapper');
      }
      return pageWrapper;
    }

    function updateFloatingBarPosition(range, text, pageWrapper) {
      const pageNum = Number.parseInt(pageWrapper.dataset.pageNum || pageWrapper.dataset.pageNumber || pageWrapper.id.replace('pdf-page-wrapper-', ''), 10);
      if (!Number.isNaN(pageNum) && pageNum >= 1) {
        pdfPageNum = pageNum;
      }

      const viewerEl = document.getElementById('custom-pdf-viewer');
      const floatingBar = document.getElementById('pdf-floating-bar');
      if (!viewerEl || !floatingBar) return;

      const parts = splitSelectionByPage(range, text);
      if (parts.length === 0) return;

      pdfTouchedHighlight = null;
      pdfSelectedText = text;
      pdfSelectionParts = parts;
      syncFloatingBarMode(null);
      showFloatingBarNear(boundsOnScreen(parts));
    }

    // Seçili satırları çevreleyen kutu
    function boundsOnScreen(parts) {
      const boxes = parts.flatMap(({ page, coords }) => {
        const box = document.getElementById(`pdf-page-wrapper-${page}`).getBoundingClientRect();
        return coords.map(c => new DOMRect(box.left + c.left * box.width, box.top + c.top * box.height, c.width * box.width, c.height * box.height));
      });
      const left = Math.min(...boxes.map(box => box.left));
      const top = Math.min(...boxes.map(box => box.top));
      return new DOMRect(left, top, Math.max(...boxes.map(box => box.right)) - left, Math.max(...boxes.map(box => box.bottom)) - top);
    }

    // Seçim sayfa sonunu aşabilir; her sayfaya kendi payı çizilir
    function splitSelectionByPage(range, text) {
      const pages = [...document.querySelectorAll('#pdf-canvas-container .pdf-page-wrapper')].filter(page => range.intersectsNode(page));
      return pages.map(wrapper => {
        const part = range.cloneRange();
        const layer = wrapper.querySelector('.textLayer') || wrapper;
        if (!layer.contains(range.startContainer)) part.setStart(layer, 0);
        if (!layer.contains(range.endContainer)) part.setEnd(layer, layer.childNodes.length);
        const content = part.cloneContents();
        content.querySelectorAll('.doc-sheet-kicker, .doc-sheet-footer').forEach(el => el.remove());
        content.querySelectorAll('br, p, h1, h2, h3, h4, li, blockquote').forEach(el => el.after('\n'));
        return {
          page: Number(wrapper.id.replace('pdf-page-wrapper-', '')),
          text: pages.length === 1 ? text : content.textContent.trim(),
          coords: getSelectionCoordsRelativeToPage(part, wrapper)
        };
      }).filter(part => part.text && part.coords.length > 0);
    }

    function showFloatingBarNear(rect) {
      const viewerRect = document.getElementById('custom-pdf-viewer').getBoundingClientRect();
      const floatingBar = document.getElementById('pdf-floating-bar');
      floatingBar.classList.add('active');
      const barWidth = floatingBar.offsetWidth || 280;
      const barHeight = floatingBar.offsetHeight || 42;

      const desiredLeft = rect.left - viewerRect.left + (rect.width / 2) - (barWidth / 2);
      let desiredTop = rect.top - viewerRect.top - barHeight - 10;
      // Flip below selection if near top edge of viewer
      if (desiredTop < 12) {
        desiredTop = Math.min(viewerRect.height - barHeight - 12, rect.bottom - viewerRect.top + 10);
      }

      floatingBar.style.left = Math.max(10, Math.min(desiredLeft, Math.max(10, viewerRect.width - barWidth - 10))) + 'px';
      floatingBar.style.top = Math.max(10, desiredTop) + 'px';
    }

    // Aynı çubuk yeni seçimi de, daha önce çizilmiş yeri de düzenler
    function syncFloatingBarMode(highlight) {
      const bar = document.getElementById('pdf-floating-bar');
      bar.classList.toggle('is-drawn', Boolean(highlight));
      bar.setAttribute('aria-label', highlight ? 'Çizili yer' : 'Seçili metin');
      bar.querySelectorAll('.hl-color-btn').forEach(btn => btn.classList.toggle('is-current', Boolean(highlight) && btn.classList.contains(highlight.colorClass)));
      document.getElementById('hl-note-btn').textContent = highlight && pdfNotes[highlight.id] ? 'Notu düzenle' : 'Not ekle';
    }

    function findHighlightAt(clientX, clientY) {
      const wrapper = findPageWrapperAtPoint(clientX, clientY);
      if (!wrapper) return null;
      const page = Number.parseInt(wrapper.dataset.pageNum || wrapper.dataset.pageNumber || wrapper.id.replace('pdf-page-wrapper-', ''), 10);
      const box = wrapper.getBoundingClientRect();
      const x = (clientX - box.left) / box.width;
      const y = (clientY - box.top) / box.height;
      const line = c => x >= c.left && x <= c.left + c.width && y >= c.top && y <= c.top + c.height;
      const highlight = (pdfHighlights[page] || []).findLast(h => h.coords.some(line));
      if (!highlight) return null;
      const c = highlight.coords.find(line);
      return { page, highlight, rect: new DOMRect(box.left + c.left * box.width, box.top + c.top * box.height, c.width * box.width, c.height * box.height) };
    }

    // Çizili yere basınca çubuk onun üstünde açılır: rengi değişir, not eklenir ya da silinir
    function openDrawnHighlight(evt) {
      if (!evt.target.closest?.('#pdf-canvas-container') || evt.target.closest('a, button, input, .sticky-note-marker')) return;
      if (window.getSelection()?.toString().trim()) return;
      const hit = findHighlightAt(evt.clientX, evt.clientY);
      if (!hit) return;
      evt.stopPropagation(); // telefonda aynı dokunuş araçları gizlemesin
      clearTimeout(selectionCheckTimer);
      selectionCheckTimer = null;
      pdfTouchedHighlight = { page: hit.page, id: hit.highlight.id };
      pdfSelectedText = hit.highlight.text;
      pdfSelectionParts = [{ page: hit.page, text: hit.highlight.text, coords: hit.highlight.coords }];
      syncFloatingBarMode(hit.highlight);
      showFloatingBarNear(hit.rect);
    }

    function getTouchedHighlight() {
      return (pdfHighlights[pdfTouchedHighlight?.page] || []).find(h => h.id === pdfTouchedHighlight.id) || null;
    }

    function deleteTouchedHighlight() {
      if (!pdfTouchedHighlight) return;
      const { page, id } = pdfTouchedHighlight;
      hideFloatingBar();
      deleteHighlight(page, id);
    }
    window.deleteTouchedHighlight = deleteTouchedHighlight;

    // Handle Text Selection for highlights & floating bar positioning (deduplicated)
    function handleTextSelection() {
      if (selectionCheckTimer) clearTimeout(selectionCheckTimer);
      selectionCheckTimer = setTimeout(() => {
        selectionCheckTimer = null;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) {
          hideFloatingBar();
          return;
        }
        const text = selection.toString().trim();
        if (text.length === 0) {
          hideFloatingBar();
          return;
        }

        const range = selection.getRangeAt(0);
        const container = document.getElementById('pdf-canvas-container');
        if (!container?.contains(range.commonAncestorContainer)) {
          hideFloatingBar();
          return;
        }

        const pageWrapper = getPageWrapperFromRange(range);
        if (!pageWrapper) {
          hideFloatingBar();
          return;
        }

        updateFloatingBarPosition(range, text, pageWrapper);
      }, 45);
    }

    // Hide float tooltip
    function hideFloatingBar() {
      const bar = document.getElementById('pdf-floating-bar');
      if (bar) bar.classList.remove('active');
      pdfTouchedHighlight = null;
    }

    function clearSelection() {
      window.getSelection()?.removeAllRanges();
      hideFloatingBar();
    }

    function copySelectedReaderText() {
      const text = pdfSelectedText || window.getSelection()?.toString()?.trim() || '';
      if (!text) return;
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(text)
          .then(() => {
            if (typeof showToast === 'function') showToast('Seçili metin kopyalandı.', 'success', 1800);
          })
          .catch(() => {
            if (typeof showToast === 'function') showToast('Metin kopyalanamadı.', 'error');
          });
      }
      clearSelection();
    }
    window.copySelectedReaderText = copySelectedReaderText;

    function askAIAboutSelection() {
      const text = (pdfSelectedText || window.getSelection()?.toString()?.trim() || '').slice(0, 1200);
      if (!text) return;
      const pageRef = pdfPageNum || 1;
      clearSelection();

      const chatPane = document.getElementById('workspace-chat-pane');
      if (chatPane && chatPane.classList.contains('collapsed')) {
        toggleWorkspaceChatPane();
      }
      const input = document.getElementById('workspace-chat-input');
      if (input) {
        input.value = `[Sayfa ${pageRef}] şu pasajı açıklar mısın:\n"${text}"`;
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
        input.focus({ preventScroll: true });
      }
    }
    window.askAIAboutSelection = askAIAboutSelection;

    function collectTextNodesFromRange(range, root) {
      const textNodes = [];
      try {
        const treeWalker = document.createTreeWalker(
          root,
          NodeFilter.SHOW_TEXT,
          {
            acceptNode: function(node) {
              if (range.intersectsNode(node)) return NodeFilter.FILTER_ACCEPT;
              return NodeFilter.FILTER_REJECT;
            }
          }
        );
        let currentNode = treeWalker.currentNode;
        while (currentNode) {
          if (currentNode.nodeType === Node.TEXT_NODE && range.intersectsNode(currentNode) && currentNode.textContent.trim().length > 0) {
            textNodes.push(currentNode);
          }
          currentNode = treeWalker.nextNode();
        }
      } catch (err) {
        console.warn("TreeWalker coordinate traversal failed:", err);
      }
      return textNodes;
    }

    function extractNodeLineRects(node, range) {
      const textContent = node.textContent || '';
      let start = (node === range.startContainer) ? range.startOffset : 0;
      let end = (node === range.endContainer) ? range.endOffset : textContent.length;

      while (start < end && /\s/.test(textContent.charAt(start))) start++;
      while (end > start && /\s/.test(textContent.charAt(end - 1))) end--;
      if (start >= end) return [];

      const rects = [];
      try {
        const subRange = document.createRange();
        subRange.setStart(node, start);
        subRange.setEnd(node, end);
        const clientRects = subRange.getClientRects();
        for (let i = 0; i < clientRects.length; i++) {
          const r = clientRects[i];
          if (r.width > 0.5 && r.height > 0.5) {
            rects.push({
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              width: r.width,
              height: r.height
            });
          }
        }
      } catch (_) {}
      return rects;
    }

    function groupCharRectsIntoLines(charRects) {
      const lines = [];
      charRects.forEach(rect => {
        const centerY = rect.top + rect.height / 2;
        let added = false;
        for (const line of lines) {
          const lineCenterY = line.top + line.height / 2;
          if (Math.abs(centerY - lineCenterY) < Math.max(8, rect.height * 0.6)) {
            line.left = Math.min(line.left, rect.left);
            line.right = Math.max(line.right, rect.right);
            line.top = Math.min(line.top, rect.top);
            line.bottom = Math.max(line.bottom, rect.bottom);
            line.height = line.bottom - line.top;
            added = true;
            break;
          }
        }
        if (!added) {
          lines.push({
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            height: rect.height
          });
        }
      });
      return lines;
    }

    // Seçilen satırların sayfaya oranı: çizgiler yakınlaştırınca da yerinde kalır
    function getSelectionCoordsRelativeToPage(range, pageWrapperOverride = null) {
      const pageWrapper = pageWrapperOverride || getPageWrapperFromRange(range);
      if (!pageWrapper) return [];
      const wrapperRect = pageWrapper.getBoundingClientRect();
      if (wrapperRect.width <= 0 || wrapperRect.height <= 0) return [];

      const pdfTextLayer = isDocReaderMode ? null : pageWrapper.querySelector('.textLayer');
      if (pdfTextLayer) {
        return getSelectedLineBoxes(range, pdfTextLayer).map(box => ({
          left: box.left / wrapperRect.width,
          top: box.top / wrapperRect.height,
          width: box.width / wrapperRect.width,
          height: box.height / wrapperRect.height
        }));
      }

      const textNodes = collectTextNodesFromRange(range, pageWrapper);
      const rawRects = [];
      for (let i = 0; i < textNodes.length; i++) {
        const nodeRects = extractNodeLineRects(textNodes[i], range);
        for (let j = 0; j < nodeRects.length; j++) {
          rawRects.push(nodeRects[j]);
        }
      }

      const mergedLines = groupCharRectsIntoLines(rawRects);
      const coords = [];
      mergedLines.forEach(line => {
        const w = line.right - line.left;
        if (w < 1.5 || line.height < 1.5) return;
        coords.push({
          left: Math.max(0, (line.left - wrapperRect.left) / wrapperRect.width),
          top: Math.max(0, (line.top - wrapperRect.top) / wrapperRect.height),
          width: Math.min(1, w / wrapperRect.width),
          height: Math.min(1, line.height / wrapperRect.height)
        });
      });

      if (coords.length === 0) {
        const rects = range.getClientRects();
        for (const r of rects) {
          if (r.width < 1.5 || r.height < 1.5) continue;
          if (r.bottom < wrapperRect.top || r.top > wrapperRect.bottom) continue;
          coords.push({
            left: Math.max(0, (r.left - wrapperRect.left) / wrapperRect.width),
            top: Math.max(0, (r.top - wrapperRect.top) / wrapperRect.height),
            width: Math.min(1, r.width / wrapperRect.width),
            height: Math.min(1, r.height / wrapperRect.height)
          });
        }
      }
      return coords;
    }


    window.clearSelection = clearSelection;
    window.hideFloatingBar = hideFloatingBar;
