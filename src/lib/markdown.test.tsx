import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, parseMarkdown } from "./markdown";

describe("markdown", () => {
  it("parses headings, lists, paragraphs and tables", () => {
    const blocks = parseMarkdown(
      "# Title\n\n## Do Not\n- Compete on discounts\n- Imitate other brands\n\n1. One\n2. Two\n\nPlain text\ncontinues.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n",
    );
    expect(blocks.map((b) => b.type)).toEqual(["heading", "heading", "ul", "ol", "paragraph", "table"]);
    expect(blocks[4]).toEqual({ type: "paragraph", text: "Plain text continues." });
    expect(blocks[5]).toEqual({ type: "table", head: ["A", "B"], rows: [["1", "2"]] });
  });

  it("renders inline formatting and never raw HTML", () => {
    const html = renderToStaticMarkup(
      <Markdown source={"**Bold** and *italic* <script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.com)"} />,
    );
    expect(html).toContain("<strong>Bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="https://example.com"');
  });

  it("links same-site paths in place but never protocol-relative or odd paths", () => {
    const html = renderToStaticMarkup(<Markdown source={"[plan](/items/abc-123) [bad](//evil.example) [odd](/x\"onclick)"} />);
    expect(html).toContain('<a href="/items/abc-123">plan</a>');
    expect(html).not.toContain("evil.example");
    expect(html).not.toContain("onclick=");
  });
});
