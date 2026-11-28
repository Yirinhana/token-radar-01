// Token Radar's dashboard (radar-2). Reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, filters, a per-protocol detail view with the model's own inputs,
// the protocol's farm plan, and a separate live-token view. No network: every byte shown is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var M = DATA.model;

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 10000) / 10000).toFixed(2).replace(/0$/, ''); }

  // The radar-2 model, recomputed in the page from the snapshot figures so the page's arithmetic
  // and board.json visibly agree. Log-scale TVL base, asymmetric growth, diminishing maturity,
  // category tilt, chain breadth, pre-token runway.
  function growthOf(row) {
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    g = Math.min(M.growth_cap, Math.max(M.growth_floor, g));
    if (g >= 0) return { pct: g, mult: 1 + M.growth_up_cap * (1 - Math.exp(-g / M.growth_up_scale)) };
    return { pct: g, mult: Math.max(M.growth_multiplier_floor, 1 + M.growth_down_slope * g) };
  }
  function maturityOf(age) {
    if (age === null || age === undefined) return M.unknown_age_multiplier;
    return M.maturity_floor + M.maturity_range * (1 - Math.exp(-Math.max(0, age) / M.maturity_scale_days));
  }
  function tiltOf(cat) {
    var c = (cat || '').toLowerCase();
    if (c.indexOf('leveraged farm') >= 0 || c.indexOf('basis trading') >= 0 || c.indexOf('prediction') >= 0) return 0.9;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0 || c.indexOf('derivative') >= 0 ||
      c.indexOf('perpetual') >= 0 || c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0 || c.indexOf('rwa') >= 0) return 1.1;
    return 1.0;
  }
  function breadthOf(chains) {
    var extra = Math.max(0, Math.min((chains || []).length - 1, M.breadth_max_chains));
    return 1 + M.breadth_per_chain * extra;
  }
  function runwayOf(age, pct) {
    if (age === null || age === undefined || age < 365 || pct < 0) return 1.0;
    return 1 + M.runway_max * (Math.min(age, M.runway_days) / M.runway_days);
  }
  function breakdown(row) {
    var base = Math.round(M.log_base_coefficient * Math.pow(Math.max(1, row.tvl_usd), M.log_base_exponent));
    var g = growthOf(row);
    var mat = maturityOf(row.age_days);
    var tilt = tiltOf(row.category);
    var br = breadthOf(row.chains);
    var run = runwayOf(row.age_days, g.pct);
    var implied = Math.max(1, Math.round(base * g.mult * mat * tilt * br * run));
    return { base: base, growthPct: g.pct, growthMult: g.mult, maturityMult: mat, tilt: tilt, breadthMult: br, runwayMult: run, implied: implied };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan: the same derivation main.ts writes to board.json (category, chains, TVL, age
  // decide the actions, the capital, the hold and every cost and time). No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : chainOf(p); }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 500;
    if (p.tvl_usd >= 1e9) return 250;
    if (p.tvl_usd >= 1e8) return 150;
    return 100;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 90;
    if (age < 365) return 60;
    if (age < 730) return 45;
    return 30;
  }
  function gasFor(chain) {
    var c = chain.toLowerCase();
    if (c.indexOf('ethereum') >= 0) return '$3 to $8';
    if (c.indexOf('solana') >= 0 || c.indexOf('base') >= 0 || c.indexOf('arbitrum') >= 0 || c.indexOf('optimism') >= 0) return 'under $1';
    return '$1 to $3';
  }
  function actionsFor(p, capital, chain, chain2) {
    var c = (p.category || '').toLowerCase();
    var n = p.name;
    var half = Math.round(capital / 2);
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return {
      primary: 'Supply $' + capital + ' of USDC to ' + n + ' on ' + chain + ' as collateral, then borrow $' + half + ' of a stablecoin against it and keep both legs open.',
      secondary: 'Repay $' + half + ' of the borrow, re-supply it, and leave a second $' + half + ' supply position open so the wallet shows repeated use.',
      risk: "Watch the borrow rate and the liquidation threshold: if the collateral ratio falls toward the protocol's minimum, top up collateral or repay before a liquidation." };
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return {
      primary: 'Provide $' + capital + " of liquidity to " + n + "'s deepest pool on " + chain + " (USDC paired with the chain's main asset) and keep the position in range.",
      secondary: 'Move $' + half + ' of the position to ' + n + ' on ' + chain2 + ' or into a second pool on ' + chain + ' and rebalance it once when the price moves.',
      risk: 'Watch impermanent loss and pool fees: a pool that earns less in fees than the position loses to price drift is a slow bleed, so check the fee APR weekly.' };
    if (c.indexOf('bridge') >= 0) return {
      primary: 'Bridge $' + capital + ' of USDC from ' + chain + ' to ' + chain2 + ' through ' + n + ', then use the bridged funds in an app on ' + chain2 + ' instead of bridging straight back.',
      secondary: 'Bridge $' + half + ' back through ' + n + ' a week later and bridge a third, smaller amount to a different destination chain the protocol supports.',
      risk: "Watch the bridge's finality window and its fee: a stuck or delayed transfer is the usual failure, so never bridge funds you need the same day." };
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return {
      primary: 'Stake $' + capital + " of the chain's staking asset through " + n + ' on ' + chain + ' and keep the liquid staking receipt in the same wallet.',
      secondary: 'Deposit the staking receipt worth about $' + half + ' into a restaking or lending position the protocol lists, so the same capital works twice.',
      risk: 'Watch the unstaking delay and any slashing or depeg risk on the receipt: the receipt can trade below the staked asset, so exit early if the discount widens.' };
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return {
      primary: 'Deposit $' + capital + ' of USDC as margin on ' + n + ' on ' + chain + ' and open one small hedged position, sized so a 10% move cannot liquidate it.',
      secondary: 'Close the first position, then open a second one in the opposite direction with $' + half + ' of margin and hold it for at least a week.',
      risk: 'Watch funding rates and liquidation price: a position held through a funding spike can bleed margin daily, so set the stop before you open it.' };
    if (c.indexOf('prediction') >= 0) return {
      primary: 'Fund $' + capital + ' on ' + n + ' and place one market position on an event you can judge, staking no more than $' + half + ' on a single outcome.',
      secondary: 'Take the other side of a second, smaller market with $' + half + ' and let both positions settle instead of trading in and out.',
      risk: "Watch the market's resolution rules and liquidity: thin markets move on one trade, so never chase a price that moved after the news." };
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('vault') >= 0) return {
      primary: 'Deposit $' + capital + ' into a ' + n + ' vault on ' + chain + ' and keep the vault shares in the wallet that made the deposit.',
      secondary: 'Deposit a second $' + half + ' into a different vault run by ' + n + ' on ' + chain2 + ' or ' + chain + ', so the wallet shows more than one allocation.',
      risk: "Watch the vault's strategy and its withdrawal delay: a vault that rotates into a losing strategy still charges its fee, so read the strategy note before depositing." };
    if (c.indexOf('stable') >= 0) return {
      primary: 'Mint or deposit $' + capital + ' of the stable asset through ' + n + ' on ' + chain + ' and hold it in the wallet instead of swapping it away at once.',
      secondary: 'Supply $' + half + ' of the minted stable asset to a lending market on ' + chain + ' and keep the supply position open alongside the mint.',
      risk: 'Watch the peg and the collateral backing: if the stable asset trades below $0.99 for more than a day, unwind the position rather than waiting it out.' };
    if (c.indexOf('rwa') >= 0) return {
      primary: 'Mint $' + capital + " of " + n + "'s yield-bearing asset on " + chain + ' and hold it in the wallet for the full qualifying window.',
      secondary: 'Use $' + half + ' of the minted asset as collateral in a lending market on ' + chain + ' and keep the loan small enough to survive a 20% price move.',
      risk: "Watch the underlying asset's redemption terms: real-world assets can pause redemptions, so never farm with funds you may need before the window ends." };
    if (c.indexOf('insurance') >= 0) return {
      primary: 'Buy $' + capital + ' of cover from ' + n + ' on ' + chain + ' for a position you actually hold, and keep the policy active for the full term.',
      secondary: "File one test claim inquiry through the protocol's own process (without a loss) to confirm the policy is recorded, then renew the cover once.",
      risk: "Watch the cover's exclusions and its payout cap: a policy that excludes the exact failure you hold it for pays nothing, so read the terms before buying." };
    if (c.indexOf('basis') >= 0) return {
      primary: 'Deposit $' + capital + " of USDC into " + n + "'s basis strategy on " + chain + ' and keep the position open through at least one funding cycle.',
      secondary: 'Withdraw $' + half + ', redeposit it a week later, and keep a note of the funding rate on each date so the activity spans two cycles.',
      risk: 'Watch the funding rate: a basis trade earns when funding is positive and pays when it flips, so exit if funding stays negative for a week.' };
    if (c.indexOf('payment') >= 0) return {
      primary: 'Send $' + capital + ' of USDC through ' + n + ' on ' + chain + ' to a wallet you control, then keep $' + half + " of it in the protocol's balance for the window.",
      secondary: 'Make a second, smaller payment of $' + half + ' through ' + n + ' a week later and leave the receipt in the wallet\'s history.',
      risk: "Watch the payment's settlement time and fee: a payment rail that holds funds for days is a cost, so test with the small amount first." };
    return {
      primary: 'Deposit $' + capital + ' of USDC into ' + n + ' on ' + chain + ' and keep the position open for the full qualifying window.',
      secondary: 'Add a second $' + half + ' deposit on ' + chain2 + ' or into a second feature of ' + n + ', and interact with the protocol once a week.',
      risk: "Watch the protocol's own announcements and the position's value: a sudden TVL drop or a paused contract is the signal to unwind, not to add more." };
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var chain2 = secondChainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasFor(chain);
    var a = actionsFor(p, capital, chain, chain2);
    var weekly = Math.max(1, Math.round(hold / 7));
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline on paper, never in a screenshot.', cost: gas + ' of gas for the first transaction', time: '5 minutes' },
      { text: a.primary, cost: '$' + capital + ' of capital and about ' + gas + ' of gas', time: '15 minutes to set up' },
      { text: a.secondary, cost: 'about $' + Math.round(capital / 2) + ' of capital and ' + gas + ' of gas', time: '15 minutes' },
      { text: 'Do one qualifying action each week for ' + weekly + ' weeks, such as a deposit, a borrow, a swap, a vote or a claim, and keep every receipt.', cost: 'about ' + gas + ' of gas a week', time: '10 minutes a week' },
      { text: 'Hold the main position for at least ' + hold + ' days so the activity is counted in more than one snapshot, and do not withdraw early.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: a.risk + " Check the protocol's own page weekly and note any change in rates, terms or TVL before adding more funds.", cost: 'no fee to check', time: '10 minutes a week' },
      { text: "When the window ends, open the protocol's own points or rewards page from its official site, claim only from the link it publishes, and withdraw the position in two parts.", cost: 'no fee to check, and never pay to claim', time: '20 minutes' }
    ].map(stepText);
  }

  function isWatchlist(r) { return r.tvl_usd >= DATA.floor_usd; }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch') === '1') state.watchOnly = true;
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchOnly) params.set('watch', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.watchOnly && !isWatchlist(r)) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'rank') { av = a.rank; bv = b.rank; }
      else if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'TOKEN RADAR' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Top of the board: ' + (top ? top.name + ' at ' + fmtUsd(top.implied_value_usd) : 'n/a') + '. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var ch = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    ch.addEventListener('change', function () { state.chain = ch.value; writeHash(); render(); });
    var watch = el('label', { class: 'check' },
      el('input', { type: 'checkbox', id: 'watch', checked: state.watchOnly ? 'checked' : null, 'aria-label': 'Watchlist only' }),
      el('span', { text: 'Watchlist only' })
    );
    watch.querySelector('input').addEventListener('change', function (e) { state.watchOnly = e.target.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), ch),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), watch),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' of ' + DATA.board_size + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchOnly = false; writeHash(); render(); } })
      ));
    }
    var max = DATA.rows[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (r.chains && r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, isWatchlist(r) ? el('span', { class: 'badge', text: 'watchlist' }) : el('span', { class: 'status', text: 'early' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Scope' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Live token: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking and never scored.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed (radar-2)' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( 40 x tvl^0.6 x growth x maturity x tilt x breadth x runway )'
      ),
      el('ul', { class: 'model-list' },
        el('li', { text: 'Base: 40 x TVL^0.6. Log-scale, so a 100x bigger TVL is worth about 16x more, not 100x.' }),
        el('li', { text: 'Growth: 7d change clamped to [-80, +200]. Rises saturate (1 + 0.35 x (1 - e^(-g/25))); falls are punished linearly at 0.012 per point, floor 0.15.' }),
        el('li', { text: 'Maturity: 0.55 + 0.45 x (1 - e^(-age/540)). One year with no token gives 0.77, three years 0.94; unknown age uses 0.70.' }),
        el('li', { text: 'Tilt: lending, CDP, derivatives, staking and RWA score 1.10; leveraged farming, basis trading and prediction score 0.90; the rest 1.00.' }),
        el('li', { text: 'Breadth: +3% per extra chain, up to five extra chains (max 1.15). Runway: up to +12% for protocols over a year old still growing with no token.' }),
        el('li', { text: 'Age is measured from the snapshot date ' + DATA.as_of + ' only. The model never uses the wall clock, the network, or a protocol name.' })
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var b = breakdown(row);
    var match = b.implied === row.implied_value_usd;
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (isWatchlist(row) ? '  ·  watchlist' : '  ·  early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value breakdown' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Log-scale base (40 x TVL^0.6)' }), el('b', { class: 'num', text: fmtUsd(b.base) })),
        el('div', null, el('span', { text: 'Seven-day growth (' + fmtPct(row.change_7d) + ')' }), el('b', { class: 'num', text: 'x' + fmtMult(b.growthMult) })),
        el('div', null, el('span', { text: 'Maturity (' + fmtAge(row.age_days) + ' with no token)' }), el('b', { class: 'num', text: 'x' + fmtMult(b.maturityMult) })),
        el('div', null, el('span', { text: 'Category tilt (' + (row.category || 'Other') + ')' }), el('b', { class: 'num', text: 'x' + fmtMult(b.tilt) })),
        el('div', null, el('span', { text: 'Chain breadth (' + (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's') + ')' }), el('b', { class: 'num', text: 'x' + fmtMult(b.breadthMult) })),
        el('div', null, el('span', { text: 'Pre-token runway' }), el('b', { class: 'num', text: 'x' + fmtMult(b.runwayMult) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': base x growth x maturity x tilt x breadth x runway = ' + fmtUsd(b.implied) + (match ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan — 7 steps' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
