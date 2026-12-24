export function DemoBanner() {
  return (
    <div className="theme-night border-b border-line bg-bg">
      <div className="mx-auto flex max-w-7xl items-start gap-2.5 px-4 py-2 text-xs sm:items-center sm:px-6">
        <span className="mt-px shrink-0 rounded-md border border-warn/40 px-1.5 py-px text-[10px] font-semibold tracking-[0.12em] text-warn sm:mt-0">
          DEMO DATA
        </span>
        <span className="text-muted sm:hidden">Synthetic traders and performance. Not real trading records.</span>
        <span className="hidden text-muted sm:inline">
          Traders, tokens, wallets and performance shown here are synthetic, generated to demonstrate the product and
          processed by the real LENS analytics engine. Nothing here is a real trading record.
        </span>
      </div>
    </div>
  );
}
