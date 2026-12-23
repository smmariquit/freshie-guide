// Phone view of a guide tab. Google's /mobilebasic page can't be restyled from
// the site, and its links go through a redirect that refuses to load in a frame.

const FONTS = {
  '1AtzyVcQGWWCwJFFzmE8ZBTDNSVMQPaRzd8TYhlJFnWk': 'family=Montserrat:wght@400;600;700&family=Merriweather:wght@400;700',
  '1cJya3Zb2ck9vkxIKc1LQjJomQS_LFtBOABlzHrb7Z5s': 'family=Work+Sans:ital,wght@0,400;0,600;0,700;1,400',
  '1H6wD2lv-TLf5FDO4KJR56UvstU00o-Mu9n3KW_CO1So':
    'family=Inter:ital,wght@0,400;0,600;0,700;1,400&family=Montserrat:wght@400;600;700&family=Merriweather:wght@400;700&family=Roboto+Mono',
  '16Y0_pRh5HnsdoJLpXCZ1QUEr9EJmnf65DhUuby1UtMA': 'family=Montserrat:wght@400;600;700&family=Merriweather:wght@400;700',
};

// drawn charts, keyed by the image's alt text in the doc
const CHARTS = {
  'Out of 100 people in the labor force in April 2026': '/charts/market.svg',
  'Where I sent my 49 applications and what happened to them': '/charts/sankey.svg',
};

// also used by _middleware.js, which puts the doc inside the site's own page
export const SHARED_CSS = `
table{max-width:100%}
span:has(>img[src^="/charts/"]){aspect-ratio:auto!important;max-width:none!important}
img[src^="/charts/"]{display:block;width:100%!important;margin:0!important}
`;

const CSS = `${SHARED_CSS}
.app-container{margin-top:0!important}
.doc{padding:0 14px!important}
.doc-content{padding:16px 0 24px!important;overflow-wrap:break-word}
a{text-decoration:underline!important;text-underline-offset:2px}
`;

const px = (style, prop) => {
  const m = style.match(new RegExp(`(?:^|;)\\s*${prop}:\\s*(-?[\\d.]+)px`));
  return m ? Number(m[1]) : null;
};

// Google's images refuse to load on another site, so they pass through here
async function image(id) {
  if (!/^[\w-]{20,400}$/.test(id)) return new Response('Not found', { status: 404 });
  const res = await fetch(`https://docs.google.com/docs-images-rt/${id}=s1200`, {
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !/^image\/(png|jpeg|gif|webp)$/.test(type)) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(res.body, {
    headers: {
      'content-type': type,
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  });
}

export async function onRequestGet({ request, waitUntil }) {
  const params = new URL(request.url).searchParams;
  if (params.has('img')) return image(params.get('img'));
  const doc = params.get('doc') ?? '';
  const tab = params.get('tab');
  if (!Object.hasOwn(FONTS, doc) || (tab && !/^t\.[a-z0-9]+$/.test(tab))) {
    return new Response('Not found', { status: 404 });
  }

  const page = await docPage(doc, tab, waitUntil);
  // no copy yet, or Google changed the page: show its own phone view
  if (!page) return Response.redirect(mobileUrl(doc, tab), 302);

  return new Response(page.body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-robots-tag': 'noindex',
      // this is Google's markup on our origin, so nothing in it may run
      'content-security-policy':
        "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline' https:; font-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    },
  });
}

const mobileUrl = (doc, tab) => `https://docs.google.com/document/d/${doc}/mobilebasic${tab ? `?tab=${tab}` : ''}`;

export async function docPage(doc, tab, waitUntil) {
  if (!Object.hasOwn(FONTS, doc)) return null;
  const source = mobileUrl(doc, tab);
  const kept = new Request(`https://guide.stimmie.dev/m-kept?doc=${doc}&tab=${tab ?? ''}`);
  let html = '';
  for (let tries = 0; tries < 2 && !html; tries++) {
    try {
      // the second try skips the edge cache, which may hold a bad page
      const res = await fetch(source, {
        signal: AbortSignal.timeout(5000),
        ...(tries ? {} : { cf: { cacheTtl: 300, cacheEverything: true } }),
      });
      const text = res.ok ? await res.text() : '';
      if (text.includes('<div class="doc-content"')) html = text;
    } catch {}
  }
  if (html) {
    waitUntil(caches.default.put(kept, new Response(html, { headers: { 'cache-control': 'max-age=2592000' } })));
  } else {
    // Google blocked the fetch: show the last good copy
    html = (await (await caches.default.match(kept))?.text()) ?? '';
  }
  if (!html) return null;

  let frameWidth = 0;
  return new HTMLRewriter()
    .on('script, iframe, object, embed, form, base', { element: (el) => el.remove() })
    // the site page has no CSP to block inline handlers
    .on('*', {
      element(el) {
        for (const [name] of [...el.attributes]) if (name.startsWith('on')) el.removeAttribute(name);
      },
    })
    .on('a[href]', {
      element(el) {
        let href = el.getAttribute('href').replaceAll('&amp;', '&');
        if (href.startsWith('https://www.google.com/url?')) {
          href = new URL(href).searchParams.get('q') ?? '';
        }
        if (href.startsWith('#')) return;
        let target;
        try {
          target = new URL(href);
        } catch {}
        if (!target || !/^https?:$/.test(target.protocol)) return el.removeAttribute('href');
        if (target.hostname === 'guide.stimmie.dev') {
          el.setAttribute('href', target.pathname + target.search + target.hash);
          el.setAttribute('target', '_top');
        } else {
          el.setAttribute('href', target.href);
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener');
        }
      },
    })
    // images sit in fixed-pixel frames wider than a phone
    .on('span[style*="overflow: hidden"]', {
      element(el) {
        const style = el.getAttribute('style');
        const w = px(style, 'width');
        const h = px(style, 'height');
        frameWidth = w && h ? w : 0;
        if (frameWidth) {
          el.setAttribute('style', `${style};width:100%;max-width:${w}px;height:auto;aspect-ratio:${w}/${h}`);
        }
      },
    })
    .on('span > img[style]', {
      element(el) {
        if (!frameWidth) return;
        const style = el.getAttribute('style');
        const pct = (prop) => `${(((px(style, prop) ?? 0) / frameWidth) * 100).toFixed(3)}%`;
        el.setAttribute(
          'style',
          `${style};width:${pct('width')};height:auto;margin-left:${pct('margin-left')};margin-top:${pct('margin-top')}`,
        );
        frameWidth = 0;
      },
    })
    .on('img[src]', {
      element(el) {
        const chart = CHARTS[el.getAttribute('alt')];
        if (chart) return el.setAttribute('src', chart);
        const id = el.getAttribute('src').match(/^https:\/\/docs\.google\.com\/docs-images-rt\/([\w-]+)(?:=s\d+)?$/);
        if (id) el.setAttribute('src', `/m?img=${id[1]}`);
      },
    })
    // a font that fails to load must not fall back to Times
    .on('[style*="font-family"]', {
      element(el) {
        const style = el.getAttribute('style').replace(/font-family:((?:&quot;|[^;])+)/g, (all, font) => {
          if (/serif|monospace/.test(font)) return all;
          const spare = /Mono/.test(font) ? 'monospace' : /Merriweather/.test(font) ? 'Georgia,serif' : 'system-ui,sans-serif';
          return `${all},${spare}`;
        });
        el.setAttribute('style', style);
      },
    })
    .on('li[style]', {
      element(el) {
        const style = el.getAttribute('style');
        const m = style.match(/(?:^|;)\s*margin-left:\s*([\d.]+)pt/);
        if (m) el.setAttribute('style', `${style};margin-left:${Number(m[1]) / 2}pt`);
      },
    })
    .on('head', {
      element(el) {
        el.append(
          `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${FONTS[doc]}&display=swap"><style>${CSS}</style>`,
          { html: true },
        );
      },
    })
    .transform(new Response(html));
}
