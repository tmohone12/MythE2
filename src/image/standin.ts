export interface GeneratedImage {
  mime: string;
  bytes: Buffer;
  provider: string;
  model: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/** Deterministic placeholder used when no image key is configured. */
export function standinPortrait(name: string, subtitle = "Portrait"): GeneratedImage {
  const safeName = escapeXml(name || "Unknown");
  const safeSub = escapeXml(subtitle);
  const mark = escapeXml(initials(name));
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="768" height="1024" viewBox="0 0 768 1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1a1610"/>
      <stop offset="1" stop-color="#070708"/>
    </linearGradient>
  </defs>
  <rect width="768" height="1024" fill="url(#bg)"/>
  <rect x="36" y="36" width="696" height="952" fill="none" stroke="#c4a35a" stroke-opacity="0.45" stroke-width="2"/>
  <circle cx="384" cy="390" r="148" fill="#2a2418" stroke="#c4a35a" stroke-opacity="0.7" stroke-width="3"/>
  <text x="384" y="418" text-anchor="middle" font-family="Georgia, serif" font-size="92" fill="#e8d7a2">${mark}</text>
  <text x="384" y="640" text-anchor="middle" font-family="Georgia, serif" font-size="42" fill="#f3f0e8">${safeName}</text>
  <text x="384" y="690" text-anchor="middle" font-family="Georgia, serif" font-size="22" fill="#b7a57a">${safeSub}</text>
  <text x="384" y="920" text-anchor="middle" font-family="Georgia, serif" font-size="18" fill="#8a8170">Stand-in portrait · add an image key to paint this</text>
</svg>`;
  return {
    mime: "image/svg+xml",
    bytes: Buffer.from(svg, "utf8"),
    provider: "standin",
    model: "standin",
  };
}

export function standinScene(title: string): GeneratedImage {
  return standinPortrait(title, "Scene");
}
