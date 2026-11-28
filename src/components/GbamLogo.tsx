"use client";

export function GbamLogo({
  size = 24,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span className={`inline-flex shrink-0 items-center ${className}`} role="img" aria-label="gbam!">
      <img
        src="/assets/gbam-wordmark-tight.jpeg"
        alt=""
        width={Math.round(size * 2.64)}
        height={size}
        className="shrink-0 object-contain mix-blend-multiply"
        draggable={false}
      />
      <span aria-hidden="true" className="gbam-wordmark-bang ml-[-0.12em] font-bold leading-none" style={{ fontSize: size * 0.8 }}>
        !
      </span>
    </span>
  );
}
