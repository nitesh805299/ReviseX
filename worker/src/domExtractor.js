/**
 * Detects anti-bot, CAPTCHA, or access-restriction pages without attempting any bypass.
 */
export async function detectCompatibilityIssues(page, responseStatus) {
  const detection = await page.evaluate(() => {
    const title = (document.title || '').toLowerCase();
    const bodyText = (document.body?.innerText || '').slice(0, 4000).toLowerCase();

    const captchaSelectors = [
      'iframe[src*="recaptcha"]',
      'iframe[src*="hcaptcha"]',
      'iframe[src*="challenges.cloudflare.com"]',
      '.g-recaptcha',
      '.h-captcha',
      '.cf-turnstile',
      '#cf-challenge-running',
      '#challenge-form',
    ];

    const hasCaptchaNode = captchaSelectors.some((sel) => Boolean(document.querySelector(sel)));
    const hasChallengeText =
      title.includes('just a moment') ||
      title.includes('attention required') ||
      bodyText.includes('verify you are human') ||
      bodyText.includes('checking your browser before accessing') ||
      bodyText.includes('enable javascript and cookies to continue');

    return {
      hasCaptchaNode,
      hasChallengeText,
      title: document.title || '',
      textLength: (document.body?.innerText || '').trim().length,
    };
  });

  if (detection.hasCaptchaNode || detection.hasChallengeText) {
    return {
      compatible: false,
      code: 'ANTIBOT_OR_CAPTCHA_DETECTED',
      message:
        'This website uses CAPTCHA or anti-bot verification. ReviseX respects website security controls and does not bypass verification challenges.',
    };
  }

  if (responseStatus && (responseStatus === 401 || responseStatus === 403)) {
    return {
      compatible: false,
      code: 'ACCESS_RESTRICTED',
      message: `The target website returned HTTP ${responseStatus}. Authenticated or access-restricted pages cannot be edited anonymously.`,
    };
  }

  return { compatible: true, code: null, message: null };
}

/**
 * Extracts a sanitized, self-contained HTML snapshot, stable element IDs + fingerprints,
 * navigation links, and a hierarchical layer tree from the live Playwright page.
 */
export async function extractPageSnapshot(page, baseUrl, options = {}) {
  const { includeElements = true } = options;
  return page.evaluate(({ originUrl, includeElements: shouldIncludeElements }) => {
    const IGNORED_TAGS = new Set([
      'SCRIPT',
      'NOSCRIPT',
      'STYLE',
      'LINK',
      'META',
      'HEAD',
      'BR',
      'HR',
      'SOURCE',
      'TRACK',
      'PARAM',
    ]);

    const TEXT_EDITABLE_TAGS = new Set([
      'H1',
      'H2',
      'H3',
      'H4',
      'H5',
      'H6',
      'P',
      'A',
      'BUTTON',
      'SPAN',
      'LABEL',
      'LI',
      'BLOCKQUOTE',
      'FIGCAPTION',
      'STRONG',
      'EM',
      'TD',
      'TH',
    ]);

    function simpleHash(str) {
      let hash = 5381;
      for (let i = 0; i < str.length; i++) {
        hash = (hash * 33) ^ str.charCodeAt(i);
      }
      return (hash >>> 0).toString(36);
    }

    function getNthPath(el) {
      const parts = [];
      let curr = el;
      while (curr && curr.nodeType === 1 && curr !== document.documentElement) {
        const tag = curr.tagName.toLowerCase();
        if (curr === document.body) {
          parts.unshift('body');
          break;
        }
        let index = 1;
        let sib = curr.previousElementSibling;
        while (sib) {
          if (sib.tagName === curr.tagName) index++;
          sib = sib.previousElementSibling;
        }
        parts.unshift(`${tag}:nth-of-type(${index})`);
        curr = curr.parentElement;
      }
      return parts.join(' > ');
    }

    function getCssPath(el) {
      const parts = [];
      let curr = el;
      while (curr && curr.nodeType === 1 && curr !== document.documentElement) {
        let sel = curr.tagName.toLowerCase();
        if (curr.id && !curr.id.startsWith('rx-')) {
          sel += `#${CSS.escape(curr.id)}`;
          parts.unshift(sel);
          break;
        }
        const cls = Array.from(curr.classList || [])
          .filter((c) => !c.startsWith('revisex-'))
          .slice(0, 2)
          .map((c) => `.${CSS.escape(c)}`)
          .join('');
        sel += cls;
        parts.unshift(sel);
        curr = curr.parentElement;
      }
      return parts.join(' > ');
    }

    function computeFingerprint(el) {
      const tagName = el.tagName.toLowerCase();
      const domId = el.id || '';
      const classSignature = Array.from(el.classList || [])
        .filter((c) => !c.startsWith('revisex-'))
        .sort()
        .join(' ');
      const textSnippet = (el.innerText || el.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);
      const attrSeed = [
        el.getAttribute('src') || '',
        el.getAttribute('href') || '',
        el.getAttribute('alt') || '',
        el.getAttribute('type') || '',
        el.getAttribute('role') || '',
        el.getAttribute('aria-label') || '',
      ].join('|');

      return {
        tagName,
        domId,
        cssPath: getCssPath(el),
        nthPath: getNthPath(el),
        classSignature,
        textSnippet,
        attributesHash: simpleHash(attrSeed),
      };
    }

    let counter = 0;
    const elementMap = {};

    function tagElement(el) {
      if (!el || el.nodeType !== 1 || IGNORED_TAGS.has(el.tagName)) return null;
      let rxId = el.getAttribute('data-revisex-id');
      if (!rxId) {
        counter += 1;
        rxId = `rx-el-${counter}`;
        el.setAttribute('data-revisex-id', rxId);
      }

      const fp = shouldIncludeElements ? computeFingerprint(el) : null;
      const isImage = el.tagName === 'IMG';
      const hasDirectText = Array.from(el.childNodes).some(
        (n) => n.nodeType === 3 && n.textContent.trim().length > 0
      );
      const editableType = isImage
        ? 'image'
        : TEXT_EDITABLE_TAGS.has(el.tagName) || hasDirectText
          ? 'text'
          : 'container';

      if (shouldIncludeElements) {
        const computed = window.getComputedStyle(el);
        elementMap[rxId] = {
          elementId: rxId,
          fingerprint: fp,
          editableType,
          tagName: fp.tagName,
          src: isImage ? el.currentSrc || el.getAttribute('src') || '' : undefined,
          alt: isImage ? el.getAttribute('alt') || '' : undefined,
          text: editableType === 'text' ? (el.innerText || '').trim() : undefined,
          styles: {
            color: computed.color,
            backgroundColor: computed.backgroundColor,
            borderColor: computed.borderColor,
            fontSize: computed.fontSize,
            fontFamily: computed.fontFamily,
            fontWeight: computed.fontWeight,
            textAlign: computed.textAlign,
            lineHeight: computed.lineHeight,
            letterSpacing: computed.letterSpacing,
            width: computed.width,
            height: computed.height,
            borderRadius: computed.borderRadius,
            display: computed.display,
            visibility: computed.visibility,
          },
        };
      }

      return { rxId, tagName: el.tagName.toLowerCase(), editableType };
    }

    function buildLayerNode(el, depth = 0) {
      if (!el || el.nodeType !== 1 || IGNORED_TAGS.has(el.tagName) || depth > 6) return null;
      const meta = tagElement(el);
      if (!meta) return null;

      const children = [];
      for (const child of el.children) {
        const node = buildLayerNode(child, depth + 1);
        if (node) children.push(node);
      }

      const labelText =
        meta.tagName === 'img'
          ? el.getAttribute('alt') || 'Image'
          : (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 28);

      return {
        id: meta.rxId,
        tagName: meta.tagName,
        editableType: meta.editableType,
        label: labelText ? `${meta.tagName} · ${labelText}` : meta.tagName,
        children,
      };
    }

    // Tag all body elements recursively
    const layers = [];
    if (document.body) {
      tagElement(document.body);
      for (const child of document.body.children) {
        const node = buildLayerNode(child, 0);
        if (node) layers.push(node);
      }
      // Ensure deeper elements beyond depth 6 are still tagged
      const allEls = document.body.querySelectorAll('*');
      for (const el of allEls) {
        if (!IGNORED_TAGS.has(el.tagName) && !el.getAttribute('data-revisex-id')) {
          tagElement(el);
        }
      }
      if (!shouldIncludeElements) {
        counter = document.body.querySelectorAll('[data-revisex-id]').length;
      }
    }

    // Collect navigable same-site links (same registrable domain, including subdomains like en.wikipedia.org)
    const MULTI_PART_TLDS = new Set([
      'co.uk', 'org.uk', 'ac.uk', 'gov.uk',
      'co.in', 'net.in', 'org.in', 'gov.in', 'ac.in',
      'com.au', 'net.au', 'org.au',
      'co.jp', 'co.nz', 'com.br', 'com.sg', 'co.za',
    ]);
    const ASSET_EXT_RE = /\.(pdf|zip|rar|7z|tar|gz|png|jpe?g|webp|gif|svg|ico|mp4|webm|mp3|wav|docx?|xlsx?|pptx?|csv|xml|json)$/i;

    function getRegistrableDomain(hostname) {
      const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
      if (!host || /^(\d+\.){3}\d+$/.test(host) || host.includes(':')) return host;
      const parts = host.split('.');
      if (parts.length <= 2) return host;
      const lastTwo = parts.slice(-2).join('.');
      if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
        return parts.slice(-3).join('.');
      }
      return lastTwo;
    }

    function normalizeNavKey(urlObj) {
      const cleanPath = (urlObj.pathname || '/').replace(/\/+$/, '') || '/';
      return `${urlObj.origin}${cleanPath}${urlObj.search}`;
    }

    const navLinks = [];
    const seenKeys = new Set();
    let baseParsed = null;
    try {
      baseParsed = new URL(originUrl);
      seenKeys.add(normalizeNavKey(baseParsed));
    } catch {
      try {
        baseParsed = new URL(window.location.href);
        seenKeys.add(normalizeNavKey(baseParsed));
      } catch {}
    }
    const baseDomain = baseParsed ? getRegistrableDomain(baseParsed.hostname) : '';
    const baseOrigin = baseParsed ? baseParsed.origin : window.location.origin;

    // Prioritize header/nav/navigation anchors before body anchors
    const prioritizedAnchors = [
      ...Array.from(document.querySelectorAll('header a[href], nav a[href], [role="navigation"] a[href]')),
      ...Array.from(document.querySelectorAll('a[href]')),
    ];

    for (const a of prioritizedAnchors) {
      const rawHref = (a.getAttribute('href') || '').trim();
      if (!rawHref || rawHref.startsWith('#') || /^(mailto|tel|javascript|data|blob):/i.test(rawHref)) {
        continue;
      }
      try {
        const resolved = new URL(rawHref, originUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        if (ASSET_EXT_RE.test(resolved.pathname)) continue;

        const targetDomain = getRegistrableDomain(resolved.hostname);
        if (baseDomain && targetDomain !== baseDomain && resolved.origin !== baseOrigin) continue;

        resolved.hash = '';
        const key = normalizeNavKey(resolved);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const imgAlt = a.querySelector('img[alt]')?.getAttribute('alt') || '';
        const rawLabel =
          (a.innerText || a.textContent || a.getAttribute('aria-label') || a.getAttribute('title') || imgAlt || '')
            .replace(/\s+/g, ' ')
            .trim();
        const label = (rawLabel || (resolved.origin !== baseOrigin ? `${resolved.hostname}${resolved.pathname}` : resolved.pathname))
          .slice(0, 60) || '/';

        navLinks.push({
          url: resolved.href,
          label,
          pathname: resolved.origin !== baseOrigin ? `${resolved.hostname}${resolved.pathname}` : resolved.pathname,
        });
      } catch {
        // ignore invalid href
      }
      if (navLinks.length >= 50) break;
    }

    // Only capture CSSOM rules from <style> tags whose textContent is empty (CSS-in-JS insertRule sheets).
    // External <link rel="stylesheet"> tags stay in <head> with absolute URLs instead of being duplicated inline!
    const runtimeInlinedStyles = [];
    for (const sheet of Array.from(document.styleSheets || [])) {
      try {
        const owner = sheet.ownerNode;
        const isEmptyStyleTag =
          owner &&
          owner.tagName === 'STYLE' &&
          (!owner.textContent || owner.textContent.trim().length === 0);
        if (!isEmptyStyleTag) continue;
        if (sheet.cssRules && sheet.cssRules.length > 0) {
          const rulesText = Array.from(sheet.cssRules)
            .map((r) => r.cssText)
            .join('\n');
          if (rulesText) runtimeInlinedStyles.push(rulesText);
        }
      } catch {
        // Cross-origin stylesheet cannot be read via CSSOM; keep <link rel="stylesheet"> with absolute URL
      }
    }

    // Identify which images/iframes are above the fold before cloning so visible elements load eagerly
    // and offscreen media lazy-loads as the user scrolls
    const foldCutoff = (window.innerHeight || 900) * 1.25;
    const eagerImgIds = new Set();
    const lazyImgIds = new Set();
    document.querySelectorAll('img').forEach((img) => {
      const rxId = img.getAttribute('data-revisex-id');
      if (!rxId) return;
      const rect = img.getBoundingClientRect();
      if (rect.top < foldCutoff) {
        eagerImgIds.add(rxId);
      } else {
        lazyImgIds.add(rxId);
      }
    });
    const lazyIframeIds = new Set();
    document.querySelectorAll('iframe').forEach((frame) => {
      const rxId = frame.getAttribute('data-revisex-id');
      if (!rxId) return;
      const rect = frame.getBoundingClientRect();
      if (rect.top >= foldCutoff) lazyIframeIds.add(rxId);
    });

    // Clone document to sanitize HTML safely
    const clone = document.documentElement.cloneNode(true);

    // Remove scripts, noscripts, dangerous meta tags, and script preload noise
    clone
      .querySelectorAll(
        'script, noscript, meta[http-equiv="Content-Security-Policy"], meta[http-equiv="refresh"], link[rel="preload"][as="script"], link[rel="modulepreload"], link[rel="prefetch"]'
      )
      .forEach((n) => n.remove());

    function resolveSrcset(srcsetVal) {
      return srcsetVal
        .split(',')
        .map((part) => {
          const trimmed = part.trim();
          if (!trimmed) return '';
          const pieces = trimmed.split(/\s+/);
          const urlPart = pieces[0];
          if (!urlPart || urlPart.startsWith('data:') || urlPart.startsWith('blob:')) return trimmed;
          try {
            pieces[0] = new URL(urlPart, originUrl).href;
            return pieces.join(' ');
          } catch {
            return trimmed;
          }
        })
        .filter(Boolean)
        .join(', ');
    }

    // Strip inline event handlers, javascript: URIs, and resolve relative resource URLs
    clone.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if ((name === 'href' || name === 'src' || name === 'action') && val.startsWith('javascript:')) {
          el.setAttribute(attr.name, '#');
        }
      }

      if (el.tagName === 'IMG') {
        const rxId = el.getAttribute('data-revisex-id');
        if (lazyImgIds.has(rxId)) {
          el.setAttribute('loading', 'lazy');
          el.setAttribute('decoding', 'async');
        } else {
          el.setAttribute('loading', 'eager');
          el.removeAttribute('decoding');
        }
        const currentSrc = (el.getAttribute('src') || '').trim();
        const lazySrc = (el.getAttribute('data-src') || el.getAttribute('data-lazy-src') || '').trim();
        if (lazySrc && (!currentSrc || currentSrc.startsWith('data:image/gif') || currentSrc.startsWith('data:image/svg'))) {
          el.setAttribute('src', lazySrc);
        }
        const lazySrcset = (el.getAttribute('data-srcset') || '').trim();
        if (lazySrcset && !el.getAttribute('srcset')) {
          el.setAttribute('srcset', lazySrcset);
        }
      }

      if (el.tagName === 'IFRAME') {
        const rxId = el.getAttribute('data-revisex-id');
        if (lazyIframeIds.has(rxId)) {
          el.setAttribute('loading', 'lazy');
        }
      }

      if (el.tagName === 'LINK' && (el.getAttribute('rel') || '').toLowerCase().includes('stylesheet')) {
        el.removeAttribute('integrity');
        el.removeAttribute('crossorigin');
      }

      // Resolve relative URLs to absolute URLs
      if (el.hasAttribute('src')) {
        const val = (el.getAttribute('src') || '').trim();
        if (val && !val.startsWith('data:') && !val.startsWith('blob:')) {
          try {
            el.setAttribute('src', new URL(val, originUrl).href);
          } catch {}
        }
      }
      if (el.hasAttribute('poster')) {
        const val = (el.getAttribute('poster') || '').trim();
        if (val && !val.startsWith('data:') && !val.startsWith('blob:')) {
          try {
            el.setAttribute('poster', new URL(val, originUrl).href);
          } catch {}
        }
      }
      if (el.hasAttribute('srcset')) {
        const val = (el.getAttribute('srcset') || '').trim();
        if (val) {
          el.setAttribute('srcset', resolveSrcset(val));
        }
      }
      if (el.hasAttribute('href')) {
        const val = (el.getAttribute('href') || '').trim();
        if (val && !val.startsWith('#') && !/^(mailto|tel|javascript|data|blob):/i.test(val)) {
          try {
            el.setAttribute('href', new URL(val, originUrl).href);
          } catch {}
        }
      }
    });

    // Reveal scroll-animated elements (e.g. Framer Motion / AOS / GSAP) that remain stuck at opacity: 0
    // after scripts are stripped, while keeping intentionally hidden overlays, modals, and stacked slides hidden.
    clone.querySelectorAll('[style*="opacity"], [data-aos], [data-sal], [data-reveal]').forEach((el) => {
      if (el.getAttribute('aria-hidden') === 'true') return;
      const role = (el.getAttribute('role') || '').toLowerCase();
      if (role === 'dialog' || role === 'tooltip' || role === 'menu' || el.getAttribute('aria-modal') === 'true') {
        return;
      }
      const rawStyle = el.getAttribute('style') || '';
      const isOpacityZero = /opacity\s*:\s*0(?:\.0+)?(?:\s*;|\s*$|\s*!important)/i.test(rawStyle);
      const hasAos = el.hasAttribute('data-aos') || el.hasAttribute('data-sal') || el.hasAttribute('data-reveal');
      if (!isOpacityZero && !hasAos) return;

      const cls = String(el.getAttribute('class') || '');
      // Skip full-bleed stacked carousel/background slides (e.g. "absolute inset-0") that have no text
      const textLen = (el.textContent || '').replace(/\s+/g, ' ').trim().length;
      if (textLen === 0 && (cls.includes('inset-0') || cls.includes('pointer-events-none'))) {
        return;
      }
      if (isOpacityZero) {
        const hasRevealHint =
          hasAos ||
          /translate[XY3d]*\s*\(/i.test(rawStyle) ||
          /scale\s*\(/i.test(rawStyle) ||
          (textLen > 0 && !cls.includes('invisible') && !cls.includes('hidden'));
        if (!hasRevealHint) return;
      }

      el.style.opacity = '1';
      if (/translate[XY3d]*\s*\(/i.test(rawStyle) || /scale\s*\(/i.test(rawStyle)) {
        el.style.transform = 'none';
      }
      if (hasAos) {
        el.classList.add('aos-animate');
      }
    });

    // Inject <base> and runtime CSS-in-JS rules inside <head>
    let head = clone.querySelector('head');
    if (!head) {
      head = document.createElement('head');
      clone.insertBefore(head, clone.firstChild);
    }
    const existingBase = head.querySelector('base');
    if (existingBase) existingBase.remove();
    const baseEl = document.createElement('base');
    baseEl.setAttribute('href', originUrl);
    head.insertBefore(baseEl, head.firstChild);

    if (runtimeInlinedStyles.length > 0) {
      const styleTag = document.createElement('style');
      styleTag.setAttribute('data-revisex-inlined', 'true');
      styleTag.textContent = runtimeInlinedStyles.join('\n');
      head.appendChild(styleTag);
    }

    return {
      title: document.title || originUrl,
      finalUrl: window.location.href,
      snapshotHtml: '<!DOCTYPE html>\n' + clone.outerHTML,
      elements: elementMap,
      layers,
      navLinks,
      elementCount: shouldIncludeElements ? Object.keys(elementMap).length : counter,
    };
  }, { originUrl: baseUrl, includeElements });
}
