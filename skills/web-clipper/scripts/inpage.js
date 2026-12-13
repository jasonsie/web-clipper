// web-clipper — in-page preprocessing run by Playwright before the DOM is
// serialized and handed to the Obsidian Web Clipper CLI.
//
// Evaluated as:  page.evaluate(SOURCE, { phase, minPx, host, alts })
//
//   phase "images"  — make lazy/responsive <img> carry the URL the browser
//                     actually loaded (currentSrc) in their src attribute.
//   phase "prepare" — tag every large <canvas>/<svg> with data-zkclip="graph-NN"
//                     and return its metadata (+ serialized SVG text with the
//                     computed presentation styles inlined).
//   phase "replace" — swap tagged elements for sized <img> placeholders that
//                     point at the synthetic host; clip.py substitutes the
//                     captured bytes when it localizes assets.
//   phase "snapshot" — (--widgets) the page is one scripted block after its script ran:
//                     make it static (style rules inline, range inputs and canvases as
//                     elements, nothing that runs or loads) and return its HTML.
//
// The file must stay a single function expression (Playwright evaluates it
// and calls it with the argument object).
(args) => {
  const phase = args.phase;
  const minPx = args.minPx || 48;
  const host = args.host || 'https://clip-assets.invalid/';
  // Graphs inside site chrome (navigation, sidebars, Obsidian Publish's graph view) are not content.
  const SKIP = 'a,button,nav,header,footer,aside,[role="navigation"],[role="button"],[role="complementary"],'
    + '[class*="sidebar"],[id*="sidebar"],[class*="side-column"],[class*="right-column"],[class*="left-column"],'
    + '[class*="graph-view"]';
  const SVG_STYLE_PROPS = [
    'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray',
    'stroke-linecap', 'stroke-linejoin', 'stroke-opacity', 'opacity',
    'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor',
    'dominant-baseline', 'visibility', 'color',
  ];
  const MAX_STYLED_NODES = 4000;

  const box = (el) => {
    const r = el.getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  };
  const big = (el) => {
    const b = box(el);
    return b.w >= minPx && b.h >= minPx;
  };
  const skip = (el) => !!(el.parentElement && el.parentElement.closest(SKIP));
  const label = (el) => {
    let titleText = '';
    try {
      const t = el.querySelector(':scope > title');
      titleText = t ? t.textContent : '';
    } catch (e) { /* ignore */ }
    return (el.getAttribute('aria-label') || el.getAttribute('title') || titleText || '')
      .replace(/\s+/g, ' ').trim();
  };

  const serializeSvg = (svg) => {
    const clone = svg.cloneNode(true);
    clone.removeAttribute('data-zkclip');
    if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    try {
      if (clone.querySelector('[*|href]') && !clone.getAttribute('xmlns:xlink')) {
        clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
      }
    } catch (e) { /* ignore */ }
    const b = box(svg);
    if (!clone.getAttribute('width')) clone.setAttribute('width', String(b.w));
    if (!clone.getAttribute('height')) clone.setAttribute('height', String(b.h));
    if (!clone.getAttribute('viewBox') && b.w && b.h) clone.setAttribute('viewBox', `0 0 ${b.w} ${b.h}`);
    // Inline computed presentation styles so the file renders outside the page's CSS.
    const src = [svg, ...svg.querySelectorAll('*')];
    const dst = [clone, ...clone.querySelectorAll('*')];
    // The root carries every value; descendants only what differs from their parent.
    if (src.length === dst.length && src.length <= MAX_STYLED_NODES) {
      for (let i = 0; i < src.length; i++) {
        let cs, parentCs = null;
        try {
          cs = getComputedStyle(src[i]);
          if (i > 0 && src[i].parentElement) parentCs = getComputedStyle(src[i].parentElement);
        } catch (e) { continue; }
        const parts = [];
        for (const p of SVG_STYLE_PROPS) {
          const v = cs.getPropertyValue(p);
          if (v && (!parentCs || parentCs.getPropertyValue(p) !== v)) parts.push(p + ':' + v);
        }
        if (parts.length) dst[i].setAttribute('style', parts.join(';'));
      }
    }
    return new XMLSerializer().serializeToString(clone);
  };

  if (phase === 'images') {
    let fixed = 0;
    for (const img of Array.from(document.images)) {
      const cur = img.currentSrc || '';
      const srcAttr = img.getAttribute('src') || '';
      if (cur && !cur.startsWith('data:') && cur !== img.src) {
        img.setAttribute('src', cur);
        fixed++;
        continue;
      }
      if (!srcAttr || srcAttr.startsWith('data:')) {
        const lazy = img.getAttribute('data-src') || img.getAttribute('data-lazy-src')
          || img.getAttribute('data-original') || '';
        if (lazy) {
          img.setAttribute('src', lazy);
          fixed++;
        }
      }
    }
    return { fixed };
  }

  if (phase === 'prepare') {
    const items = [];
    let n = 0;
    const nextId = () => 'graph-' + String(++n).padStart(2, '0');

    for (const c of Array.from(document.querySelectorAll('canvas'))) {
      if (skip(c) || !big(c)) continue;
      const id = nextId();
      c.setAttribute('data-zkclip', id);
      const b = box(c);
      items.push({ id, kind: 'canvas', ext: 'png', width: b.w, height: b.h, alt: label(c) });
    }

    for (const s of Array.from(document.querySelectorAll('svg'))) {
      if (s.parentElement && s.parentElement.closest('svg')) continue; // nested svg
      if (skip(s) || !big(s)) continue;
      // Sprite references (<use> only) are icons, not graphs.
      if (s.querySelector('use') &&
          !s.querySelector('path,rect,circle,ellipse,line,polyline,polygon,text,image,foreignObject')) continue;
      const id = nextId();
      s.setAttribute('data-zkclip', id);
      const b = box(s);
      let data = '';
      try { data = serializeSvg(s); } catch (e) { data = ''; }
      items.push({ id, kind: 'svg', ext: 'svg', width: b.w, height: b.h, alt: label(s), data });
    }
    return items;
  }

  if (phase === 'replace') {
    let replaced = 0;
    for (const el of Array.from(document.querySelectorAll('[data-zkclip]'))) {
      const id = el.getAttribute('data-zkclip');
      const ext = el.tagName.toLowerCase() === 'canvas' ? 'png' : 'svg';
      const b = box(el);
      const img = document.createElement('img');
      img.setAttribute('src', host + id + '.' + ext);
      img.setAttribute('alt', (args.alts && args.alts[id]) || '');
      img.setAttribute('width', String(Math.max(b.w, 33)));
      img.setAttribute('height', String(Math.max(b.h, 33)));
      el.replaceWith(img);
      replaced++;
    }
    return { replaced };
  }

  if (phase === 'snapshot') {
    // The page holds one scripted block whose script has run. Make what it left static and return it.
    const body = document.body;
    const stats = { rules_inlined: 0, rules_dropped: 0, ranges: 0, canvases: 0, removed: 0, unprotected: 0 };
    const DYNAMIC = /:(hover|focus|focus-within|focus-visible|active|visited|target)\b|::/;

    // 1. Style rules: write the computed value of each declared property onto the elements a rule
    //    matches. The cascade is already resolved there, and no <style> has to survive in the note.
    const declared = new Map();
    const visit = (rules) => {
      for (const rule of Array.from(rules)) {
        if (rule.type === CSSRule.STYLE_RULE) {
          for (const selector of rule.selectorText.split(',')) {
            let matched = [];
            if (!DYNAMIC.test(selector)) {
              try { matched = Array.from(body.querySelectorAll(selector)); } catch (e) { matched = []; }
            }
            if (!matched.length) { stats.rules_dropped++; continue; }
            for (const el of matched) {
              const props = declared.get(el) || new Set();
              for (let i = 0; i < rule.style.length; i++) props.add(rule.style[i]);
              declared.set(el, props);
            }
          }
        } else if (rule.type === CSSRule.MEDIA_RULE) {
          if (matchMedia(rule.conditionText).matches) visit(rule.cssRules);
          else stats.rules_dropped++; // written for another screen size than the one rendered
        } else if (rule.type === CSSRule.SUPPORTS_RULE) {
          visit(rule.cssRules);
        } else {
          stats.rules_dropped++; // @keyframes, @font-face, @import: nothing static to keep
        }
      }
    };
    for (const sheet of Array.from(document.styleSheets)) {
      if (sheet.ownerNode && sheet.ownerNode.id === 'clip-freeze') continue;
      let rules = null;
      try { rules = sheet.cssRules; } catch (e) { rules = null; }
      if (rules) visit(rules);
    }
    for (const [el, props] of declared) {
      const resolved = getComputedStyle(el);
      const map = el.computedStyleMap ? el.computedStyleMap() : null;
      for (const prop of props) {
        // The freeze sheet forces these to none; a static copy has no use for them.
        if (/^(transition|animation)/.test(prop) || el.style.getPropertyValue(prop)) continue;
        // The computed value keeps `50%` and `auto`; getComputedStyle would give the pixels they came to.
        let value = '';
        try { const v = map && map.get(prop); value = v ? v.toString() : ''; } catch (e) { value = ''; }
        value = value || resolved.getPropertyValue(prop);
        if (value) { el.style.setProperty(prop, value); stats.rules_inlined++; }
      }
    }

    // 2. Range inputs: a host page restyles the native control through pseudo-elements, which
    //    inline styles cannot reach. Draw track and thumb as elements instead, with the colours and
    //    sizes Chromium gives the native control (measured from a screenshot): a bordered track,
    //    a 16px thumb, and a dark track when the accent colour is too pale for a light one.
    const luminance = (rgb) => {
      const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const LIGHT_TRACK = [239, 239, 239];
    const DARK_TRACK = [59, 59, 59];
    for (const input of Array.from(body.querySelectorAll('input[type="range"]'))) {
      const cs = getComputedStyle(input);
      const min = parseFloat(input.min || '0');
      const max = parseFloat(input.max || '100');
      const value = parseFloat(input.value);
      const share = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0;
      const accent = cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : 'rgb(0, 117, 255)';
      const channels = (accent.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
      const pale = channels.length === 3 && contrast(channels, LIGHT_TRACK) < 3
        && contrast(channels, LIGHT_TRACK) < contrast(channels, DARK_TRACK);
      const track = pale ? 'rgb(59, 59, 59)' : 'rgb(239, 239, 239)';
      const edge = pale ? 'rgb(133, 133, 133)' : 'rgba(118, 118, 118, 0.5)';
      const part = (css) => { const s = document.createElement('span'); s.setAttribute('style', css); return s; };
      const span = document.createElement('span');
      if (input.id) span.id = input.id;
      span.setAttribute('data-clip-control', 'range');
      span.setAttribute('data-min', String(min));
      span.setAttribute('data-max', String(max));
      span.setAttribute('data-value', String(value));
      // The native control sits on the text line with its bottom margin hanging below it (measured);
      // an empty inline-block sits on its margin edge, so it is lowered by that margin.
      const drop = -parseFloat(cs.marginBottom) || 0;
      const align = cs.verticalAlign === 'baseline' && drop ? drop + 'px' : cs.verticalAlign;
      span.setAttribute('style', 'display:' + cs.display + ';position:relative;vertical-align:' + align + ';'
        + 'width:' + (input.style.width || cs.width) + ';height:' + cs.height + ';margin:' + cs.margin + ';');
      // The track is 8px thick, or as thick as a lower box allows, and 1px shorter than the box at
      // each end. Its fill ends under the thumb's centre; the border is painted over fill and track.
      const thick = Math.min(8, parseFloat(cs.height) || 8);
      span.appendChild(part('position:absolute;left:1px;right:1px;top:calc(50% - ' + thick / 2 + 'px);height:' + thick
        + 'px;box-sizing:border-box;border:1px solid ' + edge + ';border-radius:' + thick / 2 + 'px;background-origin:border-box;'
        + 'background-image:linear-gradient(to right, ' + accent + ' calc(7px + (100% - 14px) * ' + share.toFixed(4)
        + '), ' + track + ' 0);'));
      span.appendChild(part('position:absolute;top:calc(50% - 8px);left:calc((100% - 16px) * ' + share.toFixed(4) + ');'
        + 'width:16px;height:16px;border-radius:50%;background:' + accent + ';'));
      input.replaceWith(span);
      stats.ranges++;
    }

    // 3. Canvases: the picture exists only as pixels, so it becomes a data: image of the same size.
    for (const canvas of Array.from(body.querySelectorAll('canvas'))) {
      let url = '';
      try { url = canvas.toDataURL('image/png'); } catch (e) { return { error: 'canvas cannot be read: ' + e.message }; }
      if (!url.startsWith('data:image/png')) { canvas.remove(); continue; } // a 0x0 canvas has no picture
      // No width/height attributes: on an <img> they set a CSS size, on a canvas only the picture's
      // size, which the PNG already carries. The copied style then scales both the same way.
      const img = document.createElement('img');
      for (const name of ['id', 'class', 'style']) {
        if (canvas.getAttribute(name)) img.setAttribute(name, canvas.getAttribute(name));
      }
      img.setAttribute('alt', label(canvas));
      img.setAttribute('src', url);
      canvas.replaceWith(img);
      stats.canvases++;
    }

    // 4. Form state lives in properties; a serialized copy needs it in attributes.
    for (const input of Array.from(body.querySelectorAll('input'))) {
      if (input.type === 'checkbox' || input.type === 'radio') input.toggleAttribute('checked', input.checked);
      else if (input.type !== 'file') input.setAttribute('value', input.value);
    }
    for (const option of Array.from(body.querySelectorAll('option'))) option.toggleAttribute('selected', option.selected);
    for (const area of Array.from(body.querySelectorAll('textarea'))) area.textContent = area.value;

    // 5. Nothing that runs or loads may remain.
    for (const el of Array.from(body.querySelectorAll('script,style,link,noscript,template,iframe,object,embed,base,meta'))) {
      if (!/^(script|style)$/i.test(el.tagName)) stats.removed++;
      el.remove();
    }
    for (const el of Array.from(body.querySelectorAll('*'))) {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'autofocus' || name === 'contenteditable') el.removeAttribute(attr.name);
        else if (/^(href|src|action|formaction|xlink:href)$/.test(name) && /^\s*javascript:/i.test(attr.value)) {
          el.removeAttribute(attr.name);
        }
      }
    }

    // 6. The page this lands in has its own stylesheet (Obsidian's theme restyles button, h3, p, pre,
    //    table...). `all:revert` first in an inline style drops every such rule for the element and
    //    leaves the browser's defaults, which is what the block had here; its own declarations follow.
    //    Written as text, last: the CSSOM would re-serialize the attribute and may reorder it.
    //    SVG and legacy HTML attributes (fill=, width=, bgcolor=) count as page styles too, so
    //    elements that carry their look that way are left as they are.
    const LEGACY = ['width', 'height', 'align', 'valign', 'bgcolor', 'border', 'cellpadding', 'cellspacing',
      'hspace', 'vspace', 'color', 'face', 'size', 'nowrap'];
    for (const el of Array.from(body.querySelectorAll('*'))) {
      if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
      if (LEGACY.some((name) => el.hasAttribute(name))) { stats.unprotected++; continue; }
      el.setAttribute('style', 'all:revert;' + (el.getAttribute('style') || ''));
    }
    return { html: Array.from(body.children).map((el) => el.outerHTML).join('\n'), stats };
  }

  return null;
}
