// Generate the benchmark charts from a compact data snapshot.
//
// Usage:
//   bun run bench:charts
//
// Data lives in benchmarks/charts/data.json. Refresh it from a benchmark run,
// then regenerate the PNGs. Requires `rsvg-convert` (macOS: brew install librsvg).
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();
const CHARTS = join(ROOT, "benchmarks", "charts");
const DATA = join(CHARTS, "data.json");
const data = JSON.parse(readFileSync(DATA, "utf8"));
const tmp = mkdtempSync(join(tmpdir(), "sts-charts-"));

const FONT = "Helvetica, Arial, sans-serif";
const INK = "#17202a";
const MUTED = "#576574";
const GRID = "#dfe4ea";
const TEAL = "#1f7a6b";
const AMBER = "#b9770e";
const GRAY = "#7f8c8d";

function escapeXml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function text(x, y, value, size = 18, options = {}) {
  const anchor = options.anchor ? ` text-anchor="${options.anchor}"` : "";
  const weight = options.bold ? ' font-weight="700"' : "";
  const fill = options.fill ?? INK;
  return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}"${weight}${anchor} fill="${fill}">${escapeXml(value)}</text>`;
}

function rect(x, y, width, height, fill, options = {}) {
  const radius = options.radius ?? 0;
  const stroke = options.stroke
    ? ` stroke="${options.stroke}" stroke-width="${options.strokeWidth ?? 2}"`
    : "";
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"${stroke}/>`;
}

function line(x1, y1, x2, y2, options = {}) {
  const stroke = options.stroke ?? GRID;
  const width = options.width ?? 2;
  const dash = options.dash ? ` stroke-dasharray="${options.dash}"` : "";
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"${dash}/>`;
}

function svg(width, height, content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${rect(0, 0, width, height, "#ffffff")}
${content}
</svg>`;
}

function heatColor(ratio) {
  const t = Math.min(1, Math.log(Math.max(1, ratio)) / Math.log(100));
  const hue = 150 - 150 * t;
  const light = 93 - 38 * t;
  return {
    fill: `hsl(${hue} 55% ${light}%)`,
    ink: t > 0.6 ? "#ffffff" : INK,
  };
}

function nativeHeatmap() {
  const { libraries, rows } = data.native;
  const width = 2000;
  const height = 1800;
  const left = 560;
  const top = 210;
  const cellWidth = 250;
  const cellHeight = 86;
  const rowGap = 12;
  const rowHeight = cellHeight + rowGap;
  let out = "";

  out += text(70, 72, "Native benchmark — relative slowdown", 40, { bold: true });
  out += text(
    70,
    112,
    "Color is slowdown relative to the row winner on a log scale, capped at 100×. Times are milliseconds.",
    20,
    { fill: MUTED }
  );

  for (let c = 0; c < libraries.length; c++) {
    out += text(
      left + c * cellWidth + cellWidth / 2,
      190,
      libraries[c].label,
      20,
      { anchor: "middle", bold: true, fill: MUTED }
    );
  }

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const values = libraries
      .map((lib) => row.values[lib.key])
      .filter((value) => value !== undefined);
    const best = Math.min(...values);
    const y = top + r * rowHeight;

    out += text(left - 22, y + cellHeight / 2 + 7, row.benchmark, 19, {
      anchor: "end",
    });

    for (let c = 0; c < libraries.length; c++) {
      const value = row.values[libraries[c].key];
      const x = left + c * cellWidth;

      if (value === undefined) {
        out += rect(x + 5, y, cellWidth - 10, cellHeight, "#f3f5f7", {
          radius: 8,
        });
        out += text(x + cellWidth / 2, y + cellHeight / 2 + 7, "—", 20, {
          anchor: "middle",
          fill: "#95a5a6",
        });
        continue;
      }

      const ratio = value / best;
      const color = heatColor(ratio);
      const isBest = value === best;
      out += rect(x + 5, y, cellWidth - 10, cellHeight, color.fill, {
        radius: 8,
        stroke: isBest ? TEAL : undefined,
        strokeWidth: 4,
      });
      out += text(
        x + cellWidth / 2,
        y + cellHeight / 2 + 7,
        value.toFixed(2),
        22,
        { anchor: "middle", bold: isBest, fill: color.ink }
      );
    }
  }

  const legendY = height - 108;
  out += text(70, legendY - 14, "Slowdown legend", 18, { bold: true });
  for (let i = 0; i < 40; i++) {
    const ratio = Math.pow(100, i / 39);
    out += rect(70 + i * 9, legendY, 10, 20, heatColor(ratio).fill);
  }
  out += text(70, legendY + 44, "1× (fastest)", 16, { fill: MUTED });
  out += text(
    70 + 40 * 9,
    legendY + 44,
    "100× slower",
    16,
    { anchor: "end", fill: MUTED }
  );
  out += text(
    width - 70,
    legendY + 44,
    `Captured ${data.generatedAt} · Bun 1.2.19 · ${data.native.rounds} rotated rounds`,
    16,
    { anchor: "end", fill: MUTED }
  );

  return svg(width, height, out);
}

function scatter() {
  const tasks = [
    { label: "write + read", sts: 1.11, preact: 5.89, dx: 14, dy: -14 },
    { label: "subscribe + dispose", sts: 6.74, preact: 8.01, dx: -18, dy: 28 },
    { label: "one listener", sts: 1.09, preact: 0.53, dx: -14, dy: -14 },
    { label: "1,000 listeners", sts: 0.67, preact: 4.22, dx: 14, dy: -14 },
    { label: "create + dispose effects", sts: 0.83, preact: 0.8, dx: 16, dy: 24 },
    { label: "1,000 effects", sts: 2.54, preact: 2.62, dx: 14, dy: 22 },
    { label: "chain 100", sts: 4.8, preact: 7.37, dx: 14, dy: -14 },
    { label: "chain 1,000", sts: 6.11, preact: 8.87, dx: -18, dy: -50 },
    { label: "diamond 100", sts: 3.17, preact: 3.71, dx: -14, dy: 24 },
    { label: "batch 1M", sts: 7.35, preact: 9.01, dx: -14, dy: -14 },
  ];
  const width = 2000;
  const height = 1400;
  const left = 190;
  const top = 170;
  const right = 100;
  const bottom = 150;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const min = 0.4;
  const max = 12;
  const ticks = [0.5, 1, 2, 5, 10];
  const x = (value) =>
    left + (Math.log(value / min) / Math.log(max / min)) * plotWidth;
  const y = (value) =>
    top + plotHeight - (Math.log(value / min) / Math.log(max / min)) * plotHeight;

  let out = "";
  out += text(70, 72, "super-tiny-signal vs Preact Signals", 40, { bold: true });
  out += text(
    70,
    112,
    "Shared native signal tasks. Both axes use the same log scale; points below the dashed line are faster in super-tiny.",
    20,
    { fill: MUTED }
  );

  for (const tick of ticks) {
    out += line(x(tick), top, x(tick), top + plotHeight, { stroke: GRID });
    out += line(left, y(tick), left + plotWidth, y(tick), { stroke: GRID });
    out += text(x(tick), top + plotHeight + 34, `${tick}`, 18, {
      anchor: "middle",
      fill: MUTED,
    });
    out += text(left - 18, y(tick) + 6, `${tick}`, 18, {
      anchor: "end",
      fill: MUTED,
    });
  }

  out += text(
    left + plotWidth / 2,
    height - 42,
    "Preact Signals (ms, log scale)",
    20,
    { anchor: "middle", fill: MUTED }
  );
  out += `<text x="34" y="${top + plotHeight / 2}" font-family="${FONT}" font-size="20" fill="${MUTED}" text-anchor="middle" transform="rotate(-90 34 ${top + plotHeight / 2})">super-tiny-signal (ms, log scale)</text>`;

  out += line(x(min), y(min), x(max), y(max), {
    stroke: "#8395a7",
    width: 3,
    dash: "12 10",
  });

  for (const task of tasks) {
    const px = x(task.preact);
    const py = y(task.sts);
    const color = task.sts <= task.preact ? TEAL : AMBER;
    out += `<circle cx="${px}" cy="${py}" r="13" fill="${color}" stroke="#ffffff" stroke-width="3"/>`;
  }

  for (const task of tasks) {
    out += text(
      x(task.preact) + task.dx,
      y(task.sts) + task.dy,
      task.label,
      17,
      {
        anchor: task.dx < 0 ? "end" : "start",
        fill: INK,
      }
    );
  }

  out += `<circle cx="${left + 26}" cy="${height - 96}" r="9" fill="${TEAL}"/>`;
  out += text(left + 44, height - 90, "super-tiny faster", 16, { fill: MUTED });
  out += `<circle cx="${left + 250}" cy="${height - 96}" r="9" fill="${AMBER}"/>`;
  out += text(left + 268, height - 90, "Preact faster", 16, { fill: MUTED });
  out += line(left + 430, height - 96, left + 480, height - 96, {
    stroke: "#8395a7",
    width: 3,
    dash: "10 8",
  });
  out += text(left + 492, height - 90, "equal", 16, { fill: MUTED });
  out += text(
    width - 70,
    height - 90,
    `Captured ${data.generatedAt} · ${data.native.rounds} rotated rounds`,
    16,
    { anchor: "end", fill: MUTED }
  );

  return svg(width, height, out);
}

function reactDotPlot() {
  const entries = Object.entries(data.react.results);
  const width = 2000;
  const height = 1120;
  const left = 650;
  const top = 170;
  const right = 110;
  const bottom = 170;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const min = 20;
  const max = 70;
  const ticks = [20, 30, 40, 50, 60, 70];
  const x = (value) => left + ((value - min) / (max - min)) * plotWidth;
  const rowHeight = plotHeight / entries.length;
  let out = "";

  out += text(70, 72, "React update phase — 1,000 components × 100 updates", 40, {
    bold: true,
  });
  out += text(
    70,
    112,
    "Dots are medians; lines are the min–max range across 15 runs. Mount time is excluded.",
    20,
    { fill: MUTED }
  );

  for (const tick of ticks) {
    out += line(x(tick), top, x(tick), top + plotHeight, { stroke: GRID });
    out += text(x(tick), top + plotHeight + 36, `${tick} ms`, 18, {
      anchor: "middle",
      fill: MUTED,
    });
  }

  for (let r = 0; r < entries.length; r++) {
    const [label, result] = entries[r];
    const y = top + rowHeight * r + rowHeight / 2;
    const color =
      result.kind === "field"
        ? TEAL
        : result.kind === "broad"
          ? AMBER
          : GRAY;

    out += text(left - 24, y + 7, label, 19, { anchor: "end" });
    out += line(x(result.min), y, x(result.max), y, {
      stroke: color,
      width: 6,
    });
    out += `<circle cx="${x(result.time)}" cy="${y}" r="11" fill="${color}" stroke="#ffffff" stroke-width="3"/>`;
    out += text(x(result.time), y - 16, result.time.toFixed(2), 16, {
      anchor: "middle",
      fill: INK,
    });
  }

  out += `<circle cx="${left + 20}" cy="${height - 66}" r="9" fill="${TEAL}"/>`;
  out += text(left + 38, height - 60, "single-field subscription", 16, {
    fill: MUTED,
  });
  out += `<circle cx="${left + 300}" cy="${height - 66}" r="9" fill="${AMBER}"/>`;
  out += text(left + 318, height - 60, "broad store selector", 16, {
    fill: MUTED,
  });
  out += `<circle cx="${left + 540}" cy="${height - 66}" r="9" fill="${GRAY}"/>`;
  out += text(left + 558, height - 60, "control", 16, { fill: MUTED });
  out += text(
    width - 70,
    height - 60,
    `Captured ${data.generatedAt} · ${data.react.runs} runs`,
    16,
    { anchor: "end", fill: MUTED }
  );

  return svg(width, height, out);
}

function render(name, content) {
  const svgPath = join(tmp, `${name}.svg`);
  const pngPath = join(CHARTS, `${name}.png`);
  writeFileSync(svgPath, content);
  execFileSync("rsvg-convert", ["-o", pngPath, svgPath], {
    stdio: "inherit",
  });
  console.log(`Wrote ${pngPath}`);
}

try {
  render("native-heatmap", nativeHeatmap());
  render("signal-vs-preact", scatter());
  render("react-update-phase", reactDotPlot());
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
