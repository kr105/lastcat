use anchor_lang::prelude::*;
use anchor_lang::solana_program::program_option::COption;
use anchor_spl::{
    associated_token::AssociatedToken,
    token_interface::{
        spl_token_2022::{
            self,
            extension::{BaseStateWithExtensions, ExtensionType, StateWithExtensions},
            state::Mint as SplToken2022Mint,
        },
        self, BurnChecked, Mint, TokenAccount, TokenInterface, TransferChecked,
    },
};

declare_id!("9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286");

// ── Hardcoded constants (immutable by design) ───────────────────────────────
// Deploy checklist: build production artifacts without the `testing` feature.
// Anchor errors and panics record their source line in the binary, so adding
// or removing lines above program code changes the deployed `.so`, even when
// only comments move.

/// Official $CATCOIN mint for this deployment.
///
/// NOTE: this is a Token-2022 mint. The program uses `anchor_spl::token_interface`
/// so it accepts both Token Classic and Token-2022 mints via the same code path,
/// but the hardcoded `OFFICIAL_MINT` here pins us to the Token-2022 mint whose
/// owner is `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`.
///
/// The `testing` mint below matches the keypair baked into
/// `tests/last-cat-standing.ts` so `anchor test` can call
/// `initialize_game` against a mint it controls.
#[cfg(not(feature = "testing"))]
const OFFICIAL_MINT: Pubkey = pubkey!("5gTPspC2ricuGWiYQ4Ghausg8fsq7uCrGgSVACatcoin");
#[cfg(feature = "testing")]
const OFFICIAL_MINT: Pubkey = pubkey!("CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5");

/// Keys allowed to call `initialize_game`. They also seed GameState's operator
/// set, which gates `start_round` and can be replaced with `rotate_operators`.
/// Only the `testing` primary has its secret in the repo (inlined in
/// `tests/last-cat-standing.ts`), so the local suite cannot sign as backup or
/// tertiary.
#[cfg(not(feature = "testing"))]
const OPERATOR_AUTHORITY_PRIMARY: Pubkey = pubkey!("AjZgcsNNgq1kH6HL7otNQiVhXFtHUievHUmrdv6aVtif");
#[cfg(feature = "testing")]
const OPERATOR_AUTHORITY_PRIMARY: Pubkey = pubkey!("2VLCUV6UhXSd6NbSPVa7r6uJpfM6Uoyoj6k5TYMk2jzA");
#[cfg(not(feature = "testing"))]
const OPERATOR_AUTHORITY_BACKUP: Pubkey = pubkey!("6LGma71VXG5Fu9LjhccKiNGFYtxXEKDUShxVxx3vFR44");
#[cfg(feature = "testing")]
const OPERATOR_AUTHORITY_BACKUP: Pubkey = pubkey!("B6ayQLqq3Bz98fpVrQNCYnyZdmFoaScSXUGMSr7JH6WE");
#[cfg(not(feature = "testing"))]
const OPERATOR_AUTHORITY_TERTIARY: Pubkey = pubkey!("BKf7yFUUSmtWRKDquiSehw7nDEWgJXPE4ZzdyWFZyLgC");
#[cfg(feature = "testing")]
const OPERATOR_AUTHORITY_TERTIARY: Pubkey = pubkey!("FMDogAopqqqeyVznLnvX4gmXxgBP5cTETM2teDocw5rs");

// Fee splits (basis points, must sum to 10000).
// Winner takes 60%, 20% is a held-time incentive pool, 10% rolls into
// the next round as seed, 10% is burned (real SPL supply reduction).
// SEED_FEE_BPS is documentation + a compile-time sanity assertion; the
// runtime derives seed_cut as the remainder so rounding dust never gets
// stuck in the game vault and is never burned. That remainder is
// `vault - winner_cut - burn_cut - pool_distributed`, so seed also
// absorbs any held-time-pool rounding dust.
const WINNER_FEE_BPS: u16 = 6000; // 60%
const POOL_FEE_BPS: u16 = 2000; // 20% held-time pool
const SEED_FEE_BPS: u16 = 1000; // 10% (documentation; seed is the runtime remainder)
const BURN_FEE_BPS: u16 = 1000; // 10%

// Timer constants
const BASE_TIME_EXTENSION: i64 = 180; // 3 minutes (first-entry deadline)
const MIN_TIME_EXTENSION: i64 = 5; // 5 seconds
const DECAY_RATE_BPS: u16 = 1200; // 12% decay per entry

const MAX_MINT_DECIMALS: u8 = 9;

// Compile-time assertions on invariants
const _: () = assert!(WINNER_FEE_BPS + POOL_FEE_BPS + SEED_FEE_BPS + BURN_FEE_BPS == 10000);
const _: () = assert!(BASE_TIME_EXTENSION > 0);
const _: () = assert!(MIN_TIME_EXTENSION > 0);
const _: () = assert!(BASE_TIME_EXTENSION >= MIN_TIME_EXTENSION);
const _: () = assert!(DECAY_RATE_BPS > 0);
const _: () = assert!(DECAY_RATE_BPS < 10000);

fn is_authorized_operator(key: &Pubkey) -> bool {
    *key == OPERATOR_AUTHORITY_PRIMARY
        || *key == OPERATOR_AUTHORITY_BACKUP
        || *key == OPERATOR_AUTHORITY_TERTIARY
}

fn is_current_operator(game: &GameState, key: &Pubkey) -> bool {
    *key == game.operator_primary
        || *key == game.operator_backup
        || *key == game.operator_tertiary
}

fn validate_mint_extensions(mint_info: &AccountInfo) -> Result<()> {
    if *mint_info.owner != spl_token_2022::ID {
        return Ok(());
    }

    let mint_data = mint_info.try_borrow_data()?;
    let mint_with_extensions = StateWithExtensions::<SplToken2022Mint>::unpack(&mint_data)?;

    for extension in mint_with_extensions.get_extension_types()? {
        require!(
            is_allowed_mint_extension(extension),
            GameError::UnsupportedMintExtension
        );
    }

    Ok(())
}

fn is_allowed_mint_extension(extension: ExtensionType) -> bool {
    matches!(
        extension,
        // Metadata/group extensions do not alter transfer semantics or let
        // an external authority move/freeze/fee game funds.
        ExtensionType::MetadataPointer
            | ExtensionType::TokenMetadata
            | ExtensionType::GroupPointer
            | ExtensionType::GroupMemberPointer
            | ExtensionType::TokenGroup
            | ExtensionType::TokenGroupMember
    )
}

// ── Timer decay ─────────────────────────────────────────────────────────────

/// Computes the countdown timer reset for the given entry count.
/// Uses iterative integer math to avoid overflow.
pub fn calc_time_extension(entries: u64) -> i64 {
    if entries >= 40 {
        return MIN_TIME_EXTENSION;
    }
    let mut result: u128 = BASE_TIME_EXTENSION as u128;
    let multiplier: u128 = 10000 - DECAY_RATE_BPS as u128;
    for _ in 0..entries {
        result = result * multiplier / 10000;
    }
    std::cmp::max(MIN_TIME_EXTENSION, result as i64)
}

// ── Held-time board ─────────────────────────────────────────────────────────

pub const MAX_HELD_SLOTS: usize = 6;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq)]
pub struct HeldEntry {
    pub player: Pubkey,
    pub held_seconds: u64,
}

/// Accumulate `held` for `player` in the bounded top board, no duplicate pubkeys.
pub fn board_credit(top: &mut [HeldEntry; MAX_HELD_SLOTS], player: Pubkey, held: u64) {
    if held == 0 { return; }
    for e in top.iter_mut() {
        if e.player == player {
            e.held_seconds = e.held_seconds.saturating_add(held);
            return;
        }
    }
    // player absent: replace the WORST retained slot iff the newcomer ranks
    // strictly better under the SAME canonical order payout uses
    // (held_seconds DESC, then player pubkey ASC): the worst slot is the one
    // with the smallest held_seconds, tie-broken by the LARGEST pubkey.
    // Empty slots (held 0, default pubkey) always rank worst and fill first.
    let mut worst_i = 0usize;
    for i in 1..MAX_HELD_SLOTS {
        let worse = top[i].held_seconds < top[worst_i].held_seconds
            || (top[i].held_seconds == top[worst_i].held_seconds
                && top[i].player.to_bytes() > top[worst_i].player.to_bytes());
        if worse { worst_i = i; }
    }
    let worst = top[worst_i];
    let beats_worst = held > worst.held_seconds
        || (held == worst.held_seconds && player.to_bytes() < worst.player.to_bytes());
    if beats_worst {
        top[worst_i] = HeldEntry { player, held_seconds: held };
    }
}

/// Eligible payout set: exclude winner/default/zero; sort held DESC, pubkey ASC; take 5.
pub fn eligible_top5(top: &[HeldEntry; MAX_HELD_SLOTS], winner: Pubkey) -> Vec<HeldEntry> {
    let mut v: Vec<HeldEntry> = top
        .iter()
        .copied()
        .filter(|e| e.player != winner && e.player != Pubkey::default() && e.held_seconds > 0)
        .collect();
    v.sort_by(|a, b| {
        b.held_seconds
            .cmp(&a.held_seconds)
            .then_with(|| a.player.to_bytes().cmp(&b.player.to_bytes()))
    });
    v.truncate(5);
    v
}

// ── Program ─────────────────────────────────────────────────────────────────

#[program]
pub mod last_cat_standing {
    use super::*;

    /// One-time initialization. Creates the canonical GameState PDA, vault, and seed_vault.
    pub fn initialize_game(ctx: Context<InitializeGame>) -> Result<()> {
        let mint = &ctx.accounts.token_mint;
        let game = &mut ctx.accounts.game_state;

        require!(
            mint.freeze_authority == COption::None,
            GameError::MintHasFreezeAuthority
        );
        require!(
            mint.mint_authority == COption::None,
            GameError::MintHasMintAuthority
        );
        require!(
            mint.decimals <= MAX_MINT_DECIMALS,
            GameError::UnsupportedMintDecimals
        );
        validate_mint_extensions(&mint.to_account_info())?;

        game.token_mint = mint.key();
        game.vault = ctx.accounts.vault.key();
        game.seed_vault = ctx.accounts.seed_vault.key();
        game.last_buyer = Pubkey::default();
        game.deadline = 0;
        game.pot_amount = 0;
        game.seed_amount = 0;
        game.entry_count = 0;
        game.round = 1;
        game.min_buy = 1000u64
            .checked_mul(
                10u64
                    .checked_pow(mint.decimals as u32)
                    .ok_or(GameError::UnsupportedMintDecimals)?,
            )
            .ok_or(GameError::InvalidMinBuy)?;
        game.is_active = false;
        game.bump = ctx.bumps.game_state;
        game.vault_bump = ctx.bumps.vault;
        game.seed_vault_bump = ctx.bumps.seed_vault;
        game.operator_primary = OPERATOR_AUTHORITY_PRIMARY;
        game.operator_backup = OPERATOR_AUTHORITY_BACKUP;
        game.operator_tertiary = OPERATOR_AUTHORITY_TERTIARY;

        Ok(())
    }

    /// Deposits $CATCOIN tokens. Routes to vault while a round's timer runs, else to seed_vault.
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, GameError::InvalidAmount);

        let game = &mut ctx.accounts.game_state;
        let now = Clock::get()?.unix_timestamp;
        // Only route to the pot vault once a round is live AND the timer has
        // actually started (first enter_round sets the deadline). Before the
        // first entry, deposits go to seed_vault so they can't get stranded
        // in a round that no one ever enters.
        let round_accepts_pot_deposits =
            game.is_active && game.deadline > 0 && game.deadline >= now;

        let decimals = ctx.accounts.token_mint.decimals;

        if round_accepts_pot_deposits {
            // Live round: deposit goes to the active vault (pot boost).
            token_interface::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.player_token_account.to_account_info(),
                        mint: ctx.accounts.token_mint.to_account_info(),
                        to: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.player.to_account_info(),
                    },
                ),
                amount,
                decimals,
            )?;
            ctx.accounts.vault.reload()?;
            game.pot_amount = ctx.accounts.vault.amount;
        } else {
            // Between rounds or after expiry-before-claim: queue for the next round.
            token_interface::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.player_token_account.to_account_info(),
                        mint: ctx.accounts.token_mint.to_account_info(),
                        to: ctx.accounts.seed_vault.to_account_info(),
                        authority: ctx.accounts.player.to_account_info(),
                    },
                ),
                amount,
                decimals,
            )?;
            ctx.accounts.seed_vault.reload()?;
            game.seed_amount = ctx.accounts.seed_vault.amount;
        }

        Ok(())
    }

    /// Starts a new round. Moves seed_vault balance → vault, keeping min_buy in seed_vault.
    pub fn start_round(ctx: Context<StartRound>) -> Result<()> {
        let game = &mut ctx.accounts.game_state;

        require!(!game.is_active, GameError::RoundAlreadyActive);

        // NOTE: we intentionally do NOT require the vault to be empty here.
        // The vault is a PDA-owned SPL account, so anyone can transfer tokens
        // directly to it; a 1-unit donation could otherwise permanently brick
        // start_round. Any stray balance is simply absorbed into the new pot.
        ctx.accounts.seed_vault.reload()?;
        require!(
            ctx.accounts.seed_vault.amount >= game.min_buy,
            GameError::InsufficientSeedToStart
        );

        let game_state_key = game.key();
        let seeds = &[
            b"seed_vault".as_ref(),
            game_state_key.as_ref(),
            &[game.seed_vault_bump],
        ];
        let signer_seeds = &[&seeds[..]];

        let move_amount = ctx.accounts.seed_vault.amount.checked_sub(game.min_buy).unwrap();
        if move_amount > 0 {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.seed_vault.to_account_info(),
                        mint: ctx.accounts.token_mint.to_account_info(),
                        to: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.seed_vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                move_amount,
                ctx.accounts.token_mint.decimals,
            )?;
        }

        ctx.accounts.vault.reload()?;
        ctx.accounts.seed_vault.reload()?;

        game.is_active = true;
        game.deadline = 0;
        game.entry_count = 0;
        game.last_buyer = Pubkey::default();
        game.pot_amount = ctx.accounts.vault.amount;
        game.seed_amount = ctx.accounts.seed_vault.amount;

        let stats = &mut ctx.accounts.round_stats;
        stats.round = game.round;
        stats.last_entry_ts = 0;
        stats.top = [HeldEntry::default(); MAX_HELD_SLOTS];
        stats.bump = ctx.bumps.round_stats;

        emit!(RoundStarted {
            round: game.round,
            starting_pot_amount: game.pot_amount,
            seed_vault_remaining: game.seed_amount,
        });

        Ok(())
    }

    /// Enters the current round. Transfers min_buy from player → vault.
    pub fn enter_round(ctx: Context<EnterRound>) -> Result<()> {
        let game = &mut ctx.accounts.game_state;
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;

        require!(game.is_active, GameError::RoundNotActive);
        require!(
            game.deadline == 0 || game.deadline >= now,
            GameError::RoundExpired
        );

        let stats = &mut ctx.accounts.round_stats;
        if game.last_buyer != Pubkey::default() {
            let held = (now - stats.last_entry_ts).max(0) as u64;
            board_credit(&mut stats.top, game.last_buyer, held);
        }
        stats.last_entry_ts = now;

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.player_token_account.to_account_info(),
                    mint: ctx.accounts.token_mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.player.to_account_info(),
                },
            ),
            game.min_buy,
            ctx.accounts.token_mint.decimals,
        )?;

        game.last_buyer = ctx.accounts.player.key();
        let next_entry_count = game.entry_count.checked_add(1).unwrap();

        ctx.accounts.vault.reload()?;
        game.pot_amount = ctx.accounts.vault.amount;

        let timer_reset = if game.deadline == 0 {
            BASE_TIME_EXTENSION
        } else {
            calc_time_extension(game.entry_count)
        };
        game.entry_count = next_entry_count;
        game.deadline = now.checked_add(timer_reset).unwrap();
        let seed_amount = game.seed_amount;

        emit!(KeyPurchased {
            player: ctx.accounts.player.key(),
            round: game.round,
            entry_count: game.entry_count,
            pot_amount: game.pot_amount,
            seed_amount,
            new_deadline: game.deadline,
            timer_reset,
        });

        Ok(())
    }

    /// Claims the pot after the timer expires. Permissionless, anyone can crank.
    /// Pays WINNER_FEE_BPS (60%) to the winner, POOL_FEE_BPS (20%) to the top-5
    /// eligible held-time holders' canonical ATAs, burns BURN_FEE_BPS (10%), and
    /// rolls the remainder (~10% + any dust + any undistributed pool) into the
    /// next round via seed_vault. The pool recipients are passed as
    /// remaining_accounts and validated on-chain against RoundStats.
    pub fn claim_pot<'info>(ctx: Context<'_, '_, '_, 'info, ClaimPot<'info>>) -> Result<()> {
        let game = &mut ctx.accounts.game_state;
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;

        require!(game.is_active, GameError::RoundNotActive);
        require!(game.deadline > 0, GameError::NoEntriesYet);
        require!(game.deadline < now, GameError::RoundNotExpired);

        // Read live vault balance (source of truth)
        ctx.accounts.vault.reload()?;
        let vault_balance = ctx.accounts.vault.amount;
        require!(vault_balance > 0, GameError::EmptyVault);

        // Winner takes WINNER_FEE_BPS, BURN_FEE_BPS is burned, POOL_FEE_BPS is
        // paid to eligible held-time holders (see the pool block below), and
        // whatever remains goes to seed_vault. Seed absorbs rounding dust and
        // any undistributed pool so the vault drains fully. seed_cut is computed
        // AFTER the pool loop (it subtracts the actual pool_distributed).
        let winner_cut = (vault_balance as u128)
            .checked_mul(WINNER_FEE_BPS as u128)
            .unwrap()
            .checked_div(10000)
            .unwrap() as u64;
        let burn_cut = (vault_balance as u128)
            .checked_mul(BURN_FEE_BPS as u128)
            .unwrap()
            .checked_div(10000)
            .unwrap() as u64;

        let game_state_key = game.key();
        let vault_seeds = &[
            b"vault".as_ref(),
            game_state_key.as_ref(),
            &[game.vault_bump],
        ];
        let signer_seeds = &[&vault_seeds[..]];

        let decimals = ctx.accounts.token_mint.decimals;

        // ── Held-time pool ────────────────────────────────────────────────
        // Pay POOL_FEE_BPS of the pot to the top-5 eligible holders' canonical
        // ATAs (passed via remaining_accounts, validated on-chain). Mandatory
        // distribution; on missing/stale/uninitialized RoundStats or a
        // zero-eligible board the pool rolls into seed so funds never strand.
        let pool_cut = (vault_balance as u128)
            .checked_mul(POOL_FEE_BPS as u128)
            .unwrap()
            .checked_div(10000)
            .unwrap();

        // Read the board only if the canonical (address-pinned) RoundStats is
        // program-owned, initialized, and for THIS round. Otherwise
        // (uninitialized or stale) the eligible set is empty -> pool rolls to seed.
        let eligible: Vec<HeldEntry> = {
            let rs_info = ctx.accounts.round_stats.to_account_info();
            if rs_info.owner == ctx.program_id && !rs_info.data_is_empty() {
                let data = rs_info.try_borrow_data()?;
                match RoundStats::try_deserialize(&mut &data[..]) {
                    Ok(rs) if rs.round == game.round => eligible_top5(&rs.top, game.last_buyer),
                    _ => Vec::new(),
                }
            } else {
                Vec::new()
            }
        };

        let denom: u128 = eligible.iter().map(|e| e.held_seconds as u128).sum();
        // Exactly one recipient per eligible entry, ALWAYS (checked outside the
        // denom branch so a stale/uninit/zero-eligible claim must pass zero
        // remaining accounts).
        require!(
            ctx.remaining_accounts.len() == eligible.len(),
            GameError::PoolRecipientCountMismatch
        );
        let mut pool_distributed: u64 = 0;
        if denom > 0 {
            let token_program_key = ctx.accounts.token_program.key();
            for (i, e) in eligible.iter().enumerate() {
                let expected = anchor_spl::associated_token::get_associated_token_address_with_program_id(
                    &e.player,
                    &ctx.accounts.token_mint.key(),
                    &token_program_key,
                );
                let acc = &ctx.remaining_accounts[i];
                require!(acc.key() == expected, GameError::PoolRecipientMismatch);
                let share = (pool_cut * e.held_seconds as u128 / denom) as u64;
                if share > 0 {
                    token_interface::transfer_checked(
                        CpiContext::new_with_signer(
                            ctx.accounts.token_program.to_account_info(),
                            TransferChecked {
                                from: ctx.accounts.vault.to_account_info(),
                                mint: ctx.accounts.token_mint.to_account_info(),
                                to: acc.to_account_info(),
                                authority: ctx.accounts.vault.to_account_info(),
                            },
                            signer_seeds,
                        ),
                        share,
                        decimals,
                    )?;
                    pool_distributed = pool_distributed.checked_add(share).unwrap();
                    emit!(HeldTimePoolPaid {
                        round: game.round,
                        player: e.player,
                        recipient_ata: expected,
                        amount: share,
                        held_seconds: e.held_seconds,
                    });
                }
            }
        }

        // Seed absorbs the remainder AFTER the pool loop: pot minus winner, burn,
        // and the actual distributed pool (undistributed pool + dust roll to seed).
        let seed_cut = vault_balance
            .checked_sub(winner_cut)
            .unwrap()
            .checked_sub(burn_cut)
            .unwrap()
            .checked_sub(pool_distributed)
            .unwrap();

        // Transfer winner_cut → winner ATA
        if winner_cut > 0 {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.token_mint.to_account_info(),
                        to: ctx.accounts.winner_token_account.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                winner_cut,
                decimals,
            )?;
            ctx.accounts.winner_token_account.reload()?;
        }

        // Transfer seed_cut → seed_vault (rolls into next round's opening pot)
        if seed_cut > 0 {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.token_mint.to_account_info(),
                        to: ctx.accounts.seed_vault.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                seed_cut,
                decimals,
            )?;
        }

        // Burn the burn_cut from the vault. The vault PDA is the token
        // account authority, so it can burn its own balance. Burning does
        // not require mint authority (the official mint has none).
        if burn_cut > 0 {
            token_interface::burn_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    BurnChecked {
                        mint: ctx.accounts.token_mint.to_account_info(),
                        from: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                burn_cut,
                decimals,
            )?;
        }

        ctx.accounts.seed_vault.reload()?;

        // Emit the post-settlement seed balance, not just this round's seed cut.
        emit!(RoundWon {
            winner: game.last_buyer,
            round: game.round,
            winner_payout: winner_cut,
            seed_amount: ctx.accounts.seed_vault.amount,
            total_entries: game.entry_count,
            final_pot: vault_balance,
            seed_cut,
            burn_cut,
        });

        // Reset state for next round
        game.round = game.round.checked_add(1).unwrap();
        game.is_active = false;
        game.deadline = 0;
        game.last_buyer = Pubkey::default();
        game.entry_count = 0;
        game.pot_amount = 0;
        game.seed_amount = ctx.accounts.seed_vault.amount;

        Ok(())
    }

    /// Rotates the operator keys used for future round starts.
    pub fn rotate_operators(
        ctx: Context<RotateOperators>,
        new_primary: Pubkey,
        new_backup: Pubkey,
        new_tertiary: Pubkey,
    ) -> Result<()> {
        require!(new_primary != Pubkey::default(), GameError::InvalidOperator);
        require!(new_backup != Pubkey::default(), GameError::InvalidOperator);
        require!(new_tertiary != Pubkey::default(), GameError::InvalidOperator);
        require!(new_primary != new_backup, GameError::InvalidOperator);
        require!(new_primary != new_tertiary, GameError::InvalidOperator);
        require!(new_backup != new_tertiary, GameError::InvalidOperator);

        let game = &mut ctx.accounts.game_state;
        require!(
            is_current_operator(game, &ctx.accounts.caller_one.key()),
            GameError::UnauthorizedOperatorRotation
        );
        require!(
            is_current_operator(game, &ctx.accounts.caller_two.key()),
            GameError::UnauthorizedOperatorRotation
        );
        require!(
            ctx.accounts.caller_one.key() != ctx.accounts.caller_two.key(),
            GameError::OperatorCosignersMustDiffer
        );

        game.operator_primary = new_primary;
        game.operator_backup = new_backup;
        game.operator_tertiary = new_tertiary;

        Ok(())
    }
}

// ── Account structs ─────────────────────────────────────────────────────────

#[derive(Accounts)]
pub struct InitializeGame<'info> {
    #[account(
        mut,
        constraint = is_authorized_operator(&authority.key()) @ GameError::UnauthorizedInitializer
    )]
    pub authority: Signer<'info>,

    #[account(
        constraint = token_mint.key() == OFFICIAL_MINT @ GameError::InvalidMint
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,

    #[account(
        init,
        payer = authority,
        space = 8 + GameState::INIT_SPACE,
        seeds = [b"game", token_mint.key().as_ref()],
        bump,
    )]
    pub game_state: Account<'info, GameState>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint,
        token::authority = vault,
        token::token_program = token_program,
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint,
        token::authority = seed_vault,
        token::token_program = token_program,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump,
    )]
    pub seed_vault: InterfaceAccount<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Interface<'info, TokenInterface>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub player: Signer<'info>,

    #[account(
        mut,
        seeds = [b"game", game_state.token_mint.as_ref()],
        bump = game_state.bump,
    )]
    pub game_state: Account<'info, GameState>,

    #[account(
        constraint = token_mint.key() == game_state.token_mint @ GameError::InvalidMint
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        constraint = player_token_account.owner == player.key() @ GameError::InvalidTokenAccountOwner,
        constraint = player_token_account.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub player_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump = game_state.vault_bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump = game_state.seed_vault_bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct StartRound<'info> {
    #[account(
        mut,
        constraint = caller.key() == game_state.operator_primary || caller.key() == game_state.operator_backup || caller.key() == game_state.operator_tertiary @ GameError::UnauthorizedRoundStarter
    )]
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [b"game", game_state.token_mint.as_ref()],
        bump = game_state.bump,
    )]
    pub game_state: Account<'info, GameState>,

    #[account(
        constraint = token_mint.key() == game_state.token_mint @ GameError::InvalidMint
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump = game_state.vault_bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump = game_state.seed_vault_bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init_if_needed,
        payer = caller,
        space = 8 + RoundStats::INIT_SPACE,
        seeds = [b"round_stats", game_state.key().as_ref()],
        bump,
    )]
    pub round_stats: Account<'info, RoundStats>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct EnterRound<'info> {
    #[account(mut)]
    pub player: Signer<'info>,

    #[account(
        mut,
        seeds = [b"game", game_state.token_mint.as_ref()],
        bump = game_state.bump,
    )]
    pub game_state: Account<'info, GameState>,

    #[account(
        constraint = token_mint.key() == game_state.token_mint @ GameError::InvalidMint
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        constraint = player_token_account.owner == player.key() @ GameError::InvalidTokenAccountOwner,
        constraint = player_token_account.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub player_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump = game_state.vault_bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"round_stats", game_state.key().as_ref()],
        bump = round_stats.bump,
        constraint = round_stats.round == game_state.round @ GameError::RoundStatsStale,
    )]
    pub round_stats: Account<'info, RoundStats>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct ClaimPot<'info> {
    #[account(mut)]
    pub caller: Signer<'info>,

    #[account(
        mut,
        seeds = [b"game", game_state.token_mint.as_ref()],
        bump = game_state.bump,
    )]
    pub game_state: Account<'info, GameState>,

    #[account(
        mut,
        constraint = token_mint.key() == game_state.token_mint @ GameError::InvalidMint
    )]
    pub token_mint: InterfaceAccount<'info, Mint>,

    /// CHECK: The winner's wallet. Validated via last_buyer constraint.
    #[account(
        constraint = winner.key() == game_state.last_buyer @ GameError::InvalidWinner
    )]
    pub winner: AccountInfo<'info>,

    // init_if_needed: the crank is permissionless, so if the winner closed
    // their ATA between entering and the deadline we still want claim_pot to
    // succeed. Cranker pays rent for the recreated ATA.
    //
    // associated_token::token_program is required because Token-2022 ATAs
    // derive from a different program than Token Classic. Without it, Anchor
    // would derive the classic ATA and the winner would receive funds at an
    // address they can't spend from.
    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = token_mint,
        associated_token::authority = winner,
        associated_token::token_program = token_program,
    )]
    pub winner_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump = game_state.vault_bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump = game_state.seed_vault_bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: address-pinned to the canonical RoundStats PDA.
    /// May be uninitialized or stale; the handler treats either as an empty board.
    #[account(
        seeds = [b"round_stats", game_state.key().as_ref()],
        bump,
    )]
    pub round_stats: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RotateOperators<'info> {
    #[account(mut)]
    pub caller_one: Signer<'info>,

    #[account(mut)]
    pub caller_two: Signer<'info>,

    #[account(
        mut,
        seeds = [b"game", game_state.token_mint.as_ref()],
        bump = game_state.bump,
    )]
    pub game_state: Account<'info, GameState>,
}

// ── State ───────────────────────────────────────────────────────────────────

#[account]
#[derive(InitSpace)]
pub struct GameState {
    pub token_mint: Pubkey, // 32
    pub vault: Pubkey,      // 32
    pub seed_vault: Pubkey, // 32
    pub last_buyer: Pubkey, // 32
    pub operator_primary: Pubkey, // 32
    pub operator_backup: Pubkey, // 32
    pub operator_tertiary: Pubkey, // 32
    pub deadline: i64,      // 8
    pub pot_amount: u64,    // 8
    pub seed_amount: u64,   // 8
    pub entry_count: u64,   // 8
    pub round: u64,         // 8
    pub min_buy: u64,       // 8
    pub is_active: bool,    // 1
    pub bump: u8,           // 1
    pub vault_bump: u8,     // 1
    pub seed_vault_bump: u8, // 1
}

#[account]
#[derive(InitSpace)]
pub struct RoundStats {
    pub round: u64,
    pub last_entry_ts: i64,
    pub top: [HeldEntry; MAX_HELD_SLOTS],
    pub bump: u8,
}

// ── Events ──────────────────────────────────────────────────────────────────

#[event]
pub struct KeyPurchased {
    pub player: Pubkey,
    pub round: u64,
    pub entry_count: u64,
    pub pot_amount: u64,
    pub seed_amount: u64,
    pub new_deadline: i64,
    pub timer_reset: i64,
}

#[event]
pub struct RoundWon {
    pub winner: Pubkey,
    pub round: u64,
    pub winner_payout: u64,
    pub seed_amount: u64,
    pub total_entries: u64,
    pub final_pot: u64,
    pub seed_cut: u64,
    pub burn_cut: u64,
}

#[event]
pub struct RoundStarted {
    pub round: u64,
    pub starting_pot_amount: u64,
    pub seed_vault_remaining: u64,
}

#[event]
pub struct HeldTimePoolPaid {
    pub round: u64,
    pub player: Pubkey,
    pub recipient_ata: Pubkey,
    pub amount: u64,
    pub held_seconds: u64,
}

// ── Errors ──────────────────────────────────────────────────────────────────

#[error_code]
pub enum GameError {
    #[msg("Invalid mint. must be the official $CATCOIN mint")]
    InvalidMint,
    #[msg("Unauthorized initializer")]
    UnauthorizedInitializer,
    #[msg("Unauthorized round starter")]
    UnauthorizedRoundStarter,
    #[msg("Unauthorized operator rotation")]
    UnauthorizedOperatorRotation,
    #[msg("Round is already active")]
    RoundAlreadyActive,
    #[msg("Round is not active")]
    RoundNotActive,
    #[msg("Round has expired")]
    RoundExpired,
    #[msg("Round has not expired yet")]
    RoundNotExpired,
    #[msg("No entries yet. deadline not set")]
    NoEntriesYet,
    #[msg("Insufficient seed to start round")]
    InsufficientSeedToStart,
    #[msg("Invalid amount. must be > 0")]
    InvalidAmount,
    #[msg("Invalid token account owner")]
    InvalidTokenAccountOwner,
    #[msg("Invalid token mint")]
    InvalidTokenMint,
    #[msg("Invalid vault account")]
    InvalidVault,
    #[msg("Invalid seed vault account")]
    InvalidSeedVault,
    #[msg("Invalid winner")]
    InvalidWinner,
    #[msg("Mint freeze authority must be disabled")]
    MintHasFreezeAuthority,
    #[msg("Mint authority must be disabled")]
    MintHasMintAuthority,
    #[msg("Mint decimals exceed the supported maximum")]
    UnsupportedMintDecimals,
    #[msg("Computed minimum buy is invalid")]
    InvalidMinBuy,
    #[msg("Vault balance must be greater than zero")]
    EmptyVault,
    #[msg("Invalid operator key")]
    InvalidOperator,
    #[msg("Operator cosigners must be two different current operators")]
    OperatorCosignersMustDiffer,
    #[msg("Token-2022 mint has unsupported transfer-affecting extensions")]
    UnsupportedMintExtension,
    #[msg("Wrong number of pool recipient accounts")]
    PoolRecipientCountMismatch,
    #[msg("Pool recipient is not the eligible holder's associated token account")]
    PoolRecipientMismatch,
    #[msg("RoundStats is stale (round mismatch)")]
    RoundStatsStale,
}

#[cfg(test)]
mod pacing_tests {
    use super::*;
    #[test]
    fn timer_hits_floor_at_entry_24() {
        assert_eq!(calc_time_extension(0), 180);        // no decay applied at entry 0
        assert!(calc_time_extension(1) < 180);
        // integer truncation compounds, so the floor arrives at entry 24
        assert!(calc_time_extension(23) > MIN_TIME_EXTENSION);
        assert_eq!(calc_time_extension(24), MIN_TIME_EXTENSION);
        assert_eq!(calc_time_extension(39), MIN_TIME_EXTENSION);
        assert_eq!(calc_time_extension(40), MIN_TIME_EXTENSION); // cap short-circuit
        assert_eq!(calc_time_extension(200), MIN_TIME_EXTENSION);
    }
    #[test]
    fn split_bps_sum_to_10000() {
        assert_eq!(WINNER_FEE_BPS as u32 + POOL_FEE_BPS as u32 + SEED_FEE_BPS as u32 + BURN_FEE_BPS as u32, 10000);
    }

    fn pk(n: u8) -> Pubkey { let mut b = [0u8; 32]; b[0] = n; Pubkey::new_from_array(b) }

    #[test]
    fn board_credit_accumulates_no_duplicates() {
        let mut top = [HeldEntry::default(); MAX_HELD_SLOTS];
        board_credit(&mut top, pk(1), 10);
        board_credit(&mut top, pk(1), 5);            // same player accumulates
        let count = top.iter().filter(|e| e.player == pk(1)).count();
        assert_eq!(count, 1);
        assert_eq!(top.iter().find(|e| e.player == pk(1)).unwrap().held_seconds, 15);
    }

    #[test]
    fn board_credit_keeps_largest_when_full() {
        let mut top = [HeldEntry::default(); MAX_HELD_SLOTS];
        for i in 1..=6u8 { board_credit(&mut top, pk(i), i as u64); } // 1..6 fill board
        board_credit(&mut top, pk(9), 100);          // beats smallest (1) -> replaces
        assert!(top.iter().any(|e| e.player == pk(9) && e.held_seconds == 100));
        assert!(!top.iter().any(|e| e.player == pk(1))); // pk(1) evicted
        board_credit(&mut top, pk(10), 1);           // does not beat smallest (2) -> dropped
        assert!(!top.iter().any(|e| e.player == pk(10)));
    }

    #[test]
    fn board_credit_evicts_by_canonical_held_then_pubkey_order() {
        // Fill all 6 slots with EQUAL held_seconds using pk(2..=7). Under the
        // canonical payout order (held DESC, pubkey ASC), the worst retained
        // slot among an all-tied board is the one with the LARGEST pubkey:
        // pk(7).
        let mut top = [HeldEntry::default(); MAX_HELD_SLOTS];
        for i in 2..=7u8 {
            board_credit(&mut top, pk(i), 10);
        }
        assert!(top.iter().all(|e| e.held_seconds == 10));
        assert!(top.iter().any(|e| e.player == pk(7)));

        // pk(1) ties on held_seconds but ranks BETTER than pk(7) (lower
        // pubkey) under the canonical order -> must evict pk(7), not be
        // dropped as a tie.
        board_credit(&mut top, pk(1), 10);
        assert!(
            top.iter().any(|e| e.player == pk(1) && e.held_seconds == 10),
            "tied-but-lower-pubkey newcomer must be inserted"
        );
        assert!(
            !top.iter().any(|e| e.player == pk(7)),
            "worst slot under canonical order (largest pubkey) must be evicted"
        );

        // pk(9) ties on held_seconds but ranks WORSE than every retained slot
        // (pk(1..=6), all with smaller pubkeys) -> must be dropped.
        board_credit(&mut top, pk(9), 10);
        assert!(
            !top.iter().any(|e| e.player == pk(9)),
            "tied-but-higher-pubkey newcomer must be dropped"
        );
        for i in 1..=6u8 {
            assert!(
                top.iter().any(|e| e.player == pk(i) && e.held_seconds == 10),
                "pk({i}) must still be retained"
            );
        }
    }

    #[test]
    fn eligible_top5_sorts_excludes_winner_and_ties_by_pubkey() {
        let mut top = [HeldEntry::default(); MAX_HELD_SLOTS];
        for i in 1..=6u8 { board_credit(&mut top, pk(i), 10); } // all tie at 10
        let winner = pk(3);
        let elig = eligible_top5(&top, winner);
        assert_eq!(elig.len(), 5);                    // 6 minus winner
        assert!(!elig.iter().any(|e| e.player == winner));
        // ties broken by pubkey asc -> pk(1),pk(2),pk(4),pk(5),pk(6)
        assert_eq!(elig[0].player, pk(1));
        assert_eq!(elig[4].player, pk(6));
    }

    #[test]
    fn eligible_top5_drops_zero_and_default() {
        let mut top = [HeldEntry::default(); MAX_HELD_SLOTS];
        board_credit(&mut top, pk(1), 5);
        let elig = eligible_top5(&top, Pubkey::default());
        assert_eq!(elig.len(), 1);                    // only pk(1); empty/zero slots excluded
    }
}
