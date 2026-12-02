import { afterEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

import { signal } from "../../src/core/signal.js";
import { flushEffects } from "../../src/core/effect.js";
import { bindText } from "../../src/dom/bindText.js";
import { bindAttr } from "../../src/dom/bindAttr.js";
import { on } from "../../src/dom/on.js";

const window = new Window({ url: "http://localhost/" });
const disposers: Array<() => void> = [];

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose();
  window.document.body.replaceChildren();
  delete (window as unknown as Record<string, unknown>).__xss;
});

function element(tag = "div"): HTMLElement {
  return window.document.createElement(tag) as unknown as HTMLElement;
}

describe("security: DOM binding and injection", () => {
  test("bindText renders hostile markup as text, not HTML", async () => {
    const [value, setValue] = signal("");
    const node = element();
    disposers.push(bindText(node, () => value()));

    setValue('<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>');
    await flushEffects();

    expect(node.textContent).toBe(
      '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>'
    );
    expect(node.children).toHaveLength(0);
    expect(node.querySelector("img")).toBeNull();
    expect(node.querySelector("script")).toBeNull();
    expect((window as unknown as Record<string, unknown>).__xss).toBeUndefined();
  });

  test("bindText treats closing-tag tricks as text", async () => {
    const [value, setValue] = signal("");
    const node = element("textarea");
    disposers.push(bindText(node, () => value()));

    setValue("</textarea><img src=x onerror=alert(1)>");
    await flushEffects();

    expect(node.textContent).toBe("</textarea><img src=x onerror=alert(1)>");
    expect(node.children).toHaveLength(0);
  });

  test("bindText handles null and undefined as an empty string", () => {
    const [value, setValue] = signal<unknown>(null);
    const node = element();
    disposers.push(bindText(node, () => value()));
    expect(node.textContent).toBe("");

    setValue(undefined);
    expect(node.textContent).toBe("");
  });

  test("bindAttr refuses javascript: URLs", () => {
    const anchor = element("a");
    disposers.push(bindAttr(anchor, "href", () => "javascript:alert(1)"));

    expect(anchor.getAttribute("href")).toBeNull();
  });

  test("bindAttr does not create executable on* attribute handlers", () => {
    const node = element();
    disposers.push(bindAttr(node, "onclick", () => "window.__xss=1"));

    expect(node.getAttribute("onclick")).toBeNull();
  });

  test("bindAttr still sets safe URLs", () => {
    const anchor = element("a");
    disposers.push(bindAttr(anchor, "href", () => "https://example.com/a"));

    expect(anchor.getAttribute("href")).toBe("https://example.com/a");
  });

  test("a hostile attribute name cannot smuggle a second attribute", () => {
    const node = element();
    try {
      disposers.push(
        bindAttr(node, 'data-x" onmouseover="window.__xss=1', () => "value")
      );
    } catch {
      // happy-dom may reject the invalid name; either outcome is acceptable as
      // long as no event handler attribute was created.
    }

    expect(node.hasAttribute("onmouseover")).toBe(false);
    expect(node.hasAttribute("onclick")).toBe(false);
  });

  test("attribute names named __proto__ do not pollute globals", () => {
    const node = element();
    disposers.push(bindAttr(node, "__proto__", () => "value"));

    expect(({} as Record<string, unknown>).value).toBeUndefined();
    expect(node.getAttribute("__proto__")).toBe("value");
  });

  test("innerHTML passed through bindAttr does not create markup", () => {
    const node = element();
    disposers.push(bindAttr(node, "innerHTML", () => "<img src=x onerror=alert(1)>"));

    expect(node.children).toHaveLength(0);
    expect(node.querySelector("img")).toBeNull();
    expect(node.getAttribute("innerHTML")).toBe("<img src=x onerror=alert(1)>");
  });

  test("on only invokes the registered handler", () => {
    const button = element("button");
    let calls = 0;
    disposers.push(
      on(button, "click", () => {
        calls++;
      })
    );

    button.click();
    expect(calls).toBe(1);
  });

  test("bindText survives an object whose toString throws", () => {
    const evil = {
      toString() {
        throw new Error("toString boom");
      },
    };
    const node = element();

    expect(() => bindText(node, () => evil)).not.toThrow();
    expect(node.textContent).toBe("");
  });
});
