import { createRoot } from "react-dom/client";
import { signal } from "super-tiny-signal";
import { useSetSignal, useSignalValue } from "super-tiny-signal/react";

const count = signal(0);

function App() {
  const value = useSignalValue(count);
  const setValue = useSetSignal(count);

  return (
    <main>
      <h1>super-tiny-signal</h1>
      <button onClick={() => setValue((previous) => previous + 1)}>
        count: {value}
      </button>
    </main>
  );
}

const container = document.getElementById("root");
if (!container) throw new Error("#root not found");

createRoot(container).render(<App />);
