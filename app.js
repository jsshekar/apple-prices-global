(() => {
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const ZERO_DEC = new Set(['INR', 'JPY', 'VND']);
const PATH = { US: '', UK: 'uk', CA: 'ca', AE: 'ae', SG: 'sg', HK: 'hk', JP: 'jp', TH: 'th', MY: 'my', AU: 'au', VN: 'vn', IN: 'in' };
let D, R, fx = { live: false, asOf: null };
const S = Object.assign({ cat: 'iphone', pid: null, refund: false, customs: false, ccy: 'INR', us: null, ca: null, open: null },
  JSON.parse(localStorage.getItem('apw-state') || '{}'));

function save() {
  const { cat, pid, refund, customs, ccy, us, ca } = S;
  localStorage.setItem('apw-state', JSON.stringify({ cat, pid, refund, customs, ccy, us, ca }));
  history.replaceState(null, '', '#' + new URLSearchParams({ p: pid || '' }).toString());
}
const fmt = (v, cur) => {
  if (v == null || !isFinite(v)) return '—';
  const dec = ZERO_DEC.has(cur) || Math.abs(v) >= 1000 ? 0 : 2;
  try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency: cur, maximumFractionDigits: dec, minimumFractionDigits: dec }).format(v); }
  catch { return cur + ' ' + Math.round(v).toLocaleString(); }
};
const inr = v => fmt(v, 'INR');
const usd = v => fmt(v, 'USD');
const pct = v => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
const toUSD = (v, cur) => v / R[cur];
const toINR = (v, cur) => toUSD(v, cur) * R.INR;

function taxRate(c, cat) {
  const t = D.countries[c].tax;
  if (t.inclusive) return (t.byCategory && t.byCategory[cat] != null) ? t.byCategory[cat] : t.rate;
  const id = c === 'US' ? S.us : S.ca;
  const reg = t.regions.find(r => r.id === id) || t.regions.find(r => r.id === t.defaultRegion);
  return reg.rate;
}
function regionLabel(c) {
  const t = D.countries[c].tax; if (t.inclusive) return '';
  const id = c === 'US' ? S.us : S.ca;
  return (t.regions.find(r => r.id === id) || t.regions.find(r => r.id === t.defaultRegion)).label;
}
function calc(p, c) {
  const C = D.countries[c], cur = C.cur, local = p.prices[c];
  if (local == null) return { c, missing: true };
  const rate = taxRate(c, p.cat), inc = C.tax.inclusive;
  const pre = inc ? local / (1 + rate) : local, post = inc ? local : local * (1 + rate);
  let refund = 0, refundEligible = false;
  if (C.refund && post >= C.refund.min) { refundEligible = true; if (S.refund) refund = Math.max(0, post * C.refund.pctOfPrice - (C.refund.fee || 0)); }
  const eff = post - refund;
  let duty = 0;
  if (S.customs && c !== 'IN') {
    const cu = D.meta.customs, v = toINR(eff, cur);
    duty = (p.cat === 'mac' && cu.laptopExempt) ? 0 : cu.dutyRate * Math.max(0, v - cu.allowanceINR);
  }
  const payINR = toINR(eff, cur) + duty;
  return { c, cur, local, rate, inc, pre, post, refund, refundEligible, eff, duty, payINR, payUSD: payINR / R.INR,
    preINR: toINR(pre, cur), postINR: toINR(post, cur), preUSD: toUSD(pre, cur), postUSD: toUSD(post, cur) };
}
const rankFor = p => D.order.map(c => calc(p, c)).filter(x => !x.missing).sort((a, b) => a.payINR - b.payINR);
const main = x => S.ccy === 'INR' ? inr(x.payINR) : S.ccy === 'USD' ? usd(x.payUSD) : fmt(x.eff + (x.duty ? x.duty / R.INR * R[x.cur] : 0), x.cur);

/* ---------- UI ---------- */
function moveLens(container, lens, active, pad) {
  if (!active) return;
  lens.style.width = active.offsetWidth + 'px';
  lens.style.transform = 'translateX(' + (active.offsetLeft - pad) + 'px)';
  lens.classList.remove('squish'); void lens.offsetWidth; lens.classList.add('squish');
}
function renderTabs() {
  const nav = $('#catTabs');
  if (!nav.querySelector('.tab')) {
    D.categories.forEach(cat => {
      const b = document.createElement('button');
      b.className = 'tab'; b.role = 'tab'; b.dataset.cat = cat.id;
      b.innerHTML = '<span class="ic">' + cat.icon + '</span>' + cat.label;
      b.onclick = () => { S.cat = cat.id; S.pid = null; S.open = null; render(); };
      nav.appendChild(b);
    });
  }
  nav.querySelectorAll('.tab').forEach(b => { const on = b.dataset.cat === S.cat; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  requestAnimationFrame(() => moveLens(nav, $('.lens', nav), $('.tab.on', nav), 6));
}
function chip(label, on, fn) { const b = document.createElement('button'); b.className = 'chip' + (on ? ' on' : ''); b.textContent = label; b.onclick = fn; return b; }
function renderPicker(p) {
  const list = D.products.filter(x => x.cat === S.cat);
  const models = [...new Set(list.map(x => x.model))];
  const mc = $('#modelChips'); mc.innerHTML = '';
  models.forEach(m => mc.appendChild(chip(m, m === p.model, () => { S.pid = list.find(x => x.model === m).id; S.open = null; render(); })));
  const cc = $('#cfgChips'); cc.innerHTML = '';
  list.filter(x => x.model === p.model).forEach(x => cc.appendChild(chip(x.config, x.id === p.id, () => { S.pid = x.id; render(); })));
  [mc, cc].forEach(el => { const on = $('.chip.on', el); if (on) el.scrollTo({ left: on.offsetLeft - 20, behavior: 'smooth' }); });
}
function renderBest(p, rk) {
  const india = rk.find(x => x.c === 'IN'), abroad = rk.filter(x => x.c !== 'IN'), top = abroad[0], C = D.countries[top.c];
  const save = india.payINR - top.payINR, sp = save / india.payINR;
  const cheaperCount = abroad.filter(x => x.payINR < india.payINR).length;
  $('#best').innerHTML =
    '<div class="kicker">Cheapest place to buy · ' + p.model + ' ' + p.config + '</div>' +
    '<div class="big"><span class="flag">' + C.flag + '</span><span class="where">' + C.name + '</span></div>' +
    '<div class="price">' + main(top) + '</div>' +
    '<div style="margin-top:8px"><span class="save' + (save < 0 ? ' neg' : '') + '">' + (save >= 0 ? '▼ Save ' + inr(save) + ' (' + (sp * 100).toFixed(1) + '%) vs India' : '▲ India is cheaper by ' + inr(-save)) + '</span></div>' +
    '<div class="meta">' +
      '<div class="stat"><small>India price</small><b>' + inr(india.payINR) + '</b></div>' +
      '<div class="stat"><small>' + C.name + ' sticker</small><b>' + fmt(top.local, top.cur) + '</b></div>' +
      '<div class="stat"><small>After tax' + (S.refund && top.refund ? ' &amp; refund' : '') + '</small><b>' + fmt(top.eff, top.cur) + '</b></div>' +
      '<div class="stat"><small>In USD</small><b>' + usd(top.payUSD) + '</b></div>' +
      (S.customs ? '<div class="stat"><small>India customs</small><b>' + inr(top.duty) + '</b></div>' : '') +
    '</div>' +
    '<div class="note">' + cheaperCount + ' of ' + abroad.length + ' countries beat India on this config' +
      (S.refund ? '' : (top.refundEligible ? ' · turn on <b>Tourist refund</b> to see it even lower' : '')) +
      (!S.customs && p.cat !== 'mac' && top.payINR > D.meta.customs.allowanceINR ? ' · above the ₹75k duty-free allowance, so customs applies (toggle <b>Landed in India</b>)' : '') + '.</div>';
}
function renderRank(p, rk) {
  const india = rk.find(x => x.c === 'IN'), max = Math.max(...rk.map(x => x.payINR)), min = Math.min(...rk.map(x => x.payINR));
  const ol = $('#rank'); ol.innerHTML = '';
  rk.forEach((x, i) => {
    const C = D.countries[x.c], d = (x.payINR - india.payINR) / india.payINR;
    const li = document.createElement('li');
    li.className = 'glass row fade-in' + (i === 0 ? ' first' : '') + (x.c === 'IN' ? ' india' : '') + (S.open === x.c ? ' open' : '');
    li.style.animationDelay = (i * 25) + 'ms';
    const w = 18 + 82 * (x.payINR - min) / ((max - min) || 1);
    const taxTxt = (x.inc ? (C.tax.name + ' ' + (x.rate * 100).toFixed(x.rate * 100 % 1 ? 2 : 0) + '% incl.') : ('+' + (x.rate * 100).toFixed(3).replace(/\.?0+$/, '') + '% ' + C.tax.name + ' (' + regionLabel(x.c) + ')'));
    const badges = ['<span class="badge">' + taxTxt + '</span>'];
    if (C.refund) badges.push('<span class="badge ' + (x.refundEligible ? 'ok' : 'warn') + '">' + (x.refundEligible ? 'Tourist refund ✓' : 'Below refund minimum') + '</span>');
    else if (x.c !== 'IN') badges.push('<span class="badge">No tourist refund</span>');
    if (C.tax.estimate) badges.push('<span class="badge warn">Tax rate estimated</span>');
    if (x.duty) badges.push('<span class="badge warn">Customs ' + inr(x.duty) + '</span>');
    const url = 'https://www.apple.com/' + (PATH[x.c] ? PATH[x.c] + '/' : '') + D.meta.pageUrls[p.src];
    li.innerHTML =
      '<div class="top"><span class="pos">' + (i + 1) + '</span><span class="fl">' + C.flag + '</span>' +
      '<span class="nm">' + C.name + '<small>' + fmt(x.local, x.cur) + ' sticker · ' + usd(x.payUSD) + '</small></span>' +
      '<span class="pr"><b>' + main(x) + '</b>' + (x.c === 'IN' ? '<span class="flat">baseline</span>' : '<span class="' + (d < 0 ? 'down' : 'up') + '">' + pct(d) + ' · ' + (d < 0 ? '−' : '+') + inr(Math.abs(x.payINR - india.payINR)) + '</span>') + '</span></div>' +
      '<div class="bar"><i style="width:' + w + '%"></i></div>' +
      '<div class="detail"><div>' +
        '<div class="dgrid"><span></span><span class="h">Pre-tax</span><span class="h">Post-tax</span>' +
        '<span class="k">Local</span><span>' + fmt(x.pre, x.cur) + '</span><span>' + fmt(x.post, x.cur) + '</span>' +
        '<span class="k">INR</span><span>' + inr(x.preINR) + '</span><span>' + inr(x.postINR) + '</span>' +
        '<span class="k">USD</span><span>' + usd(x.preUSD) + '</span><span>' + usd(x.postUSD) + '</span>' +
        (C.refund ? '<span class="k">Refund</span><span>' + (x.refundEligible ? '≈ ' + fmt(x.post * C.refund.pctOfPrice - (C.refund.fee || 0), x.cur) : '—') + '</span><span>' + (x.refundEligible ? '≈ ' + inr(toINR(x.post - (x.post * C.refund.pctOfPrice - (C.refund.fee || 0)), x.cur)) + ' net' : '') + '</span>' : '') +
        '</div><div class="badges">' + badges.join('') + '</div>' +
        '<p class="rnote">' + C.refundNote + (C.refund ? ' <i>' + C.refund.label + '.</i>' : '') + ' <a href="' + url + '" target="_blank" rel="noopener">Apple ' + C.name + ' store ↗</a></p>' +
      '</div></div>';
    li.onclick = e => { if (e.target.closest('a')) return; S.open = S.open === x.c ? null : x.c; li.classList.toggle('open'); };
    ol.appendChild(li);
  });
}
function renderSummary() {
  const list = D.products.filter(x => x.cat === S.cat), box = $('#summary');
  $('#sumTitle').textContent = 'Cheapest country per ' + (S.cat === 'iphone' || S.cat === 'mac' ? 'config' : 'model');
  box.innerHTML = '';
  list.forEach(p => {
    const rk = rankFor(p), india = rk.find(x => x.c === 'IN'), top = rk.find(x => x.c !== 'IN'), C = D.countries[top.c];
    const save = india.payINR - top.payINR;
    const d = document.createElement('div'); d.className = 'srow';
    d.innerHTML = '<span class="m">' + p.model + '<small>' + p.config + '</small></span><span class="r"><b>' + C.flag + ' ' + C.name + ' · ' + inr(top.payINR) + '</b><span class="' + (save > 0 ? 'down' : 'up') + '">' + (save > 0 ? 'Save ' + inr(save) + ' (' + (save / india.payINR * 100).toFixed(1) + '%)' : 'India cheapest') + '</span></span>';
    d.onclick = () => { S.pid = p.id; S.open = null; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); };
    box.appendChild(d);
  });
}
function renderGrid(p, rk) {
  const india = rk.find(x => x.c === 'IN'), best = rk.find(x => x.c !== 'IN');
  let h = '<thead><tr><th>Country</th><th>Sticker</th><th>Tax</th><th>Pre-tax local</th><th>Post-tax local</th><th>Pre-tax ₹</th><th>Post-tax ₹</th><th>Pre-tax $</th><th>Post-tax $</th>' + (S.refund ? '<th>After refund ₹</th>' : '') + (S.customs ? '<th>Customs ₹</th>' : '') + '<th>You pay ₹</th><th>vs India</th></tr></thead><tbody>';
  D.order.forEach(c => {
    const x = calc(p, c), C = D.countries[c];
    if (x.missing) { h += '<tr><td>' + C.flag + ' ' + C.name + '</td><td colspan="12">Not available / unverified</td></tr>'; return; }
    const d = x.payINR - india.payINR;
    h += '<tr class="' + (c === best.c ? 'best-row' : c === 'IN' ? 'in-row' : '') + '"><td>' + C.flag + ' ' + C.name + '</td><td>' + fmt(x.local, x.cur) + '</td><td>' + (x.rate * 100).toFixed(2).replace(/\.?0+$/, '') + '%' + (x.inc ? '' : ' +') + '</td><td>' + fmt(x.pre, x.cur) + '</td><td>' + fmt(x.post, x.cur) + '</td><td>' + inr(x.preINR) + '</td><td>' + inr(x.postINR) + '</td><td>' + usd(x.preUSD) + '</td><td>' + usd(x.postUSD) + '</td>' +
      (S.refund ? '<td>' + inr(toINR(x.eff, x.cur)) + '</td>' : '') + (S.customs ? '<td>' + inr(x.duty) + '</td>' : '') +
      '<td><b>' + inr(x.payINR) + '</b></td><td class="' + (c === 'IN' ? 'flat' : d < 0 ? 'down' : 'up') + '">' + (c === 'IN' ? '—' : pct(d / india.payINR)) + '</td></tr>';
  });
  $('#grid').innerHTML = h + '</tbody>';
}
function renderFoot(p) {
  const srcs = D.order.map(c => '<a class="badge" target="_blank" rel="noopener" href="https://www.apple.com/' + (PATH[c] ? PATH[c] + '/' : '') + D.meta.pageUrls[p.src] + '">' + D.countries[c].flag + ' ' + D.countries[c].name + '</a>').join('');
  $('#foot').innerHTML = '<h3>How this works</h3><ul>' +
    '<li><b>Prices:</b> official Apple online store list prices in each country, last checked <b>' + D.meta.lastCheckedLabel + '</b>. Carrier deals, education pricing and bank offers are not included.</li>' +
    '<li><b>Tax:</b> stickers include VAT/GST everywhere except the US and Canada, where your chosen state or province rate is added. Pre-tax prices elsewhere are worked back from the standard rate.</li>' +
    '<li><b>Tourist refunds</b> are estimates of what you net after agency fees. Each has a minimum spend, and you usually need to show the item and your passport at departure.</li>' +
    '<li><b>Landed in India:</b> under ' + D.meta.customs.source + ', adults get ₹75,000 duty-free plus one new laptop. Duty is 35% on the value above that. <a href="' + D.meta.customs.url + '" target="_blank" rel="noopener">Read the rules</a>.</li>' +
    '<li><b>Exchange rates</b> come from <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">ExchangeRate-API</a> (open.er-api.com) each time the page loads. If that fails, it uses saved rates from ' + new Date(D.meta.fallbackFx.asOf).toLocaleString() + '. Your card or forex provider will add its own markup.</li>' +
    '<li><b>Warranty:</b> iPhone warranty is international, but check that the model supports Indian bands. Japan iPhones play a camera shutter sound.</li>' +
    '</ul><div>Apple store pages for this product:</div><div class="srcs">' + srcs + '</div>' +
    '<div style="color:var(--faint)">Built for Jay by Jarvis · data in <code>data.json</code> · not affiliated with Apple.</div>';
}
function render() {
  const list = D.products.filter(x => x.cat === S.cat);
  let p = D.products.find(x => x.id === S.pid && x.cat === S.cat) || list[0];
  S.pid = p.id;
  renderTabs(); renderPicker(p);
  const rk = rankFor(p);
  renderBest(p, rk); renderRank(p, rk); renderSummary(); renderGrid(p, rk); renderFoot(p);
  $('#tRefund').checked = S.refund; $('#tCustoms').checked = S.customs;
  const seg = $('#ccySeg'); seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === S.ccy));
  requestAnimationFrame(() => { const on = $('button.on', seg), l = $('.seg-lens', seg); l.style.width = on.offsetWidth + 'px'; l.style.transform = 'translateX(' + (on.offsetLeft - 4) + 'px)'; });
  save();
}
function fxStatus() {
  const el = $('#fxStatus'), t = fx.asOf ? new Date(fx.asOf) : null;
  const when = t ? t.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' }) : '';
  el.className = 'pill ' + (fx.live ? 'live' : 'stale');
  el.innerHTML = '<span class="pulse"></span> ' + (fx.live ? 'Live FX · $1 = ₹' + R.INR.toFixed(2) + ' · as of ' + when : 'Offline: saved FX from ' + when);
  el.title = '1 USD = ' + Object.entries(R).map(([k, v]) => k + ' ' + (+v).toFixed(4)).join(', ');
}
async function loadFX() {
  try {
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(D.meta.fxApi, { signal: ctl.signal }); clearTimeout(to);
    const j = await r.json();
    if (j.result !== 'success') throw new Error('fx');
    const need = Object.keys(D.meta.fallbackFx.rates);
    if (!need.every(k => j.rates[k])) throw new Error('missing');
    R = {}; need.forEach(k => R[k] = j.rates[k]);
    fx = { live: true, asOf: j.time_last_update_utc };
  } catch (e) { fx = { live: false, asOf: D.meta.fallbackFx.asOf }; }
  fxStatus(); render();
}
async function init() {
  D = await (await fetch('data.json', { cache: 'no-cache' })).json();
  R = Object.assign({}, D.meta.fallbackFx.rates); fx = { live: false, asOf: D.meta.fallbackFx.asOf };
  const hp = new URLSearchParams(location.hash.slice(1)).get('p');
  if (hp) { const p = D.products.find(x => x.id === hp); if (p) { S.cat = p.cat; S.pid = p.id; } }
  if (!D.categories.some(c => c.id === S.cat)) S.cat = 'iphone';
  for (const [c, sel] of [['US', '#usRegion'], ['CA', '#caRegion']]) {
    const t = D.countries[c].tax, el = $(sel), key = c === 'US' ? 'us' : 'ca';
    if (!t.regions.some(r => r.id === S[key])) S[key] = t.defaultRegion;
    el.innerHTML = t.regions.map(r => '<option value="' + r.id + '">' + r.label + ' · ' + (r.rate * 100).toFixed(3).replace(/\.?0+$/, '') + '%</option>').join('');
    el.value = S[key]; el.onchange = () => { S[key] = el.value; render(); };
  }
  $('#tRefund').onchange = e => { S.refund = e.target.checked; render(); };
  $('#tCustoms').onchange = e => { S.customs = e.target.checked; render(); };
  $('#ccySeg').onclick = e => { const b = e.target.closest('button'); if (b) { S.ccy = b.dataset.v; render(); } };
  const dlg = $('#settings'); $('#settingsBtn').onclick = () => dlg.showModal ? dlg.showModal() : dlg.setAttribute('open', '');
  dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
  window.addEventListener('resize', () => renderTabs());
  render(); fxStatus(); loadFX();
}
init().catch(e => { document.querySelector('main').insertAdjacentHTML('afterbegin', '<div class="glass" style="padding:16px">Could not load data.json: ' + e.message + '</div>'); });
})();
