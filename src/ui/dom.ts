// Tiny DOM helpers. No framework.
type Attrs = Record<string, string | number | boolean | EventListener | undefined | null>;
type Child = Node | string | number | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'style') el.setAttribute('style', String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, children);
  return el;
}
function append(el: Element, children: (Child | Child[])[]) {
  for (const c of children) {
    if (Array.isArray(c)) append(el, c);
    else if (c === null || c === undefined || c === false) continue;
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}
/** Element from an SVG/HTML string. */
export function frag(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}
/** Set textContent only when it changed (avoids layout churn in per-frame HUD updates). */
export function setText(el: HTMLElement, v: string) { if (el.textContent !== v) el.textContent = v; }
export function setStyle(el: HTMLElement, prop: string, v: string) { if (el.style.getPropertyValue(prop) !== v) el.style.setProperty(prop, v); }
export function toggle(el: Element, cls: string, on: boolean) { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); }

export function fmtTime(s: number): string {
  s = Math.max(0, Math.ceil(s));
  const m = Math.floor(s / 60), r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
export function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }
