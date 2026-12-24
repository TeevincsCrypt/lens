// Renders LENS social and brand images with Playwright.
// usage: node brand/tools/compose.cjs   (from the repo root)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const F = path.join(ROOT, 'apps/web/src/fonts');
const OUT = path.join(ROOT, 'brand/social');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'lens-compose-'));
const svg = (name) => fs.readFileSync(path.join(ROOT, 'brand', `${name}.svg`), 'utf8');

const css = `
@font-face{font-family:D;font-weight:500;src:url(file://${F}/InterDisplay-Medium.woff2)}
@font-face{font-family:D;font-weight:600;src:url(file://${F}/InterDisplay-SemiBold.woff2)}
@font-face{font-family:T;font-weight:400;src:url(file://${F}/Inter-Regular.woff2)}
@font-face{font-family:T;font-weight:500;src:url(file://${F}/Inter-Medium.woff2)}
@font-face{font-family:T;font-weight:600;src:url(file://${F}/Inter-SemiBold.woff2)}
*{margin:0;box-sizing:border-box}
body{font-family:T;-webkit-font-smoothing:antialiased;color:#0E0D2B}
.night{position:relative;overflow:hidden;background:#0B0B26;color:#F5F4FF}
.aurora{position:absolute;inset:0;overflow:hidden}
.aurora::before,.aurora::after{content:'';position:absolute;border-radius:50%;filter:blur(60px)}
.aurora::before{left:-20%;right:-25%;top:48%;height:58%;transform:rotate(-11deg);
  background:linear-gradient(90deg,rgb(43 30 170/0) 0%,#2f22b8 16%,#5b4cff 38%,#8f84ff 58%,#d9d5ff 76%,#fff 92%);opacity:.95}
.aurora::after{left:35%;right:-30%;top:22%;height:40%;transform:rotate(-16deg);
  background:linear-gradient(90deg,rgb(91 76 255/0) 0%,rgb(120 106 255/.55) 45%,rgb(255 255 255/.8) 100%)}
.h{font-family:D;font-weight:500;letter-spacing:-.03em;line-height:1.04}
.v{color:#9C8CFF}
.eyebrow{font-size:12px;font-weight:500;letter-spacing:.16em;text-transform:uppercase;color:#AEACD0}
.card{position:absolute;background:#fff;color:#0E0D2B;border:1px solid #E8E6F6;border-radius:14px;
  box-shadow:0 2px 6px rgb(14 13 43/.06),0 28px 60px -24px rgb(30 20 110/.45)}
.row{display:flex;align-items:center;justify-content:space-between;gap:14px}
.muted{color:#5A5978}.faint{color:#8E8CA9}
.dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.tog{width:28px;height:16px;border-radius:9px;background:#5B3FF3;position:relative;flex:none}
.tog::after{content:'';position:absolute;top:2px;left:14px;width:12px;height:12px;border-radius:50%;background:#fff}
.pill{display:inline-flex;align-items:center;gap:5px;border:1px solid rgb(18 135 90/.3);color:#12875A;border-radius:99px;padding:3px 9px;font-size:12px;font-weight:500}
.btn{display:inline-flex;align-items:center;height:40px;padding:0 18px;border-radius:10px;background:#5B3FF3;color:#fff;font-weight:500;font-size:15px;
  box-shadow:0 6px 16px -6px rgb(91 63 243/.7)}
`;

const markDark = svg('lens-mark-white');
const markLight = svg('lens-mark-navy');

// Product-style cards (illustrative UI, no performance figures).
const cards = (x, y, s = 1) => `
  <div class="card" style="left:${x}px;top:${y}px;width:${300 * s}px;padding:${16 * s}px;font-size:${13 * s}px">
    <div class="row"><span style="font-weight:600">Copy settings</span><span class="faint" style="font-size:${11 * s}px">Your limits</span></div>
    ${['Max per trade', 'Max token exposure', 'Max slippage', 'Daily loss limit']
      .map((t) => `<div class="row" style="margin-top:${11 * s}px"><span class="muted">${t}</span><span class="tog" style="transform:scale(${s});transform-origin:right"></span></div>`)
      .join('')}
  </div>
  <div class="card" style="left:${x - 150 * s}px;top:${y + 150 * s}px;width:${250 * s}px;padding:${13 * s}px;font-size:${12 * s}px">
    <div class="row" style="justify-content:flex-start;gap:${8 * s}px;font-weight:600"><span class="dot" style="background:#A66300"></span>Copy skipped</div>
    <div class="muted" style="margin-top:${5 * s}px">Token exposure limit reached</div>
  </div>
  <div class="card" style="left:${x + 150 * s}px;top:${y - 62 * s}px;padding:${10 * s}px ${14 * s}px;font-size:${12 * s}px">
    <span class="pill" style="font-size:${12 * s}px">&#10003; Verified on-chain</span>
  </div>`;


// ---------- X header: the mark as three lenses over a ledger of swaps ----------
// Illustrative swap rows (example tokens and amounts, not trading records).
const ROWS = [
  ['BUY', '4,800 USDC', 'TIDE', 'Jupiter', '5xK2…9fQa'],
  ['SELL', '18,420 FERN', 'USDC', 'Raydium', '3hPq…Lw7c'],
  ['BUY', '2,150 USDC', 'EMBER', 'Orca', '9dRt…2mXe'],
  ['BUY', '960 SOL', 'QUILL', 'Meteora', 'Ab4n…Vt8s'],
  ['SELL', '7,300 MOTH', 'SOL', 'Phoenix', 'Kq1z…7RyD'],
  ['BUY', '12,000 USDC', 'ORBIT', 'Jupiter', 'Wm8f…c3Ho'],
  ['SELL', '3,940 PRISM', 'USDC', 'Raydium', 'Zt5e…Np2k'],
  ['BUY', '640 SOL', 'TIDE', 'Orca', 'Hy7b…q9Ju'],
  ['BUY', '5,500 USDC', 'FERN', 'Meteora', 'Rc2w…Ue6m'],
  ['SELL', '22,100 EMBER', 'USDC', 'Jupiter', 'Pv9x…a1Lg'],
  ['BUY', '1,280 USDC', 'MOTH', 'Phoenix', 'Ns4j…Ek5t'],
  ['SELL', '9,060 QUILL', 'SOL', 'Raydium', 'Gd3s…Yo8w'],
  ['BUY', '3,300 USDC', 'PRISM', 'Orca', 'Lf6k…Bz1r'],
  ['BUY', '710 SOL', 'ORBIT', 'Jupiter', 'Te8m…Wn4q'],
];
let tick = 0;
const time = () => { const t = 14 * 3600 + 2 * 60 + 9 + (tick++ % ROWS.length) * 47; return [t / 3600, (t / 60) % 60, t % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':'); };
const ledger = (sharp) => `
  <div class="plane">
    ${ROWS.map(([side, a, b, venue, sig]) => `
      <div class="lrow${sharp ? ' sharp' : ''}">
        <span class="time">${time()}</span>
        <span class="tag ${side === 'BUY' ? 'buy' : 'sell'}">${side}</span>
        <span class="pair">${a} <i>→</i> ${b}</span>
        <span class="venue">${venue}</span>
        <span class="sig">${sig}</span>
        <span class="ok">&#10003; verified</span>
      </div>`).join('')}
  </div>`;

// Lens geometry, in header pixels (the mark's proportions: r = 100, spacing 95).
const R = 168, CX = 1078, CY = 238, GAP = R * 0.95;
const header = () => `
<style>
.hdr{width:1500px;height:500px;position:relative;overflow:hidden;color:#F5F4FF;
  background:radial-gradient(120% 140% at 75% 10%,#13145a 0%,#0a0a2a 45%,#06061a 100%)}
.beam{position:absolute;border-radius:50%;filter:blur(70px)}
.scene{position:absolute;inset:0;perspective:1100px;perspective-origin:${CX}px 40px}
.plane{position:absolute;left:752px;top:-70px;width:900px;transform-origin:50% 0;
  transform:rotateX(44deg) rotateZ(-9deg);display:flex;flex-direction:column;gap:11px}
.lrow{display:grid;grid-template-columns:92px 62px 290px 100px 130px 104px;align-items:center;gap:16px;
  height:48px;padding:0 20px;border-radius:12px;font-size:18px;
  background:linear-gradient(90deg,rgb(255 255 255/.06),rgb(255 255 255/.025));border:1px solid rgb(255 255 255/.07);color:rgb(245 244 255/.55)}
.lrow .tag{font-size:13px;font-weight:600;letter-spacing:.08em;border-radius:6px;padding:4px 0;text-align:center}
.lrow .buy{background:rgb(76 212 150/.12);color:#4cd496}.lrow .sell{background:rgb(255 122 133/.12);color:#ff7a85}
.lrow .pair{font-weight:500;font-variant-numeric:tabular-nums}.lrow i{font-style:normal;opacity:.5}
.lrow .venue{opacity:.75}.lrow .sig{font-family:ui-monospace,Menlo,monospace;font-size:16px;opacity:.7}
.lrow .time{font-family:ui-monospace,Menlo,monospace;font-size:15px;opacity:.55}
.lrow .ok{font-size:14px;color:#9fb0ff;opacity:.7}
.blurred{filter:blur(1.8px);
  -webkit-mask-image:linear-gradient(90deg,transparent 600px,#000 880px,#000 1380px,transparent 1500px)}
.lrow.sharp{background:linear-gradient(90deg,rgb(255 255 255/.16),rgb(255 255 255/.07));border-color:rgb(255 255 255/.22);color:#fff}
.lrow.sharp .sig{color:#c9d2ff;opacity:1}.lrow.sharp .ok{opacity:1;color:#c9d2ff}
.mag{position:absolute;inset:0;background:#0d1046;clip-path:circle(${R - 6}px at ${CX}px ${CY}px)}
.mag-in{position:absolute;inset:0;transform-origin:${CX}px ${CY}px;transform:scale(1.2)}
.ring{position:absolute;border-radius:50%;box-sizing:border-box}
.grain{position:absolute;inset:0;opacity:.13;mix-blend-mode:overlay;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='220' height='220'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='3' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>")}
.dots{position:absolute;inset:0;background-image:radial-gradient(rgb(255 255 255/.10) 1px,transparent 1px);background-size:22px 22px;
  -webkit-mask-image:radial-gradient(50% 70% at 18% 30%,#000,transparent 75%)}
.streak{position:absolute;height:1.5px;border-radius:2px;background:linear-gradient(90deg,transparent,rgb(160 175 255/.9),transparent)}
.spark{position:absolute;width:6px;height:6px;border-radius:50%;background:#fff;box-shadow:0 0 14px 4px rgb(120 140 255/.9)}
</style>
<div class="hdr">
  <div class="beam" style="left:520px;top:300px;width:1300px;height:260px;transform:rotate(-12deg);
    background:linear-gradient(90deg,transparent,#1b33e0 30%,#4f5bff 55%,#a7a2ff 80%,transparent)"></div>
  <div class="beam" style="left:-200px;top:-180px;width:800px;height:380px;background:radial-gradient(closest-side,rgb(56 72 255/.35),transparent)"></div>
  <div class="dots"></div>

  <!-- the ledger, out of focus, and a sharp magnified copy inside the centre lens -->
  <div class="scene blurred">${ledger(false)}</div>
  <div class="mag"><div class="mag-in"><div class="scene">${ledger(true)}</div></div></div>

  <!-- centre lens: deep blue glass -->
  <div class="ring" style="left:${CX - R}px;top:${CY - R}px;width:${2 * R}px;height:${2 * R}px;
    background:radial-gradient(circle at 34% 26%,rgb(255 255 255/.22),transparent 34%),
               radial-gradient(circle at 50% 50%,rgb(27 51 224/.10) 55%,rgb(27 51 224/.55) 100%);
    box-shadow:inset 0 0 0 3px rgb(140 160 255/.85),inset 0 0 0 10px rgb(27 51 224/.35),inset 0 0 60px rgb(27 51 224/.45),
               0 0 0 1px rgb(255 255 255/.08),0 30px 90px -10px rgb(27 51 224/.75),0 0 140px rgb(40 70 255/.35)"></div>
  <div style="position:absolute;left:${CX - R * 0.62}px;top:${CY - R * 0.86}px;width:${R * 0.7}px;height:${R * 0.26}px;border-radius:50%;
    transform:rotate(-24deg);background:linear-gradient(180deg,rgb(255 255 255/.45),transparent);filter:blur(4px)"></div>

  <!-- outer lenses: thin light outlines, the right one carrying the L -->
  <div class="ring" style="left:${CX - GAP - R}px;top:${CY - R}px;width:${2 * R}px;height:${2 * R}px;
    border:2px solid rgb(225 230 255/.75);box-shadow:0 0 40px rgb(120 140 255/.25),inset 0 0 40px rgb(120 140 255/.12)"></div>
  <div class="ring" style="left:${CX + GAP - R}px;top:${CY - R}px;width:${2 * R}px;height:${2 * R}px;
    border:2px solid rgb(225 230 255/.8);backdrop-filter:blur(10px) saturate(1.2);
    background:radial-gradient(circle at 30% 25%,rgb(255 255 255/.10),transparent 45%),rgb(12 13 48/.62);
    box-shadow:0 0 40px rgb(120 140 255/.25),inset 0 0 50px rgb(120 140 255/.16),-18px 0 40px -10px rgb(4 4 20/.6)"></div>
  <svg style="position:absolute;left:${CX + GAP - R}px;top:${CY - R}px" width="${2 * R}" height="${2 * R}" viewBox="202 12 200 200">
    <path d="M272 68h22v66h46v22h-68z" fill="rgb(235 238 255/.88)"/>
  </svg>

  <!-- light passing through -->
  <div class="streak" style="left:640px;top:${CY + 2}px;width:300px;opacity:.6"></div>
  <div class="spark" style="left:${CX - GAP - R - 3}px;top:${CY - 3}px"></div>
  <div class="streak" style="left:${CX + GAP + R - 40}px;top:${CY + 60}px;width:260px;opacity:.5"></div>
  <div class="spark" style="left:${CX + GAP + R - 3}px;top:${CY + 57}px;width:5px;height:5px"></div>

  <!-- words -->
  <div style="position:absolute;left:92px;top:86px;width:520px">
    <div style="display:inline-flex;align-items:center;gap:8px;border:1px solid rgb(255 255 255/.14);background:rgb(255 255 255/.05);
      border-radius:99px;padding:6px 13px 6px 10px;font-size:13px;color:#c3c6ea">
      <span style="width:7px;height:7px;border-radius:50%;background:#4cd496;box-shadow:0 0 10px #4cd496"></span>Social trading on Solana
    </div>
    <h1 class="h" style="margin-top:20px;font-size:70px;line-height:1">
      <span style="background:linear-gradient(180deg,#fff 30%,#c8ccff);-webkit-background-clip:text;color:transparent">Every trade,</span><br>
      <span style="background:linear-gradient(90deg,#7f8cff,#c4bdff 60%,#8fa0ff);-webkit-background-clip:text;color:transparent">in plain sight.</span>
    </h1>
    <p style="margin-top:20px;font-size:17px;line-height:1.5;color:#a9acd6">Verified on-chain records. Copied with<br>your own wallet and your own limits.</p>
  </div>
  <div class="grain"></div>
</div>`;

const pages = {
  'twitter-avatar': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#fff">
      <div style="width:292px">${markLight}</div>
    </div>` },
  'twitter-avatar-dark': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#0B0B26">
      <div style="width:292px">${markDark}</div>
    </div>` },
  'twitter-header': { w: 1500, h: 500, html: header() },
  'og-image': { w: 1200, h: 630, html: `
    <div class="night" style="width:1200px;height:630px">
      <div class="aurora"></div>
      <div style="position:absolute;left:72px;top:64px;display:flex;align-items:center;gap:14px">
        <div style="width:60px">${markDark}</div><b style="font-family:D;font-weight:600;font-size:24px;letter-spacing:.14em">LENS</b>
      </div>
      <h1 class="h" style="position:absolute;left:72px;top:168px;width:680px;font-size:54px">Every trade, in plain sight.<br><span class="v">Copy the ones you trust.</span></h1>
      <div style="position:absolute;left:72px;top:400px"><span class="btn">lenstrade.vercel.app</span></div>
      ${cards(860, 300, 0.95)}
    </div>` },
  'lockup-light': { w: 1200, h: 400, html: `
    <div style="width:1200px;height:400px;display:flex;align-items:center;justify-content:center;gap:44px;background:#fff">
      <div style="width:300px">${markLight}</div><b style="font-family:D;font-weight:600;font-size:112px;letter-spacing:.12em">LENS</b>
    </div>` },
  'lockup-dark': { w: 1200, h: 400, html: `
    <div class="night" style="width:1200px;height:400px;display:flex;align-items:center;justify-content:center;gap:44px">
      <div style="width:300px">${markDark}</div><b style="font-family:D;font-weight:600;font-size:112px;letter-spacing:.12em">LENS</b>
    </div>` },
};

(async () => {
  const browser = await chromium.launch();
  for (const [name, p] of Object.entries(pages)) {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: scale });
      const file = path.join(TMP, `${name}.html`);
      fs.writeFileSync(file, `<!doctype html><html><head><style>${css}</style></head><body>${p.html}</body></html>`);
      await page.goto(`file://${file}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(OUT, `${name}${scale === 2 ? '@2x' : ''}.png`) });
      await page.close();
    }
  }
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('wrote', Object.keys(pages).join(', '));
})();
