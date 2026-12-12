// @vitest-environment jsdom

import { describe, expect, it } from "vitest";
import { renderMarkdown } from "$lib/ai/renderMarkdown";

describe("renderMarkdown", () => {
  it("renders headings, lists, emphasis, and escaped newlines", () => {
    const html = renderMarkdown(
      "### Tone Design Notes\\n- **Amp Model**: `agl`\\n- Clear attack",
    );
    const rendered = document.createElement("div");
    rendered.innerHTML = html;

    expect(rendered.querySelector("h3")?.textContent).toBe("Tone Design Notes");
    expect(rendered.querySelectorAll("li")).toHaveLength(2);
    expect(rendered.querySelector("strong")?.textContent).toBe("Amp Model");
    expect(rendered.querySelector("code")?.textContent).toBe("agl");
  });

  it("sanitizes unsafe HTML and link protocols", () => {
    const html = renderMarkdown(
      '<img src="x" onerror="alert(1)"> [unsafe](javascript:alert(1))',
    );

    expect(html).not.toContain("onerror");
    expect(html).not.toContain("javascript:");
  });
});
