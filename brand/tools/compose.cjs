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

const markDark = svg('lens-mark-dark-transparent');
const markLight = svg('lens-mark-light-transparent');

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

const pages = {
  'twitter-avatar': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#fff">
      <div style="width:292px">${markLight}</div>
    </div>` },
  'twitter-avatar-dark': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#0B0B26">
      <div style="width:292px">${markDark}</div>
    </div>` },
  'twitter-header': { w: 1500, h: 500, html: `
    <div class="night" style="width:1500px;height:500px">
      <div class="aurora"></div>
      <div style="position:absolute;left:96px;top:92px;width:700px">
        <div class="eyebrow">Social trading on Solana · Spot tokens only</div>
        <h1 class="h" style="margin-top:18px;font-size:66px">Every trade, in plain sight.<br><span class="v">Copy the ones you trust.</span></h1>
      </div>
      ${cards(1080, 150)}
    </div>` },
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
