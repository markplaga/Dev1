/*
 * Mark's Workshop menu: a small corner button for any app.
 *   Suggest a change  -> pre-filled GitHub suggestion form (viewer's own account)
 *   Show what I made  -> GitHub Discussions, Show and tell
 *   Watch the tour    -> the app's YouTube tour (optional)
 *
 * Usage, before </body>:
 *   <script src="workshop-menu.js" data-repo="markplaga/Flipbook-Maker"
 *           data-tour="https://youtu.be/XXXX"></script>
 *
 * Options (data attributes on the script tag):
 *   data-repo      owner/repo (required)
 *   data-tour      link to the YouTube tour (optional; hides the item if missing)
 *   data-position  bottom-left (default) | bottom-right | top-left | top-right
 *   data-hidden    "true" = no corner button; open it from your own UI with
 *                  window.WorkshopMenu.open()
 *
 * No dependencies, styles isolated in a shadow root, hidden when printing.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  if (!script || window.WorkshopMenu) return;
  var repo = (script.dataset.repo || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
    console.warn('[workshop-menu] data-repo="owner/repo" is required');
    return;
  }
  var tour = (script.dataset.tour || '').trim();
  var position = script.dataset.position || 'bottom-left';
  var hidden = script.dataset.hidden === 'true';
  var gh = 'https://github.com/' + repo;
  var links = {
    suggest: gh + '/issues/new?template=suggestion.yml',
    show: gh + '/discussions/new?category=show-and-tell',
    signup: 'https://github.com/signup'
  };
  var SKIP_KEY = 'workshop-menu:skip-explainer';

  function skipExplainer() {
    try { return localStorage.getItem(SKIP_KEY) === '1'; } catch (e) { return false; }
  }
  function setSkip(v) {
    try { v ? localStorage.setItem(SKIP_KEY, '1') : localStorage.removeItem(SKIP_KEY); } catch (e) {}
  }

  var host = document.createElement('div');
  host.setAttribute('data-workshop-menu', '');
  var root = host.attachShadow({ mode: 'open' });
  var v = position.split('-');
  var vert = v[0] === 'top' ? 'top' : 'bottom';
  var horiz = v[1] === 'right' ? 'right' : 'left';

  root.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '.wm{position:fixed;' + vert + ':14px;' + horiz + ':14px;z-index:2147483000;' +
    'font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f1d1a;' +
    '--bg:#fffdf8;--line:#d9d3c7;--muted:#6b665d;--accent:#b8452a;--hover:#f3efe6}' +
    '@media (prefers-color-scheme:dark){.wm{color:#f1ede5;--bg:#24221f;--line:#45413a;--muted:#a9a397;--accent:#e0795c;--hover:#2f2c28}}' +
    '@media print{.wm{display:none}}' +
    '.pill{display:flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;border:1px solid var(--line);' +
    'background:var(--bg);color:inherit;font:inherit;font-size:13px;cursor:pointer;opacity:.82;transition:opacity .15s}' +
    '.pill:hover,.pill:focus-visible,.pill[aria-expanded=true]{opacity:1}' +
    '.dot{width:8px;height:8px;border-radius:50%;background:var(--accent)}' +
    '.panel{position:absolute;' + horiz + ':0;' + (vert === 'bottom' ? 'bottom:44px' : 'top:44px') + ';' +
    'width:min(300px,calc(100vw - 28px));background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:6px}' +
    '.panel[hidden]{display:none}' +
    '.item{display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-radius:8px;background:none;' +
    'color:inherit;font:inherit;text-decoration:none;cursor:pointer;box-sizing:border-box}' +
    '.item:hover,.item:focus-visible{background:var(--hover)}' +
    '.item b{display:block;font-weight:600}' +
    '.item span{display:block;font-size:12.5px;color:var(--muted)}' +
    '.foot{padding:8px 12px 6px;font-size:12px;color:var(--muted);border-top:1px solid var(--line);margin-top:4px}' +
    '.explain{padding:12px}' +
    '.explain h2{font-size:15px;margin:0 0 6px}' +
    '.explain p{margin:0 0 10px;color:var(--muted);font-size:13px}' +
    '.btn{display:block;text-align:center;padding:9px 12px;border-radius:8px;text-decoration:none;font-weight:600;margin-top:8px}' +
    '.primary{background:var(--accent);color:#fff}' +
    '.secondary{border:1px solid var(--line);color:inherit}' +
    '.row{display:flex;align-items:center;gap:6px;margin-top:10px;font-size:12px;color:var(--muted)}' +
    '.back{background:none;border:0;color:var(--muted);font:inherit;font-size:12px;cursor:pointer;padding:0;margin-bottom:6px}' +
    '</style>' +
    '<div class="wm">' +
    '<div class="panel" id="panel" role="dialog" aria-label="Mark\'s Workshop" hidden></div>' +
    (hidden ? '' : '<button class="pill" id="pill" aria-haspopup="dialog" aria-expanded="false" aria-controls="panel">' +
      '<span class="dot"></span>Ideas?</button>') +
    '</div>';

  var panel = root.getElementById('panel');
  var pill = root.getElementById('pill');

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  function renderMenu() {
    panel.innerHTML =
      '<button class="item" data-act="suggest"><b>Suggest a change</b><span>Approved ideas get built, with your name on them</span></button>' +
      '<button class="item" data-act="show"><b>Show what I made</b><span>Share a photo or video of your creation</span></button>' +
      (tour ? '<a class="item" href="' + esc(tour) + '" target="_blank" rel="noopener"><b>Watch the tour</b><span>See everything this app can do</span></a>' : '') +
      '<div class="foot">A Mark\'s Workshop app</div>';
  }

  function renderExplainer(kind) {
    var isSuggest = kind === 'suggest';
    panel.innerHTML =
      '<div class="explain">' +
      '<button class="back" data-act="menu">&larr; Back</button>' +
      '<h2>' + (isSuggest ? 'Suggest a change' : 'Show what you made') + '</h2>' +
      '<p>' + (isSuggest
        ? 'Suggestions live on GitHub so your name stays attached to your idea. If Mark approves it, it gets built and you get the credit.'
        : 'Post a photo or short video in Show and tell on GitHub. You can also tag Mark\'s Workshop on Instagram.') + '</p>' +
      '<p>A GitHub account is free and takes about two minutes.</p>' +
      '<a class="btn primary" data-go="' + kind + '" href="' + esc(links[kind]) + '" target="_blank" rel="noopener">Continue to GitHub</a>' +
      '<a class="btn secondary" href="' + links.signup + '" target="_blank" rel="noopener">Make a free GitHub account</a>' +
      '<label class="row"><input type="checkbox" id="skip"> Skip this next time</label>' +
      '</div>';
  }

  function open() {
    renderMenu();
    panel.hidden = false;
    if (pill) pill.setAttribute('aria-expanded', 'true');
    var first = panel.querySelector('.item');
    if (first) first.focus();
  }
  function close() {
    panel.hidden = true;
    if (pill) pill.setAttribute('aria-expanded', 'false');
  }
  function go(kind) {
    var a = document.createElement('a');
    a.href = links[kind]; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    close();
  }

  panel.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act],[data-go]');
    if (!t) return;
    if (t.dataset.go) {
      var skip = root.getElementById('skip');
      if (skip && skip.checked) setSkip(true);
      setTimeout(close, 0);
      return; // the link itself opens GitHub
    }
    var act = t.dataset.act;
    if (act === 'menu') return renderMenu();
    if (act === 'suggest' || act === 'show') {
      if (skipExplainer()) return go(act);
      renderExplainer(act);
    }
  });
  if (pill) pill.addEventListener('click', function () { panel.hidden ? open() : close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) close(); });
  document.addEventListener('pointerdown', function (e) {
    if (!panel.hidden && !e.composedPath().includes(host)) close();
  });

  function mount() { document.body.appendChild(host); }
  document.body ? mount() : document.addEventListener('DOMContentLoaded', mount);

  window.WorkshopMenu = {
    open: open,
    close: close,
    suggest: function () { skipExplainer() ? go('suggest') : (open(), renderExplainer('suggest')); },
    show: function () { skipExplainer() ? go('show') : (open(), renderExplainer('show')); },
    resetExplainer: function () { setSkip(false); }
  };
})();
