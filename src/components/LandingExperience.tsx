"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { motion } from "motion/react";
import { GbamLogo } from "./GbamLogo";
import { GbamCoinsStage } from "./gbam3d/GbamCoinsStage";

interface StoryPanel {
  id: string;
  navLabel: string;
  dockLabel: string;
  targetProgress: number;
  eyebrow: string[];
  headline: string;
  body: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryActionLabel?: string;
  secondaryTargetProgress?: number;
}

const STORY_PANELS: StoryPanel[] = [
  {
    id: "overview",
    navLabel: "Overview",
    dockLabel: "01. Overview",
    targetProgress: 0.0,
    eyebrow: ["Solana-native", "Naira-first", "Non-custodial"],
    headline: "Money wey dey land gbam.",
    body: "Hold USDC and USDG, see your total balance in naira (₦), and spend from one account. Supported payments have no network fee.",
    primaryCtaLabel: "Launch gbam app",
    primaryCtaHref: "/app",
    secondaryActionLabel: "Scroll to split into coins",
    secondaryTargetProgress: 0.36,
  },
  {
    id: "stablecoins",
    navLabel: "Stablecoins",
    dockLabel: "02. Stablecoins",
    targetProgress: 0.36,
    eyebrow: ["USDC", "USDG", "Indicative NGN/USD"],
    headline: "Dollars underneath. Naira in front.",
    body: "Hold USDC and USDG on Solana, with cNGN and SOL also supported. View an indicative NGN/USD rate, swap between stablecoins, or fund across chains with CCTP and NEAR Intents.",
    primaryCtaLabel: "Open wallet",
    primaryCtaHref: "/app",
    secondaryActionLabel: "See everyday spending",
    secondaryTargetProgress: 0.65,
  },
  {
    id: "spending",
    navLabel: "Pay & Bills",
    dockLabel: "03. Pay & Bills",
    targetProgress: 0.65,
    eyebrow: [".sns Handles", "NGN Bank Payouts", "Paystack Bills"],
    headline: "Move money like a message.",
    body: "Send to a @gbam.sol handle, scan Solana Pay or NQR codes, transfer naira to local bank accounts, or buy airtime, data, and electricity from one balance.",
    primaryCtaLabel: "Try send & bills",
    primaryCtaHref: "/app",
    secondaryActionLabel: "Watch coins reform GBAM!!",
    secondaryTargetProgress: 0.96,
  },
  {
    id: "custody",
    navLabel: "Custody",
    dockLabel: "04. Custody",
    targetProgress: 0.96,
    eyebrow: ["Google & Apple Sign-In", "Agent Passes", "Merchant Mode"],
    headline: "Sign in simply. Stay in control.",
    body: "Use Google or Apple sign-in with a non-custodial embedded wallet, share payment links, issue scoped Agent Passes, or switch to Merchant Mode.",
    primaryCtaLabel: "Open gbam app",
    primaryCtaHref: "/app",
  },
];

// Deliberate dead zones between panels so two sections never overlap cleanly
const CUES: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.0, 0.0, 0.14, 0.21],
  [0.24, 0.31, 0.45, 0.51],
  [0.54, 0.61, 0.74, 0.8],
  [0.83, 0.9, 1.15, 1.25],
];

const DRIFT_PX = 20;

function clamp(v: number, a: number, b: number): number {
  return v < a ? a : v > b ? b : v;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function ramp(p: number, a: number, b: number): number {
  if (b <= a) return p >= b ? 1 : 0;
  return smooth(clamp((p - a) / (b - a), 0, 1));
}

export function LandingExperience({
  liveNgnRate,
}: {
  liveNgnRate: number;
}) {
  const progressRef = useRef(0);
  const meterRef = useRef<HTMLDivElement | null>(null);
  const panelRefs = useRef<Array<HTMLElement | null>>([]);
  const lastStageRef = useRef(0);

  const [activeStage, setActiveStage] = useState(0);
  const [stageReady, setStageReady] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const handleStageReady = useCallback(() => {
    setStageReady(true);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const scrollToProgress = useCallback(
    (targetProgress: number) => {
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;
      const top = clamp(targetProgress, 0, 1) * Math.max(maxScroll, 0);
      window.scrollTo({
        top,
        behavior: reducedMotion ? "auto" : "smooth",
      });
    },
    [reducedMotion],
  );

  useEffect(() => {
    let rafId = 0;

    function readScroll() {
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;
      const p = maxScroll > 0 ? clamp(window.pageYOffset / maxScroll, 0, 1) : 0;
      progressRef.current = p;

      let nextStage = 0;
      if (p >= 0.81) nextStage = 3;
      else if (p >= 0.52) nextStage = 2;
      else if (p >= 0.22) nextStage = 1;

      if (nextStage !== lastStageRef.current) {
        lastStageRef.current = nextStage;
        setActiveStage(nextStage);
      }
    }

    function paint() {
      const p = progressRef.current;
      if (meterRef.current) {
        meterRef.current.style.transform = `scaleX(${p})`;
      }

      for (let i = 0; i < panelRefs.current.length; i++) {
        const el = panelRefs.current[i];
        const cue = CUES[i];
        if (!el || !cue) continue;

        const enter = ramp(p, cue[0], cue[1]);
        const leave = ramp(p, cue[2], cue[3]);
        const opacity = enter * (1 - leave);
        const y = reducedMotion ? 0 : (1 - enter) * DRIFT_PX - leave * DRIFT_PX;

        el.style.opacity = opacity.toFixed(4);
        el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
        el.style.pointerEvents = opacity > 0.55 ? "auto" : "none";
        el.setAttribute("aria-hidden", opacity > 0.25 ? "false" : "true");
      }

      rafId = requestAnimationFrame(paint);
    }

    readScroll();
    paint();

    window.addEventListener("scroll", readScroll, { passive: true });
    window.addEventListener("resize", readScroll);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", readScroll);
      window.removeEventListener("resize", readScroll);
    };
  }, [reducedMotion]);

  return (
    <div className="relative min-h-screen bg-[#f3f1ec] text-[#0d0c0b]">
      {/* Quick initial veil while WebGL initializes */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#f3f1ec] transition-opacity duration-500 ${
          stageReady ? "opacity-0 invisible" : "opacity-100 visible"
        }`}
      >
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        >
          <GbamLogo size={34} />
        </motion.div>
        <p className="text-xs text-[#0d0c0b]/55">Preparing 3D stage…</p>
      </div>

      {/* Fixed 3D Scroll-Scrubbed Stage (GBAM!!! -> Coins -> GBAM!!) */}
      <GbamCoinsStage
        progressRef={progressRef}
        reducedMotion={reducedMotion}
        onReady={handleStageReady}
      />

      {/* Top Scroll Progress Hairline */}
      <div
        ref={meterRef}
        aria-hidden="true"
        className="fixed top-0 left-0 z-40 h-[2px] w-full origin-left bg-[#8052ff] opacity-80 will-change-transform"
      />

      {/* Fixed Header: wordmark, single chapter navigator, and app action */}
      <header className="fixed top-0 right-0 left-0 z-30 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[#0d0c0b]/8 bg-[#f3f1ec]/92 px-4 py-2 md:flex-nowrap md:gap-8 md:px-10 md:py-3">
        {/* Zone 1: Single clean wordmark */}
        <Link
          href="/"
          onClick={(e) => {
            e.preventDefault();
            scrollToProgress(0);
          }}
          className="flex shrink-0 items-center gap-2 text-[15px] font-semibold tracking-tight text-[#0d0c0b] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8052ff]"
        >
          <motion.span
            initial={reducedMotion ? false : { opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.55, delay: 0.12 }}
            className="flex"
          >
            <GbamLogo size={28} />
          </motion.span>
        </Link>

        <nav
          aria-label="Landing chapters"
          className="order-3 flex w-full min-w-0 items-center justify-center overflow-x-auto md:order-none md:w-auto md:flex-1"
        >
          <div className="flex w-max min-w-max items-center gap-1 rounded-full border border-[#0d0c0b]/12 bg-white p-1 shadow-sm">
            {STORY_PANELS.map((panel, idx) => (
              <button
                key={panel.id}
                type="button"
                onClick={() => scrollToProgress(panel.targetProgress)}
                aria-current={activeStage === idx ? "step" : undefined}
                className={`min-h-8 cursor-pointer rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8052ff] ${
                  activeStage === idx
                    ? "bg-[#0a0908] text-white"
                    : "text-[#0d0c0b]/70 hover:bg-[#f3f1ec] hover:text-[#0d0c0b]"
                }`}
              >
                {panel.dockLabel}
              </button>
            ))}
          </div>
        </nav>

        {/* Primary app action */}
        <div className="flex shrink-0 items-center">
          <Link
            href="/app"
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-[#0a0908] px-5 text-sm font-medium text-white whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5 hover:bg-[#8052ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8052ff]"
          >
            Open gbam
          </Link>
        </div>
      </header>

      {/* Fixed Lower-Center Cross-Fading Copy Panels (keeps upper 3D stage unobstructed) */}
      <main className="pointer-events-none fixed inset-0 z-20">
        {STORY_PANELS.map((panel, idx) => (
          <section
            key={panel.id}
            ref={(el) => {
              panelRefs.current[idx] = el;
            }}
            className="absolute inset-0 flex flex-col items-center justify-end px-5 pb-24 text-center md:px-12 md:pb-28 will-change-[opacity,transform]"
          >
            <div className="mx-auto flex w-full max-w-[680px] flex-col items-center">
              {/* Clean unboxed eyebrow metadata with typographic separators */}
              <div className="mb-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs font-medium text-[#0d0c0b]/65 md:text-[13px]">
                {panel.eyebrow.map((item, eIdx) => (
                  <span key={item} className="inline-flex items-center gap-2">
                    {eIdx > 0 && (
                      <span aria-hidden="true" className="text-[#0d0c0b]/35">
                        ·
                      </span>
                    )}
                    <span>{item}</span>
                  </span>
                ))}
                <span aria-hidden="true" className="text-[#0d0c0b]/35">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#15846e]">
                  Indicative · $1 = ₦{liveNgnRate.toLocaleString("en-NG", { maximumFractionDigits: 0 })}
                </span>
              </div>

              <h1 className="max-w-[18ch] text-balance text-[clamp(30px,5.1vw,64px)] font-semibold leading-[1.02] tracking-[-0.035em] text-[#0d0c0b]">
                {panel.headline}
              </h1>

              <p className="mt-3 max-w-[54ch] text-pretty text-[15px] leading-[1.55] text-[#0d0c0b]/75 md:mt-4 md:text-[17px]">
                {panel.body}
              </p>

              <div className="pointer-events-auto mt-5 flex flex-wrap items-center justify-center gap-3 md:mt-7">
                <Link
                  href={panel.primaryCtaHref}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#8052ff] px-6 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-transform duration-150 hover:-translate-y-0.5 hover:bg-[#6c3ef0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0d0c0b]"
                >
                  <span>{panel.primaryCtaLabel}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>

                {panel.secondaryActionLabel &&
                  typeof panel.secondaryTargetProgress === "number" && (
                    <button
                      type="button"
                      onClick={() =>
                        scrollToProgress(panel.secondaryTargetProgress ?? 0.5)
                      }
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[#0d0c0b]/15 bg-white px-5 py-2.5 text-sm font-medium text-[#0d0c0b] whitespace-nowrap transition-colors duration-150 hover:border-[#0d0c0b]/35 hover:bg-[#f7f7f8] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8052ff]"
                    >
                      <span>{panel.secondaryActionLabel}</span>
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
              </div>
            </div>
          </section>
        ))}
      </main>

      {/* Tall Scroll Track driving the 3D choreography */}
      <div aria-hidden="true" className="relative z-1 h-[540vh] min-h-[3200px]" />
    </div>
  );
}
