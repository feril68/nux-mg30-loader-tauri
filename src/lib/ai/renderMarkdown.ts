import DOMPurify from "dompurify";
import { marked } from "marked";

export function renderMarkdown(markdown: string): string {
  const normalized = markdown
    .replaceAll("\\r\\n", "\n")
    .replaceAll("\\n", "\n")
    .replaceAll("\\r", "\n");
  const html = marked.parse(normalized, { async: false, gfm: true });
  return DOMPurify.sanitize(html);
}
