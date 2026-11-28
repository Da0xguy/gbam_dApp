//! gbam_treasury - NGN onramp/offramp treasury for Gbam (devnet).
//!
//! Paystack handles NGN payments/payouts off-chain and can never be verified
//! on-chain. This program trusts a restricted `settlement_authority` key that
//! the Gbam backend holds after it has verified Paystack events.
//!
//! Custody model: a program-controlled PDA vault (one ATA per approved mint,
//! owned by a vault-authority PDA). The program never mints stablecoins and
//! never stores bank details or customer PII.
//!
//! DEVNET ONLY. Mainnet requires independent review and a separate
//! deployment/configuration with keys held in an audited multisig.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{instruction::Instruction, program::invoke};
use anchor_spl::associated_token::{get_associated_token_address_with_program_id, AssociatedToken};
use anchor_spl::token_interface::{
    transfer_checked, TokenAccount, TokenInterface, TransferChecked,
};
use anchor_spl::{token::ID as TOKEN_ID, token_2022::ID as TOKEN_2022_ID};

declare_id!("BYD4yHtXREqoVtPc9rZYUG5azjY3f8YXwWjpafeMJjmd");

pub const CONFIG_SPACE: usize = 8 + 7 * 32 + 3 + 32; // 267
pub const ONRAMP_SPACE: usize = 8 + 160;
pub const OFFRAMP_SPACE: usize = 8 + 208;

#[program]
mod gbam_treasury {
    use super::*;

    /// 1. Admin-only initialization: create the config PDA and both vault
    /// ATAs. Mints arrive as accounts so their token programs are validated
    /// in the handler (SPL Token or Token-2022, 6 decimals).
    pub fn initialize(
        ctx: Context<Initialize>,
        instance_id: [u8; 32],
        settlement_authority: Pubkey,
        liquidity_recipient: Pubkey,
    ) -> Result<()> {
        let usdc_tp = ctx.accounts.usdc_token_program.key();
        let usdg_tp = ctx.accounts.usdg_token_program.key();
        require!(
            (usdc_tp == TOKEN_ID || usdc_tp == TOKEN_2022_ID)
                && (usdg_tp == TOKEN_ID || usdg_tp == TOKEN_2022_ID),
            GbamError::InvalidTokenProgram
        );
        require!(usdc_tp != usdg_tp, GbamError::InvalidTokenProgram);
        require!(mint_decimals(&ctx.accounts.usdc_mint)? == 6, GbamError::InvalidMintDecimals);
        require!(mint_decimals(&ctx.accounts.usdg_mint)? == 6, GbamError::InvalidMintDecimals);
        require!(
            ctx.accounts.usdc_mint.key() != ctx.accounts.usdg_mint.key(),
            GbamError::MintNotApproved
        );
        // Each mint must actually belong to its declared token program.
        require!(
            ctx.accounts.usdc_mint.to_account_info().owner == &usdc_tp,
            GbamError::InvalidTokenProgram
        );
        require!(
            ctx.accounts.usdg_mint.to_account_info().owner == &usdg_tp,
            GbamError::InvalidTokenProgram
        );
        require!(settlement_authority != Pubkey::default(), GbamError::Unauthorized);

        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.settlement_authority = settlement_authority;
        config.usdc_mint = ctx.accounts.usdc_mint.key();
        config.usdc_token_program = usdc_tp;
        config.usdg_mint = ctx.accounts.usdg_mint.key();
        config.usdg_token_program = usdg_tp;
        config.liquidity_recipient = liquidity_recipient;
        config.paused = false;
        config.bump = ctx.bumps.config;
        config.vault_authority_bump = ctx.bumps.vault_authority;
        config.instance_id = instance_id;

        // Create (idempotently) the vault ATA for each approved mint, owned
        // by the vault-authority PDA, under that mint's own token program.
        let vault_authority_key = ctx.accounts.vault_authority.key();
        for (mint_key, tp, vault) in [
            (ctx.accounts.usdc_mint.key(), usdc_tp, &ctx.accounts.usdc_vault),
            (ctx.accounts.usdg_mint.key(), usdg_tp, &ctx.accounts.usdg_vault),
        ] {
            let expected = get_associated_token_address_with_program_id(
                &vault_authority_key,
                &mint_key,
                &tp,
            );
            require!(vault.key() == expected, GbamError::InvalidVault);
            let create_ix = Instruction::new_with_bytes(
                ctx.accounts.associated_token_program.key(),
                &[1], // idempotent create
                vec![
                    AccountMeta::new(ctx.accounts.admin.key(), true),
                    AccountMeta::new(vault.key(), false),
                    AccountMeta::new_readonly(vault_authority_key, false),
                    AccountMeta::new_readonly(mint_key, false),
                    AccountMeta::new_readonly(system_program::ID, false),
                    AccountMeta::new_readonly(tp, false),
                ],
            );
            let (mint_info, tp_info) = if tp == usdc_tp {
                (
                    ctx.accounts.usdc_mint.to_account_info(),
                    ctx.accounts.usdc_token_program.to_account_info(),
                )
            } else {
                (
                    ctx.accounts.usdg_mint.to_account_info(),
                    ctx.accounts.usdg_token_program.to_account_info(),
                )
            };
            invoke(
                &create_ix,
                &[
                    ctx.accounts.admin.to_account_info(),
                    vault.to_account_info(),
                    ctx.accounts.vault_authority.to_account_info(),
                    mint_info,
                    ctx.accounts.system_program.to_account_info(),
                    tp_info,
                ],
            )?;
        }

        emit!(TreasuryInitialized {
            config: config.key(),
            admin: config.admin,
            settlement_authority,
            usdc_mint: config.usdc_mint,
            usdg_mint: config.usdg_mint,
            liquidity_recipient,
        });
        Ok(())
    }

    /// 2. Admin-only pause. Blocks new onramp releases and offramp deposits;
    /// existing receipts can still settle or refund.
    pub fn set_paused(ctx: Context<AdminOnly>, paused: bool) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.paused = paused;
        emit!(PauseChanged { config: config.key(), paused });
        Ok(())
    }

    /// 3. Admin-only settlement authority rotation.
    pub fn set_settlement_authority(ctx: Context<AdminOnly>, new_authority: Pubkey) -> Result<()> {
        require!(new_authority != Pubkey::default(), GbamError::Unauthorized);
        let config = &mut ctx.accounts.config;
        config.settlement_authority = new_authority;
        emit!(SettlementAuthorityChanged { config: config.key(), new_authority });
        Ok(())
    }

    /// 10. Admin-only liquidity recipient update.
    pub fn set_liquidity_recipient(ctx: Context<AdminOnly>, new_recipient: Pubkey) -> Result<()> {
        require!(new_recipient != Pubkey::default(), GbamError::Unauthorized);
        let config = &mut ctx.accounts.config;
        config.liquidity_recipient = new_recipient;
        emit!(LiquidityRecipientChanged { config: config.key(), new_recipient });
        Ok(())
    }

    /// 4. Settlement-authority-only. Create the unique onramp receipt and
    /// pay the beneficiary from the vault atomically.
    pub fn release_onramp(
        ctx: Context<ReleaseOnramp>,
        order_hash: [u8; 32],
        beneficiary: Pubkey,
        token_amount: u64,
        spread_amount: u64,
        ngn_amount_kobo: u64,
        quoted_rate_ngn_per_usd_x10_000: u64,
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.paused, GbamError::ProgramPaused);
        require!(token_amount > 0 && ngn_amount_kobo > 0, GbamError::ZeroAmount);
        require_mint(config, &ctx.accounts.mint, &ctx.accounts.token_program)?;
        require!(
            (*ctx.accounts.vault).owner == ctx.accounts.vault_authority.key()
                && (*ctx.accounts.vault).mint == ctx.accounts.mint.key(),
            GbamError::InvalidVault
        );
        require!(
            (*ctx.accounts.destination).owner == beneficiary,
            GbamError::InvalidDestination
        );
        require!(
            (*ctx.accounts.spread_destination).owner == ctx.accounts.settlement_authority.key(),
            GbamError::InvalidDestination
        );

        let mint_key = ctx.accounts.mint.key();
        let receipt = &mut ctx.accounts.receipt;
        receipt.order_hash = order_hash;
        receipt.beneficiary = beneficiary;
        receipt.mint = mint_key;
        receipt.token_amount = token_amount;
        receipt.spread_token_amount = spread_amount;
        receipt.ngn_amount_kobo = ngn_amount_kobo;
        receipt.quoted_rate_ngn_per_usd_x10_000 = quoted_rate_ngn_per_usd_x10_000;
        receipt.settled_at = Clock::get()?.unix_timestamp;
        receipt.bump = ctx.bumps.receipt;

        transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.destination.to_account_info(),
                    authority: ctx.accounts.vault_authority.to_account_info(),
                },
            )
            .with_signer(&[&[
                b"vault-authority",
                config.key().as_ref(),
                &[config.vault_authority_bump],
            ]]),
            token_amount,
            mint_decimals(&ctx.accounts.mint)?,
        )?;

        if spread_amount > 0 {
            transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.vault.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.spread_destination.to_account_info(),
                        authority: ctx.accounts.vault_authority.to_account_info(),
                    },
                )
                .with_signer(&[&[
                    b"vault-authority",
                    config.key().as_ref(),
                    &[config.vault_authority_bump],
                ]]),
                spread_amount,
                mint_decimals(&ctx.accounts.mint)?,
            )?;
        }

        emit!(OnrampReleased {
            config: config.key(),
            order_hash,
            beneficiary,
            mint: mint_key,
            token_amount,
            spread_token_amount: spread_amount,
            ngn_amount_kobo,
            quoted_rate_ngn_per_usd_x10_000,
        });
        Ok(())
    }

    /// 5. User-signed. Deposit the quoted stablecoin amount into the vault
    /// and create the unique offramp receipt atomically.
    pub fn open_offramp(
        ctx: Context<OpenOfframp>,
        order_hash: [u8; 32],
        token_amount: u64,
        ngn_amount_kobo: u64,
        destination_hash: [u8; 32],
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        require!(!config.paused, GbamError::ProgramPaused);
        require!(token_amount > 0 && ngn_amount_kobo > 0, GbamError::ZeroAmount);
        require!(destination_hash != [0u8; 32], GbamError::ZeroAmount);
        require_mint(config, &ctx.accounts.mint, &ctx.accounts.token_program)?;
        require!(
            (*ctx.accounts.vault).owner == ctx.accounts.vault_authority.key()
                && (*ctx.accounts.vault).mint == ctx.accounts.mint.key(),
            GbamError::InvalidVault
        );

        let mint_key = ctx.accounts.mint.key();
        let receipt = &mut ctx.accounts.receipt;
        receipt.order_hash = order_hash;
        receipt.owner = ctx.accounts.user.key();
        receipt.mint = mint_key;
        receipt.token_amount = token_amount;
        receipt.ngn_amount_kobo = ngn_amount_kobo;
        receipt.destination_hash = destination_hash;
        receipt.status = OfframpStatus::Pending as u8;
        receipt.created_at = Clock::get()?.unix_timestamp;
        receipt.updated_at = receipt.created_at;
        receipt.bump = ctx.bumps.receipt;

        transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.source.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.user.to_account_info(),
                },
            ),
            token_amount,
            mint_decimals(&ctx.accounts.mint)?,
        )?;

        emit!(OfframpOpened {
            config: config.key(),
            order_hash,
            owner: receipt.owner,
            mint: mint_key,
            token_amount,
            ngn_amount_kobo,
            destination_hash,
        });
        Ok(())
    }

    /// 6. Settlement-authority-only: Pending -> PayingOut before the backend
    /// calls Paystack.
    pub fn mark_offramp_paying(ctx: Context<OfframpState>, _order_hash: [u8; 32]) -> Result<()> {
        let receipt = &mut ctx.accounts.receipt;
        require!(
            receipt.status == OfframpStatus::Pending as u8,
            GbamError::InvalidStatusTransition
        );
        receipt.status = OfframpStatus::PayingOut as u8;
        receipt.updated_at = Clock::get()?.unix_timestamp;
        emit!(OfframpMarkedPaying {
            config: ctx.accounts.config.key(),
            order_hash: receipt.order_hash,
        });
        Ok(())
    }

    /// 7. Settlement-authority-only after verified Paystack payout success:
    /// PayingOut -> Settled. No tokens move.
    pub fn settle_offramp(ctx: Context<OfframpState>, _order_hash: [u8; 32]) -> Result<()> {
        let receipt = &mut ctx.accounts.receipt;
        require!(
            receipt.status == OfframpStatus::PayingOut as u8,
            GbamError::InvalidStatusTransition
        );
        receipt.status = OfframpStatus::Settled as u8;
        receipt.updated_at = Clock::get()?.unix_timestamp;
        emit!(OfframpSettled {
            config: ctx.accounts.config.key(),
            order_hash: receipt.order_hash,
        });
        Ok(())
    }

    /// 8. Settlement-authority-only after a verified final Paystack
    /// failure/reversal: PayingOut -> Refunded, tokens returned to owner.
    pub fn refund_offramp(ctx: Context<RefundOfframp>, _order_hash: [u8; 32]) -> Result<()> {
        let config = &ctx.accounts.config;
        let receipt = &mut ctx.accounts.receipt;
        require!(
            receipt.status == OfframpStatus::PayingOut as u8,
            GbamError::InvalidStatusTransition
        );
        require_mint(config, &ctx.accounts.mint, &ctx.accounts.token_program)?;
        require!(
            ctx.accounts.mint.key() == receipt.mint,
            GbamError::MintNotApproved
        );
        require!(
            (*ctx.accounts.vault).owner == ctx.accounts.vault_authority.key()
                && (*ctx.accounts.vault).mint == receipt.mint,
            GbamError::InvalidVault
        );

        transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.owner_ata.to_account_info(),
                    authority: ctx.accounts.vault_authority.to_account_info(),
                },
            )
            .with_signer(&[&[
                b"vault-authority",
                config.key().as_ref(),
                &[config.vault_authority_bump],
            ]]),
            receipt.token_amount,
            mint_decimals(&ctx.accounts.mint)?,
        )?;

        receipt.status = OfframpStatus::Refunded as u8;
        receipt.updated_at = Clock::get()?.unix_timestamp;
        emit!(OfframpRefunded {
            config: config.key(),
            order_hash: receipt.order_hash,
            owner: receipt.owner,
            token_amount: receipt.token_amount,
        });
        Ok(())
    }

    /// 9. Settlement-authority-only after Settled: move that receipt's exact
    /// token amount from the vault to the configured liquidity recipient and
    /// mark InventoryReleased. This is the only vault-drain path and it
    /// moves at most one settled receipt's amount.
    pub fn release_settled_offramp_inventory(
        ctx: Context<ReleaseInventory>,
        _order_hash: [u8; 32],
    ) -> Result<()> {
        let config = &ctx.accounts.config;
        let receipt = &ctx.accounts.receipt;
        require!(
            receipt.status == OfframpStatus::Settled as u8,
            GbamError::InvalidStatusTransition
        );
        require_mint(config, &ctx.accounts.mint, &ctx.accounts.token_program)?;
        require!(
            ctx.accounts.mint.key() == receipt.mint,
            GbamError::MintNotApproved
        );
        require!(
            (*ctx.accounts.vault).owner == ctx.accounts.vault_authority.key()
                && (*ctx.accounts.vault).mint == receipt.mint,
            GbamError::InvalidVault
        );

        let amount = receipt.token_amount;
        transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.recipient_ata.to_account_info(),
                    authority: ctx.accounts.vault_authority.to_account_info(),
                },
            )
            .with_signer(&[&[
                b"vault-authority",
                config.key().as_ref(),
                &[config.vault_authority_bump],
            ]]),
            amount,
            mint_decimals(&ctx.accounts.mint)?,
        )?;

        let receipt = &mut ctx.accounts.receipt;
        receipt.status = OfframpStatus::InventoryReleased as u8;
        receipt.updated_at = Clock::get()?.unix_timestamp;
        emit!(OfframpInventoryReleased {
            config: config.key(),
            order_hash: receipt.order_hash,
            recipient: config.liquidity_recipient,
            token_amount: amount,
        });
        Ok(())
    }
}

/// Reads `decimals` from a mint account. Byte 44 holds decimals in both the
/// legacy SPL Token and Token-2022 base mint layout (82-byte base state).
fn mint_decimals(mint: &UncheckedAccount) -> Result<u8> {
    let data = mint.try_borrow_data()?;
    if data.len() < 82 {
        return err!(GbamError::InvalidMintDecimals);
    }
    Ok(data[44])
}

/// Validates that `mint` is one of the configured mints with the configured
/// token program, and has 6 decimals.
fn require_mint(
    config: &TreasuryConfig,
    mint: &UncheckedAccount,
    token_program: &Interface<'_, TokenInterface>,
) -> Result<()> {
    require!(mint_decimals(mint)? == 6, GbamError::InvalidMintDecimals);
    let mint_key = mint.key();
    let tp_key = token_program.key();
    if mint_key == config.usdc_mint {
        require!(tp_key == config.usdc_token_program, GbamError::InvalidTokenProgram);
    } else if mint_key == config.usdg_mint {
        require!(tp_key == config.usdg_token_program, GbamError::InvalidTokenProgram);
    } else {
        return err!(GbamError::MintNotApproved);
    }
    Ok(())
}

#[derive(Accounts)]
#[instruction(instance_id: [u8; 32])]
pub struct Initialize<'info> {
    /// The deployer becomes the admin. Admin and settlement authority are
    /// separate keys by design; on mainnet both belong in a multisig.
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = CONFIG_SPACE,
        seeds = [b"treasury-config", instance_id.as_ref()],
        bump
    )]
    pub config: Box<Account<'info, TreasuryConfig>>,
    /// CHECK: vault-authority PDA; never holds lamports, only signs CPIs.
    #[account(
        seeds = [b"vault-authority", config.key().as_ref()],
        bump
    )]
    pub vault_authority: UncheckedAccount<'info>,
    /// CHECK: the vault authority's USDC ATA; verified against the derived
    /// ATA address and created by idempotent CPI in the handler.
    #[account(mut)]
    pub usdc_vault: UncheckedAccount<'info>,
    /// CHECK: the vault authority's USDG ATA; verified against the derived
    /// ATA address and created by idempotent CPI in the handler.
    #[account(mut)]
    pub usdg_vault: UncheckedAccount<'info>,
    /// CHECK: USDC mint; decimals and token program validated in handler.
    pub usdc_mint: UncheckedAccount<'info>,
    /// CHECK: USDG mint; decimals and token program validated in handler.
    pub usdg_mint: UncheckedAccount<'info>,
    pub usdc_token_program: Interface<'info, TokenInterface>,
    pub usdg_token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
    pub associated_token_program: Program<'info, AssociatedToken>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, has_one = admin)]
    pub config: Box<Account<'info, TreasuryConfig>>,
}

#[derive(Accounts)]
#[instruction(order_hash: [u8; 32])]
pub struct ReleaseOnramp<'info> {
    #[account(
        mut,
        constraint = settlement_authority.key() == config.settlement_authority @ GbamError::Unauthorized
    )]
    pub settlement_authority: Signer<'info>,
    #[account(mut)]
    pub config: Box<Account<'info, TreasuryConfig>>,
    /// CHECK: vault-authority PDA derived from the config.
    #[account(
        seeds = [b"vault-authority", config.key().as_ref()],
        bump,
        constraint = vault_authority.key() == (*vault).owner @ GbamError::InvalidVault
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = settlement_authority,
        space = ONRAMP_SPACE,
        seeds = [b"onramp", config.key().as_ref(), order_hash.as_ref()],
        bump
    )]
    pub receipt: Box<Account<'info, OnRampReceipt>>,
    #[account(mut, token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = mint.key(),
        token::token_program = token_program
    )]
    pub destination: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = mint.key(),
        token::token_program = token_program,
        constraint = spread_destination.owner == settlement_authority.key() @ GbamError::InvalidDestination
    )]
    pub spread_destination: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: mint; validated against the config in the handler.
    pub mint: UncheckedAccount<'info>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_hash: [u8; 32])]
pub struct OpenOfframp<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub config: Box<Account<'info, TreasuryConfig>>,
    /// CHECK: vault-authority PDA derived from the config.
    #[account(
        seeds = [b"vault-authority", config.key().as_ref()],
        bump,
        constraint = vault_authority.key() == (*vault).owner @ GbamError::InvalidVault
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        init,
        payer = user,
        space = OFFRAMP_SPACE,
        seeds = [b"offramp", config.key().as_ref(), order_hash.as_ref()],
        bump
    )]
    pub receipt: Box<Account<'info, OffRampReceipt>>,
    #[account(
        mut,
        token::mint = mint.key(),
        token::token_program = token_program,
        constraint = (*source).owner == user.key() @ GbamError::InvalidDestination
    )]
    pub source: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: mint; validated against the config in the handler.
    pub mint: UncheckedAccount<'info>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_hash: [u8; 32])]
pub struct OfframpState<'info> {
    #[account(constraint = settlement_authority.key() == config.settlement_authority @ GbamError::Unauthorized)]
    pub settlement_authority: Signer<'info>,
    #[account(mut)]
    pub config: Box<Account<'info, TreasuryConfig>>,
    #[account(
        mut,
        seeds = [b"offramp", config.key().as_ref(), order_hash.as_ref()],
        bump
    )]
    pub receipt: Box<Account<'info, OffRampReceipt>>,
}

#[derive(Accounts)]
#[instruction(order_hash: [u8; 32])]
pub struct RefundOfframp<'info> {
    #[account(constraint = settlement_authority.key() == config.settlement_authority @ GbamError::Unauthorized)]
    pub settlement_authority: Signer<'info>,
    #[account(mut)]
    pub config: Box<Account<'info, TreasuryConfig>>,
    /// CHECK: vault-authority PDA derived from the config.
    #[account(
        seeds = [b"vault-authority", config.key().as_ref()],
        bump,
        constraint = vault_authority.key() == (*vault).owner @ GbamError::InvalidVault
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"offramp", config.key().as_ref(), order_hash.as_ref()],
        bump
    )]
    pub receipt: Box<Account<'info, OffRampReceipt>>,
    #[account(mut, token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = mint.key(),
        token::token_program = token_program,
        constraint = (*owner_ata).owner == receipt.owner @ GbamError::InvalidDestination
    )]
    pub owner_ata: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: mint; validated against the config in the handler.
    pub mint: UncheckedAccount<'info>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(order_hash: [u8; 32])]
pub struct ReleaseInventory<'info> {
    #[account(constraint = settlement_authority.key() == config.settlement_authority @ GbamError::Unauthorized)]
    pub settlement_authority: Signer<'info>,
    #[account(mut)]
    pub config: Box<Account<'info, TreasuryConfig>>,
    /// CHECK: vault-authority PDA derived from the config.
    #[account(
        seeds = [b"vault-authority", config.key().as_ref()],
        bump,
        constraint = vault_authority.key() == (*vault).owner @ GbamError::InvalidVault
    )]
    pub vault_authority: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"offramp", config.key().as_ref(), order_hash.as_ref()],
        bump
    )]
    pub receipt: Box<Account<'info, OffRampReceipt>>,
    #[account(mut, token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        token::mint = mint.key(),
        token::token_program = token_program,
        constraint = (*recipient_ata).owner == config.liquidity_recipient @ GbamError::InvalidDestination
    )]
    pub recipient_ata: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: mint; validated against the config in the handler.
    pub mint: UncheckedAccount<'info>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[account]
pub struct TreasuryConfig {
    pub admin: Pubkey,
    pub settlement_authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdc_token_program: Pubkey,
    pub usdg_mint: Pubkey,
    pub usdg_token_program: Pubkey,
    /// Approved destination for settled offramp inventory when moved to an
    /// off-chain liquidity provider.
    pub liquidity_recipient: Pubkey,
    pub paused: bool,
    pub bump: u8,
    pub vault_authority_bump: u8,
    pub instance_id: [u8; 32],
}

#[account]
pub struct OnRampReceipt {
    /// Hash of the app order ID / Paystack reference. Never the full
    /// reference or any customer PII.
    pub order_hash: [u8; 32],
    pub beneficiary: Pubkey,
    pub mint: Pubkey,
    /// Base units.
    pub token_amount: u64,
    pub spread_token_amount: u64,
    /// NGN amount in kobo.
    pub ngn_amount_kobo: u64,
    /// NGN per USD, scaled by 10_000 (e.g. 1_500 NGN/USD = 15_000_000).
    pub quoted_rate_ngn_per_usd_x10_000: u64,
    pub settled_at: i64,
    pub bump: u8,
}

#[account]
pub struct OffRampReceipt {
    pub order_hash: [u8; 32],
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub token_amount: u64,
    pub ngn_amount_kobo: u64,
    /// Commitment to the bank destination/order. No account number or name.
    pub destination_hash: [u8; 32],
    /// One of OfframpStatus as u8.
    pub status: u8,
    pub created_at: i64,
    pub updated_at: i64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq)]
#[borsh(use_discriminant = false)]
#[repr(u8)]
pub enum OfframpStatus {
    Pending = 0,
    PayingOut = 1,
    Settled = 2,
    Refunded = 3,
    InventoryReleased = 4,
}

#[event]
pub struct TreasuryInitialized {
    pub config: Pubkey,
    pub admin: Pubkey,
    pub settlement_authority: Pubkey,
    pub usdc_mint: Pubkey,
    pub usdg_mint: Pubkey,
    pub liquidity_recipient: Pubkey,
}

#[event]
pub struct PauseChanged {
    pub config: Pubkey,
    pub paused: bool,
}

#[event]
pub struct SettlementAuthorityChanged {
    pub config: Pubkey,
    pub new_authority: Pubkey,
}

#[event]
pub struct LiquidityRecipientChanged {
    pub config: Pubkey,
    pub new_recipient: Pubkey,
}

#[event]
pub struct OnrampReleased {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
    pub beneficiary: Pubkey,
    pub mint: Pubkey,
    pub token_amount: u64,
    pub spread_token_amount: u64,
    pub ngn_amount_kobo: u64,
    pub quoted_rate_ngn_per_usd_x10_000: u64,
}

#[event]
pub struct OfframpOpened {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
    pub owner: Pubkey,
    pub mint: Pubkey,
    pub token_amount: u64,
    pub ngn_amount_kobo: u64,
    pub destination_hash: [u8; 32],
}

#[event]
pub struct OfframpMarkedPaying {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
}

#[event]
pub struct OfframpSettled {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
}

#[event]
pub struct OfframpRefunded {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
    pub owner: Pubkey,
    pub token_amount: u64,
}

#[event]
pub struct OfframpInventoryReleased {
    pub config: Pubkey,
    pub order_hash: [u8; 32],
    pub recipient: Pubkey,
    pub token_amount: u64,
}

#[error_code]
pub enum GbamError {
    #[msg("Caller is not authorized for this instruction")]
    Unauthorized,
    #[msg("Program is paused for new onramps and cashout deposits")]
    ProgramPaused,
    #[msg("Mint is not one of the configured USDC/USDG mints")]
    MintNotApproved,
    #[msg("Configured mint must have 6 decimals")]
    InvalidMintDecimals,
    #[msg("Token program does not match the configured one for this mint")]
    InvalidTokenProgram,
    #[msg("Amount and NGN value must be greater than zero")]
    ZeroAmount,
    #[msg("Vault account does not match the program-controlled vault")]
    InvalidVault,
    #[msg("Destination token account does not match the expected owner/mint")]
    InvalidDestination,
    #[msg("Receipt status does not allow this transition")]
    InvalidStatusTransition,
}
