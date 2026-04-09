use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{self, Burn, Mint, Token, TokenAccount, Transfer},
};

declare_id!("9MNaoNo24VQjZ91npk8jzHaGqBRF8aXcxgZkYKwTX286");

// ── Hardcoded constants (immutable by design) ───────────────────────────────

/// Official $CAT mint for this deployment.
#[cfg(not(feature = "testing"))]
const OFFICIAL_MINT: Pubkey = pubkey!("HzrKQBgrAXyhNAs8Tgy4ZjvHoE9DKPaYw96zZkUpYwav");
#[cfg(feature = "testing")]
const OFFICIAL_MINT: Pubkey = pubkey!("CM4Xh7XWb1dQY2BRYpb8qiiR4UsH6wVrsPJfnJNWTWr5");

/// Initializer authority — only this key can call initialize_game.
#[cfg(not(feature = "testing"))]
const INITIALIZER_AUTHORITY: Pubkey = pubkey!("FGDe3SYWcRNHVtqZ84guoUmP5EJesXpJeQitNv5FQKK5");
#[cfg(feature = "testing")]
const INITIALIZER_AUTHORITY: Pubkey = pubkey!("D2rG3SRhWjYRebELGqe5qYSqREGQi5T9qG2s5u4yX6KY");

// Fee splits (basis points, must sum to 10000)
// No house fee — deflationary model: 5% burned permanently each round
const WINNER_FEE_BPS: u16 = 9000; // 90%
const SEED_FEE_BPS: u16 = 500;    // 5%
const BURN_FEE_BPS: u16 = 500;    // 5% — permanently removed from supply

// Timer constants
const BASE_TIME_EXTENSION: i64 = 600;  // 10 minutes
const MIN_TIME_EXTENSION: i64 = 30;    // 30 seconds
const DECAY_RATE_BPS: u16 = 200;       // 2% decay per entry

// Compile-time assertions on invariants
const _: () = assert!(WINNER_FEE_BPS + SEED_FEE_BPS + BURN_FEE_BPS == 10000);
const _: () = assert!(BASE_TIME_EXTENSION > 0);
const _: () = assert!(MIN_TIME_EXTENSION > 0);
const _: () = assert!(BASE_TIME_EXTENSION >= MIN_TIME_EXTENSION);
const _: () = assert!(DECAY_RATE_BPS > 0);
const _: () = assert!((DECAY_RATE_BPS as u16) < 10000);

// ── Timer decay ─────────────────────────────────────────────────────────────

/// Computes the countdown timer reset for the given entry count.
/// Uses iterative integer math to avoid overflow.
pub fn calc_time_extension(entries: u64) -> i64 {
    if entries >= 150 {
        return MIN_TIME_EXTENSION;
    }
    let mut result: u128 = BASE_TIME_EXTENSION as u128;
    let multiplier: u128 = 10000 - DECAY_RATE_BPS as u128;
    for _ in 0..entries {
        result = result * multiplier / 10000;
    }
    std::cmp::max(MIN_TIME_EXTENSION, result as i64)
}

// ── Program ─────────────────────────────────────────────────────────────────

#[program]
pub mod last_cat_standing {
    use super::*;

    /// One-time initialization. Creates the canonical GameState PDA, vault, and seed_vault.
    pub fn initialize_game(ctx: Context<InitializeGame>) -> Result<()> {
        let mint = &ctx.accounts.token_mint;
        let game = &mut ctx.accounts.game_state;

        game.authority = ctx.accounts.authority.key();
        game.token_mint = mint.key();
        game.token_decimals = mint.decimals;
        game.vault = ctx.accounts.vault.key();
        game.seed_vault = ctx.accounts.seed_vault.key();
        game.last_buyer = Pubkey::default();
        game.deadline = 0;
        game.pot_amount = 0;
        game.seed_amount = 0;
        game.entry_count = 0;
        game.round = 1;
        game.min_buy = 1000u64
            .checked_mul(10u64.checked_pow(mint.decimals as u32).unwrap())
            .unwrap();
        game.is_active = false;
        game.bump = ctx.bumps.game_state;

        Ok(())
    }

    /// Deposits $CAT tokens. Routes to seed_vault (between rounds) or vault (mid-round).
    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, GameError::InvalidAmount);

        let game = &mut ctx.accounts.game_state;

        if game.is_active {
            // Mid-round: deposit goes to active vault (pot boost)
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.player_token_account.to_account_info(),
                        to: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.player.to_account_info(),
                    },
                ),
                amount,
            )?;
            ctx.accounts.vault.reload()?;
            game.pot_amount = ctx.accounts.vault.amount;
        } else {
            // Between rounds: deposit goes to seed_vault
            token::transfer(
                CpiContext::new(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.player_token_account.to_account_info(),
                        to: ctx.accounts.seed_vault.to_account_info(),
                        authority: ctx.accounts.player.to_account_info(),
                    },
                ),
                amount,
            )?;
            ctx.accounts.seed_vault.reload()?;
            game.seed_amount = ctx.accounts.seed_vault.amount;
        }

        Ok(())
    }

    /// Starts a new round. Moves seed_vault balance → vault. Permissionless.
    pub fn start_round(ctx: Context<StartRound>) -> Result<()> {
        let game = &mut ctx.accounts.game_state;

        require!(!game.is_active, GameError::RoundAlreadyActive);

        ctx.accounts.seed_vault.reload()?;
        require!(
            ctx.accounts.seed_vault.amount >= game.min_buy,
            GameError::InsufficientSeedToStart
        );

        let game_state_key = game.key();
        let seeds = &[
            b"seed_vault".as_ref(),
            game_state_key.as_ref(),
            &[ctx.bumps.seed_vault],
        ];
        let signer_seeds = &[&seeds[..]];

        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.seed_vault.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.seed_vault.to_account_info(),
                },
                signer_seeds,
            ),
            ctx.accounts.seed_vault.amount,
        )?;

        ctx.accounts.vault.reload()?;
        ctx.accounts.seed_vault.reload()?;

        game.is_active = true;
        game.deadline = 0;
        game.entry_count = 0;
        game.last_buyer = Pubkey::default();
        game.pot_amount = ctx.accounts.vault.amount;
        game.seed_amount = ctx.accounts.seed_vault.amount;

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

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.player_token_account.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.player.to_account_info(),
                },
            ),
            game.min_buy,
        )?;

        game.last_buyer = ctx.accounts.player.key();
        game.entry_count = game.entry_count.checked_add(1).unwrap();

        ctx.accounts.vault.reload()?;
        game.pot_amount = ctx.accounts.vault.amount;

        let timer_reset = if game.deadline == 0 {
            BASE_TIME_EXTENSION
        } else {
            calc_time_extension(game.entry_count)
        };
        game.deadline = now.checked_add(timer_reset).unwrap();

        emit!(KeyPurchased {
            player: ctx.accounts.player.key(),
            round: game.round,
            entry_count: game.entry_count,
            pot_amount: game.pot_amount,
            seed_amount: game.seed_amount,
            new_deadline: game.deadline,
            timer_reset,
        });

        Ok(())
    }

    /// Claims the pot after the timer expires. Permissionless — anyone can crank.
    /// Pays 90% to winner, 5% to seed_vault, 5% burned permanently.
    pub fn claim_pot(ctx: Context<ClaimPot>) -> Result<()> {
        let game = &mut ctx.accounts.game_state;
        let clock = Clock::get()?;
        let now = clock.unix_timestamp;

        require!(game.is_active, GameError::RoundNotActive);
        require!(game.deadline > 0, GameError::NoEntriesYet);
        require!(game.deadline < now, GameError::RoundNotExpired);

        // Read live vault balance — source of truth
        ctx.accounts.vault.reload()?;
        let vault_balance = ctx.accounts.vault.amount;

        // Compute splits from live balance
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
        // Seed absorbs rounding dust — no tokens stuck in vault
        let seed_cut = vault_balance
            .checked_sub(winner_cut)
            .unwrap()
            .checked_sub(burn_cut)
            .unwrap();

        let game_state_key = game.key();
        let vault_seeds = &[
            b"vault".as_ref(),
            game_state_key.as_ref(),
            &[ctx.bumps.vault],
        ];
        let signer_seeds = &[&vault_seeds[..]];

        // Transfer winner_cut → winner ATA
        if winner_cut > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.vault.to_account_info(),
                        to: ctx.accounts.winner_token_account.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                winner_cut,
            )?;
        }

        // Burn 5% permanently — reduces total $CAT supply
        if burn_cut > 0 {
            token::burn(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Burn {
                        mint: ctx.accounts.token_mint.to_account_info(),
                        from: ctx.accounts.vault.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                burn_cut,
            )?;
        }

        // Transfer seed_cut → seed_vault
        if seed_cut > 0 {
            token::transfer(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.to_account_info(),
                    Transfer {
                        from: ctx.accounts.vault.to_account_info(),
                        to: ctx.accounts.seed_vault.to_account_info(),
                        authority: ctx.accounts.vault.to_account_info(),
                    },
                    signer_seeds,
                ),
                seed_cut,
            )?;
        }

        // Emit event
        emit!(RoundWon {
            winner: game.last_buyer,
            round: game.round,
            winner_payout: winner_cut,
            burned: burn_cut,
            seed_amount: seed_cut,
            total_entries: game.entry_count,
        });

        // Refresh balances
        ctx.accounts.seed_vault.reload()?;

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
}

// ── Account structs ─────────────────────────────────────────────────────────

#[derive(Accounts)]
pub struct InitializeGame<'info> {
    #[account(
        mut,
        constraint = authority.key() == INITIALIZER_AUTHORITY @ GameError::UnauthorizedInitializer
    )]
    pub authority: Signer<'info>,

    #[account(
        constraint = token_mint.key() == OFFICIAL_MINT @ GameError::InvalidMint
    )]
    pub token_mint: Account<'info, Mint>,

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
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        init,
        payer = authority,
        token::mint = token_mint,
        token::authority = seed_vault,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump,
    )]
    pub seed_vault: Account<'info, TokenAccount>,

    pub system_program: Program<'info, System>,
    pub token_program: Program<'info, Token>,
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
    pub token_mint: Account<'info, Mint>,

    #[account(
        mut,
        constraint = player_token_account.owner == player.key() @ GameError::InvalidTokenAccountOwner,
        constraint = player_token_account.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub player_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct StartRound<'info> {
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
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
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
        mut,
        constraint = player_token_account.owner == player.key() @ GameError::InvalidTokenAccountOwner,
        constraint = player_token_account.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub player_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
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
    pub token_mint: Account<'info, Mint>,

    /// CHECK: The winner's wallet. Validated via last_buyer constraint.
    #[account(
        constraint = winner.key() == game_state.last_buyer @ GameError::InvalidWinner
    )]
    pub winner: AccountInfo<'info>,

    #[account(
        init_if_needed,
        payer = caller,
        associated_token::mint = token_mint,
        associated_token::authority = winner,
    )]
    pub winner_token_account: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"vault", game_state.key().as_ref()],
        bump,
        constraint = vault.key() == game_state.vault @ GameError::InvalidVault,
        constraint = vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub vault: Account<'info, TokenAccount>,

    #[account(
        mut,
        seeds = [b"seed_vault", game_state.key().as_ref()],
        bump,
        constraint = seed_vault.key() == game_state.seed_vault @ GameError::InvalidSeedVault,
        constraint = seed_vault.mint == game_state.token_mint @ GameError::InvalidTokenMint,
    )]
    pub seed_vault: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

// ── State ───────────────────────────────────────────────────────────────────

#[account]
#[derive(InitSpace)]
pub struct GameState {
    pub authority: Pubkey,       // 32
    pub token_mint: Pubkey,      // 32
    pub token_decimals: u8,      // 1
    pub vault: Pubkey,           // 32
    pub seed_vault: Pubkey,      // 32
    pub last_buyer: Pubkey,      // 32
    pub deadline: i64,           // 8
    pub pot_amount: u64,         // 8
    pub seed_amount: u64,        // 8
    pub entry_count: u64,        // 8
    pub round: u64,              // 8
    pub min_buy: u64,            // 8
    pub is_active: bool,         // 1
    pub bump: u8,                // 1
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
    pub burned: u64,
    pub seed_amount: u64,
    pub total_entries: u64,
}

// ── Errors ──────────────────────────────────────────────────────────────────

#[error_code]
pub enum GameError {
    #[msg("Invalid mint — must be the official $CAT mint")]
    InvalidMint,
    #[msg("Unauthorized initializer")]
    UnauthorizedInitializer,
    #[msg("Round is already active")]
    RoundAlreadyActive,
    #[msg("Round is not active")]
    RoundNotActive,
    #[msg("Round has expired")]
    RoundExpired,
    #[msg("Round has not expired yet")]
    RoundNotExpired,
    #[msg("No entries yet — deadline not set")]
    NoEntriesYet,
    #[msg("Insufficient seed to start round")]
    InsufficientSeedToStart,
    #[msg("Invalid amount — must be > 0")]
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
}
