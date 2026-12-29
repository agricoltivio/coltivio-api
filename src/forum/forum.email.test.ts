import { describe, test, expect } from "@jest/globals";
import { markdownToEmailHtml, markdownToPlainText } from "./forum.email";

describe("markdownToPlainText", () => {
  test("keeps the full text with paragraphs and line breaks, decodes entities", () => {
    expect(markdownToPlainText("Web wohl schon früher.&#x20;\nNächste Zeile\n\nZweiter Absatz")).toBe(
      "Web wohl schon früher.\nNächste Zeile\n\nZweiter Absatz"
    );
  });

  test("drops Markdown syntax and images, keeps raw HTML as text, lists and link targets", () => {
    expect(
      markdownToPlainText(
        "## Frage\n\n**Wann** mähen? Siehe [Wiki](https://example.com) ![Weide](https://x/y.webp)\n\n- eins\n- zwei <b>x</b>\n\n1. erst\n2. dann"
      )
    ).toBe("Frage\n\nWann mähen? Siehe Wiki (https://example.com)\n\n- eins\n- zwei <b>x</b>\n\n1. erst\n2. dann");
  });

  test("keeps words whole around emphasis", () => {
    expect(markdownToPlainText("**Bio**dünger")).toBe("Biodünger");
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

  test("renders https images only", () => {
    expect(markdownToEmailHtml("![Weide](https://x/y.webp)")).toMatch(/<img src="https:\/\/x\/y.webp" alt="Weide"/);
    expect(markdownToEmailHtml("![Weide](http://x/y.webp)")).not.toContain("<img");
  });
});
