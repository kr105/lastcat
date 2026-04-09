import { writable, derived } from "svelte/store";
import type { GameState } from "$lib/types";
import { PublicKey } from "@solana/web3.js";
import { MIN_BUY, DECIMALS, WINNER_FEE_BPS } from "$lib/solana/constants";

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

function createMockGameState(): GameState {
  return {
    authority: PublicKey.default,
    tokenMint: PublicKey.default,
    tokenDecimals: DECIMALS,
    vault: PublicKey.default,
    seedVault: PublicKey.default,
    lastBuyer: new PublicKey("7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV"),
    deadline: Math.floor(Date.now() / 1000) + 35, // mock active round
    potAmount: 2_450_000 * 10 ** DECIMALS,
    seedAmount: 0,
    entryCount: 47,
    round: 3,
    minBuy: MIN_BUY,
    isActive: true,
    bump: 255,
  };
}

function createGameStore() {
  const { subscribe, set, update } = writable<GameStoreState>({
    ...initial,
    gameState: createMockGameState(),
    vaultBalance: 2_450_000 * 10 ** DECIMALS,
    seedVaultBalance: 0,
    loading: false,
  });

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
