import { describe, test, expect } from "@jest/globals";
import { markdownToEmailHtml, markdownToPlainText } from "./forum.email";

describe("markdownToPlainText", () => {
  test("keeps the full text with paragraphs and line breaks, decodes entities", () => {
    expect(markdownToPlainText("Web wohl schon früher.&#x20;\nNächste Zeile\n\nZweiter Absatz")).toBe(
      "Web wohl schon früher.\nNächste Zeile\n\nZweiter Absatz"
    );
  });

  test("drops Markdown syntax, keeps image alt text, raw HTML as text, lists and link targets", () => {
    expect(
      markdownToPlainText(
        "## Frage\n\n**Wann** mähen? Siehe [Wiki](https://example.com) ![Weide](https://x/y.webp)\n\n- eins\n- zwei <b>x</b>\n\n1. erst\n2. dann"
      )
    ).toBe(
      "Frage\n\nWann mähen? Siehe Wiki (https://example.com) [Weide]\n\n- eins\n- zwei <b>x</b>\n\n1. erst\n2. dann"
    );
  });

  test("keeps words whole around emphasis", () => {
    expect(markdownToPlainText("**Bio**dünger")).toBe("Biodünger");
  });

  test("does not repeat a link target that equals the link text", () => {
    expect(markdownToPlainText("[https://example.com](https://example.com) <https://x.ch>")).toBe(
      "https://example.com https://x.ch"
    );
  });

  test("keeps the alt text of images", () => {
    expect(markdownToPlainText("![Weide im Mai](https://x/y.webp)")).toBe("[Weide im Mai]");
  });

  test("separates table cells with a pipe", () => {
    expect(markdownToPlainText("| A | B |\n| --- | --- |\n| 1 | 2 |")).toBe("A | B\n1 | 2");
  });

  test("does not shorten long text", () => {
    const longText = "Wort ".repeat(200).trim();
    expect(markdownToPlainText(longText)).toBe(longText);
  });
});

describe("markdownToEmailHtml", () => {
  test("renders formatting with inline styles", () => {
    const html = markdownToEmailHtml("## Frage\n\n**Wann** *mähen*?\n\n- eins\n- zwei\n\n[Wiki](https://example.com)");
    expect(html).toMatch(/<h2 style="[^"]+">Frage<\/h2>/);
    expect(html).toContain("<strong>Wann</strong> <em>mähen</em>?");
    expect(html).toMatch(/<ul style="[^"]+">\s*<li style="[^"]+">eins<\/li>/);
    expect(html).toMatch(/<a href="https:\/\/example.com" style="[^"]+" target="_blank">Wiki<\/a>/);
  });

  test("keeps single line breaks", () => {
    expect(markdownToEmailHtml("Kuh\nKalb")).toContain("Kuh<br>\nKalb");
  });

  test("drops raw HTML and unsafe links, escapes text", () => {
    const html = markdownToEmailHtml(
      '<script>alert(1)</script>\n\nA <b onclick="x">b</b> & c [x](javascript:alert(1))'
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<b");
    expect(html).not.toContain('href="javascript');
    expect(html).toContain("&amp; c");
  });

  test("styles code blocks on <pre> and escapes them", () => {
    expect(markdownToEmailHtml("```\na < b\n```")).toMatch(/^<pre style="[^"]+">a &lt; b<\/pre>$/);
  });

  test("nested lists have no paragraph gap", () => {
    expect(markdownToEmailHtml("- a\n  - b")).toContain('<ul style="margin:4px 0 0;padding-left:22px;">');
  });

  test("quote paragraphs take the muted colour", () => {
    const html = markdownToEmailHtml("> Zitat");
    const paragraphStyle = html.match(/<p style="([^"]+)">Zitat/)?.[1] ?? "";
    expect(paragraphStyle).toContain("color:#5f6b6d");
  });

  test("keeps table column alignment", () => {
    const html = markdownToEmailHtml("| A | B |\n| :-: | --: |\n| 1 | 2 |");
    expect(html).toMatch(/<td style="[^"]*text-align:center;?">1<\/td>/);
    expect(html).toMatch(/<td style="[^"]*text-align:right;?">2<\/td>/);
  });

  test("gives uploaded images a width attribute, capped at the mail width", () => {
    const widths = new Map([
      ["https://x/big.webp", 2000],
      ["https://x/small.webp", 200],
    ]);
    expect(markdownToEmailHtml("![a](https://x/big.webp)", widths)).toContain('width="438"');
    expect(markdownToEmailHtml("![a](https://x/small.webp)", widths)).toContain('width="200"');
  });

  test("a post with only a non-https image renders empty", () => {
    expect(markdownToEmailHtml("![a](http://x/y.webp)")).toBe("");
  });

  test("renders https images only", () => {
    expect(markdownToEmailHtml("![Weide](https://x/y.webp)")).toMatch(/<img src="https:\/\/x\/y.webp" alt="Weide"/);
    expect(markdownToEmailHtml("![Weide](http://x/y.webp)")).not.toContain("<img");
  });
});
