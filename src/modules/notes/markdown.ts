import { marked } from "marked";
import sanitizeHtml from "sanitize-html";
import TurndownService from "turndown";

marked.setOptions({
  gfm: true,
  breaks: true,
});

const turndown = new TurndownService({
  headingStyle: "atx",
  codeBlockStyle: "fenced",
  bulletListMarker: "-",
});

export function htmlToMarkdown(html: string): string {
  if (!html) return "";
  try {
    return turndown.turndown(html).trim();
  } catch {
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }
}

export function extractWikiLinks(contentMd: string): string[] {
  const links = new Set<string>();
  const re = /\[\[([^\[\]|]+?)(?:\|[^\[\]]+?)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(contentMd)) !== null) {
    const title = match[1]?.trim();
    if (title) links.add(title);
  }
  return Array.from(links);
}

/**
 * Renders GFM Markdown to strictly sanitized HTML (safe for public /n/<token> share pages).
 */
export function renderSafeMarkdown(contentMd: string): string {
  if (!contentMd) return "";
  const rawHtml = marked.parse(contentMd, { async: false }) as string;
  return sanitizeHtml(rawHtml, {
    allowedTags: [
      "a",
      "b",
      "blockquote",
      "br",
      "code",
      "del",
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
      "input",
      "li",
      "ol",
      "p",
      "pre",
      "s",
      "strong",
      "sub",
      "sup",
      "table",
      "tbody",
      "td",
      "th",
      "thead",
      "tr",
      "ul",
    ],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title"],
      code: ["class"],
      input: ["type", "checked", "disabled"],
      td: ["align"],
      th: ["align"],
    },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs: {
          ...attribs,
          target: "_blank",
          rel: "noopener noreferrer nofollow",
        },
      }),
      input: (tagName, attribs) => {
        if (attribs.type !== "checkbox") {
          return { tagName: "span", attribs: {} };
        }
        return {
          tagName,
          attribs: {
            type: "checkbox",
            disabled: "disabled",
            ...(attribs.checked !== undefined ? { checked: "checked" } : {}),
          },
        };
      },
    },
  });
}
