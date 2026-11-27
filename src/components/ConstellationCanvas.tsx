"use client";

import { useEffect, useRef } from "react";

interface ConstellationCanvasProps {
  darkMode: boolean;
}

interface Particle {
  x: number;
  y: number;
  baseX: number;
  baseY: number;
  size: number;
  rotation: number;
  rotSpeed: number;
  phase: number;
  color: string;
  alpha: number;
}

const PALETTE = [
  "#8052ff", // Electric Iris
  "#ffb829", // Saffron Spark
  "#15846e", // Deep Verdant
  "#9f7aea",
  "#4c9aff",
];

export function ConstellationCanvas({ darkMode }: ConstellationCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = 460;
    const height = 420;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    // Deterministic organic node-cloud of outlined triangles
    const particles: Particle[] = [];
    const count = 190;
    const cx = width * 0.5;
    const cy = height * 0.5;

    for (let i = 0; i < count; i++) {
      const goldenAngle = i * 2.3999632;
      const radial = Math.sqrt(i / count) * 165;
      // Subtle organic bi-lobe silhouette
      const rx = Math.cos(goldenAngle) * radial * (1.12 + 0.14 * Math.sin(goldenAngle * 2));
      const ry = Math.sin(goldenAngle) * radial * 0.88;
      const x = cx + rx;
      const y = cy + ry;
      particles.push({
        x,
        y,
        baseX: x,
        baseY: y,
        size: 4 + (i % 5) * 1.4,
        rotation: (i * 0.7) % (Math.PI * 2),
        rotSpeed: ((i % 2 === 0 ? 1 : -1) * 0.004),
        phase: i * 0.35,
        color: PALETTE[i % PALETTE.length],
        alpha: darkMode ? 0.85 : 0.72,
      });
    }

    let rafId = 0;
    let tick = 0;

    function drawFrame() {
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const driftX = prefersReducedMotion ? 0 : Math.sin(tick * 0.015 + p.phase) * 3.5;
        const driftY = prefersReducedMotion ? 0 : Math.cos(tick * 0.012 + p.phase) * 3.5;
        const px = p.baseX + driftX;
        const py = p.baseY + driftY;
        const rot = p.rotation + (prefersReducedMotion ? 0 : tick * p.rotSpeed);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.beginPath();
        const r = p.size;
        ctx.moveTo(0, -r);
        ctx.lineTo(r * 0.866, r * 0.5);
        ctx.lineTo(-r * 0.866, r * 0.5);
        ctx.closePath();
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = darkMode ? p.alpha : p.alpha * 0.75;
        ctx.lineWidth = 1.25;
        ctx.stroke();
        ctx.restore();
      }

      if (!prefersReducedMotion) {
        tick += 1;
        rafId = requestAnimationFrame(drawFrame);
      }
    }

    drawFrame();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [darkMode]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: "460px", height: "420px" }}
      aria-hidden="true"
      className="max-w-full h-auto pointer-events-none select-none"
    />
  );
}
