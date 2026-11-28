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
        src="/assets/gbam-wordmark-tight-black-nbg.png"
        alt=""
        width={Math.round(size * 3.38)}
        height={size}
        className="shrink-0 object-contain dark:hidden"
        draggable={false}
      />
      <img
        src="/assets/gbam-wordmark-tight-white-nbg.png"
        alt=""
        width={Math.round(size * 3.38)}
        height={size}
        className="hidden shrink-0 object-contain dark:block"
        draggable={false}
      />
    </span>
  );
}
