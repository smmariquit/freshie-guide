// Puts the doc's text in the guide page itself, in place of the Google Docs frame.
// Any failure leaves the built page, frame and all.
import { SHARED_CSS, docPage } from './m.js';

export async function onRequestGet({ next, waitUntil }) {
  const res = await next();
  if (res.status !== 200 || !res.headers.get('content-type')?.startsWith('text/html')) return res;

  const shell = await res.text();
  const headers = new Headers(res.headers);
  // the doc changes without the built file changing
  headers.delete('etag');
  const plain = () => new Response(shell, { headers });

  const frame = shell.match(/data-mobile-src="\/m\?doc=([\w-]+)(?:&(?:amp|#38);tab=(t\.[a-z0-9]+))?"/);
  if (!frame) return plain();

  try {
    const page = await docPage(frame[1], frame[2], waitUntil);
    const html = page ? await page.text() : '';
    const body = html.slice(html.indexOf('<body'), html.lastIndexOf('</body>'));
    const start = body.indexOf('<div class="doc-content"');
    if (start < 0) return plain();
    // Google's list bullets and fonts, then the text without its three wrapper divs
    const style = body.slice(0, start).match(/<style[\s\S]*<\/style>/)?.[0] ?? '';
    const content = body.slice(start).replace(/(?:<\/div>\s*){3}$/, '');
    const fonts = html.match(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?[^>]+>/)?.[0] ?? '';

    return new HTMLRewriter()
      .on('[data-doc]', {
        element(el) {
          el.removeAttribute('data-titled');
          el.setInnerContent(`${fonts}${style}<style>${SHARED_CSS}</style><div class="gdoc" tabindex="0">${content}</div>`, {
            html: true,
          });
        },
      })
      .on('.doc-title', { element: (el) => el.remove() })
      .transform(plain());
  } catch {
    return plain();
  }
}
