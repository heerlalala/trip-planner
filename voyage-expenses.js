/* Voyage Expenses — realistic India trip budget model + group split.
   Planning RANGES only (stay/food/local transport/activities). Intercity
   fares are never invented: enter the real return fare you found in
   Compare, or the total is clearly labelled "on-ground only".
   No payments are taken. State: localStorage 'voyage.expenses.v1'
   (picked up by firebase-voyage.js cloud bundle, which syncs voyage.*). */
(function () {
'use strict';

/* ---------- pure model (also unit-testable in Node) ---------- */
// Per-person ranges in ₹. stay = per person per NIGHT (room shared by 2,
// hostel dorm for backpacker); food/local/activities = per person per DAY.
var TIERS = {
  backpacker: { label: 'Backpacker — hostel dorm, local food, public transport',
    stay: [500, 1000], food: [600, 1000], local: [200, 400], activities: [200, 500] },
  comfort: { label: 'Comfort — shared hotel/homestay room, cafés + restaurants',
    stay: [1500, 3000], food: [1200, 2000], local: [400, 800], activities: [500, 1200] },
  premium: { label: 'Premium — good hotel, fine dining, cabs, paid experiences',
    stay: [3500, 7000], food: [2500, 4500], local: [1000, 2000], activities: [1200, 3000] },
  luxury: { label: 'Luxury — resort/5-star, private transfers, curated days',
    stay: [8000, 18000], food: [5000, 10000], local: [2500, 5000], activities: [3000, 8000] }
};
// Destination cost level. Hotspots/metros run pricier; small towns cheaper.
var HOTSPOTS = ['mumbai', 'delhi', 'goa', 'bengaluru', 'bangalore', 'udaipur',
  'jaipur', 'manali', 'shimla', 'rishikesh', 'varanasi', 'agra', 'kochi',
  'alleppey', 'alappuzha', 'munnar', 'ooty', 'coorg', 'pondicherry',
  'puducherry', 'andaman', 'port blair', 'leh', 'ladakh', 'srinagar',
  'kashmir', 'darjeeling', 'gangtok', 'shillong', 'hampi', 'mysuru',
  'mysore', 'kolkata', 'chennai', 'hyderabad', 'pune', 'ahmedabad',
  'jodhpur', 'jaisalmer', 'khajuraho', 'mahabaleshwar', 'lonavala',
  'alibaug', 'gokarna', 'varkala', 'kasol', 'dharamshala', 'mcleod'];
function cityClass(dest) {
  var d = String(dest || '').toLowerCase();
  if (!d) return { key: 'standard', mult: 1, label: 'standard Indian city/town (×1.0)' };
  for (var i = 0; i < HOTSPOTS.length; i++)
    if (d.indexOf(HOTSPOTS[i]) !== -1)
      return { key: 'hotspot', mult: 1.25, label: 'metro / tourist hotspot (×1.25)' };
  return { key: 'standard', mult: 1, label: 'standard Indian city/town (×1.0)' };
}
function num(v, fallback) { var n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.]/g, '')); return isFinite(n) ? n : fallback; }
function clampInt(v, lo, hi, fallback) { var n = Math.round(num(v, fallback)); return Math.max(lo, Math.min(hi, n)); }

/* estimate(input) — all money ₹.
   input: {days, nights?, travellers, tier, destination, cityMult?,
     budget (stated, or null), budgetScope 'per-person'|'total',
     intercityPerPerson (real return fare entered by user, or null),
     sharedVehicleTotal (real total for a shared car, or null),
     shoppingPerPerson, bufferPct, startISO, todayISO}
   Returns low/mid/high per person + group totals, category breakdown,
   budget verdict and warnings[]. Never fabricates a fare. */
function estimate(inp) {
  inp = inp || {};
  var days = clampInt(inp.days, 1, 60, 3);
  var nights = inp.nights == null || inp.nights === ''
    ? Math.max(0, days - 1) : clampInt(inp.nights, 0, 60, Math.max(0, days - 1));
  var travellers = clampInt(inp.travellers, 1, 50, 1);
  var tier = TIERS[inp.tier] ? inp.tier : 'comfort';
  var t = TIERS[tier];
  var city = inp.cityMult ? { key: 'custom', mult: num(inp.cityMult, 1), label: 'custom (×' + num(inp.cityMult, 1) + ')' }
    : cityClass(inp.destination);
  var bufferPct = [0, 5, 10, 15, 20].indexOf(+inp.bufferPct) !== -1 ? +inp.bufferPct : 10;
  var warnings = [];

  // Season / late-booking pressure shifts the range, labelled, not hidden.
  var seasonMult = 1, start = inp.startISO ? new Date(inp.startISO + 'T12:00:00') : null;
  var today = inp.todayISO ? new Date(inp.todayISO + 'T12:00:00') : new Date();
  if (start && isFinite(start)) {
    var md = (start.getMonth() + 1) * 100 + start.getDate();
    if (md >= 1220 || md <= 105) { seasonMult = 1.2; warnings.push('Peak season (late Dec–early Jan): stay/food ranges lifted 20% — book stays early, expect surge pricing.'); }
    var leadDays = Math.round((start - today) / 864e5);
    if (leadDays >= 0 && leadDays < 14) warnings.push('Starting in under 2 weeks: last-minute fares and good stays usually cost more than these ranges.');
    if (leadDays < 0) warnings.push('Trip start date is in the past — check the date.');
  }

  // Solo travellers pay for a whole room (dorms excepted); 3+ rarely split
  // a room perfectly (extra bed / second room).
  var occupancy = 1;
  if (travellers === 1 && tier !== 'backpacker') { occupancy = 1.8; warnings.push('Solo trip: stay cost assumes a whole room (×1.8 vs sharing). A hostel/homestay single room can cut this a lot.'); }
  else if (travellers >= 3 && tier !== 'backpacker') occupancy = 0.95;

  var mult = city.mult * seasonMult;
  function cat(range, units, extra) {
    var lo = range[0] * units * mult * (extra || 1), hi = range[1] * units * mult * (extra || 1);
    return { low: Math.round(lo), mid: Math.round((lo + hi) / 2), high: Math.round(hi), units: units };
  }
  var cats = {
    stay: cat(t.stay, nights, occupancy),
    food: cat(t.food, days),
    localTransport: cat(t.local, days),
    activities: cat(t.activities, days)
  };
  if (nights === 0) warnings.push('0 nights (day trip): no stay cost included. Add nights if you are sleeping over.');

  // Intercity transport: ONLY what the user entered from a real provider.
  var intercityPP = null, intercityNote = '';
  if (inp.sharedVehicleTotal != null && num(inp.sharedVehicleTotal, 0) > 0) {
    intercityPP = Math.round(num(inp.sharedVehicleTotal, 0) / travellers);
    intercityNote = 'shared vehicle total split ' + travellers + ' way' + (travellers > 1 ? 's' : '');
  } else if (inp.intercityPerPerson != null && num(inp.intercityPerPerson, 0) > 0) {
    intercityPP = Math.round(num(inp.intercityPerPerson, 0));
    intercityNote = 'return fare per person, as entered by you';
  } else {
    warnings.push('Intercity transport NOT included — Voyage does not invent fares. Check Compare (flights/trains/buses), then enter the real return fare here.');
  }
  var shoppingPP = Math.max(0, Math.round(num(inp.shoppingPerPerson, 0)));

  function sum(key) {
    var s = cats.stay[key] + cats.food[key] + cats.localTransport[key] + cats.activities[key] + shoppingPP;
    if (intercityPP != null) s += intercityPP;
    return s;
  }
  var sub = { low: sum('low'), mid: sum('mid'), high: sum('high') };
  var buffer = { low: Math.round(sub.low * bufferPct / 100), mid: Math.round(sub.mid * bufferPct / 100), high: Math.round(sub.high * bufferPct / 100) };
  var pp = { low: sub.low + buffer.low, mid: sub.mid + buffer.mid, high: sub.high + buffer.high };
  var group = { low: pp.low * travellers, mid: pp.mid * travellers, high: pp.high * travellers };

  // Stated budget, with explicit scope (the old UI never said which).
  var budget = inp.budget == null || !isFinite(+inp.budget) || +inp.budget <= 0 ? null : Math.round(+inp.budget);
  var scope = inp.budgetScope === 'total' ? 'total' : 'per-person';
  var budgetPP = budget == null ? null : (scope === 'total' ? Math.round(budget / travellers) : budget);
  var budgetGroup = budget == null ? null : (scope === 'total' ? budget : budget * travellers);
  var verdict = null;
  if (budgetPP != null) {
    if (budgetPP < pp.low) verdict = { level: 'short', text: 'Short by about ₹' + fmt(pp.low - budgetPP) + ' per person even at the low end of ' + tier + '. Drop a tier, cut a day, or raise the budget.' };
    else if (budgetPP < pp.mid) verdict = { level: 'tight', text: 'Tight: covers the low end of ' + tier + ' but not the typical (mid) cost. One splurge or a fare hike breaks it.' };
    else if (budgetPP <= pp.high) verdict = { level: 'ok', text: 'Workable: covers the typical ' + tier + ' cost with the ' + bufferPct + '% buffer included.' };
    else verdict = { level: 'roomy', text: 'Roomy: about ₹' + fmt(budgetPP - pp.high) + ' per person above even the high end — upgrade the stay, add a paid highlight, or keep it as extra buffer.' };
    if (intercityPP == null) verdict.text += ' (Verdict excludes intercity transport — add your real fare.)';
    if (budgetPP / days < 1200 && nights > 0) warnings.push('Under ₹1,200 per person per day all-in is very hard in most Indian destinations once stay + food are counted.');
  }
  return {
    days: days, nights: nights, travellers: travellers, tier: tier, tierLabel: t.label,
    city: city, seasonMult: seasonMult, occupancy: occupancy, bufferPct: bufferPct,
    categories: cats, shoppingPerPerson: shoppingPP,
    intercityPerPerson: intercityPP, intercityNote: intercityNote,
    subtotalPerPerson: sub, bufferPerPerson: buffer,
    perPerson: pp, group: group,
    perPersonPerDay: { low: Math.round(pp.low / days), mid: Math.round(pp.mid / days), high: Math.round(pp.high / days) },
    equalSplitPerPerson: pp.mid, // mid estimate split equally
    budget: budget, budgetScope: scope, budgetPerPerson: budgetPP, budgetGroup: budgetGroup,
    verdict: verdict, warnings: warnings
  };
}
function fmt(n) { return Math.round(n).toLocaleString('en-IN'); }

/* splitBalances(entries, names) — who paid what, split equally among all
   named travellers unless entry.splitAmong (array of names) is given.
   Returns {balances:{name: net (+ is owed, - owes)}, settle:[{from,to,amount}]} */
function splitBalances(entries, names) {
  var people = (names || []).map(function (s) { return String(s).trim(); }).filter(Boolean);
  var bal = {};
  people.forEach(function (p) { bal[p] = 0; });
  (entries || []).forEach(function (e) {
    var amt = num(e && e.amount, 0), payer = String((e && e.paidBy) || '').trim();
    if (!amt || !payer) return;
    if (!(payer in bal)) { bal[payer] = 0; people.push(payer); }
    var among = (e.splitAmong && e.splitAmong.length ? e.splitAmong : people)
      .map(function (s) { return String(s).trim(); }).filter(Boolean);
    if (!among.length) among = [payer];
    among.forEach(function (p) { if (!(p in bal)) { bal[p] = 0; people.push(p); } });
    bal[payer] += amt;
    among.forEach(function (p) { bal[p] -= amt / among.length; });
  });
  Object.keys(bal).forEach(function (p) { bal[p] = Math.round(bal[p]); });
  var debtors = people.filter(function (p) { return bal[p] < 0; }).sort(function (a, b) { return bal[a] - bal[b]; });
  var creditors = people.filter(function (p) { return bal[p] > 0; }).sort(function (a, b) { return bal[b] - bal[a]; });
  var settle = [], di = 0, ci = 0;
  var dLeft = debtors.map(function (p) { return -bal[p]; }), cLeft = creditors.map(function (p) { return bal[p]; });
  while (di < debtors.length && ci < creditors.length) {
    var pay = Math.min(dLeft[di], cLeft[ci]);
    if (pay > 0) settle.push({ from: debtors[di], to: creditors[ci], amount: pay });
    dLeft[di] -= pay; cLeft[ci] -= pay;
    if (dLeft[di] === 0) di++;
    if (cLeft[ci] === 0) ci++;
  }
  return { balances: bal, settle: settle };
}

var api = { TIERS: TIERS, cityClass: cityClass, estimate: estimate, splitBalances: splitBalances, fmt: fmt };
if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
window.VoyageExpenses = api;

/* ---------- UI ---------- */
var KEY = 'voyage.expenses.v1';
var $ = function (s) { return document.querySelector(s); };
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
function save(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode */ } }
var state = Object.assign({ travellers: 2, scope: 'per-person', tier: 'comfort', bufferPct: 10,
  farePP: '', vehicleTotal: '', shopping: '', names: '', entries: [] }, load());
if (!Array.isArray(state.entries)) state.entries = [];

function readTrip() {
  var unlimited = $('#budget-unlimited') && $('#budget-unlimited').checked;
  var budget = unlimited ? null : num($('#budget-input') && $('#budget-input').value, 0) || null;
  return {
    days: clampInt($('#days-value') && $('#days-value').textContent, 1, 60, 3),
    destination: ($('#destination-search') && $('#destination-search').value || '').trim(),
    origin: ($('#origin-search') && $('#origin-search').value || '').trim(),
    startISO: ($('#events-start') && $('#events-start').value) || '',
    budget: budget
  };
}

var CSS = '.vx-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0}' +
  '.vx-grid label{font-size:.82rem;display:flex;flex-direction:column;gap:4px}' +
  '.vx-grid input,.vx-grid select{padding:8px;border-radius:8px;border:1px solid var(--border,rgba(128,128,128,.4));background:transparent;color:inherit;width:100%;box-sizing:border-box}' +
  '.vx-table{width:100%;border-collapse:collapse;font-size:.86rem;margin:8px 0}' +
  '.vx-table td,.vx-table th{padding:5px 4px;text-align:right}.vx-table td:first-child,.vx-table th:first-child{text-align:left}' +
  '.vx-table tr{border-bottom:1px solid var(--border,rgba(128,128,128,.25))}' +
  '.vx-total{font-weight:700}.vx-warn{font-size:.82rem;margin:4px 0}' +
  '.vx-verdict{padding:9px 11px;border-radius:10px;font-size:.88rem;margin:8px 0;background:rgba(128,128,128,.14)}' +
  '.vx-verdict.short{background:rgba(220,60,60,.16)}.vx-verdict.tight{background:rgba(230,160,30,.18)}' +
  '.vx-verdict.ok{background:rgba(60,180,90,.16)}.vx-verdict.roomy{background:rgba(70,140,230,.16)}' +
  '.vx-row{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}.vx-row input{flex:1;min-width:90px;padding:8px;border-radius:8px;border:1px solid var(--border,rgba(128,128,128,.4));background:transparent;color:inherit}' +
  '@media(max-width:560px){.vx-grid{grid-template-columns:1fr}}';

function field(id, label, inner) { return '<label>' + label + inner + '</label>'; }
function render() {
  var body = $('#vx-body'); if (!body) return;
  var trip = readTrip();
  var est = estimate({ days: trip.days, travellers: state.travellers, tier: state.tier,
    destination: trip.destination, budget: trip.budget, budgetScope: state.scope,
    intercityPerPerson: state.farePP === '' ? null : state.farePP,
    sharedVehicleTotal: state.vehicleTotal === '' ? null : state.vehicleTotal,
    shoppingPerPerson: state.shopping, bufferPct: state.bufferPct, startISO: trip.startISO });
  var names = String(state.names || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  var split = splitBalances(state.entries, names);
  var spent = state.entries.reduce(function (a, e) { return a + num(e.amount, 0); }, 0);
  var c = est.categories;
  function row(label, cat, unit) {
    return '<tr><td>' + label + ' <span class="style-hint">(' + unit + ')</span></td><td>₹' + fmt(cat.low) +
      '</td><td>₹' + fmt(cat.mid) + '</td><td>₹' + fmt(cat.high) + '</td></tr>';
  }
  body.innerHTML =
    '<p class="style-hint">Realistic planning ranges for India — not quotes, no payment taken. ' +
    esc(trip.origin || 'Your city') + ' → ' + esc(trip.destination || 'destination') + ' · ' + est.days +
    ' days / ' + est.nights + ' nights · ' + esc(est.city.label) + '.</p>' +
    '<div class="vx-grid">' +
    field('vx-trav', 'Travellers', '<input id="vx-trav" type="number" min="1" max="50" inputmode="numeric" value="' + esc(state.travellers) + '">') +
    field('vx-scope', 'Budget above is…', '<select id="vx-scope"><option value="per-person"' + (state.scope === 'per-person' ? ' selected' : '') + '>per person</option><option value="total"' + (state.scope === 'total' ? ' selected' : '') + '>total for everyone</option></select>') +
    field('vx-tier', 'Travel tier', '<select id="vx-tier">' + Object.keys(TIERS).map(function (k) {
      return '<option value="' + k + '"' + (state.tier === k ? ' selected' : '') + '>' + esc(TIERS[k].label) + '</option>'; }).join('') + '</select>') +
    field('vx-buffer', 'Buffer for surprises', '<select id="vx-buffer">' + [0, 5, 10, 15, 20].map(function (p) {
      return '<option value="' + p + '"' + (+state.bufferPct === p ? ' selected' : '') + '>' + p + '%</option>'; }).join('') + '</select>') +
    field('vx-fare', 'Real return fare / person ₹ (from Compare)', '<input id="vx-fare" type="number" min="0" inputmode="numeric" placeholder="e.g. 6500 — leave blank if unknown" value="' + esc(state.farePP) + '">') +
    field('vx-vehicle', '…or shared car total ₹ (whole group)', '<input id="vx-vehicle" type="number" min="0" inputmode="numeric" placeholder="e.g. 9000" value="' + esc(state.vehicleTotal) + '">') +
    field('vx-shop', 'Shopping / extras per person ₹', '<input id="vx-shop" type="number" min="0" inputmode="numeric" placeholder="0" value="' + esc(state.shopping) + '">') +
    field('vx-names', 'Names for splitting (comma separated)', '<input id="vx-names" type="text" placeholder="Heer, Friend" value="' + esc(state.names) + '">') +
    '</div>' +
    '<table class="vx-table"><tr><th>Per person</th><th>Low</th><th>Typical</th><th>High</th></tr>' +
    row('🏨 Stay', c.stay, est.nights + ' nights') +
    row('🍽️ Food', c.food, est.days + ' days') +
    row('🛺 Local transport', c.localTransport, est.days + ' days') +
    row('🎟️ Activities', c.activities, est.days + ' days') +
    (est.shoppingPerPerson ? '<tr><td>🛍️ Shopping/extras</td><td colspan="3">₹' + fmt(est.shoppingPerPerson) + '</td></tr>' : '') +
    (est.intercityPerPerson != null
      ? '<tr><td>✈️ Intercity <span class="style-hint">(' + esc(est.intercityNote) + ')</span></td><td colspan="3">₹' + fmt(est.intercityPerPerson) + '</td></tr>'
      : '<tr><td>✈️ Intercity</td><td colspan="3">not included — add your real fare above</td></tr>') +
    '<tr><td>🧯 Buffer ' + est.bufferPct + '%</td><td>₹' + fmt(est.bufferPerPerson.low) + '</td><td>₹' + fmt(est.bufferPerPerson.mid) + '</td><td>₹' + fmt(est.bufferPerPerson.high) + '</td></tr>' +
    '<tr class="vx-total"><td>Total per person' + (est.intercityPerPerson == null ? ' (on-ground only)' : '') + '</td><td>₹' + fmt(est.perPerson.low) + '</td><td>₹' + fmt(est.perPerson.mid) + '</td><td>₹' + fmt(est.perPerson.high) + '</td></tr>' +
    '<tr class="vx-total"><td>Group total (' + est.travellers + ' people, equal split ₹' + fmt(est.equalSplitPerPerson) + ' each typical)</td><td>₹' + fmt(est.group.low) + '</td><td>₹' + fmt(est.group.mid) + '</td><td>₹' + fmt(est.group.high) + '</td></tr>' +
    '</table>' +
    '<p class="style-hint">≈ ₹' + fmt(est.perPersonPerDay.mid) + ' per person per day (typical).' +
    (est.budgetPerPerson != null ? ' Your budget: ₹' + fmt(est.budgetPerPerson) + '/person (₹' + fmt(est.budgetGroup) + ' group).' : ' No budget limit set above.') + '</p>' +
    (est.verdict ? '<div class="vx-verdict ' + est.verdict.level + '" role="status">' + esc(est.verdict.text) + '</div>' : '') +
    est.warnings.map(function (w) { return '<p class="vx-warn">⚠️ ' + esc(w) + '</p>'; }).join('') +
    '<h4 style="margin:12px 0 4px">🧾 Actual expenses &amp; who owes whom</h4>' +
    '<p class="style-hint">Log what someone actually paid; it splits equally among the names above. Total logged: ₹' + fmt(spent) + '.</p>' +
    '<div class="vx-row"><input id="vx-e-label" placeholder="What (hotel, dinner…)" maxlength="60">' +
    '<input id="vx-e-amount" type="number" min="0" inputmode="numeric" placeholder="₹ amount">' +
    '<input id="vx-e-payer" placeholder="Paid by" maxlength="30" list="vx-name-list"><datalist id="vx-name-list">' +
    names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
    '<button type="button" class="craving-go" id="vx-e-add">Add</button></div>' +
    state.entries.map(function (e, i) {
      return '<p class="vx-warn">• ' + esc(e.label || 'Expense') + ' — ₹' + fmt(num(e.amount, 0)) + ' paid by ' + esc(e.paidBy) +
        ' <button type="button" class="craving-link" data-vx-del="' + i + '">remove</button></p>';
    }).join('') +
    (split.settle.length
      ? split.settle.map(function (s) { return '<p class="vx-warn">➡️ <b>' + esc(s.from) + '</b> pays <b>' + esc(s.to) + '</b> ₹' + fmt(s.amount) + '</p>'; }).join('')
      : (state.entries.length ? '<p class="vx-warn">✅ All settled — nobody owes anybody.</p>' : ''));
  bind();
}

function bind() {
  function on(id, key, parse) {
    var el = $(id); if (!el) return;
    el.addEventListener('change', function () { state[key] = parse ? parse(el.value) : el.value; save(state); render(); });
  }
  on('#vx-trav', 'travellers', function (v) { return clampInt(v, 1, 50, 1); });
  on('#vx-scope', 'scope'); on('#vx-tier', 'tier');
  on('#vx-buffer', 'bufferPct', function (v) { return +v; });
  on('#vx-fare', 'farePP'); on('#vx-vehicle', 'vehicleTotal');
  on('#vx-shop', 'shopping'); on('#vx-names', 'names');
  var add = $('#vx-e-add');
  if (add) add.onclick = function () {
    var label = $('#vx-e-label').value.trim(), amount = num($('#vx-e-amount').value, 0), payer = $('#vx-e-payer').value.trim();
    if (!amount || !payer) { $('#vx-e-amount').focus(); return; }
    state.entries.push({ label: label, amount: amount, paidBy: payer, at: Date.now() });
    save(state); render();
  };
  document.querySelectorAll('[data-vx-del]').forEach(function (b) {
    b.onclick = function () { state.entries.splice(+b.dataset.vxDel, 1); save(state); render(); };
  });
}

function inject() {
  if ($('#vx-card')) return;
  var host = $('.sidebar-content'); if (!host) return;
  var style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
  var card = document.createElement('div');
  card.className = 'glass-card'; card.id = 'vx-card';
  card.innerHTML = '<div class="glass-card-header"><div class="icon">🧮</div><h3>Expenses — what will it really cost?</h3></div>' +
    '<div id="vx-body" aria-live="polite"></div>';
  // Sit right after the Budget card so scope/travellers are next to the amount.
  var budgetInput = $('#budget-input');
  var budgetCard = budgetInput && budgetInput.closest('.glass-card');
  if (budgetCard && budgetCard.parentNode === host) host.insertBefore(card, budgetCard.nextSibling);
  else host.appendChild(card);
  render();
  // Re-price when the trip inputs change elsewhere in the app.
  ['budget-input', 'budget-unlimited', 'destination-search', 'origin-search', 'events-start'].forEach(function (id) {
    var el = document.getElementById(id);
    if (el) { el.addEventListener('input', render); el.addEventListener('change', render); }
  });
  document.querySelectorAll('.budget-chip').forEach(function (chip) { chip.addEventListener('click', function () { setTimeout(render, 0); }); });
  var daysEl = $('#days-value');
  if (daysEl && window.MutationObserver) new MutationObserver(render).observe(daysEl, { childList: true, characterData: true, subtree: true });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', inject);
else inject();
})();
