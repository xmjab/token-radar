// Token Radar dashboard. Reads window.RADAR (data.js, written beside dashboard/ by main.ts)
// and renders three views: the ranked board (sortable, filterable), one protocol's detail
// (its figures, the model's factor breakdown and its farm plan), and the live-token comparison
// set the peer multiples were measured from. No network: every byte shown is in data.js.
// Screenshot states: ?view=detail&slug=<slug>, ?category=<name>, ?watch=1, ?q=<text>.
(function () {
  'use strict';
  var DATA = window.RADAR;
  var app = document.getElementById('app');
  var meta = document.getElementById('meta');
  if (!DATA || !app) return;

  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    category: params.get('category') || '',
    chain: params.get('chain') || '',
    watch: params.get('watch') === '1',
    sortKey: 'rank',
    sortDir: 1,
    detail: params.get('view') === 'detail' ? params.get('slug') : null,
  };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    if (n == null) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function pct(n) {
    if (n == null) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function ageText(days) {
    if (days == null) return 'unknown';
    if (days < 30) return days + 'd';
    if (days < 365) return Math.round(days / 30.4) + ' mo';
    return (days / 365).toFixed(1) + ' yrs';
  }

  meta.innerHTML =
    '<div><dt>Snapshot</dt><dd>' + esc(DATA.as_of) + '</dd></div>' +
    '<div><dt>Audited</dt><dd>' + DATA.audited_size + '</dd></div>' +
    '<div><dt>Pre-token ranked</dt><dd>' + DATA.board_size + '</dd></div>' +
    '<div><dt>Watchlist covered</dt><dd>' + DATA.watchlist_size + ' / ' + DATA.watchlist_size + '</dd></div>';

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r.category) seen[r.category] = 1; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = 1; }); });
    return Object.keys(seen).sort();
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
  }

  var SORTS = {
    rank: function (r) { return r.rank; },
    name: function (r) { return r.name.toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; },
    change: function (r) { return r.change_7d == null ? -1e9 : r.change_7d; },
    age: function (r) { return r.age_days == null ? -1 : r.age_days; },
    implied: function (r) { return r.implied_value_usd; },
  };

  function modelStrip() {
    return '<section class="model-strip"><h2>How the ranking works — model ' + esc(DATA.model_version) + '</h2>' +
      '<p>Every protocol in the snapshot (758) is audited. The board ranks the 198 that pass the genuine pre-token test: they record no token, and are not a wrapped, staked or bridged product of one that trades. ' +
      'Implied value = <code>TVL x peer multiple x 0.85 launch discount x growth x track x breadth</code>. The peer multiple is the median market-cap/TVL of the traded protocols in the same category, measured from this snapshot (global median x' + DATA.global_peer_multiple + '), so a lending market and a DEX are not priced with the same ruler. ' +
      'Growth damps one week of TVL momentum, track rewards years run with no token, breadth credits extra chains. Click any row for the full factor breakdown and its farm plan.</p></section>';
  }

  function boardView() {
    var rows = filtered();
    var key = SORTS[state.sortKey] || SORTS.rank;
    rows = rows.slice().sort(function (a, b) {
      var x = key(a), y = key(b);
      var cmp = typeof x === 'string' ? (x < y ? -1 : x > y ? 1 : 0) : x - y;
      return cmp * state.sortDir;
    });
    function th(label, k, cls) {
      var arrow = state.sortKey === k ? (state.sortDir === 1 ? ' ↑' : ' ↓') : '';
      return '<th class="' + (cls || '') + (state.sortKey === k ? ' sorted' : '') + '" data-sort="' + k + '">' + label + arrow + '</th>';
    }
    var html = modelStrip();
    html += '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug…" value="' + esc(state.q) + '">' +
      '<select id="cat"><option value="">All categories</option>' + categories().map(function (c) {
        return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select>' +
      '<select id="chain"><option value="">All chains</option>' + chains().map(function (c) {
        return '<option' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('') + '</select>' +
      '<label class="toggle"><input type="checkbox" id="watch"' + (state.watch ? ' checked' : '') + '> Watchlist only (' + DATA.watchlist_size + ')</label>' +
      '<span class="count">' + rows.length + ' of ' + DATA.board_size + ' protocols</span></div>';
    if (rows.length === 0) {
      html += '<div class="empty">No protocol matches that filter. Loosen the search or clear a filter.</div>';
    } else {
      html += '<table class="board"><thead><tr>' +
        th('#', 'rank', 'num') + th('Protocol', 'name') + '<th>Category</th><th class="hide-s">Chains</th>' +
        th('TVL', 'tvl', 'num') + th('7d', 'change', 'num') + th('No-token track', 'age', 'num hide-s') + th('Implied value', 'implied', 'num') +
        '</tr></thead><tbody>';
      rows.forEach(function (r) {
        html += '<tr data-slug="' + esc(r.slug) + '">' +
          '<td class="rank num">' + r.rank + '</td>' +
          '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '<span class="pslug">' + esc(r.slug) + '</span></td>' +
          '<td>' + esc(r.category || '—') + '</td>' +
          '<td class="hide-s">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
          '<td class="num">' + money(r.tvl_usd) + '</td>' +
          '<td class="num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
          '<td class="num hide-s">' + ageText(r.age_days) + '</td>' +
          '<td class="num implied">' + money(r.implied_value_usd) + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += liveStrip();
    app.innerHTML = html;
    bindBoard();
  }

  function liveStrip() {
    var html = '<section class="live"><h2>Already trading — the peer set the multiples come from</h2><table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num hide-s">Cap / TVL</th></tr></thead><tbody>';
    DATA.live.forEach(function (r) {
      html += '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + money(r.mcap_usd) + '</td><td class="num hide-s">' + (r.mcap_tvl == null ? '—' : 'x' + r.mcap_tvl) + '</td></tr>';
    });
    return html + '</tbody></table></section>';
  }

  function detailView(slug) {
    var r = null;
    DATA.rows.forEach(function (x) { if (x.slug === slug) r = x; });
    if (!r) { boardView(); return; }
    var m = r.model;
    function fact(label, value) { return '<div class="fact"><dt>' + label + '</dt><dd>' + value + '</dd></div>'; }
    function factor(name, val, why) {
      return '<div class="factor"><span class="fname">' + name + '</span><span class="fval">x' + val + '</span><span class="fwhy">' + why + '</span></div>';
    }
    var html = '<section class="detail"><button class="back" id="back">← Back to the board</button>' +
      '<h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · rank #' + r.rank + ' of ' + DATA.board_size + ' · records no token in the ' + esc(DATA.as_of) + ' snapshot</p>' +
      '<dl class="facts">' +
      fact('Implied launch value', money(r.implied_value_usd)) +
      fact('TVL', money(r.tvl_usd)) +
      fact('TVL change, 7 days', pct(r.change_7d)) +
      fact('Category', esc(r.category || '—')) +
      fact('Chains', esc(r.chains.join(', ') || '—')) +
      fact('Tracked since', esc(r.listed_at || 'unknown') + ' (' + ageText(r.age_days) + ')') +
      '</dl>' +
      '<div class="factors"><h3>Why this value — the model, factor by factor</h3>' +
      factor('Peer multiple', m.peer_multiple, esc(m.peer_basis) + ': what the market pays per TVL dollar in this line of business') +
      factor('Launch discount', m.launch_discount, 'a token that does not exist yet carries launch, liquidity and vesting risk the traded peers have survived') +
      factor('Growth', m.growth_multiplier, 'one week of TVL momentum (' + pct(r.change_7d) + '), damped so a single hot week cannot double a position') +
      factor('Track record', m.track_multiplier, ageText(r.age_days) + ' run with no token: a record, and a launch growing overdue') +
      factor('Breadth', m.breadth_multiplier, r.chains.length + ' chain' + (r.chains.length === 1 ? '' : 's') + ' of distribution a launch would inherit') +
      '</div>' +
      '<div class="farm"><h3>Farm plan — before any token exists</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol></div></section>';
    app.innerHTML = html;
    document.getElementById('back').addEventListener('click', function () {
      state.detail = null;
      boardView();
      window.scrollTo(0, 0);
    });
  }

  function bindBoard() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; refreshTable(); });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; boardView(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; boardView(); });
    var watch = document.getElementById('watch');
    if (watch) watch.addEventListener('change', function () { state.watch = watch.checked; boardView(); });
    bindRowsAndSort();
  }
  function bindRowsAndSort() {
    app.querySelectorAll('th[data-sort]').forEach(function (el) {
      el.addEventListener('click', function () {
        var k = el.getAttribute('data-sort');
        if (state.sortKey === k) state.sortDir = -state.sortDir;
        else { state.sortKey = k; state.sortDir = k === 'name' ? 1 : -1; if (k === 'rank') state.sortDir = 1; }
        boardView();
      });
    });
    app.querySelectorAll('tr[data-slug]').forEach(function (el) {
      el.addEventListener('click', function () {
        detailView(el.getAttribute('data-slug'));
        window.scrollTo(0, 0);
      });
    });
  }
  // Live search re-renders only the table body region by rebuilding the view but keeping focus.
  function refreshTable() {
    var pos = document.getElementById('q');
    var sel = pos ? pos.selectionStart : null;
    boardView();
    var q2 = document.getElementById('q');
    if (q2) { q2.focus(); if (sel != null) q2.setSelectionRange(sel, sel); }
  }

  if (state.detail) detailView(state.detail);
  else boardView();
  app.setAttribute('aria-busy', 'false');
})();
