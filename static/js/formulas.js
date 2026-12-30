/* ═══════════ formulas.js — Yanıtlardaki matematik formülleri (KaTeX) ═══════════ */

    // Code stays as it is; the rest are $$…$$, \[…\], \(…\) and $…$. A single dollar sign opens a
    // formula only when it touches one and the closing one is not followed by a digit, so prices such
    // as "$5 ve $10" stay text. "\[Sayfa 4\]" is a page number, not a formula.
    const FORMULA_PATTERN = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)|\$\$([\s\S]+?)\$\$|\\\[(?!\s*(?:Sayfa|s\.)\s*\d)([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(^|[^\\$\w])\$(?![\s$])((?:\\.|[^$\\\n`])*?(?:\\.|[^\s\\$`]))\$(?![\d$])/g;
    const MAX_CACHED_FORMULAS = 500;
    const _formulaHtml = new Map();
    let _katexLoading = null;

    // KaTeX is large and most answers have no formula, so it arrives with the first one
    function loadKatex() {
      if (_katexLoading) return _katexLoading;
      const base = '/static/vendor/katex/';
      const version = document.documentElement.dataset.surum;
      const add = (tag, props) => new Promise((resolve, reject) => {
        const el = Object.assign(document.createElement(tag), props);
        el.onload = resolve;
        el.onerror = () => reject(new Error('Formül kütüphanesi yüklenemedi.'));
        document.head.appendChild(el);
      });
      _katexLoading = Promise.all([
        add('link', { rel: 'stylesheet', href: `${base}katex.min.css?v=${version}` }),
        add('script', { src: `${base}katex.min.js?v=${version}` }),
        add('script', { src: `${base}copy-tex.min.js?v=${version}` })
      ]).then(() => {
        document.querySelectorAll('.formula-wait').forEach(el => {
          el.outerHTML = renderFormula(el.dataset.tex, 'display' in el.dataset, el.textContent);
        });
      });
      _katexLoading.catch(err => console.warn(err.message));
      return _katexLoading;
    }

    function renderFormula(tex, display, source) {
      if (!window.katex) {
        void loadKatex();
        return `<span class="formula-wait" data-tex="${esc(tex)}"${display ? ' data-display=""' : ''}>${esc(source)}</span>`;
      }
      const key = (display ? 'D' : 'I') + tex;
      let html = _formulaHtml.get(key);
      if (html === undefined) {
        try {
          html = window.DOMPurify.sanitize(
            window.katex.renderToString(tex, { displayMode: display, strict: 'ignore', maxSize: 20 }),
            { ADD_TAGS: ['semantics', 'annotation'], ADD_ATTR: ['encoding'] }
          );
        } catch (_unreadable) {
          html = esc(source);
        }
        // An answer is drawn again with every piece that arrives; its formulas are not
        if (_formulaHtml.size >= MAX_CACHED_FORMULAS) _formulaHtml.clear();
        _formulaHtml.set(key, html);
      }
      return html;
    }

    // Formulas return to an answer after it is cleaned (each one is cleaned once, when it is drawn).
    // Inside an attribute their quotes would end it, so an attribute with a formula is dropped.
    window.DOMPurify?.addHook('uponSanitizeAttribute', (_node, data) => {
      if (data.attrValue.includes('\uE000')) data.keepAttr = false;
    });

    // Markdown would eat the backslashes and underscores, so formulas step aside while it works
    function takeFormulas(text) {
      const formulas = [];
      if (!/\$|\\[([]/.test(text)) return { text, formulas };
      const rest = text.replace(FORMULA_PATTERN, (match, code, dollars, brackets, parens, before = '', inline) => {
        if (code) return match;
        const display = dollars ?? brackets;
        formulas.push({
          tex: (display ?? parens ?? inline).trim(),
          display: display !== undefined,
          source: match.slice(before.length)
        });
        return `${before}\uE000${formulas.length - 1}\uE001`;
      });
      return { text: rest, formulas };
    }

    function putFormulasBack(html, formulas) {
      if (!formulas.length) return html;
      return html.replace(/\uE000(\d+)\uE001/g, (_mark, index) => {
        const formula = formulas[Number(index)];
        return formula ? renderFormula(formula.tex, formula.display, formula.source) : '';
      });
    }

    // Text of an element with its formulas as LaTeX; what is drawn on screen does not survive copying
    function readableText(element) {
      if (!element.querySelector('.katex')) return element.innerText;
      const copy = element.cloneNode(true);
      copy.querySelectorAll('.katex').forEach(formula => {
        const tex = formula.querySelector('annotation')?.textContent || '';
        const block = formula.closest('.katex-display');
        (block || formula).replaceWith(block ? `$$${tex}$$` : `$${tex}$`);
      });
      // innerText keeps the line breaks only for elements that are in the page
      copy.style.cssText = 'position:absolute;left:-9999px;width:600px';
      document.body.appendChild(copy);
      const text = copy.innerText;
      copy.remove();
      return text;
    }
