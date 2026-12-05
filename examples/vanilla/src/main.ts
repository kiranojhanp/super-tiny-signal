import { bindText, on, signal } from "@kiranojhanp/signalry";

const count = signal(0);
const output = document.querySelector<HTMLElement>("#count");
const button = document.querySelector<HTMLElement>("#increment");

if (!output || !button) throw new Error("example markup is missing");

bindText(output, () => `Count: ${count.value}`);
on(button, "click", () => {
  count.value += 1;
});
