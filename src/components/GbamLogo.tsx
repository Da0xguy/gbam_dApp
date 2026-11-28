"use client";

export function GbamLogo({
  size = 24,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/assets/gbam-wordmark-tight.jpeg"
      alt="gbam"
      width={Math.round(size * 2.64)}
      height={size}
      className={`shrink-0 object-contain mix-blend-multiply ${className}`}
      draggable={false}
    />
  );
}
