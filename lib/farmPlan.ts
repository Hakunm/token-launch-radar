// Protocol-specific farm plan generator calibrated to chain gas economics,
// TVL pool dilution, protocol category mechanics, listing age, and sibling-token hygiene.

export interface FarmInput {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  peer_odds: number;
  sibling_token: { slug: string; symbol: string | null; name: string } | null;
}

export interface StructuredFarmStep {
  phase: string;
  action: string;
  cost: string;
  time: string;
  risk: string;
}

interface GasProfile {
  chain: string;
  tier: 'l1' | 'l2' | 'ultra-low';
  setupGasUsd: number;
  weeklyGasUsd: number;
  gasNote: string;
}

const ULTRA_LOW_CHAINS = new Set([
  'Solana', 'Sui', 'Aptos', 'Hyperliquid', 'Hyperliquid L1', 'TON', 'Tron',
  'Sei', 'Near', 'Starknet', 'Stellar', 'Cardano', 'Algorand', 'XRPL', 'Ripple', 'Movement', 'Plasma',
]);

const L2_CHAINS = new Set([
  'Arbitrum', 'Base', 'Optimism', 'Polygon', 'BSC', 'Binance', 'Avalanche', 'Linea',
  'Scroll', 'Sonic', 'Berachain', 'Blast', 'Mode', 'Mantle', 'ZKSync Era',
  'Unichain', 'Ink', 'Katana', 'Plume', 'Plume Mainnet', 'Gnosis', 'Celo',
  'Bob', 'BOB', 'Corn', 'Monad', 'Abstract', 'Story', 'Soneium', 'Taiko', 'Fraxtal',
]);

/** Picks the lowest-friction execution chain from the protocol's listed chains. */
export function selectExecutionChain(chains: readonly string[]): GasProfile {
  if (chains.length === 0) {
    return { chain: 'primary chain', tier: 'l2', setupGasUsd: 1.5, weeklyGasUsd: 0.4, gasNote: '~$1.50 setup gas' };
  }
  const ultra = chains.find((c) => ULTRA_LOW_CHAINS.has(c));
  if (ultra) {
    return { chain: ultra, tier: 'ultra-low', setupGasUsd: 0.05, weeklyGasUsd: 0.02, gasNote: '<$0.05 gas on ' + ultra };
  }
  const l2 = chains.find((c) => L2_CHAINS.has(c));
  if (l2) {
    return { chain: l2, tier: 'l2', setupGasUsd: 0.5, weeklyGasUsd: 0.25, gasNote: '~$0.50 gas on ' + l2 };
  }
  const primary = chains[0]!;
  if (primary === 'Ethereum') {
    return { chain: 'Ethereum', tier: 'l1', setupGasUsd: 14, weeklyGasUsd: 6, gasNote: '~$10–$18 L1 gas during off-peak UTC' };
  }
  return { chain: primary, tier: 'l2', setupGasUsd: 1.2, weeklyGasUsd: 0.5, gasNote: '~$1.20 gas on ' + primary };
}

/** TVL-dilution-calibrated capital sizing: larger pools require more principal to clear dust cutoffs. */
function recommendedCapital(tvlUsd: number, peerOdds: number): number {
  let base = 250;
  if (tvlUsd >= 1_000_000_000) base = 1000;
  else if (tvlUsd >= 250_000_000) base = 600;
  else if (tvlUsd >= 50_000_000) base = 400;
  else if (tvlUsd >= 15_000_000) base = 250;
  else base = 150;
  if (peerOdds < 0.3) base = Math.max(100, Math.round((base * 0.65) / 50) * 50);
  return base;
}

/** Holding window derived from listing age: younger protocols typically run longer multi-epoch points seasons. */
function recommendedHoldDays(ageDays: number | null): number {
  if (ageDays === null) return 45;
  if (ageDays < 120) return 75;
  if (ageDays < 300) return 60;
  if (ageDays < 600) return 45;
  return 30;
}

function fmtUsd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  return `$${Math.round(n).toLocaleString('en-US')}`;
}

const NON_EVM_CHAINS = new Set([
  'Solana', 'Sui', 'Aptos', 'TON', 'Tron', 'Near', 'Starknet', 'Stellar',
  'Cardano', 'Algorand', 'XRPL', 'Ripple', 'Bitcoin', 'Movement', 'Bittensor',
]);

function nativeAssetFor(chain: string): string {
  if (chain === 'Solana') return 'USDC or SOL';
  if (chain === 'Sui') return 'USDC or SUI';
  if (chain === 'Aptos') return 'USDC or APT';
  if (chain === 'TON') return 'USDT or TON';
  if (chain === 'Bitcoin') return 'BTC';
  return 'USDC or ETH';
}

function approvalLabelFor(chain: string): string {
  if (chain === 'Solana') return 'SPL token delegate authorities';
  if (NON_EVM_CHAINS.has(chain)) return `${chain} wallet permissions`;
  return 'ERC-20 token approvals';
}

function coreDepositStep(p: FarmInput, gas: GasProfile, cap: number): StructuredFarmStep {
  const cat = (p.category ?? '').toLowerCase();
  const asset = nativeAssetFor(gas.chain);
  const shareBps = (cap / Math.max(1, p.tvl_usd)) * 10000;
  const shareLabel = shareBps < 0.001 ? `${(shareBps * 1000).toFixed(2)} ppb` : `${shareBps.toFixed(4)} bps`;

  if (cat.includes('risk curator') || cat.includes('allocator')) {
    return {
      phase: 'Deploy Principal',
      action: `Deposit $${cap} ${asset} into ${p.name}'s highest-liquidity curated vault on ${gas.chain} (${shareLabel} of ${fmtUsd(p.tvl_usd)} TVL) and hold the receipt vault token directly in your wallet.`,
      cost: `$${cap} principal + ${gas.gasNote}`,
      time: '15 min setup',
      risk: 'Vault underlying lending bad debt & curator fee drag',
    };
  }
  if (cat.includes('dex') || cat.includes('liquidity')) {
    return {
      phase: 'Provide Liquidity',
      action: `Seed $${cap} into a correlated stable/blue-chip LP pair on ${p.name} (${gas.chain}) and execute 2 organic spot swaps to register both LP and trader volume.`,
      cost: `$${cap} principal + ~0.15% swap fee + ${gas.gasNote}`,
      time: '20 min setup',
      risk: 'Impermanent loss if pool range drifts; stick to tight correlated pairs',
    };
  }
  if (cat.includes('lend') || cat.includes('cdp')) {
    return {
      phase: 'Supply & Light Borrow',
      action: `Supply $${cap} USDC or blue-chip collateral into ${p.name} on ${gas.chain}, and optionally borrow <=25% LTV against it if the protocol weights borrow activity.`,
      cost: `$${cap} principal + borrow spread (~1–3% APR net) + ${gas.gasNote}`,
      time: '15 min setup',
      risk: 'Maintain health factor > 2.2 to avoid liquidation during volatility',
    };
  }
  if (cat.includes('derivative') || cat.includes('perpetual') || cat.includes('basis')) {
    return {
      phase: 'Delta-Neutral Margin',
      action: `Deposit $${cap} USDC margin into ${p.name} on ${gas.chain} and open a low-leverage (<=2x) hedged or funding-neutral position to accrue volume and open-interest epochs.`,
      cost: `$${cap} margin + ~0.06% taker/maker fees + ${gas.gasNote}`,
      time: '20 min setup',
      risk: 'Funding rate flips & liquidation; keep margin ratio conservative',
    };
  }
  if (cat.includes('rwa')) {
    return {
      phase: 'Mint Yield Asset',
      action: `Mint or subscribe to $${cap} of ${p.name}'s tokenized treasury/yield instrument on ${gas.chain} (complete KYC only if required by issuer) and hold in self-custody.`,
      cost: `$${cap} principal (earns underlying yield) + ${gas.gasNote}`,
      time: '20–30 min setup',
      risk: 'Redemption settlement lag (T+1 to T+5) & issuer compliance gating',
    };
  }
  if (cat.includes('prediction')) {
    return {
      phase: 'Active Market Positions',
      action: `Fund $${cap} USDC on ${p.name} (${gas.chain}) and place 3–5 small liquid limit orders across distinct resolving events to build authentic maker volume and realized P&L history.`,
      cost: `$${cap} working capital + ~0.5–1% bid-ask spread + ${gas.gasNote}`,
      time: '20 min setup',
      risk: 'Event outcome loss; diversify across near-even liquid markets or hedge',
    };
  }
  if (cat.includes('yield') || cat.includes('farm') || cat.includes('restak') || cat.includes('staking')) {
    return {
      phase: 'Stake & Accrue Receipt',
      action: `Deposit $${cap} into ${p.name}'s core strategy pool on ${gas.chain} (${shareLabel} of ${fmtUsd(p.tvl_usd)} TVL) and keep the yield-bearing receipt unstaked or in approved integrations.`,
      cost: `$${cap} principal + ${gas.gasNote}`,
      time: '15 min setup',
      risk: 'Unbonding/withdrawal queue delays and smart-contract composability risk',
    };
  }
  return {
    phase: 'Core Onchain Position',
    action: `Deposit $${cap} USDC into ${p.name}'s primary contract on ${gas.chain} (${shareLabel} of ${fmtUsd(p.tvl_usd)} TVL) and retain receipt tokens in the originating wallet.`,
    cost: `$${cap} principal + ${gas.gasNote}`,
    time: '15 min setup',
    risk: 'Smart-contract & withdrawal liquidity risk; cap single-protocol exposure',
  };
}

/** Builds 6 structured concrete steps for both the dashboard drawer and board.json. */
export function buildStructuredFarmPlan(p: FarmInput): {
  chain: string;
  capital_usd: number;
  hold_days: number;
  est_total_gas_usd: number;
  steps: StructuredFarmStep[];
} {
  const gas = selectExecutionChain(p.chains);
  const cap = recommendedCapital(p.tvl_usd, p.peer_odds);
  const hold = recommendedHoldDays(p.age_days);
  const weeks = Math.max(4, Math.round(hold / 7));
  const totalGas = Math.round((gas.setupGasUsd * 2 + gas.weeklyGasUsd * weeks) * 100) / 100;

  const diligenceStep: StructuredFarmStep = p.sibling_token
    ? {
        phase: 'Sibling-Token Check',
        action: `Verify ${p.name}'s official docs before funding: this snapshot already records sibling protocol ${p.sibling_token.name} (${p.sibling_token.symbol ?? p.sibling_token.slug}), so confirm whether points accrue a new token or distribute existing ${p.sibling_token.symbol ?? 'family'} incentives.`,
        cost: '$0 research check',
        time: '10 min before deposit',
        risk: 'Opportunity cost if no separate token launches for this product line',
      }
    : {
        phase: 'Isolate & Fund Wallet',
        action: `Create a dedicated hardware-backed or isolated farming wallet, fund $${cap} plus $${Math.max(5, Math.ceil(totalGas * 2))} native gas on ${gas.chain}, and avoid clustering transfers from other farming wallets.`,
        cost: `${gas.gasNote} to fund wallet`,
        time: '10 min one-time',
        risk: 'Anti-sybil cluster filters flag recycled funding addresses',
      };

  const weeklyCadence: StructuredFarmStep = {
    phase: 'Weekly Cadence',
    action:
      gas.tier === 'l1'
        ? `Batch one qualifying ${p.name} interaction every 2 weeks during weekend off-peak gas (<15 gwei) such as claiming yield, topping up $25, or casting a governance/epoch signal.`
        : `Perform one organic weekly transaction on ${p.name} (${gas.chain}) — swap, rebalance, compound, or add $20 — across at least ${Math.min(8, weeks)} distinct calendar weeks.`,
    cost: `~$${(gas.tier === 'l1' ? gas.weeklyGasUsd * 0.5 : gas.weeklyGasUsd).toFixed(2)}/wk gas (~$${totalGas.toFixed(2)} over ${hold}d)`,
    time: '5–10 min weekly',
    risk: 'Single-tx deposit-and-forget wallets often miss active-epoch multipliers',
  };

  const holdStep: StructuredFarmStep = {
    phase: 'Multi-Snapshot Hold',
    action: `Keep the $${cap} position open continuously for at least ${hold} days${p.change_7d !== null && p.change_7d < -10 ? ` while monitoring TVL outflows (${p.change_7d.toFixed(1)}% 7d)` : ''} so balances clear multiple unannounced retroactive snapshots.`,
    cost: `$${cap} locked capital (liquid exit anytime)`,
    time: `${hold} days elapsed`,
    risk:
      p.change_7d !== null && p.change_7d < -10
        ? 'Recent 7d TVL contraction; set a 15% TVL-drop alert to exit early'
        : 'Premature full withdrawal before snapshot date forfeits time-weighted points',
  };

  const claimStep: StructuredFarmStep = {
    phase: 'Verify & Claim',
    action: `Track ${p.name}'s official documentation and contract announcements for TGE or season end; simulate any claim transaction first and never approve unlimited token spend to unverified domains.`,
    cost: '$0 monitoring; ~$0.50–$6 claim gas at TGE',
    time: '10 min at epoch close',
    risk: 'Phishing claim drains; verify contract address against onchain deployments',
  };

  const unwindStep: StructuredFarmStep = {
    phase: 'Log & Unwind',
    action: `Record deposit tx hash, entry timestamp, principal ($${cap}), and gas spent ($${totalGas.toFixed(2)}) in a farm ledger; revoke unused ${approvalLabelFor(gas.chain)} on ${gas.chain} after unwinding.`,
    cost: `${gas.gasNote} for withdrawal & permission revoke`,
    time: '10 min at exit',
    risk: `Residual unlimited ${approvalLabelFor(gas.chain)} expose dormant wallets`,
  };

  return {
    chain: gas.chain,
    capital_usd: cap,
    hold_days: hold,
    est_total_gas_usd: totalGas,
    steps: [diligenceStep, coreDepositStep(p, gas, cap), weeklyCadence, holdStep, claimStep, unwindStep],
  };
}

/** Formats one structured step into the 20..600 char board.json string format. */
export function formatBoardStep(s: StructuredFarmStep): string {
  let text = `[${s.phase}] ${s.action} Cost: ${s.cost}. Time: ${s.time}. Risk: ${s.risk}.`;
  if (text.length > 596) text = `${text.slice(0, 593)}...`;
  return text;
}
