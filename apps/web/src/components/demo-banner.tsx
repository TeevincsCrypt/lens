export function DemoBanner() {
  return (
    <div className="border-b border-warn/20 bg-warn/[0.06]">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-2 text-xs text-warn sm:px-6">
        <span className="rounded border border-warn/40 px-1 py-px font-semibold">DEMO DATA</span>
        <span className="text-warn/90">
          Traders, tokens, wallets and performance shown here are synthetic. They are generated to demonstrate the
          product and are processed by the real LENS analytics engine. Nothing here is a real trading record.
        </span>
      </div>
    </div>
  );
}
