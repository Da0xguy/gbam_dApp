# Design System Adoption — gbam
**Source:** Dala Style Reference (DESIGN.md)  
**Adapted for:** Naira-first Solana money app (consumer + bills)  
**Date:** 27 November 2026  
**Theme:** Light (white canvas)

---

## 1. Design Intent

gbam adopts the Dala visual language with a **white background**:

- Clean white canvas as the dominant surface
- Single vivid violet accent (Electric Iris `#8052ff`) for primary actions
- Hierarchy through scale and tracking rather than heavy weight
- Minimal surfaces — generous whitespace, restrained chrome
- Premium, modern, trustworthy aesthetic suitable for everyday financial use

This creates a bright, high-clarity interface that still feels distinctive and Solana-native while prioritising readability of balances and amounts.

---

## 2. Core Tokens (Locked)

### Colors
| Token | Value | Usage in gbam |
|-------|-------|---------------|
| `--color-canvas` | `#ffffff` | Page background, section backgrounds |
| `--color-ink` | `#0a0a0a` | Primary text, amounts, headlines |
| `--color-ash-gray` | `#6b6b6b` | Secondary labels, inactive nav, muted text |
| `--color-silver-mist` | `#9a9a9a` | Tertiary / supporting text |
| `--color-electric-iris` | `#8052ff` | Primary buttons, active states, brand accent |
| `--color-saffron-spark` | `#ffb829` | Emphasis, success highlights, attention |
| `--color-deep-verdant` | `#15846e` | Subtle secondary tint / logo gradient stop |
| `--color-surface` | `#f7f7f8` | Optional subtle elevated surfaces (balance card, form groups) |
| `--color-border` | `#eaeaec` | Very light borders only when needed for scanability |

### Typography
- **Primary family:** PPNeueMontreal (fallback: Inter)
- **Headline weight:** 400 (never bold for hierarchy)
- **Body:** Prefer weight 400 for maximum readability of financial numbers; weight 200–300 may still be used for marketing copy
- **Display tracking:** Aggressive negative tracking on large sizes (as defined in original DESIGN.md)

### Spacing & Radius
- Base unit: 6px
- Consistent large radius: 24px (`--radius-3xl`) for buttons, cards, inputs
- Full pill only for primary CTA when height allows

---

## 3. Component Mapping for gbam

| Dala Component | gbam Application |
|----------------|------------------|
| Primary Action Button | “Pay”, “Send”, “Buy Airtime”, “Confirm” — filled Electric Iris pill, white text |
| Ghost Text Button | Secondary actions, “Cancel”, nav links (ink or ash-gray) |
| Section Headline Block | Onboarding / empty states / marketing screens |
| Navigation Bar | Minimal top bar on white (logo + key actions) |
| Surface treatment | Optional very light `#f7f7f8` surfaces with 24px radius for balance and form groups |
| Particle / constellation | Optional simplified geometric logo mark only |

### Money-App Specific Surfaces
Because this is a financial product on a light canvas:

- Balance display may sit on a subtle `#f7f7f8` surface (24px radius)
- Transaction rows and form groups may use the same light surface or very light borders (`#eaeaec`)
- Avoid heavy shadows or dark cards
- Hierarchy still comes primarily from type scale, color, and whitespace

---

## 4. Screen-Level Guidance

### Home / Balance
- Large ₦ balance in Ink (`#0a0a0a`)
- Small USDC equivalent underneath in Ash Gray
- Primary CTAs (Send / Receive / Bills) as Electric Iris pills
- Recent activity as clean list on white or light surface

### Send / Receive
- Recipient field accepts `.sns` names
- Amount shown in both ₦ and USDC
- Single primary Confirm button (Electric Iris)

### Airtime Flow
- Clean stepped form on white
- Clear rate + buffer disclosure
- Success state uses Saffron Spark sparingly for positive feedback

### Onboarding
- Can lean into large display type and generous whitespace
- One primary CTA per view

---

## 5. Do’s and Don’ts (Adapted)

### Do
- Keep pure `#ffffff` as the default canvas
- Use Electric Iris `#8052ff` only for primary actions and key interactive accents
- Maintain large radius (24px) consistency
- Show amounts with maximum clarity (Ink, sufficient size and weight)
- Disclose rate source and buffer visibly
- Use very light surfaces (`#f7f7f8`) only when they improve scanability

### Don’t
- Introduce multiple competing saturated colors
- Use filled violet as large background blocks
- Rely on heavy borders or shadows for hierarchy
- Sacrifice number readability
- Force complex particle animations into transactional screens
- Revert to pure black canvas

---

## 6. Implementation Notes

```css
:root {
  /* Colors – Light theme */
  --color-canvas: #ffffff;
  --color-ink: #0a0a0a;
  --color-ash-gray: #6b6b6b;
  --color-silver-mist: #9a9a9a;
  --color-electric-iris: #8052ff;
  --color-saffron-spark: #ffb829;
  --color-deep-verdant: #15846e;
  --color-surface: #f7f7f8;
  --color-border: #eaeaec;

  /* Keep original typography, spacing and radius tokens from DESIGN.md */
}
```

- Use Tailwind v4 `@theme` block if the project is Tailwind-based
- Test contrast of body text and financial figures on real devices
- Prefer system-safe fallbacks (Inter) while keeping the weight/scale conventions

---

## 7. Brand Expression

- **Name:** gbam
- **Tone:** Clear, confident, local, modern
- **Visual signature:** Clean white canvas + Electric Iris + strong typography
- **Optional mark:** Simple geometric / triangular fragment derived from Dala’s logo language

---

**Status:** Design system locked for MVP (Light theme)  
**Owner:** Design + Frontend  
**Related:** PRD.md
