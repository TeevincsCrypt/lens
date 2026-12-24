const { chromium } = require('playwright');
const fs = require('fs');
const F = '/home/user/lens/apps/web/src/fonts/';
const B = '/tmp/claude-0/s/173047493734/scratchpad/brand/';
const mark = (fg, bg) => fs.readFileSync(`/home/user/lens/brand/lens-mark-${fg === 'paper' ? 'dark' : 'light'}-transparent.svg`, 'utf8').replace(/<\?xml[^>]*>/, '');
const css = `
@font-face{font-family:D;font-weight:300;src:url(file://${F}InterDisplay-Light.woff2)}
@font-face{font-family:D;font-weight:400;src:url(file://${F}InterDisplay-Regular.woff2)}
@font-face{font-family:D;font-weight:500;src:url(file://${F}InterDisplay-Medium.woff2)}
@font-face{font-family:T;font-weight:400;src:url(file://${F}Inter-Regular.woff2)}
@font-face{font-family:T;font-weight:500;src:url(file://${F}Inter-Medium.woff2)}
*{margin:0;box-sizing:border-box} body{background:#0A0A0A;color:#F3F1EC;-webkit-font-smoothing:antialiased}
.chips{display:inline-flex;align-items:stretch;border:1px solid #2a2a2a;border-radius:10px;background:#0A0A0A;font-family:T;font-weight:500;color:#F3F1EC;overflow:hidden}
.chips span{display:flex;align-items:center;gap:9px;padding:0 16px;border-left:1px solid #2a2a2a;white-space:nowrap}
.chips span:first-child{border-left:0;color:#A3A09A;font-weight:400}
.dot{width:7px;height:7px;border-radius:50%;background:#4CC38A;box-shadow:0 0 0 3px rgba(76,195,138,.18)}
`;
const pages = {
  'twitter-header': { w: 1500, h: 500, html: `
    <div style="position:relative;width:1500px;height:500px;overflow:hidden">
      <img src="file://${B}landscape-a-3000.png" style="position:absolute;inset:0;width:100%;height:100%">
      <div style="position:absolute;left:385px;top:46px">
        <h1 style="font-family:D;font-weight:300;font-size:80px;line-height:.98;letter-spacing:-.035em">Every trade,<br>in plain sight</h1>
        <div class="chips" style="margin-top:28px;height:42px;font-size:15px">
          <span><i class="dot"></i>Building on Solana</span><span>Spot tokens only</span><span>Self-custody</span><span>Verified on-chain records</span>
        </div>
      </div>
    </div>` },
  'twitter-avatar': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#0A0A0A">
      <div style="width:290px">${mark('paper')}</div>
    </div>` },
  'twitter-avatar-light': { w: 400, h: 400, html: `
    <div style="width:400px;height:400px;display:grid;place-items:center;background:#F3F1EC">
      <div style="width:290px">${mark('ink')}</div>
    </div>` },
  'og-image': { w: 1200, h: 630, html: `
    <div style="position:relative;width:1200px;height:630px;overflow:hidden">
      <img src="file://${B}landscape-b-3000.png" style="position:absolute;left:-150px;bottom:-95px;width:1500px">
      <div style="position:absolute;left:72px;top:64px;right:72px;display:flex;align-items:center;justify-content:space-between">
        <div style="display:flex;align-items:center;gap:16px"><div style="width:64px">${mark('paper')}</div><b style="font-family:D;font-weight:500;font-size:26px;letter-spacing:.14em">LENS</b></div>
      </div>
      <h1 style="position:absolute;left:72px;top:150px;font-family:D;font-weight:300;font-size:76px;line-height:1;letter-spacing:-.035em">Every trade,<br>in plain sight</h1>
    </div>` },
  'lockup-dark': { w: 1200, h: 400, html: `
    <div style="width:1200px;height:400px;display:flex;align-items:center;justify-content:center;gap:44px;background:#0A0A0A">
      <div style="width:300px">${mark('paper')}</div><b style="font-family:D;font-weight:500;font-size:112px;letter-spacing:.12em">LENS</b>
    </div>` },
  'lockup-light': { w: 1200, h: 400, html: `
    <div style="width:1200px;height:400px;display:flex;align-items:center;justify-content:center;gap:44px;background:#F3F1EC;color:#0A0A0A">
      <div style="width:300px">${mark('ink')}</div><b style="font-family:D;font-weight:500;font-size:112px;letter-spacing:.12em">LENS</b>
    </div>` },
};
(async () => {
  const browser = await chromium.launch();
  for (const [name, p] of Object.entries(pages)) {
    for (const scale of [1, 2]) {
      const page = await browser.newPage({ viewport: { width: p.w, height: p.h }, deviceScaleFactor: scale });
      fs.writeFileSync(`${B}out/_${name}.html`, `<!doctype html><html><head><style>${css}</style></head><body>${p.html}</body></html>`);
      await page.goto(`file://${B}out/_${name}.html`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: `${B}out/${name}${scale === 2 ? '@2x' : ''}.png` });
      await page.close();
    }
  }
  await browser.close();
  console.log('done');
})();
