import sanitizeHtml from 'sanitize-html';

/**
 * The HTML of a mail is foreign content. It is cleaned here and then shown in a sandboxed frame without scripts, whose
 * own policy lets nothing in but inline styles and pictures. Pictures from the internet come only after a click, since
 * they tell the sender that and when the mail was opened.
 */

const LOOKS = ['style', 'align', 'valign', 'width', 'height', 'bgcolor', 'color', 'dir', 'border', 'cellpadding', 'cellspacing', 'face', 'size'];

/** One picture may be named many times; all together they stay below this many characters. */
const INLINE_CHARS = 32 * 1024 * 1024;

export function cleanMailHtml(html: string, inline: ReadonlyMap<string, string>): { html: string; remote: boolean } {
  let remote = false;
  let room = INLINE_CHARS;
  const out = sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'font', 'center', 'big', 'del', 'ins'],
    allowedAttributes: { '*': LOOKS, a: ['href', 'title', 'target'], img: ['src', 'alt', 'title'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: '_blank' } }),
      img: (tagName, attribs) => {
        const { src: given = '', ...rest } = attribs;
        let src = given;
        if (/^cid:/i.test(given)) {
          src = inline.get(given.slice(4)) ?? '';
          if (src.length > room) src = '';
          room -= src.length;
        }
        if (/^https?:/i.test(src)) remote = true;
        else if (!/^data:image\//i.test(src)) return { tagName, attribs: rest };
        return { tagName, attribs: { ...rest, src } };
      },
    },
  });
  return { html: out, remote: remote || /url\(\s*(?:(?:&quot;|["'])\s*)?https?:/i.test(out) };
}

const SHEET = 'body{font:15px/1.5 "Segoe UI",system-ui,sans-serif;margin:0;padding:16px 20px;color:#1c1c21;background:#fff;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}blockquote{margin:0 0 0 4px;padding-left:12px;border-left:2px solid #dcdce1}';

/** The answer for the frame. */
export function mailPage(html: string, pictures: boolean): Response {
  return new Response(`<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>${SHEET}</style></head><body>${html}</body></html>`, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `sandbox allow-popups; default-src 'none'; style-src 'unsafe-inline'; img-src data:${pictures ? ' https: http:' : ''}; base-uri 'none'; form-action 'none'`,
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    },
  });
}
