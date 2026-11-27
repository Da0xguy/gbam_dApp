"use client";

import { useEffect, useRef } from "react";
import QRCode from "qrcode";

interface SolanaPayQrProps {
  value: string;
  size?: number;
}

export function SolanaPayQr({ value, size = 216 }: SolanaPayQrProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;

    QRCode.toCanvas(
      canvas,
      value,
      {
        width: size,
        margin: 2,
        color: {
          dark: "#0a0a0a",
          light: "#ffffff",
        },
        errorCorrectionLevel: "M",
      },
      () => {
        // Rendered cleanly to canvas
      }
    );
  }, [value, size]);

  return (
    <div className="inline-flex flex-col items-center justify-center rounded-[24px] bg-white p-4 border border-border">
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        aria-label="Solana Pay QR code"
        className="block rounded-xl"
      />
    </div>
  );
}
