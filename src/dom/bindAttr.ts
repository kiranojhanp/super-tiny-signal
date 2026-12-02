import { effect } from "../core/effect.js";

type AttrValue = string | number | boolean | null | undefined;

const URL_ATTRIBUTES = new Set([
  "action",
  "background",
  "cite",
  "data",
  "formaction",
  "href",
  "longdesc",
  "manifest",
  "poster",
  "src",
  "usemap",
  "xlink:href",
]);

function normalized(value: string): string {
  return value.trim().replace(/[\u0000-\u0020]+/g, "").toLowerCase();
}

function isUnsafeAttribute(name: string, value: string): boolean {
  const attribute = name.toLowerCase();

  // Inline event handlers are code, not data.
  if (/^on[a-z]/.test(attribute)) return true;

  // srcdoc is parsed as HTML.
  if (attribute === "srcdoc") return true;

  if (URL_ATTRIBUTES.has(attribute)) {
    const url = normalized(value);
    if (
      url.startsWith("javascript:") ||
      url.startsWith("vbscript:") ||
      url.startsWith("data:text/html")
    ) {
      return true;
    }
  }

  return false;
}

export function bindAttr(
  element: Element,
  name: string,
  read: () => AttrValue
): () => void {
  return effect(() => {
    const value = read();
    if (value == null || value === false) {
      element.removeAttribute(name);
      return;
    }

    const text = value === true ? "" : String(value);
    if (isUnsafeAttribute(name, text)) {
      element.removeAttribute(name);
      return;
    }

    element.setAttribute(name, text);
  }, element);
}
