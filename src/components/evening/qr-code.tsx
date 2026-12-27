// ABOUTME: A QR code drawn as one inline SVG path — dark modules on a light panel, with the
// ABOUTME: four-module quiet zone scanners need. Encodes in the browser; nothing is fetched.
import encodeQR from "qr";

const QUIET_ZONE = 4;

/** Each run of dark modules in a row becomes one rectangle. */
function drawModules(modules: boolean[][]): string {
  let path = "";
  modules.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let end = x;
      while (row[end]) end++;
      path += `M${x} ${y}h${end - x}v1h${x - end}z`;
      x = end;
    }
  });
  return path;
}

export function QrCode({ text, label }: { text: string; label: string }) {
  const modules = encodeQR(text, "raw", { ecc: "medium", border: QUIET_ZONE });
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${modules.length} ${modules.length}`}
      shapeRendering="crispEdges"
      className="block w-full rounded-control bg-cream text-midnight"
    >
      <path d={drawModules(modules)} fill="currentColor" />
    </svg>
  );
}
