"use client";

import { motion, useReducedMotion } from "motion/react";

const GLYPHS = [
  ["01110", "10001", "10000", "10111", "10001", "10001", "01111"], // g
  ["10000", "10000", "10110", "11001", "10001", "10001", "11110"], // b
  ["00000", "01110", "00001", "01111", "10001", "10011", "01101"], // a
  ["00000", "00000", "11010", "10101", "10101", "10101", "10101"], // m
  ["00100", "00100", "00100", "00100", "00100", "00000", "00100"], // !
] as const;

const LETTER_GAP = "0";
const SIDE_PADDING = "000";
const PIXEL_ROWS = Array.from({ length: 7 }, (_, row) =>
  `${SIDE_PADDING}${GLYPHS.map((glyph) => glyph[row]).join(LETTER_GAP)}${SIDE_PADDING}`,
);
const GRID_WIDTH = PIXEL_ROWS[0]?.length ?? 35;
const CELLS = PIXEL_ROWS.flatMap((row) => [...row]);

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
      <div className="mx-auto max-w-[1272px]">
        <div
          aria-label="gbam!"
          className="landing-footer__matrix"
          role="img"
          style={{ gridTemplateColumns: `repeat(${GRID_WIDTH}, minmax(0, 1fr))` }}
        >
          {CELLS.map((pixel, index) => {
            const isLit = pixel === "1";
            const order = sequence;
            if (isLit) sequence += 1;

            return (
              <span
                key={index}
                aria-hidden="true"
                className={`landing-footer__cell${isLit ? " is-lit" : ""}`}
                style={isLit ? { animationDelay: `${order * 25}ms` } : undefined}
              />
            );
          })}
        </div>

        <div className="mt-8 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-6 text-sm text-white/60 sm:flex-row">
          <p>© 2026 gbam. All rights reserved.</p>
          <p className="font-medium text-white/80">Built on Solana · Dev3Pack Hackathon</p>
          <p className="text-white/45">Naira-first stablecoin payments</p>
        </div>
      </div>
    </motion.footer>
  );
}

