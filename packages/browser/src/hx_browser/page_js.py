"""JS expressions evaluated in the page by api_page, kept apart so the route file stays readable."""

from __future__ import annotations

import json

_SELECTOR_OF = """
const sel = (el) => {
  if (el.id) return '#' + CSS.escape(el.id);
  const parts = [];
  for (let n = el; n && n.nodeType === 1 && n !== document.body; n = n.parentElement) {
    let p = n.tagName.toLowerCase();
    const sib = n.parentElement ? [...n.parentElement.children].filter(c => c.tagName === n.tagName) : [];
    if (sib.length > 1) p += ':nth-of-type(' + (sib.indexOf(n) + 1) + ')';
    parts.unshift(p);
    if (n.id) { parts[0] = '#' + CSS.escape(n.id); break; }
  }
  return parts.join(' > ');
};
"""


def snapshot(max_text: int) -> str:
    """url, title, visible text cut to max_text and up to 200 visible interactive elements."""
    return "(() => {" + _SELECTOR_OF + """
  const seen = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const q = 'a[href],button,input,select,textarea,[role=button],[role=link],[contenteditable=true],[onclick]';
  const items = [...document.querySelectorAll(q)].filter(seen).slice(0, 200).map(el => ({
    selector: sel(el), tag: el.tagName.toLowerCase(), type: el.type || '', role: el.getAttribute('role') || '',
    name: (el.innerText || el.value || el.getAttribute('aria-label') || el.placeholder || el.title || '').trim().slice(0, 80),
    href: el.href || '' }));
  return { url: location.href, title: document.title,
    text: (document.body ? document.body.innerText : '').slice(0, %d), elements: items };
})()""" % max(0, int(max_text))


def center(selector: str) -> str:
    """Scroll the element into view and return its viewport center, null when missing."""
    return """(() => { const el = document.querySelector(%s); if (!el) return null;
  el.scrollIntoView({block: 'center', inline: 'center'}); const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()""" % json.dumps(selector)


def focus(selector: str, clear: bool) -> str:
    """Focus the element, select its content when clear so typing replaces it; false when missing."""
    return """(() => { const el = document.querySelector(%s); if (!el) return false;
  el.scrollIntoView({block: 'center'}); el.focus();
  if (%s) { if ('value' in el) { el.select && el.select(); } else { document.execCommand('selectAll'); } }
  return document.activeElement === el || el.contains(document.activeElement); })()""" % (
        json.dumps(selector), "true" if clear else "false")


STORAGE_DUMP = """(() => { const dump = s => Object.fromEntries([...Array(s.length).keys()].map(i => [s.key(i), s.getItem(s.key(i))]));
  return { origin: location.origin, local: dump(localStorage), session: dump(sessionStorage) }; })()"""


def storage_load(data_json: str) -> str:
    """Write {local, session, clear} into the current origin, returns origin and counts."""
    return """(() => { const d = %s; if (d.clear) { localStorage.clear(); sessionStorage.clear(); }
  for (const [k, v] of Object.entries(d.local)) localStorage.setItem(k, v);
  for (const [k, v] of Object.entries(d.session)) sessionStorage.setItem(k, v);
  return { origin: location.origin, local: Object.keys(d.local).length, session: Object.keys(d.session).length }; })()""" % data_json
