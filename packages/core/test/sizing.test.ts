import { describe, expect, it } from 'vitest';
import { sizeBuy, sizeSell, type FollowerSizingContext } from '../src/sizing';

const base: FollowerSizingContext = {
  allocationUsd: 500,
  model: { kind: 'proportional' },
  maxTradeUsd: 1_000,
  minTradeUsd: 5,
  maxTokenExposurePct: 1,
  availableQuoteUsd: 500,
  currentTokenExposureUsd: 0,
};

describe('sizeBuy', () => {
  it('matches the product brief example: $1k of $10k → $50 of $500', () => {
    expect(sizeBuy({ creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 }, base)).toEqual({
      action: 'buy',
      usd: 50,
      rawUsd: 50,
      limitedBy: [],
    });
  });

  it('applies max trade amount', () => {
    const r = sizeBuy({ creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 }, { ...base, maxTradeUsd: 40 });
    expect(r).toMatchObject({ action: 'buy', usd: 40, limitedBy: ['max_trade'] });
  });

  it('caps by available balance', () => {
    const r = sizeBuy({ creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 }, { ...base, availableQuoteUsd: 20 });
    expect(r).toMatchObject({ action: 'buy', usd: 20, limitedBy: ['available_balance'] });
  });

  it('caps by remaining token exposure room', () => {
    const r = sizeBuy(
      { creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 },
      { ...base, maxTokenExposurePct: 0.2, currentTokenExposureUsd: 80 },
    );
    expect(r).toMatchObject({ action: 'buy', usd: 20, limitedBy: ['token_exposure'] });
  });

  it('skips (never rounds up) below the minimum', () => {
    const r = sizeBuy({ creatorTradeUsd: 50, creatorPortfolioUsd: 10_000 }, base); // $2.50
    expect(r).toEqual({ action: 'skip', reason: 'below_minimum', rawUsd: 2.5 });
  });

  it('reports exposure as the reason when exposure room is exhausted', () => {
    const r = sizeBuy(
      { creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 },
      { ...base, maxTokenExposurePct: 0.2, currentTokenExposureUsd: 100 },
    );
    expect(r).toMatchObject({ action: 'skip', reason: 'exposure_limit_reached' });
  });

  it('reports insufficient balance', () => {
    const r = sizeBuy({ creatorTradeUsd: 1_000, creatorPortfolioUsd: 10_000 }, { ...base, availableQuoteUsd: 1 });
    expect(r).toMatchObject({ action: 'skip', reason: 'insufficient_balance' });
  });

  it('refuses proportional sizing when creator portfolio is unknown', () => {
    expect(sizeBuy({ creatorTradeUsd: 100, creatorPortfolioUsd: null }, base)).toMatchObject({
      action: 'skip',
      reason: 'creator_portfolio_unknown',
    });
  });

  it('clamps creator fraction to 100%', () => {
    const r = sizeBuy({ creatorTradeUsd: 20_000, creatorPortfolioUsd: 10_000 }, base);
    expect(r).toMatchObject({ action: 'buy', usd: 500 });
  });

  it('supports fixed amount and fixed pct models', () => {
    expect(sizeBuy({ creatorTradeUsd: 1, creatorPortfolioUsd: null }, { ...base, model: { kind: 'fixed_amount', usd: 25 } }))
      .toMatchObject({ action: 'buy', usd: 25 });
    expect(sizeBuy({ creatorTradeUsd: 1, creatorPortfolioUsd: null }, { ...base, model: { kind: 'fixed_pct', pct: 0.1 } }))
      .toMatchObject({ action: 'buy', usd: 50 });
  });

  it('rejects invalid settings', () => {
    expect(sizeBuy({ creatorTradeUsd: 1, creatorPortfolioUsd: 1 }, { ...base, minTradeUsd: 2_000 })).toMatchObject({
      action: 'skip',
      reason: 'invalid_settings',
    });
  });
});

describe('sizeSell', () => {
  it('mirrors the fraction of position sold', () => {
    expect(sizeSell({ creatorQtySold: 250, creatorQtyBefore: 1_000 }, { followerQty: 40, priceUsd: 1, minTradeUsd: 5 }))
      .toEqual({ action: 'sell', qty: 10, fraction: 0.25, closesPosition: false });
  });

  it('treats a full creator exit as a full follower exit, even below the minimum', () => {
    expect(sizeSell({ creatorQtySold: 999.9, creatorQtyBefore: 1_000 }, { followerQty: 2, priceUsd: 1, minTradeUsd: 5 }))
      .toEqual({ action: 'sell', qty: 2, fraction: 1, closesPosition: true });
  });

  it('skips when follower holds nothing', () => {
    expect(sizeSell({ creatorQtySold: 1, creatorQtyBefore: 2 }, { followerQty: 0, priceUsd: 1, minTradeUsd: 5 }))
      .toEqual({ action: 'skip', reason: 'no_position' });
  });

  it('skips partial sells below the minimum', () => {
    expect(sizeSell({ creatorQtySold: 1, creatorQtyBefore: 10 }, { followerQty: 10, priceUsd: 1, minTradeUsd: 5 }))
      .toEqual({ action: 'skip', reason: 'below_minimum' });
  });
});
