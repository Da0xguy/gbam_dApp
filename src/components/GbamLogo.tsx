"use client";

export function GbamLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="gbamTriangleGrad" x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8052ff" />
          <stop offset="100%" stopColor="#15846e" />
        </linearGradient>
      </defs>
      <path
        d="M16 3L29 26.5H18.5L16 21.5L11.5 26.5H3L16 3Z"
        fill="url(#gbamTriangleGrad)"
      />
      <path d="M16 12.2L20.4 20H11.6L16 12.2Z" fill="#ffffff" />
    </svg>
  );
}
