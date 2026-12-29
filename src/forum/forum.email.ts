import i18next from "i18next";
import MarkdownIt from "markdown-it";
import type { Token } from "markdown-it";
import { txEmailApi } from "../brevo/brevo";
import { BRAND, baseLayout, ctaButton, escapeHtml } from "../email/layout";

const SENDER = { email: "noreply@app.coltivio.ch", name: "Coltivio" };

export type ForumNotificationReason = "moderator" | "subscribed";

export type ForumEmailParams = {
  email: string;
  fullName: string | null;
  locale: string;
  kind: "new_thread" | "reply";
  authorName: string | null;
  threadTitle: string;
  // The new thread's or reply's body, rendered once for all recipients by markdownToEmailHtml / markdownToPlainText
  bodyHtml: string;
  bodyText: string;
  threadUrl: string;
  reason: ForumNotificationReason;
};

// Posts are markdown, rendered like the web (MDXEditor): raw HTML shows as literal text, a single newline is a line
// break (the editor writes Shift+Enter as one). markdown-it's default validateLink stays: javascript:, vbscript: and
// non-image data: links get no link token.
const markdownParser = new MarkdownIt({ html: false, breaks: true });

// Inline styles per tag, mail clients ignore <style> blocks
const BLOCK_STYLES: Record<string, string> = {
  p: `margin:0 0 12px;font-size:14px;color:${BRAND.text};line-height:1.7;`,
  h1: `margin:16px 0 8px;font-size:18px;font-weight:600;color:${BRAND.text};`,
  h2: `margin:16px 0 8px;font-size:17px;font-weight:600;color:${BRAND.text};`,
  h3: `margin:14px 0 6px;font-size:15px;font-weight:600;color:${BRAND.text};`,
  h4: `margin:12px 0 6px;font-size:14px;font-weight:600;color:${BRAND.text};`,
  h5: `margin:12px 0 6px;font-size:14px;font-weight:600;color:${BRAND.text};`,
  h6: `margin:12px 0 6px;font-size:14px;font-weight:600;color:${BRAND.muted};`,
  ul: `margin:0 0 12px;padding-left:22px;font-size:14px;color:${BRAND.text};line-height:1.7;`,
  ol: `margin:0 0 12px;padding-left:22px;font-size:14px;color:${BRAND.text};line-height:1.7;`,
  li: "margin:0 0 4px;",
  blockquote: `margin:0 0 12px;padding:4px 0 4px 14px;border-left:3px solid ${BRAND.border};color:${BRAND.muted};`,
  code: `font-family:Menlo,Consolas,monospace;font-size:13px;background:${BRAND.white};padding:1px 4px;border-radius:3px;`,
  a: `color:${BRAND.primary};text-decoration:underline;`,
  table: `border-collapse:collapse;margin:0 0 12px;font-size:14px;color:${BRAND.text};`,
  th: `border:1px solid ${BRAND.border};padding:6px 10px;text-align:left;font-weight:600;`,
  td: `border:1px solid ${BRAND.border};padding:6px 10px;`,
  hr: `border:none;border-top:1px solid ${BRAND.border};margin:16px 0;`,
};

// Inside a quote the paragraphs take the quote's muted colour
const QUOTE_PARAGRAPH_STYLE = `margin:0 0 12px;font-size:14px;color:${BRAND.muted};line-height:1.7;`;
// Width of the body box in the mail layout (560 - 2 * 40 content padding - 2 * 20 box padding - borders)
const MAX_IMAGE_WIDTH_PX = 438;
const NESTED_LIST_STYLE = "margin:4px 0 0;padding-left:22px;";
const CODE_BLOCK_STYLE = `margin:0 0 12px;padding:12px;background:${BRAND.white};border:1px solid ${BRAND.border};border-radius:4px;font-family:Menlo,Consolas,monospace;font-size:13px;line-height:1.5;color:${BRAND.text};white-space:pre-wrap;word-break:break-word;`;

// Fenced and indented code: the default renderer only styles the inner <code>, the box belongs on <pre>
const renderCodeBlock = (tokens: Token[], index: number) =>
  `<pre style="${CODE_BLOCK_STYLE}">${escapeHtml(tokens[index].content.replace(/\n$/, ""))}</pre>\n`;
markdownParser.renderer.rules.fence = renderCodeBlock;
markdownParser.renderer.rules.code_block = renderCodeBlock;

// Images in posts are validated on save to be our own uploads; still only https sources are rendered.
// The width attribute (set in markdownToEmailHtml) is for Outlook on Windows, which ignores CSS max-width on <img>.
markdownParser.renderer.rules.image = (tokens, index) => {
  const token = tokens[index];
  const source = String(token.attrGet("src") ?? "");
  if (!source.startsWith("https://")) return "";
  const altText = token.children ? token.children.map((child) => child.content).join("") : token.content;
  const width = token.attrGet("width");
  const widthAttribute = width ? ` width="${escapeHtml(String(width))}"` : "";
  return `<img src="${escapeHtml(source)}" alt="${escapeHtml(altText)}"${widthAttribute} style="display:block;max-width:100%;height:auto;border-radius:4px;margin:4px 0;border:0;">`;
};

// The body as email-safe HTML: every element gets inline styles, links open the target in a new tab.
// imageWidthsByUrl: intrinsic widths of the post's uploaded images, images wider than the mail are scaled down to it.
export function markdownToEmailHtml(markdown: string, imageWidthsByUrl: Map<string, number> = new Map()): string {
  const tokens = markdownParser.parse(markdown, {});
  let listDepth = 0;
  let blockquoteDepth = 0;
  const styleTokens = (list: Token[]) => {
    for (const token of list) {
      const isListTag = token.tag === "ul" || token.tag === "ol";
      if (isListTag && token.nesting === -1) listDepth--;
      if (token.type === "blockquote_open") blockquoteDepth++;
      if (token.type === "blockquote_close") blockquoteDepth--;
      if (isListTag && token.nesting === 1) {
        // A list inside a list item sits right below its item, without the paragraph gap
        token.attrSet("style", listDepth > 0 ? NESTED_LIST_STYLE : BLOCK_STYLES[token.tag]);
        listDepth++;
      } else if (token.type === "paragraph_open" && blockquoteDepth > 0) {
        token.attrSet("style", QUOTE_PARAGRAPH_STYLE);
      } else if (token.nesting !== -1 && BLOCK_STYLES[token.tag]) {
        // Keep the text-align markdown-it sets on cells of centred or right-aligned table columns
        const existingStyle = token.attrGet("style");
        token.attrSet("style", BLOCK_STYLES[token.tag] + (existingStyle ? `${existingStyle};` : ""));
      }
      if (token.type === "link_open") token.attrSet("target", "_blank");
      if (token.type === "image") {
        const intrinsicWidth = imageWidthsByUrl.get(String(token.attrGet("src") ?? ""));
        if (intrinsicWidth) token.attrSet("width", String(Math.min(intrinsicWidth, MAX_IMAGE_WIDTH_PX)));
      }
      if (token.children) styleTokens(token.children);
    }
  };
  styleTokens(tokens);
  return (
    markdownParser.renderer
      .render(tokens, markdownParser.options, {})
      // A paragraph left empty, e.g. by a dropped non-https image
      .replace(/<p style="[^"]*"><\/p>\n?/g, "")
      .trim()
  );
}

// The full text of a Markdown body without its syntax, for the text/plain part: entities decoded (the editor writes
// e.g. "&#x20;" for a space at a line end), no emphasis or heading markers, links as "text (url)", images dropped,
// raw HTML kept as text like the web shows it. Paragraphs stay separated by a blank line, list items get a bullet.
export function markdownToPlainText(markdown: string): string {
  const parts: string[] = [];
  const orderedListCounters: number[] = [];
  const listDepth = { value: 0 };
  // Each open link with the index in parts where its text starts
  const openLinks: { token: Token; textStart: number }[] = [];
  const collect = (tokens: Token[]) => {
    for (const [tokenIndex, token] of tokens.entries()) {
      if (token.type === "image") {
        // Image-only posts would otherwise have an empty text part; the alt text says what was there
        const altText = (token.children ?? []).map((child) => child.content).join("");
        if (altText) parts.push(`[${altText}]`);
        continue;
      }
      switch (token.type) {
        case "text":
        case "code_inline":
          parts.push(token.content);
          break;
        case "code_block":
        case "fence":
          parts.push(token.content.replace(/\n$/, ""), "\n\n");
          break;
        case "softbreak":
        case "hardbreak":
          parts.push("\n");
          break;
        case "bullet_list_open":
          listDepth.value++;
          orderedListCounters.push(0);
          break;
        case "ordered_list_open":
          listDepth.value++;
          orderedListCounters.push(Number(token.attrGet("start") ?? 1));
          break;
        case "bullet_list_close":
        case "ordered_list_close":
          listDepth.value--;
          orderedListCounters.pop();
          if (listDepth.value === 0) parts.push("\n");
          break;
        case "list_item_open": {
          const indent = "  ".repeat(listDepth.value - 1);
          const counter = orderedListCounters[orderedListCounters.length - 1];
          if (token.markup === "." || token.markup === ")") {
            parts.push(`${indent}${counter}. `);
            orderedListCounters[orderedListCounters.length - 1] = counter + 1;
          } else {
            parts.push(`${indent}- `);
          }
          break;
        }
        case "link_open":
          openLinks.push({ token, textStart: parts.length });
          break;
        case "link_close": {
          // Show the target unless the link text already is the URL (autolinks, or [url](url) from the editor)
          const openLink = openLinks.pop();
          const href = openLink ? String(openLink.token.attrGet("href") ?? "") : "";
          const linkText = openLink ? parts.slice(openLink.textStart).join("").trim() : "";
          if (href && linkText !== href && `mailto:${linkText}` !== href) parts.push(` (${href})`);
          break;
        }
        case "paragraph_close":
          // Inside a list item the item itself ends the line
          parts.push(listDepth.value > 0 ? "\n" : "\n\n");
          break;
        case "heading_close":
        case "blockquote_close":
        case "table_close":
        case "hr":
          parts.push(token.type === "hr" ? "---\n\n" : "\n\n");
          break;
        case "th_open":
        case "td_open":
          // Cells of a row separated by " | "
          if (tokens[tokenIndex - 1]?.type !== "tr_open") parts.push(" | ");
          break;
        case "tr_close":
          parts.push("\n");
          break;
      }
      if (token.children) collect(token.children);
    }
  };
  collect(markdownParser.parse(markdown, {}));
  return parts
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendForumNotificationEmail(params: ForumEmailParams): Promise<void> {
  const { email, fullName, locale, kind, authorName, threadTitle, bodyHtml, bodyText, threadUrl, reason } = params;
  const t = i18next.getFixedT(locale);

  // Raw values here; the HTML variant escapes once via escapeHtml, the text variant must stay unescaped
  const raw = { interpolation: { escapeValue: false } };
  const subject = t(`forum_email.${kind}_subject`, { title: threadTitle, ...raw });
  const intro = t(`forum_email.${kind}_intro`, { author: authorName || t("forum_email.unknown_author"), ...raw });
  const reasonText = t(`forum_email.reason_${reason}`);

  const html = baseLayout(
    t("forum_email.subtitle"),
    `
    <p style="margin:0 0 8px;font-size:15px;color:${BRAND.text};line-height:1.65;">${escapeHtml(intro)}</p>
    <h1 style="margin:0 0 20px;font-size:20px;font-weight:600;color:${BRAND.text};">${escapeHtml(threadTitle)}</h1>
    ${
      bodyHtml
        ? `<div style="background:${BRAND.accent};border:1px solid ${BRAND.border};border-left:3px solid ${BRAND.sage};border-radius:6px;padding:16px 20px 4px;margin-bottom:28px;word-wrap:break-word;">${bodyHtml}</div>`
        : ""
    }
    ${ctaButton(threadUrl, t("forum_email.cta"))}
    <p style="margin:28px 0 0;font-size:13px;color:${BRAND.muted};line-height:1.6;">${escapeHtml(reasonText)}</p>
  `
  );

  await txEmailApi.sendTransacEmail({
    to: [{ email, name: fullName ?? undefined }],
    sender: SENDER,
    subject,
    htmlContent: html,
    textContent: [intro, threadTitle, "", ...(bodyText ? [bodyText, ""] : []), threadUrl, "", reasonText].join("\n"),
  });
}
