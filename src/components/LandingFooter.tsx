"use client";

import { motion, useReducedMotion } from "motion/react";

const GLYPHS: Record<string, readonly string[]> = {
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  s: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  e: ["01110", "10001", "11111", "10000", "10001", "10001", "01110"],
  g: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  b: ["10000", "10000", "10110", "11001", "10001", "10001", "11110"],
  a: ["00000", "01110", "00001", "01111", "10001", "10011", "01101"],
  m: ["00000", "00000", "11010", "10101", "10101", "10101", "10101"],
  t: ["00100", "00100", "11111", "00100", "00100", "00101", "00010"],
  o: ["00000", "01110", "10001", "10001", "10001", "10001", "01110"],
  d: ["00001", "00001", "01101", "10011", "10001", "10001", "01111"],
  y: ["10001", "10001", "10001", "01111", "00001", "10001", "01110"],
  "!": ["00100", "00100", "00010", "00010", "00001", "00000", "00001"],
};

const WORDS = [
  { text: "Use", tone: "usdc" },
  { text: "gbam!", tone: "usdg" },
  { text: "today", tone: "cngn" },
] as const;
const BULB_MESSAGE = WORDS.map(({ text }) => text).join(" ");
const PIXEL_ROWS = Array.from({ length: 7 }, (_, row) => {
  const cells: Array<{ lit: boolean; tone?: string }> = [];
  const addEmpty = (count: number) => {
    for (let i = 0; i < count; i++) cells.push({ lit: false });
  };

  addEmpty(1);
  WORDS.forEach((word, wordIndex) => {
    if (wordIndex > 0) addEmpty(2);
    [...word.text].forEach((letter, letterIndex) => {
      if (letterIndex > 0) addEmpty(1);
      const pattern = GLYPHS[letter]?.[row] ?? "00000";
      for (const pixel of pattern) {
        cells.push({ lit: pixel === "1", tone: word.tone });
      }
    });
  });
  addEmpty(1);
  return cells;
});
const GRID_WIDTH = PIXEL_ROWS[0]?.length ?? 75;
const CELLS = PIXEL_ROWS.flat();

export function LandingFooter() {
  let sequence = 0;
  const reduceMotion = useReducedMotion();

  return (
    <motion.footer
      className="landing-footer relative z-10 px-5 pb-8 pt-20 text-white md:px-10 md:pb-10 md:pt-24"
      initial={reduceMotion ? false : { opacity: 0, y: 52, scale: 0.985 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="mx-auto max-w-[1480px]">
        <div
          aria-label={BULB_MESSAGE}
          className="landing-footer__matrix"
          role="img"
          style={{ gridTemplateColumns: `repeat(${GRID_WIDTH}, minmax(0, 1fr))` }}
        >
          {CELLS.map((cell, index) => {
            const isLit = cell.lit;
            const order = sequence;
            if (isLit) sequence += 1;

            return (
              <span
                key={index}
                aria-hidden="true"
                className={`landing-footer__cell${isLit ? ` is-lit tone-${cell.tone}` : ""}`}
                style={isLit ? { animationDelay: `${order * 25}ms` } : undefined}
              />
            );
          })}
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-sm text-white/60 sm:flex-row">
          <p>© 2026 gbam! All rights reserved.</p>
          <p className="font-medium text-white/80">Built on Solana · Dev3Pack Hackathon</p>
          <p className="text-white/45">Naira-first stablecoin payments</p>
        </div>
      </div>
    </motion.footer>
  );
}

