import sanitizeHtml from "sanitize-html";

export interface SanitizeEmailResult {
  html: string;
  hasRemoteImages: boolean;
}

const ALLOWED_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "col",
  "colgroup",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

/**
 * Strict server-side HTML allowlist sanitization for untrusted email HTML.
 * Strips scripts, iframes, objects, forms, event handlers, javascript: URLs,
 * unsafe CSS, and blocks remote images by default unless allowRemoteImages=true.
 */
export function sanitizeEmailHtml(
  rawHtml: string,
  options: { allowRemoteImages?: boolean } = {},
): SanitizeEmailResult {
  if (!rawHtml) return { html: "", hasRemoteImages: false };

  let hasRemoteImages = false;
  const allowRemote = Boolean(options.allowRemoteImages);

  const clean = sanitizeHtml(rawHtml, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height"],
      td: ["colspan", "rowspan", "align", "valign"],
      th: ["colspan", "rowspan", "align", "valign"],
      table: ["border", "cellpadding", "cellspacing", "width"],
      "*": ["dir", "lang"],
    },
    allowedSchemes: ["http", "https", "mailto", "cid"],
    allowedSchemesByTag: {
      a: ["http", "https", "mailto"],
      img: ["http", "https", "cid"],
    },
    allowProtocolRelative: false,
    disallowedTagsMode: "discard",
    nonTextTags: ["style", "script", "textarea", "option", "noscript", "iframe", "object", "embed", "svg", "math", "form"],
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
      img: (tagName, attribs) => {
        const src = (attribs.src || "").trim();
        const isRemote = /^https?:\/\//i.test(src);
        if (isRemote) {
          hasRemoteImages = true;
          if (!allowRemote) {
            return {
              tagName: "span",
              attribs: {
                "data-blocked-img": "true",
                title: attribs.alt || "Remote image blocked",
              },
              text: attribs.alt ? `[Image: ${attribs.alt}]` : "[Remote image blocked]",
            };
          }
        }
        return { tagName, attribs };
      },
    },
  });

  return { html: clean, hasRemoteImages };
}

/**
 * Wraps sanitized email HTML in a self-contained document for a sandboxed iframe.
 */
export function buildSandboxedEmailSrcDoc(sanitizedHtml: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'; font-src data:;">
<style>
  html, body {
    margin: 0;
    padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 14px;
    line-height: 1.6;
    color: #0f172a;
    background: #ffffff;
    word-break: break-word;
  }
  img { max-width: 100%; height: auto; }
  a { color: #2563eb; }
  pre, code { background: #f1f5f9; padding: 2px 4px; border-radius: 4px; overflow-x: auto; }
  blockquote { margin: 8px 0; padding-left: 12px; border-left: 3px solid #cbd5e1; color: #475569; }
  [data-blocked-img="true"] {
    display: inline-block;
    padding: 2px 6px;
    font-size: 12px;
    color: #64748b;
    background: #f1f5f9;
    border-radius: 4px;
  }
</style>
</head>
<body>${sanitizedHtml}</body>
</html>`;
}
