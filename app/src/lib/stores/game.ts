import { writable, derived } from "svelte/store";
import type { PublicKey } from "@solana/web3.js";
import type { GameState } from "$lib/types";
import { WINNER_FEE_BPS } from "$lib/solana/constants";

interface GameStoreState {
  gameState: GameState | null;
  vaultBalance: number; // live token balance (source of truth)
  seedVaultBalance: number;
  loading: boolean;
  error: string | null;
}

const initial: GameStoreState = {
  gameState: null,
  vaultBalance: 0,
  seedVaultBalance: 0,
  loading: true,
  error: null,
};

function createGameStore() {
  const { subscribe, set, update } = writable<GameStoreState>(initial);

  return {
    subscribe,

    setGameState: (gs: GameState) =>
      update((s) => ({ ...s, gameState: gs, loading: false })),

    setVaultBalance: (balance: number) =>
      update((s) => ({ ...s, vaultBalance: balance })),

    setSeedVaultBalance: (balance: number) =>
      update((s) => ({ ...s, seedVaultBalance: balance })),

    setLastBuyer: (pk: PublicKey) =>
      update((s) => ({
        ...s,
        gameState: s.gameState ? { ...s.gameState, lastBuyer: pk } : s.gameState,
      })),

    setDeadline: (unixSeconds: number) =>
      update((s) => ({
        ...s,
        gameState: s.gameState ? { ...s.gameState, deadline: unixSeconds } : s.gameState,
      })),

    setIsActive: (active: boolean) =>
      update((s) => ({
        ...s,
        gameState: s.gameState ? { ...s.gameState, isActive: active } : s.gameState,
      })),

    setSeedAmount: (amount: number) =>
      update((s) => ({
        ...s,
        seedVaultBalance: amount,
        gameState: s.gameState ? { ...s.gameState, seedAmount: amount } : s.gameState,
      })),

    setLoading: (loading: boolean) => update((s) => ({ ...s, loading })),

    setError: (error: string | null) => update((s) => ({ ...s, error })),

    reset: () => set(initial),
  };
}

export const gameStore = createGameStore();

// Derived values for easy component consumption
export const potAmount = derived(gameStore, ($g) =>
  Math.max($g.vaultBalance, $g.gameState?.potAmount ?? 0)
);

export const seedAmount = derived(gameStore, ($g) =>
  Math.max($g.seedVaultBalance, $g.gameState?.seedAmount ?? 0)
);

export const winnerAmount = derived(potAmount, ($pot) =>
  Math.floor(($pot * WINNER_FEE_BPS) / 10000)
);

export const isActive = derived(
  gameStore,
  ($g) => $g.gameState?.isActive ?? false
);
// True once we've received at least one GameState from the chain.
// Components that render end-of-round states (RoundOverBanner,
// RoundEndScreen) must gate on this — otherwise the initial loading
// snapshot (isActive=false, round=0, pot=0) trips the "settled"
// branch and shows "ROUND 0 OVER" before we ever fetched data.
export const hasGameState = derived(
  gameStore,
  ($g) => $g.gameState !== null
);
export const round = derived(gameStore, ($g) => $g.gameState?.round ?? 0);
export const entryCount = derived(
  gameStore,
  ($g) => $g.gameState?.entryCount ?? 0
);
export const deadline = derived(gameStore, ($g) => $g.gameState?.deadline ?? 0);
export const lastBuyer = derived(
  gameStore,
  ($g) => $g.gameState?.lastBuyer ?? null
);
