# Catcoin Project design system

A working reference for the look and feel shared across `lastcatstanding.net` and
reused on `thecatcoinproject.org`. Copy the tokens, patterns, and
copywriting rules here into any new property so the ecosystem feels
like one thing.

Everything in this doc is pulled from the live `lastcatstanding.net` codebase
(`app/src/app.css` and component styles). When a token changes in the
code, update this file in the same PR.

## 1. Brand essence

The Catcoin Project aesthetic is **crypto-native arcade tension**:

- Dark, almost black background that disappears on stream captures.
- Gold as the "prize" signal. Cyan as the "calm / safe / info" signal.
- Red only when something is urgent or critical.
- Big, confident typography. Numbers shout. Labels whisper.
- Subtle gold glows behind the most important element on each screen.
- Zero corporate polish, zero stock illustrations, zero gradients on
  flat UI surfaces. The gradients are reserved for two places only:
  the primary CTA and the BETA pill.

Think: Apple keynote countdown meets on-chain dashboard. Not a fintech
landing page. Not a pixel-art memecoin site either.

## 2. Color palette

All tokens live in `app/src/app.css` under `:root`. Drop this block
into any new project's global stylesheet and the rest of the system
follows.

```css
:root {
  /* surfaces */
  --bg:              #09090b;  /* page background, near-black */
  --surface:         #18181b;  /* cards, pills, nav */
  --surface-border:  #27272a;  /* 1px separators, card outlines */

  /* text */
  --text-primary:    #fafafa;  /* headlines, numbers, CTA text */
  --text-secondary:  #b8b8c0;  /* body copy (WCAG AA on --bg) */
  --text-muted:      #8a8a93;  /* labels, captions, timestamps */

  /* accents */
  --accent-gold:     #facc15;  /* prize, winner, primary CTA, brand */
  --accent-cyan:     #67e8f9;  /* info, links, focus rings, safe timer */
  --warning-orange:  #fb923c;  /* timer running low (15-60s band) */
  --critical-red:    #f87171;  /* urgent timer, errors, dethrone alarm */
  --success-green:   #4ade80;  /* toasts, confirmations */
}
```

### Semantic meaning

| Token              | Use it for                                          | Never use it for                    |
|-|-|-|
| `--accent-gold`    | Pot amount, winner, primary CTA, BETA pill, logos   | Body text, buttons that are not THE primary action |
| `--accent-cyan`    | Links, hover, focus, info chips, safe countdown     | Money amounts, success states       |
| `--warning-orange` | Timer when 15–60s remain                            | Errors, gold substitutes            |
| `--critical-red`   | Timer at < 15s, dethrone alarm, error states        | Hover states, decorative accents    |
| `--success-green`  | Success toasts, confirmed states                    | Prize amounts, primary actions      |

### Contrast notes

`--text-secondary` and `--text-muted` were specifically bumped from the
stock Tailwind zinc values to pass WCAG AA against `--bg`. Don't swap
them for darker grays without re-checking contrast.

## 3. Typography

Two typefaces, zero exceptions:

```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&family=Space+Mono:wght@400;700&display=swap"
  rel="stylesheet"
/>
```

```css
:root {
  --font-ui:   'Outfit', system-ui, sans-serif;
  --font-mono: 'Space Mono', ui-monospace, monospace;
}
```

### When to use which

- **Outfit** is the default. Headlines, body text, buttons, navigation,
  everything. Use weight 400 for body, 600–700 for labels, 800 for
  hero headlines.
- **Space Mono** is for numbers (pot amounts, timers, round numbers),
  addresses, code, labels in uppercase with tracking, and anything
  that wants to feel "on-chain". Apply via the `.mono` utility class
  or `font-family: var(--font-mono)`.

### Scale

Not strictly tokenized; use the following working values:

| Role                    | Size (desktop) | Weight | Font        |
|-|-|-|-|
| Hero headline           | 36px           | 800    | Outfit      |
| Page title              | 30px           | 800    | Outfit      |
| Section header          | 22–26px        | 700    | Outfit      |
| Body                    | 14–16px        | 400    | Outfit      |
| Button                  | 14–17px        | 600–700| Outfit      |
| Pot / timer numbers     | 60–240px       | 800    | Space Mono  |
| Stat labels (all caps)  | 11–13px        | 700    | Space Mono  |
| Address / tx / code     | 13–15px        | 400–600| Space Mono  |

Small mono labels always go uppercase with 2–2.5px letter-spacing:

```css
.stat-label {
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 2.5px;
  color: var(--text-muted);
  text-transform: uppercase;
}
```

## 4. Spacing, radius, shadows

### Radius

```css
:root {
  --radius:    12px;  /* cards, modals, stat cards */
  --radius-sm:  8px;  /* buttons, chips, pills (smaller surfaces) */
}
```

Pills and chips are usually `border-radius: 999px` (fully round) when
they wrap a single short token like a pubkey or a BETA label.

### Borders

One pixel, `--surface-border` (`#27272a`) at full opacity. For "alive"
borders that should read as interactive, step up to a 35–45% accent
tint:

```css
border: 1px solid rgba(250, 204, 21, 0.4);  /* gold / pot */
border: 1px solid rgba(103, 232, 249, 0.35); /* cyan / info */
```

### Shadows and glows

The signature visual effect is a **blurred gold halo** behind the most
important element on each screen (usually the timer or a prize card).

```css
.timer-glow {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 460px;
  height: 460px;
  border-radius: 50%;
  background: var(--accent-gold);
  filter: blur(110px);
  opacity: 0.22;
  pointer-events: none;
}
```

For "glowing" text (the timer itself):

```css
.timer {
  color: var(--accent-cyan);
  text-shadow: 0 0 48px currentColor;
}
```

For cards that should feel "hot":

```css
.stat-card.pot {
  border-color: rgba(250, 204, 21, 0.4);
  box-shadow: 0 0 32px rgba(250, 204, 21, 0.12);
}
```

Generic card lift on hover:

```css
.chip:hover {
  transform: translateY(-1px);
  border-color: var(--accent-gold);
}
```

## 5. Background treatments

The app background is layered: a near-black base, two soft radial
gradients (gold top-center, cyan bottom-right), and an optional
dot-grid overlay.

```css
.page {
  background:
    radial-gradient(ellipse at 50% 20%, rgba(250, 204, 21, 0.08), transparent 60%),
    radial-gradient(ellipse at 80% 80%, rgba(103, 232, 249, 0.06), transparent 60%),
    #0a0b12;
  position: relative;
}

.page::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(255, 255, 255, 0.035) 1px, transparent 1px);
  background-size: 32px 32px;
  pointer-events: none;
}
```

The dot grid is optional. Use it on the livestream overlay and any
"arcade dashboard" style page. Don't use it on long-form content pages
or docs pages, it gets visually noisy.

## 6. Component patterns

These are the shapes that repeat across `lastcatstanding.net`. Reuse them on
any sibling site for visual continuity.

### 6.1 Pill / chip (round-cap)

Used for BETA labels, ROUND #N, LIVE indicators, pot pills, etc.

```css
.chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 16px;
  border-radius: 999px;
  background: rgba(250, 204, 21, 0.12);
  border: 1px solid rgba(250, 204, 21, 0.4);
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 2px;
  color: var(--accent-gold);
}
```

For the flat gold BETA pill (solid background, no border):

```css
.beta-pill {
  padding: 6px 16px;
  border-radius: 999px;
  background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
  color: #000;
  font-family: var(--font-mono);
  font-size: 14px;
  font-weight: 800;
  letter-spacing: 2px;
}
```

### 6.2 Stat card

The two-column hero layout on the livestream page uses these.

```css
.stat-card {
  padding: 32px 36px;
  background: rgba(20, 24, 36, 0.7);
  border: 1px solid var(--surface-border);
  border-radius: 16px;
  backdrop-filter: blur(6px);
  text-align: center;
}

.stat-card.pot {
  border-color: rgba(250, 204, 21, 0.4);
  box-shadow: 0 0 36px rgba(250, 204, 21, 0.14);
}

.stat-label {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 2.5px;
  color: var(--text-muted);
  text-transform: uppercase;
  margin-bottom: 12px;
}

.stat-value {
  font-size: 44px;  /* 60px+ for the primary stat */
  font-weight: 800;
  letter-spacing: -0.5px;
  line-height: 1.05;
}
```

### 6.3 Primary CTA button

Gold gradient, black text, no border. Only one per screen.

```css
.btn-primary {
  padding: 16px 32px;
  border-radius: var(--radius);
  background: linear-gradient(135deg, var(--accent-gold), #f59e0b);
  color: #000;
  font-size: 17px;
  font-weight: 700;
  transition: all 0.2s;
}

.btn-primary:hover:not(:disabled) {
  filter: brightness(1.1);
  transform: translateY(-1px);
}
```

Red variant for urgency (final seconds, critical actions):

```css
.btn-primary.critical {
  background: linear-gradient(135deg, var(--critical-red), #ef4444);
  color: #fff;
  animation: pulse 2s ease-in-out infinite;
}
```

### 6.4 Trade-link chip (icon + label)

Outbound links to external tools. Used for Pump.fun, Axiom, DexScreener,
Birdeye, etc. Icon on the left, name to the right.

```css
.trade-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  background: var(--surface);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.trade-chip:hover {
  border-color: var(--accent-cyan);
  color: var(--accent-cyan);
  transform: translateY(-1px);
}

.trade-chip img {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  object-fit: cover;
}
```

### 6.5 Labeled copy chip (address + label + action)

The pattern used for the contract address block: logo on the left,
uppercase label + value stacked, action on the right.

```
[cat logo] $CATCOIN · SOLANA TOKEN ADDRESS   | Copy
           HzrKQB...UpYwav
```

```html
<button class="copy-chip">
  <img src="/catlogo.jpg" class="copy-logo" />
  <span class="copy-body">
    <span class="copy-label">$CATCOIN · Solana token address</span>
    <span class="mono copy-value">HzrKQB...UpYwav</span>
  </span>
  <span class="copy-action">Copy</span>
</button>
```

```css
.copy-chip {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px 10px 12px;
  background: var(--surface);
  border: 1px solid var(--surface-border);
  border-radius: var(--radius);
}

.copy-chip:hover {
  border-color: var(--accent-gold);
  transform: translateY(-1px);
}

.copy-logo {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
  box-shadow: 0 0 12px rgba(250, 204, 21, 0.25);
}

.copy-label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.2px;
  text-transform: uppercase;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.copy-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.copy-action {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--accent-cyan);
  padding-left: 12px;
  margin-left: 4px;
  border-left: 1px solid var(--surface-border);
}
```

## 7. Animations

Every animation is short (< 500ms) and additive. Never block user
input on a transition.

```css
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.6; }
}

@keyframes shake {
  0%, 100%                  { transform: translateX(0); }
  10%, 30%, 50%, 70%, 90%   { transform: translateX(-2px); }
  20%, 40%, 60%, 80%        { transform: translateX(2px); }
}

@keyframes fadeIn {
  from { opacity: 0; }
  to   { opacity: 1; }
}

@keyframes scaleIn {
  from { transform: scale(0.8); opacity: 0; }
  to   { transform: scale(1);   opacity: 1; }
}

@keyframes pulseRing {
  0%   { transform: translate(-50%, -50%) scale(1); opacity: 0.5; }
  100% { transform: translate(-50%, -50%) scale(2); opacity: 0; }
}
```

### Use these for

- `pulse`: The primary CTA during final seconds. The LIVE dot on the
  livestream overlay.
- `shake`: The timer during critical seconds. Never for errors, it
  reads as "urgency" not "wrong".
- `fadeIn` / `scaleIn`: Modals and banners when they first appear.
- `pulseRing`: Concentric rings radiating out from the timer in the
  last 15 seconds. Pair two copies with `animation-delay: 0.75s` for
  the alternating effect.

Never loop an animation forever if it's not the focus of the screen.
Pulsing a decorative dot is fine. Pulsing half the page is not.

## 8. Voice and copy

### Tone rules

1. **Short, confident, imperative**. "Pay 1,000 $CATCOIN. Become the Last
   Cat. Win the pot." Not "You can participate by paying..."
2. **Say what the thing is, not how it works**. "90% to the winner"
   beats "the smart contract distributes 90% of the pot balance". The
   smart contract is an implementation detail; the winner takes 90%.
3. **Numbers carry the weight**. If a sentence is competing with a
   60px pot amount, the sentence loses. Don't try to explain above
   the number, just label it.
4. **Prefer the present tense**. "The cat has been crowned" > "A
   winner has been selected".

### Banned characters

- **The em dash (the long horizontal character at Unicode `U+2014`)
  and the double-hyphen sequence are banned** anywhere in the
  codebase, including copy, code comments, docs, and configs. Use a
  period, a colon, or rewrite the sentence. This is project-wide and
  non-negotiable, keep the same rule on any sibling site. A lot of AI
  writing defaults to the em dash as a rhythm device, watch for it
  in generated copy.
- Straight quotes in copy. Prefer real sentences to quoted phrases.

### Uppercase labels

Short labels use ALL CAPS with 2–2.5px letter spacing. Example:
`PRIZE POOL`, `ROUND #3`, `RECENT ENTRIES`, `LIVE`. Always mono. This
is the "on-chain HUD" voice.

### Sentence-case everything else

Anything longer than three words drops out of uppercase and goes into
normal sentence case. `The cat has been crowned`, not `THE CAT HAS
BEEN CROWNED`.

## 9. Layout principles

- **One hero element per screen**. Don't compete the primary CTA with
  an equally large "Learn more" button. Secondary actions are smaller
  or lower in the visual hierarchy.
- **Numbers get the biggest font on the page**. Pot amounts, timers,
  and winner payouts should be the literal largest thing on screen
  when they exist.
- **Breathing room over density** on long-form pages. Breathing room
  less aggressively on dashboards and overlays, but never tight enough
  that elements touch.
- **Use `flex: 1` to distribute vertical space** on fullscreen /
  overlay layouts instead of hardcoding heights. The livestream page
  learned this the hard way: fixed heights overflow at 720p captures.
- **Gold appears once per viewport**. Multiple gold elements fighting
  each other is the single easiest way to break this aesthetic. Pick
  the thing that matters most and make it gold, then demote everything
  else to text-primary or text-secondary.

## 10. Copy snippets for reuse

Drop-in taglines, disclaimers, and CTAs that already live on
`lastcatstanding.net`:

```
Pay 1,000 $CATCOIN. Survive the timer. Win the pot.
Fully on-chain · Solana · Verifiable smart contract
All game logic is on-chain · No admin · No custody
BETA · UI may have quirks, all logic runs on-chain
```

## 11. Accessibility non-negotiables

- Every interactive element has a visible `:focus-visible` outline
  (we set it globally in `app.css`, keep that block).
- Color is never the only signal. The urgent timer is red AND
  shaking AND larger, not just red.
- Contrast ratios for text are AA minimum. `--text-muted` is the floor
  for body-sized text. Don't push paragraphs into `rgba(255,255,255,0.4)`
  "because it looks nice", they become illegible on stream captures
  and for anyone with contrast sensitivity.
- Respect `prefers-reduced-motion` for any new animation that isn't
  already in the catalog above. The existing ones are short enough to
  stay on by default.

## 12. Do / don't snapshot

### Do

- Dark base, gold halo, cyan for info, red only for urgency.
- Big mono numbers, small mono labels, sentence-case body.
- One primary CTA per screen, gold gradient, pulse only when urgent.
- Subtle hover lifts (`translateY(-1px)`) and border color changes.
- Pills for short tokens. Cards for grouped info. Chips for outbound.

### Don't

- Multi-color gradients beyond the two approved ones (gold CTA, gold
  BETA pill).
- Emoji except where they already live (👑 🔥 🌱 ⚡ and the cat
  logo). New emojis are almost always a mistake.
- Stock illustrations, drop shadows on flat surfaces, glass card
  stacks, Neumorphism.
- Corporate "web3 but friendly" copy. Use the imperative voice.
- Em dashes. Ever. In anything.

## 13. Anti-patterns (the AI-generated SaaS look)

This aesthetic explicitly rejects the default "what an LLM generates
when you ask it for a landing page" style. If any of these show up in
a review, kill them on sight:

- **Purple-to-blue gradients** on hero backgrounds, buttons, or text.
  The palette is gold and cyan. Purple does not appear anywhere.
- **Bento grid layouts** where every section is a rounded-corner
  tile floating on padded space. Use real layouts: a stacked hero,
  a two-column split, a feed list. Not a 3x3 grid of feature tiles.
- **Gradient text headlines** that say things like "Transform your
  workflow", "Simple, transparent pricing", or "The future of X".
  Headlines are solid-color Outfit 800, imperative voice, and talk
  about what the thing does, not how it makes you feel.
- **The Inter font.** We use Outfit (UI) and Space Mono (numbers /
  labels / addresses). Inter is the default LLM pick because every
  template uses it, which is exactly why the site can't use it.
- **Cards with a thick colored border on just one side** (top accent
  strip, left accent strip, etc.). Our cards have full 1px borders,
  and only the "hot" variant gets a tinted border plus a subtle
  outer glow. No accent-bar cards.
- **Whitespace as the entire design**. Generous spacing is fine on
  long-form pages, but "Apple-style whitespace" applied to a
  dashboard or overlay produces a lifeless result. Balance breathing
  room with content density; dashboards should feel packed.
- **Emojis used as UI icons**. The approved set is small and fixed
  (winner crown, burn flame, seed sprout, boost bolt, and the cat
  logo). Do not invent new ones. Do not use emojis in place of proper
  icons in a navigation bar, a form, or a settings panel.
- **"Delve into"**, **"it's worth noting"**, **"seamless"**,
  **"empower"**, **"unleash"**, **"robust"**, **"craft a delightful
  experience"**, and the rest of the generated-copy vocabulary. Read
  every paragraph out loud; if it sounds like a SaaS About page,
  rewrite it imperative and specific.
- **The em dash rhythm tic**. LLMs love a dramatic pause set off with
  em dashes. Period, colon, or rewrite. See section 8.
- **Illustrations of abstract 3D blobs, isometric clouds, or
  low-poly coins**. No stock illustrations at all. The only imagery
  is the cat logo and external service favicons.
- **Glassmorphism stacks** (five translucent cards floating on a
  colorful gradient background). We use a backdrop-blur on exactly
  one surface type (the stat card) and never stack them like this.

## 14. Starter stylesheet

If you're setting up `thecatcoinproject.org` from zero, copy this
block into your `app.css` equivalent and you'll already match 80% of
the visual language:

```css
:root {
  --bg:              #09090b;
  --surface:         #18181b;
  --surface-border:  #27272a;
  --text-primary:    #fafafa;
  --text-secondary:  #b8b8c0;
  --text-muted:      #8a8a93;
  --accent-gold:     #facc15;
  --accent-cyan:     #67e8f9;
  --warning-orange:  #fb923c;
  --critical-red:    #f87171;
  --success-green:   #4ade80;
  --font-ui:         'Outfit', system-ui, sans-serif;
  --font-mono:       'Space Mono', ui-monospace, monospace;
  --radius:          12px;
  --radius-sm:       8px;
}

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }

body {
  font-family: var(--font-ui);
  background: var(--bg);
  color: var(--text-primary);
  line-height: 1.5;
  min-height: 100vh;
}

a { color: var(--accent-cyan); text-decoration: none; }
a:hover { text-decoration: underline; }

button { font-family: var(--font-ui); cursor: pointer; border: none; outline: none; }

button:focus-visible,
a:focus-visible {
  outline: 2px solid var(--accent-cyan);
  outline-offset: 2px;
  border-radius: 4px;
}

.mono { font-family: var(--font-mono); }
.text-gold { color: var(--accent-gold); }
.text-cyan { color: var(--accent-cyan); }
.text-red  { color: var(--critical-red); }
```

Plus the Google Fonts link in your HTML head (see section 3).

## 15. What this doc doesn't cover yet

- Forms and input fields (neither site has real forms yet).
- Data tables (leaderboards on thecatcoinproject.org will need this,
  add a section when you build the first one).
- Dark / light toggle. The brand is dark-mode only on purpose. If a
  sibling site needs a light variant, we will define it in a separate
  doc and almost certainly keep gold and cyan untouched.
- Mobile navigation patterns. `lastcatstanding.net` hides most chrome on
  narrow screens because its job on mobile is "play the game", not
  browse. A content-heavy sibling site will need a drawer pattern,
  add it here when you design it.
