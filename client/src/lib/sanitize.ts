import DOMPurify from "dompurify";

// Sanitize right before rendering, after any splitting: cutting already-clean HTML can make it unsafe again
export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, { USE_PROFILES: { html: true }, ADD_ATTR: ["target"] });
}
