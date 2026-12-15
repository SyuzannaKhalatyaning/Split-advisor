/* Split Advisor side panel. All user text is set with textContent, never as markup. */
(function () {
  'use strict';
  var SA = window.SplitAdvisor;
  var LAB = SA.SPLIT_LAB_URL;

  var EXAMPLES = {
    voice: 'import pandas as pd\nfrom sklearn.preprocessing import StandardScaler\nfrom sklearn.model_selection import train_test_split, GridSearchCV\nfrom sklearn.svm import SVC\n\ndf = pd.read_csv("voice_recordings.csv")   # several recordings per patient_id\nX = df.drop(columns=["label", "patient_id"])\ny = df["label"]\n\nscaler = StandardScaler()\nX = scaler.fit_transform(X)\n\nX_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2)\n\ngrid = GridSearchCV(SVC(), {"C": [0.1, 1, 10]}, cv=5)\ngrid.fit(X_train, y_train)\nprint("Accuracy:", grid.best_score_)\nprint("Test accuracy:", grid.score(X_test, y_test))\n',
    sales: 'import pandas as pd\nfrom sklearn.ensemble import RandomForestRegressor\nfrom sklearn.model_selection import train_test_split, cross_val_score\n\ndf = pd.read_csv("monthly_sales.csv", parse_dates=["date"])\ndf["lag_1"] = df["sales"].shift(1)\ndf["rolling_3"] = df["sales"].rolling(3).mean()\ndf = df.dropna()\n\nX = df[["lag_1", "rolling_3"]]\ny = df["sales"]\n\nX_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=0)\n\nmodel = RandomForestRegressor()\nscores = cross_val_score(model, X, y, cv=5)\n'
  };
  var LEVEL_LABEL = { warn: 'Likely problem', check: 'Worth checking', info: 'Suggestion', ok: 'Looks right' };

  function $(s) { return document.querySelector(s); }
  function el(tag, props) {
    var n = document.createElement(tag), i, kids = Array.prototype.slice.call(arguments, 2);
    if (props) Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    });
    (function add(list) {
      list.forEach(function (c) {
        if (c == null || c === false) return;
        if (Array.isArray(c)) return add(c);
        n.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
      });
    })(kids);
    return n;
  }

  /* ---------- state and storage ---------- */
  var state = { tab: 'code', code: '', answers: {} };
  SA.QUESTIONS.forEach(function (q) { state.answers[q.k] = q.v; });
  var saveTimer = null;
  function load() {
    return new Promise(function (res) {
      try { chrome.storage.local.get('splitAdvisor', function (v) { res((v && v.splitAdvisor) || null); }); }
      catch (e) { res(null); }
    });
  }
  function flush() {
    clearTimeout(saveTimer);
    try { chrome.storage.local.set({ splitAdvisor: state }); } catch (e) { /* not in an extension */ }
  }
  // typing is saved after a short pause; tab and answer changes are saved at once
  function save(now) {
    if (now) return flush();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 300);
  }
  window.addEventListener('pagehide', flush);

  /* ---------- copy ---------- */
  function copyText(text, btn) {
    function done(ok) {
      var old = btn.textContent;
      btn.textContent = ok ? 'Copied' : 'Press Ctrl+C';
      setTimeout(function () { btn.textContent = old; }, 1400);
    }
    try {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } catch (e) { fallback(); }
    function fallback() {
      var pre = btn.parentNode.querySelector('pre');
      var r = document.createRange(); r.selectNodeContents(pre);
      var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); done(false);
    }
  }
  function codeBlock(text) {
    var box = el('div', { class: 'code' }, el('pre', { text: text }));
    box.appendChild(el('button', { class: 'copy', type: 'button', text: 'Copy', 'aria-label': 'Copy code', onclick: function (e) { copyText(text, e.currentTarget); } }));
    return box;
  }

  /* ---------- paste code tab ---------- */
  function renderResults() {
    var host = $('#results');
    host.replaceChildren();
    if (!state.code.trim()) {
      host.appendChild(el('p', { class: 'empty', text: 'Paste your code above, or try an example. Findings appear here with the lines they come from.' }));
      return;
    }
    var r = SA.scan(state.code), c = r.counts, ctx = r.context;

    var sum = el('div', { class: 'summary' });
    [['warn', c.warn], ['check', c.check], ['info', c.info], ['ok', c.ok]].forEach(function (p) {
      if (p[1]) sum.appendChild(el('span', { class: 'pill ' + p[0], text: p[1] + ' ' + LEVEL_LABEL[p[0]].toLowerCase() }));
    });
    var bits = [];
    if (ctx.group) bits.push(['Grouped rows', ctx.group]);
    if (ctx.time) bits.push(['Time-ordered', ctx.time]);
    if (ctx.classification) bits.push(['Classification', 'yes']);
    if (ctx.tuning) bits.push(['Tuning', 'yes']);
    var top = el('div', { class: 'card' }, sum);
    if (bits.length) {
      var cx = el('div', { class: 'ctx' }, 'What the code suggests:');
      bits.forEach(function (b) { cx.appendChild(document.createTextNode(' ' + b[0] + ' ')); cx.appendChild(el('b', { text: b[1] })); cx.appendChild(document.createTextNode(' ·')); });
      cx.removeChild(cx.lastChild);
      top.appendChild(cx);
      top.appendChild(el('div', { class: 'row' }, el('button', { class: 'btn ghost', type: 'button', text: 'Answer the five questions with this filled in', onclick: prefill })));
    }
    host.appendChild(top);

    r.findings.forEach(function (f) {
      var card = el('article', { class: 'card' },
        el('div', { class: 'head' }, el('span', { class: 'pill ' + f.level, text: LEVEL_LABEL[f.level] }), el('h3', { text: f.title })),
        el('p', { text: f.detail }));
      if (f.evidence && f.evidence.length) {
        var evs = el('div', { class: 'ev' });
        f.evidence.slice(0, 3).forEach(function (e, i) {
          evs.appendChild(document.createTextNode((i ? '\n' : '')));
          evs.appendChild(el('span', { text: 'L' + e.line }));
          evs.appendChild(document.createTextNode(e.text));
        });
        card.appendChild(evs);
      }
      if (f.effect) card.appendChild(el('p', { class: 'effect' }, el('b', { text: 'Effect on your score: ' }), f.effect));
      if (f.fix) { card.appendChild(el('div', { class: 'try-h', text: 'Try this' })); card.appendChild(codeBlock(f.fix)); }
      if (f.source) card.appendChild(el('span', { class: 'src', text: 'Source: ' + f.source }));
      if (f.lab) card.appendChild(el('a', { href: LAB + '#' + f.lab, target: '_blank', rel: 'noopener', class: 'src', text: 'See the size of this effect in Split Lab' }));
      host.appendChild(card);
    });
  }

  function prefill() {
    var ctx = SA.scan(state.code).context;
    state.answers.q1 = ctx.group ? 'y' : 'n';
    state.answers.q2 = ctx.time ? 'y' : 'n';
    state.answers.q5 = ctx.tuning ? 'y' : 'n';
    save(true); renderQuestions(); renderAdvice(); setTab('q');
  }

  /* ---------- five questions tab ---------- */
  function renderQuestions() {
    var host = $('#questions');
    host.replaceChildren();
    SA.QUESTIONS.forEach(function (q) {
      var seg = el('div', { class: 'seg' });
      q.o.forEach(function (o) {
        var id = q.k + '-' + o[0];
        seg.appendChild(el('input', { type: 'radio', name: q.k, id: id, value: o[0], checked: state.answers[q.k] === o[0] }));
        seg.appendChild(el('label', { for: id, text: o[1] }));
      });
      var fs = el('fieldset', { id: 'f-' + q.k, hidden: !!q.dep && state.answers[q.dep] !== 'y' },
        el('legend', { text: q.t }), seg, el('p', { class: 'help', text: q.h }));
      fs.addEventListener('change', function (e) {
        state.answers[q.k] = e.target.value; save(true);
        $('#f-q3').hidden = state.answers.q1 !== 'y';
        renderAdvice();
      });
      host.appendChild(fs);
    });
  }
  function renderAdvice() {
    var a = SA.advise(state.answers), host = $('#advice');
    host.replaceChildren();
    var main = el('div', { class: 'card main-rec' }, el('h2', { text: a.main.h }), el('p', { text: a.main.p }));
    if (a.main.code) main.appendChild(codeBlock(a.main.code));
    if (a.main.s) main.appendChild(el('span', { class: 'src', text: 'Source: ' + a.main.s }));
    if (a.main.lab) main.appendChild(el('a', { href: LAB + '#' + a.main.lab, target: '_blank', rel: 'noopener', class: 'src', text: 'See it in Split Lab' }));
    host.appendChild(main);
    var also = el('div', { class: 'card also' }, el('p', { class: 'also-h', text: 'Also do' }));
    a.also.forEach(function (x) {
      var it = el('div', { class: 'item' }, el('h3', { text: x.h }), el('p', { text: x.p }));
      if (x.code) it.appendChild(codeBlock(x.code));
      if (x.s) it.appendChild(el('span', { class: 'src', text: 'Source: ' + x.s }));
      also.appendChild(it);
    });
    host.appendChild(also);
  }

  /* ---------- tabs and wiring ---------- */
  function setTab(t) {
    state.tab = t; save(true);
    $('#tab-code').setAttribute('aria-selected', String(t === 'code'));
    $('#tab-q').setAttribute('aria-selected', String(t === 'q'));
    $('#pane-code').hidden = t !== 'code';
    $('#pane-q').hidden = t !== 'q';
  }
  $('#tab-code').addEventListener('click', function () { setTab('code'); });
  $('#tab-q').addEventListener('click', function () { setTab('q'); });

  var codeEl = $('#code'), tmr = null;
  function setCode(v) { codeEl.value = v; state.code = v; save(); renderResults(); }
  codeEl.addEventListener('input', function () {
    state.code = codeEl.value; save();
    clearTimeout(tmr); tmr = setTimeout(renderResults, 350);
  });
  $('#ex-voice').addEventListener('click', function () { setCode(EXAMPLES.voice); });
  $('#ex-sales').addEventListener('click', function () { setCode(EXAMPLES.sales); });
  $('#ex-clear').addEventListener('click', function () { setCode(''); codeEl.focus(); });
  $('#lab-link').setAttribute('href', LAB);

  load().then(function (saved) {
    if (saved) {
      if (typeof saved.code === 'string') state.code = saved.code;
      if (saved.answers) Object.keys(saved.answers).forEach(function (k) { if (k in state.answers) state.answers[k] = saved.answers[k]; });
      if (saved.tab === 'q') state.tab = 'q';
    }
    codeEl.value = state.code;
    renderQuestions(); renderAdvice(); renderResults(); setTab(state.tab);
  });
})();
