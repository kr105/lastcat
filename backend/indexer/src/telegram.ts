/**
 * Telegram notifier.
 *
 * Thin wrapper around the Telegram Bot HTTP API (sendMessage). Used by
 * the indexer to post announcements to a channel or group when the
 * on-chain game state changes:
 *
 *   - Round started (cranker or scheduler fired start_round)
 *   - Round won (cranker settled a round)
 *   - First entry of a round (timer started)
 *   - Scheduled round pre-announcements (T-30, T-5)
 *
 * All notifications are best-effort: if the Telegram API fails we log
 * and move on. The indexer never blocks or retries on Telegram. The
 * source of truth is always the chain.
 *
 * Messages use HTML formatting (parse_mode=HTML) because Telegram's
 * MarkdownV2 escape rules are miserable.
 */

import type { PublicKey } from "@solana/web3.js";
import type {
  KeyPurchasedEvent,
  RoundStartedEvent,
  RoundWonEvent,
} from "./events.js";

export interface TelegramConfig {
  enabled: boolean;
  botToken: string | null;
  chatId: string | null;
  siteUrl: string;
  solscanBase: string;
}

export interface TelegramNotifier {
  sendRaw: (text: string) => Promise<void>;
  onRoundStarted: (ev: RoundStartedEvent) => Promise<void>;
  onRoundWon: (ev: RoundWonEvent, txSignature: string) => Promise<void>;
  onFirstEntry: (ev: KeyPurchasedEvent) => Promise<void>;
  onSchedulePre30: (slot: string) => Promise<void>;
  onSchedulePre5: (slot: string) => Promise<void>;
  onScheduleFired: (slot: string, tx: string | null) => Promise<void>;
  onSchedulerSkipped: (slot: string, reason: string) => Promise<void>;
}

/**
 * Produce a notifier. When `enabled=false` or credentials are missing,
 * every method is a silent no-op so callers can invoke them
 * unconditionally.
 */
export function createTelegramNotifier(
  cfg: TelegramConfig,
  log: (msg: string) => void,
): TelegramNotifier {
  if (!cfg.enabled || !cfg.botToken || !cfg.chatId) {
    log("telegram: disabled (ENABLE_TELEGRAM_BOT or credentials missing)");
    return noopNotifier();
  }

  const endpoint = `https://api.telegram.org/bot${cfg.botToken}/sendMessage`;

  async function sendRaw(text: string): Promise<void> {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        log(`telegram: send FAILED ${res.status}: ${body.slice(0, 200)}`);
      }
    } catch (err) {
      log(
        `telegram: send error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  function solscanTx(sig: string): string {
    return `${cfg.solscanBase}/tx/${sig}`;
  }

  function shortAddr(key: PublicKey | string): string {
    const s = typeof key === "string" ? key : key.toBase58();
    return `${s.slice(0, 4)}…${s.slice(-4)}`;
  }

  return {
    sendRaw,

    async onRoundStarted(ev) {
      const pot = formatCat(ev.startingPotAmount);
      await sendRaw(
        [
          `🎬 <b>Round ${ev.round} is live.</b>`,
          ``,
          `Starting pot · <b>${pot} $CATCOIN</b>`,
          `The first cat in kicks the timer.`,
          ``,
          `<a href="${cfg.siteUrl}">${cfg.siteUrl}</a>`,
        ].join("\n"),
      );
    },

    async onRoundWon(ev, txSignature) {
      const winner = shortAddr(ev.winner);
      const payout = formatCat(ev.winnerPayout);
      const heldTimePool = formatCat(
        ev.finalPot - ev.winnerPayout - ev.seedCut - ev.burnCut,
      );
      const seed = formatCat(ev.seedCut);
      const entries = ev.totalEntries.toString();
      await sendRaw(
        [
          `👑 <b>Round ${ev.round} · winner.</b>`,
          ``,
          `Winner · <code>${winner}</code>`,
          `Payout · <b>${payout} $CATCOIN</b> (60%)`,
          `Held-time pool · ${heldTimePool} $CATCOIN (up to 20%)`,
          `Next round seed · ${seed} $CATCOIN (10%)`,
          `🔥 Burned · ${formatCat(ev.burnCut)} $CATCOIN (10%)`,
          `Total entries · ${entries}`,
          ``,
          `<a href="${solscanTx(txSignature)}">Tx on Solscan</a>`,
        ].join("\n"),
      );
    },

    async onFirstEntry(ev) {
      const player = shortAddr(ev.player);
      const pot = formatCat(ev.potAmount);
      const timer = Number(ev.timerReset);
      const mins = Math.floor(timer / 60);
      const secs = timer % 60;
      await sendRaw(
        [
          `⏱ <b>First cat in.</b>`,
          ``,
          `Player · <code>${player}</code>`,
          `Pot · <b>${pot} $CATCOIN</b>`,
          `Timer · ${mins}:${secs.toString().padStart(2, "0")}`,
          ``,
          `Round ${ev.round} is on. <a href="${cfg.siteUrl}">Play now</a>.`,
        ].join("\n"),
      );
    },

    async onSchedulePre30(slot) {
      await sendRaw(
        [
          `📣 <b>Next round in 30 minutes.</b>`,
          ``,
          `Scheduled start · <b>${slot} UTC</b>`,
          `Get your $CATCOIN ready.`,
          ``,
          `<a href="${cfg.siteUrl}">${cfg.siteUrl}</a>`,
        ].join("\n"),
      );
    },

    async onSchedulePre5(slot) {
      await sendRaw(
        [
          `🔔 <b>Next round in 5 minutes.</b>`,
          ``,
          `Starts at ${slot} UTC sharp.`,
          ``,
          `<a href="${cfg.siteUrl}">${cfg.siteUrl}</a>`,
        ].join("\n"),
      );
    },

    async onScheduleFired(slot, tx) {
      if (tx) {
        await sendRaw(
          [
            `🚦 <b>Scheduled round firing (${slot} UTC).</b>`,
            ``,
            `<a href="${solscanTx(tx)}">Start tx on Solscan</a>`,
          ].join("\n"),
        );
      } else {
        await sendRaw(
          `🚦 <b>Scheduled round firing (${slot} UTC).</b>`,
        );
      }
    },

    async onSchedulerSkipped(slot, reason) {
      // `reason` comes from raw error messages / balance prints and can
      // contain `<`, `>`, `&`. Escape before embedding in HTML so
      // Telegram does not reject the entire message with a 400.
      await sendRaw(
        [
          `⚠️ <b>Scheduled round (${slot} UTC) skipped.</b>`,
          ``,
          escapeHtml(reason),
        ].join("\n"),
      );
    },
  };
}

/**
 * Escape the three HTML-special characters Telegram's parse_mode=HTML
 * cares about. Applied to any dynamic text that could plausibly contain
 * a `<`, `>`, or `&` before it is embedded in a message body.
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function noopNotifier(): TelegramNotifier {
  const noop = async (): Promise<void> => {};
  return {
    sendRaw: noop,
    onRoundStarted: noop,
    onRoundWon: noop,
    onFirstEntry: noop,
    onSchedulePre30: noop,
    onSchedulePre5: noop,
    onScheduleFired: noop,
    onSchedulerSkipped: noop,
  };
}

/**
 * Format a raw token amount (u64 in base units) as a human-readable
 * $CATCOIN string. $CATCOIN has 6 decimals per the mint config; thousands get
 * comma separators.
 *
 * Exported so callers that build their own Telegram reason strings
 * (e.g. the scheduler's skip notifications) share the same formatting
 * and never leak raw u64 values into the channel.
 */
export function formatCat(raw: bigint): string {
  const decimals = 6n;
  const scale = 10n ** decimals;
  const whole = raw / scale;
  const frac = raw % scale;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (frac === 0n) return wholeStr;
  // Trim trailing zeros in fractional part, keep up to 2 significant digits.
  const fracStr = frac.toString().padStart(Number(decimals), "0").slice(0, 2);
  const fracTrimmed = fracStr.replace(/0+$/, "");
  return fracTrimmed ? `${wholeStr}.${fracTrimmed}` : wholeStr;
}
