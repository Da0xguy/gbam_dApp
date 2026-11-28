//! gbam_treasury - shared state, account contexts, events, errors, helpers.
//! Paystack handles NGN payments/payouts off-chain and can never be verified
//! on-chain. This program trusts a restricted `settlement_authority` key that
//! the Gbam backend holds after it has verified Paystack events.
//!
//! DEVNET ONLY. Mainnet requires independent review and a separate
//! deployment/configuration with keys held in an audited multisig.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::Instruction, program::invoke, system_program,
};
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_interface::{
    transfer_checked, TokenAccount, TokenInterface, TransferChecked,
};

pub const CONFIG_SPACE: usize = 8 + 7 * 32 + 3 + 32; // 267
pub const ONRAMP_SPACE: usize = 8 + 160;
pub const OFFRAMP_SPACE: usize = 8 + 208;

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

/// Reads `decimals` from a mint account. Byte 44 holds decimals in both the
/// legacy SPL Token and Token-2022 base mint layout (82-byte base state).
pub fn mint_decimals(mint: &UncheckedAccount) -> Result<u8> {
    let data = mint.try_borrow_data()?;
    if data.len() < 82 {
        return err!(GbamError::InvalidMintDecimals);
    }
    Ok(data[44])
}

/// Validates that `mint` is one of the configured mints with the configured
/// token program, and has 6 decimals.
pub fn require_mint(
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

pub fn require_vault(
    vault: &InterfaceAccount<'_, TokenAccount>,
    vault_authority: &UncheckedAccount<'_>,
    mint_key: Pubkey,
) -> Result<()> {
    require!(
        vault.owner == vault_authority.key() && vault.mint == mint_key,
        GbamError::InvalidVault
    );
    Ok(())
}

/// Vault -> destination transfer signed by the vault-authority PDA.
pub fn vault_transfer<'info>(
    token_program: &Interface<'info, TokenInterface>,
    vault: &InterfaceAccount<'info, TokenAccount>,
    mint: &UncheckedAccount<'info>,
    to: &InterfaceAccount<'info, TokenAccount>,
    vault_authority: &UncheckedAccount<'info>,
    config: &TreasuryConfig,
    amount: u64,
) -> Result<()> {
    let seeds = [&[
        b"vault-authority" as &[u8],
        config.key().as_ref(),
        &[config.vault_authority_bump],
    ]];
    transfer_checked(
        CpiContext::new(
            token_program.key(),
            TransferChecked {
                from: vault.to_account_info(),
                mint: mint.to_account_info(),
                to: to.to_account_info(),
                authority: vault_authority.to_account_info(),
            },
        )
        .with_signer(&seeds),
        amount,
        mint_decimals(mint)?,
    )
}

/// User -> vault transfer signed by the user.
pub fn user_transfer<'info>(
    token_program: &Interface<'info, TokenInterface>,
    from: &InterfaceAccount<'info, TokenAccount>,
    mint: &UncheckedAccount<'info>,
    to: &InterfaceAccount<'info, TokenAccount>,
    authority: &Signer<'info>,
    amount: u64,
) -> Result<()> {
    transfer_checked(
        CpiContext::new(
            token_program.key(),
            TransferChecked {
                from: from.to_account_info(),
                mint: mint.to_account_info(),
                to: to.to_account_info(),
                authority: authority.to_account_info(),
            },
        ),
        amount,
        mint_decimals(mint)?,
    )
}

/// Creates (idempotently) the vault ATA owned by the vault-authority PDA.
#[allow(clippy::too_many_arguments)]
pub fn create_vault_ata<'info>(
    admin: &Signer<'info>,
    vault: &UncheckedAccount<'info>,
    vault_authority: &UncheckedAccount<'info>,
    mint: &UncheckedAccount<'info>,
    expected: Pubkey,
    token_program_id: Pubkey,
    token_program_info: AccountInfo<'info>,
    ata_program: &Program<'info, AssociatedToken>,
    system_program: &Program<'info, System>,
) -> Result<()> {
    require!(vault.key() == expected, GbamError::InvalidVault);
    let ix = Instruction::new_with_bytes(
        ata_program.key(),
        &[1], // create_idempotent
        vec![
            AccountMeta::new(admin.key(), true),
            AccountMeta::new(vault.key(), false),
            AccountMeta::new_readonly(vault_authority.key(), false),
            AccountMeta::new_readonly(mint.key(), false),
            AccountMeta::new_readonly(system_program::ID, false),
            AccountMeta::new_readonly(token_program_id, false),
        ],
    );
    invoke(
        &ix,
        &[
            admin.to_account_info(),
            vault.to_account_info(),
            vault_authority.to_account_info(),
            mint.to_account_info(),
            system_program.to_account_info(),
            token_program_info,
        ],
    )?;
    Ok(())
}

// ---------------- events ----------------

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
