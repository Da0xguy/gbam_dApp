import * as THREE from "three";

export type CoinKind = "USDC" | "USDG" | "cNGN" | "SOL";

export interface CoinVisualConfig {
  kind: CoinKind;
  faceHex: string;
  rimHex: string;
  accentHex: string;
  symbol: string;
  subLabel: string;
  faceTexture: THREE.CanvasTexture;
  metalness: number;
  roughness: number;
}

function drawCoinFaceCanvas(
  kind: CoinKind,
  faceHex: string,
  rimHex: string,
  accentHex: string,
  symbol: string,
  subLabel: string,
): HTMLCanvasElement {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const cx = size / 2;
  const cy = size / 2;

  // Outer metallic bevel ring
  const outerGrad = ctx.createRadialGradient(cx - 80, cy - 80, 40, cx, cy, 256);
  outerGrad.addColorStop(0, "#ffffff");
  outerGrad.addColorStop(0.22, rimHex);
  outerGrad.addColorStop(0.82, rimHex);
  outerGrad.addColorStop(1, "#302d28");
  ctx.fillStyle = outerGrad;
  ctx.fillRect(0, 0, size, size);

  // Inner enamel medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 214, 0, Math.PI * 2);
  const faceGrad = ctx.createRadialGradient(cx - 55, cy - 65, 24, cx, cy, 220);
  faceGrad.addColorStop(0, accentHex);
  faceGrad.addColorStop(0.55, faceHex);
  faceGrad.addColorStop(1, faceHex);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Milled inner hairline ring
  ctx.beginPath();
  ctx.arc(cx, cy, 192, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
  ctx.stroke();

  // Milled tick marks around perimeter
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 36; i++) {
    ctx.rotate((Math.PI * 2) / 36);
    ctx.beginPath();
    ctx.moveTo(201, 0);
    ctx.lineTo(210, 0);
    ctx.lineWidth = i % 3 === 0 ? 4 : 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.48)";
    ctx.stroke();
  }
  ctx.restore();

  // Center emblem
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";

  if (kind === "SOL") {
    // Crisp 3-bar Solana parallelogram mark
    const barW = 148;
    const barH = 26;
    const skew = 22;
    const ys = [cy - 54, cy - 13, cy + 28];
    ys.forEach((y, idx) => {
      const dir = idx === 1 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(cx - barW / 2 + dir * skew, y - barH / 2);
      ctx.lineTo(cx + barW / 2 + dir * skew, y - barH / 2);
      ctx.lineTo(cx + barW / 2 - dir * skew, y + barH / 2);
      ctx.lineTo(cx - barW / 2 - dir * skew, y + barH / 2);
      ctx.closePath();
      ctx.fill();
    });
  } else {
    ctx.font = '700 156px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(symbol, cx, cy - 16);
  }

  // Sub-label at bottom arc
  ctx.font = '600 42px "Plus Jakarta Sans", "Helvetica Neue", Arial, sans-serif';
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.fillText(subLabel, cx, cy + 114);

  return canvas;
}

export function createCoinVisualConfigs(maxAnisotropy: number): CoinVisualConfig[] {
  const specs: Array<{
    kind: CoinKind;
    faceHex: string;
    rimHex: string;
    accentHex: string;
    symbol: string;
    subLabel: string;
    metalness: number;
    roughness: number;
  }> = [
    {
      kind: "USDC",
      faceHex: "#3f638c",
      rimHex: "#e4e6ea",
      accentHex: "#779bc3",
      symbol: "$",
      subLabel: "USDC",
      metalness: 0.45,
      roughness: 0.24,
    },
    {
      kind: "USDG",
      faceHex: "#9a762f",
      rimHex: "#f7d77a",
      accentHex: "#c6a45d",
      symbol: "G",
      subLabel: "USDG",
      metalness: 0.62,
      roughness: 0.2,
    },
    {
      kind: "cNGN",
      faceHex: "#267566",
      rimHex: "#d9ece6",
      accentHex: "#63a994",
      symbol: "₦",
      subLabel: "cNGN",
      metalness: 0.48,
      roughness: 0.24,
    },
    {
      kind: "SOL",
      faceHex: "#5c4c91",
      rimHex: "#d8cffc",
      accentHex: "#9382cf",
      symbol: "S",
      subLabel: "SOL",
      metalness: 0.56,
      roughness: 0.2,
    },
  ];

  return specs.map((spec) => {
    const canvas = drawCoinFaceCanvas(
      spec.kind,
      spec.faceHex,
      spec.rimHex,
      spec.accentHex,
      spec.symbol,
      spec.subLabel,
    );
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.max(1, maxAnisotropy);
    texture.needsUpdate = true;

    return {
      ...spec,
      faceTexture: texture,
    };
  });
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 126);
    g.addColorStop(0, "rgba(13, 12, 11, 0.24)");
    g.addColorStop(0.5, "rgba(13, 12, 11, 0.09)");
    g.addColorStop(1, "rgba(13, 12, 11, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
