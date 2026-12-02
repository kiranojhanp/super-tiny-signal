import "./setup-dom";

// Loaded after the DOM globals exist, so @testing-library/dom can bind to
// `document.body` safely.
const rtl = await import("@testing-library/react");

export const { render, screen, cleanup, renderHook, waitFor, fireEvent } = rtl;
export { act } from "react";
