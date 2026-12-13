// Token Radar dashboard: renders window.TOKEN_RADAR (written by main.ts).
//
// The page is offline and static. Hash routes: "#/" the board, "#/p/<slug>"
// a protocol's detail view, "#/f/watchlist", "#/f/candidate" or
// "#/f/adjacent" a filtered board. Rank is the model's claim; the sort
// control only reorders the display. The peer table under "How the ranking
// works" is the evidence every base multiple is measured from: the median
// market-cap/TVL ratio of the snapshot's trading protocols, per category.

(function () {
  var D = window.TOKEN_RADAR;
  if (!D) {
    document.getElementById('meta').textContent = 'No radar data: data.js did not load.';
    window.__shotReady = true;
    return;
  }
  var rows = D.rows;
  var live = D.live;
  var peers = D.peers || [];
  var peerByCat = {};
  peers.forEach(function (s) { peerByCat[s.category] = s; });

  function esc(s) {
    return String(s).replace(/[&<>\"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v === null || v === undefined) return '—';
    var abs = Math.abs(v);
    if (abs >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function moneyFull(v) {
    if (v === null || v === undefined) return 'not recorded';
    return '$' + Math.round(v).toLocaleString('en-US');
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    var cls = v > 0 ? 'up' : v < 0 ? 'down' : '';
    var sign = v > 0 ? '+' : '';
    return '<span class="' + cls + '">' + sign + v.toFixed(1) + '%</span>';
  }
  function years(a) {
    if (a === null || a === undefined) return 'not reported';
    if (a < 1) return Math.round(a * 12) + ' mo';
    return a.toFixed(1) + ' yrs';
  }
  function badge(r) {
    if (r.tier === 'watchlist') return '<span class="badge watch">WATCHLIST</span>';
    if (r.tier === 'adjacent') return '<span class="badge adj">ADJACENT</span>';
    return '<span class="badge cand">LAUNCH CANDIDATE</span>';
  }
  var maxLog = Math.log10(Math.max.apply(null, rows.map(function (r) { return r.implied_value_usd; })));
  var minLog = Math.log10(Math.min.apply(null, rows.map(function (r) { return r.implied_value_usd; })));
  function vbar(v) {
    var w = 6 + 94 * (Math.log10(v) - minLog) / Math.max(0.001, maxLog - minLog);
    return '<span class="vbar" style="width:' + w.toFixed(1) + '%"></span>';
  }

  // ---- header, stats, peer evidence, live section
  document.getElementById('meta').textContent =
    'Snapshot ' + D.meta.as_of + ' · ' + D.meta.protocols_total +
    ' protocols at or above $5M TVL · watchlist floor $' +
    (D.meta.floor_usd / 1e6).toFixed(0) + 'M · ' + D.meta.rows +
    ' ranked · multiples measured from ' + D.meta.peer_total +
    ' trading peers (global median ' + D.meta.global_median + ')';
  document.getElementById('asof').textContent = D.meta.as_of;
  document.getElementById('stats').innerHTML =
    '<div class="stat"><b>' + D.meta.rows + '</b><span>protocols ranked</span></div>' +
    '<div class="stat"><b>' + D.meta.watchlist_size + '</b><span>on the watchlist</span></div>' +
    '<div class="stat"><b>' + D.meta.candidates + '</b><span>launch candidates below the floor</span></div>' +
    '<div class="stat"><b>' + D.meta.peer_total + '</b><span>trading peers behind the multiples</span></div>' +
    '<div class="stat"><b>' + D.meta.live_total + '</b><span>already record a token</span></div>';
  document.getElementById('peer-note').textContent =
    'Measured from the snapshot itself: every protocol that records a token and a positive market cap (' +
    D.meta.peer_total + ' of ' + D.meta.live_total + ' trading protocols) contributes its market-cap/TVL ratio. ' +
    'Global median ' + D.meta.global_median + '. Categories with 8+ peers use their own median; thinner ones shrink toward the global median; a category with no peer uses the global median.';
  document.getElementById('peer-rows').innerHTML = peers.map(function (s) {
    var iqr = s.q25 === null ? '—' : s.q25 + ' – ' + s.q75;
    var med = s.median === null ? 'no peer' : s.median;
    return '<tr><td>' + esc(s.category) + '</td><td class="num">' + s.peers + '</td>' +
      '<td class="num">' + med + '</td><td class="num">' + iqr + '</td>' +
      '<td class="num base">' + s.base + '</td><td class="basis">' + esc(s.basis) + '</td></tr>';
  }).join('');
  document.getElementById('live-note').textContent =
    'Showing the top ' + D.meta.live_shown + ' of ' + D.meta.live_total +
    ' protocols whose token already trades, by market cap. The ' + D.meta.peer_total +
    ' with a positive market cap are the peer set behind the multiples.';
  document.getElementById('live-rows').innerHTML = live.map(function (p) {
    return '<tr><td class="name"><b>' + esc(p.name) + '</b><small>' + esc(p.slug) + '</small></td>' +
      '<td>' + esc(p.symbol || '—') + '</td><td>' + esc(p.category || '—') + '</td>' +
      '<td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + moneyFull(p.mcap_usd) + '</td>' +
      '<td class="num">' + (p.ratio === null ? '—' : p.ratio) + '</td></tr>';
  }).join('');

  // ---- filters
  var catSel = document.getElementById('category');
  var chainSel = document.getElementById('chain');
  var cats = [];
  var chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort();
  chains.sort();
  cats.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c; catSel.appendChild(o);
  });
  chains.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c; o.textContent = c; chainSel.appendChild(o);
  });

  var qEl = document.getElementById('q');
  var statusEl = document.getElementById('status');
  var sortEl = document.getElementById('sort');

  function visible() {
    var q = qEl.value.trim().toLowerCase();
    var st = statusEl.value;
    var cat = catSel.value;
    var chain = chainSel.value;
    var out = rows.filter(function (r) {
      if (st !== 'all' && r.tier !== st) return false;
      if (cat && r.category !== cat) return false;
      if (chain && r.chains.indexOf(chain) < 0) return false;
      if (q && (r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0)) return false;
      return true;
    });
    var s = sortEl.value;
    out.sort(function (a, b) {
      if (s === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (s === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      if (s === 'age') return (b.age_years || 0) - (a.age_years || 0);
      if (s === 'multiple') return b.multiple - a.multiple;
      return b.implied_value_usd - a.implied_value_usd;
    });
    return out;
  }

  function renderBoard() {
    var list = visible();
    document.getElementById('count').textContent = list.length + ' of ' + rows.length + ' shown';
    document.getElementById('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.rank <= 3 ? ' class="top3"' : '') + '><td class="rank">' + r.rank + '</td>' +
        '<td class="name"><b>' + esc(r.name) + '</b><small>' + esc(r.slug) + '</small></td>' +
        '<td>' + badge(r) + '</td><td>' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + years(r.age_years) + '</td>' +
        '<td class="num mult">' + r.multiple.toFixed(3) + '<small>' + (r.peer_n === 1 ? '1 peer' : r.peer_n + ' peers') + '</small></td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b>' + vbar(r.implied_value_usd) + '</td></tr>';
    }).join('');
  }

  function renderDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var el = document.getElementById('detail');
    if (!r) { el.hidden = true; el.innerHTML = ''; return; }
    var growthPct = r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%';
    var peer = peerByCat[r.category || 'Uncategorised'] || {};
    var peerLine;
    if (peer.peers >= 8) {
      peerLine = 'Base ' + r.base_multiple + ' is the median market-cap/TVL ratio of ' + peer.peers +
        ' trading ' + esc(r.category) + ' protocols in this snapshot (middle half ' + peer.q25 + ' – ' + peer.q75 + ').';
    } else if (peer.peers > 0) {
      peerLine = 'Base ' + r.base_multiple + ' starts from the median ratio ' + peer.median + ' of only ' + peer.peers +
        ' trading ' + esc(r.category) + ' peer' + (peer.peers === 1 ? '' : 's') +
        ', shrunk toward the global median ' + D.meta.global_median + ' so a thin peer set cannot set an extreme price.';
    } else {
      peerLine = 'No trading ' + esc(r.category || 'uncategorised') + ' protocol in this snapshot records a positive market cap, so the base is the global median ' +
        D.meta.global_median + ' across all ' + D.meta.peer_total + ' peers.';
    }
    var tierLine = r.tier === 'watchlist'
      ? 'It is on the house watchlist: TVL at or above the $50M floor, recording no token.'
      : r.tier === 'adjacent'
        ? 'It is flagged ADJACENT: pre-token by the snapshot record, but its category is a product of a token that already trades, so the watchlist rule sets it aside. It is one of 22 adjacent rows completing the 200, and is never passed off as a launch candidate.'
        : 'It is a launch candidate below the $50M floor: recording no token, and no sign of being a product of a token that already trades.';
    el.innerHTML =
      '<button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'uncategorised') + ' · ' +
      esc(r.chains.join(', ')) + ' · ' + badge(r) + '</p>' +
      '<p>This protocol <strong>records no token</strong> in the snapshot. ' + tierLine +
      ' The board ranks it #' + r.rank + ' of ' + rows.length + ' by implied value.</p>' +
      '<div class="grid">' +
      '<div class="cell"><b>' + moneyFull(r.tvl_usd) + '</b><span>Total value locked</span></div>' +
      '<div class="cell"><b>' + growthPct + '</b><span>TVL change, 7 days</span></div>' +
      '<div class="cell"><b>' + years(r.age_years) + '</b><span>running with no token' + (r.listed_at ? ' (tracked since ' + esc(r.listed_at) + ')' : ' (no tracked-since date reported)') + '</span></div>' +
      '<div class="cell"><b>' + moneyFull(r.implied_value_usd) + '</b><span>Implied value</span></div>' +
      '</div>' +
      '<div class="formula"><strong>How #' + r.rank + ' was priced</strong><br>' +
      '<span class="eq">' + moneyFull(r.tvl_usd) + ' TVL × ' + r.multiple.toFixed(3) + ' = ' + moneyFull(r.implied_value_usd) + '</span><br>' +
      'Multiple ' + r.multiple.toFixed(3) + ' = base ' + r.base_multiple + ' × ' + r.growth_factor.toFixed(2) +
      ' momentum × ' + r.seasoning_factor.toFixed(2) + ' seasoning. ' + peerLine +
      ' Momentum reads the 7-day change (' + growthPct + ', clamped to −50%…+100%, weighted 0.6); seasoning reads ' +
      years(r.age_years) + ' with no token recorded (+12% a year, up to five).</div>' +
      '<h2>Farm plan — what to do about it</h2>' +
      '<div class="budget"><strong>Plan budget:</strong> up to $' + r.farm_budget.capital +
      ' of capital, about $' + r.farm_budget.gas_lo + '-$' + r.farm_budget.gas_hi +
      ' in network fees, ' + r.farm_budget.weeks + ' weeks end to end. Every step below carries its own cost and time.</div>' +
      '<ol class="steps">' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="fine">The plan is built from this protocol\'s own record: its category, TVL, chains, 7-day change and tracked-since date. Check the protocol\'s own docs before you put money in; nothing here predicts a token will be issued.</p>';
    el.hidden = false;
    document.getElementById('back').addEventListener('click', function () {
      location.hash = '#/';
    });
    el.scrollIntoView();
  }

  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/p\/(.+)$/);
    if (m) {
      renderBoard();
      renderDetail(decodeURIComponent(m[1]));
      return;
    }
    var f = h.match(/^#\/f\/(watchlist|candidate|adjacent)$/);
    if (f) statusEl.value = f[1];
    document.getElementById('detail').hidden = true;
    document.getElementById('detail').innerHTML = '';
    renderBoard();
  }

  document.getElementById('rows').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) location.hash = '#/p/' + encodeURIComponent(tr.getAttribute('data-slug'));
  });
  [qEl, statusEl, catSel, chainSel, sortEl].forEach(function (el) {
    el.addEventListener('input', renderBoard);
    el.addEventListener('change', renderBoard);
  });
  window.addEventListener('hashchange', route);

  route();
  window.__shotReady = true;
})();
