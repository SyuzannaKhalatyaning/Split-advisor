/* Split Advisor rules. Plain JavaScript, no dependencies, runs locally.
   scan(code)  -> findings about how pasted Python / scikit-learn code splits data
   advise(ans) -> a split recommendation from five yes/no answers */
(function (root) {
  'use strict';

  var SPLIT_LAB_URL = 'https://claude.ai/artifact/R5PMLAJvKwjRGMYVkkV1sF';

  var SPLIT_FUNCS = ['train_test_split', 'KFold', 'StratifiedKFold', 'RepeatedKFold', 'RepeatedStratifiedKFold',
    'ShuffleSplit', 'StratifiedShuffleSplit', 'cross_val_score', 'cross_validate', 'cross_val_predict',
    'GridSearchCV', 'RandomizedSearchCV', 'HalvingGridSearchCV', 'HalvingRandomSearchCV'];

  var PRE = ['StandardScaler', 'MinMaxScaler', 'RobustScaler', 'MaxAbsScaler', 'SimpleImputer', 'KNNImputer',
    'IterativeImputer', 'PCA', 'TruncatedSVD', 'SelectKBest', 'SelectPercentile', 'VarianceThreshold', 'RFE', 'RFECV',
    'SelectFromModel', 'TfidfVectorizer', 'CountVectorizer', 'OneHotEncoder', 'OrdinalEncoder', 'PowerTransformer',
    'QuantileTransformer', 'KBinsDiscretizer'];

  var TIME_TOKENS = ['timestamps?', 'date(?:time)?s?', 'to_datetime', 'parse_dates', 'time_?series', 'forecast\\w*',
    '(?<=\\.)rolling', '(?<=\\.)shift', 'lags?', 'arimax?', 'sarimax?', 'prophet', '(?<=\\.)resample', 'daily', 'weekly', 'monthly', 'yearly',
    'chronolog\\w*', 'temporal'];

  var GROUP_TOKENS = ['patient_?ids?', 'patients?', 'subject_?ids?', 'subjects?', 'participant_?ids?', 'participants?',
    'user_?ids?', 'customer_?ids?', 'person_?ids?', 'persons?', 'speakers?', 'session_?ids?', 'device_?ids?',
    'hospitals?', 'students?', 'driver_?ids?', 'households?', 'clients?'];

  var CLASSIF = /Classifier|LogisticRegression|\bSVC\b|accuracy|f1_score|roc_auc|classification_report|confusion_matrix|predict_proba|GaussianNB|MultinomialNB/i;
  var GROUP_SAFE = /\b(?:GroupKFold|GroupShuffleSplit|StratifiedGroupKFold|LeaveOneGroupOut|LeavePGroupsOut)\b/;

  /* ---------- text helpers ---------- */

  function stripComments(src) {
    var out = '', i = 0, n = src.length, q = null, c;
    while (i < n) {
      c = src[i];
      if (q) {
        out += c;
        if (c === '\\' && q.length === 1) { out += src[i + 1] || ''; i += 2; continue; }
        if (c === '\n' && q.length === 1) { q = null; i++; continue; }
        if (src.startsWith(q, i)) { out += q.slice(1); i += q.length; q = null; continue; }
        i++; continue;
      }
      if (c === '#') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '"' || c === "'") {
        var t = src.startsWith(c + c + c, i) ? c + c + c : c;
        q = t; out += t; i += t.length; continue;
      }
      out += c; i++;
    }
    return out;
  }

  function matchParen(src, open) {
    var d = 0;
    for (var i = open; i < src.length; i++) {
      if (src[i] === '(') d++;
      else if (src[i] === ')') { d--; if (d === 0) return i; }
    }
    return src.length;
  }

  function firstArg(inner) {
    var d = 0;
    for (var i = 0; i < inner.length; i++) {
      var c = inner[i];
      if (c === '(' || c === '[' || c === '{') d++;
      else if (c === ')' || c === ']' || c === '}') d--;
      else if (c === ',' && d === 0) return inner.slice(0, i);
    }
    return inner;
  }

  function token(src, list) {
    var m = new RegExp('(?<![a-z])(?:' + list.join('|') + ')(?![a-z])', 'i').exec(src);
    return m ? m[0] : null;
  }

  function receiverOf(src, dot, preVars) {
    var i = dot - 1, j, k, e, name;
    while (i >= 0 && /\s/.test(src[i])) i--;
    if (src[i] === ')') {
      var d = 0;
      for (j = i; j >= 0; j--) {
        if (src[j] === ')') d++;
        else if (src[j] === '(') { d--; if (d === 0) break; }
      }
      k = j - 1;
      while (k >= 0 && /\s/.test(src[k])) k--;
      e = k;
      while (k >= 0 && /\w/.test(src[k])) k--;
      name = src.slice(k + 1, e + 1);
      return PRE.indexOf(name) >= 0 ? name : null;
    }
    e = i;
    while (i >= 0 && /\w/.test(src[i])) i--;
    name = src.slice(i + 1, e + 1);
    return preVars.has(name) ? name : null;
  }

  /* ---------- scanner ---------- */

  var LEVEL_ORDER = { warn: 0, check: 1, info: 2, ok: 3 };

  function scan(raw) {
    raw = raw || '';
    var src = stripComments(raw);
    var rawLines = raw.split('\n');
    var lineStarts = [0];
    for (var i = 0; i < src.length; i++) if (src[i] === '\n') lineStarts.push(i + 1);
    function lineOf(off) {
      var lo = 0, hi = lineStarts.length - 1;
      while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= off) lo = mid; else hi = mid - 1; }
      return lo + 1;
    }
    function ev(off) {
      var l = lineOf(off);
      return { line: l, text: (rawLines[l - 1] || '').trim().slice(0, 100) };
    }
    function uniqEv(list) {
      var seen = {}, out = [];
      list.forEach(function (e) { if (!seen[e.line]) { seen[e.line] = 1; out.push(e); } });
      return out;
    }

    var noImports = src.replace(/^[ \t]*(?:from|import)[ \t].*$/gm, '');

    // split-like calls
    var callRe = new RegExp('(?<!\\w)((?:\\w+\\.)*)(' + SPLIT_FUNCS.join('|') + ')\\s*\\(', 'g');
    var splits = [], m;
    while ((m = callRe.exec(src))) {
      var open = m.index + m[0].length - 1, end = matchParen(src, open);
      splits.push({ name: m[2], start: m.index, text: src.slice(open + 1, end) });
    }
    var firstSplit = splits.length ? Math.min.apply(null, splits.map(function (s) { return s.start; })) : Infinity;

    var ctx = {
      group: token(noImports, GROUP_TOKENS),
      time: token(noImports, TIME_TOKENS),
      classification: CLASSIF.test(noImports),
      tuning: /SearchCV|optuna|BayesSearchCV/i.test(src),
      splits: splits.length
    };
    var hasTS = /\bTimeSeriesSplit\b/.test(src);
    var hasGroupSplit = GROUP_SAFE.test(src);
    var hasPipeline = /\b(?:make_pipeline|Pipeline)\s*\(/.test(src);

    var F = [];
    function add(f) { F.push(f); }

    /* time-ordered data split at random */
    if (ctx.time) {
      var bad = [], ordered = [];
      splits.forEach(function (s) {
        if (s.name === 'train_test_split') {
          if (/shuffle\s*=\s*False/.test(s.text)) ordered.push(s); else bad.push(s);
        } else if (!hasTS && !/TimeSeriesSplit/.test(s.text)) {
          bad.push(s);
        }
      });
      if (bad.length) {
        add({ id: 'time', level: 'check', lab: 'time-lab',
          title: 'Random or plain k-fold splitting on time-ordered data',
          detail: 'The code mentions "' + ctx.time + '". A random split puts test rows between training rows, and plain k-fold lets the model train on later periods and test on earlier ones. Real use only predicts forward.',
          evidence: uniqEv(bad.map(function (s) { return ev(s.start); })),
          effect: 'The reported error is likely too low, so the model looks better than it will on the future.',
          fix: 'from sklearn.model_selection import TimeSeriesSplit, cross_val_score\n# sort rows by time first\ncv = TimeSeriesSplit(n_splits=5)\nscores = cross_val_score(model, X, y, cv=cv)' });
      }
      if (ordered.length || hasTS) {
        add({ id: 'time-ok', level: 'ok', title: 'The split respects time order',
          detail: hasTS ? 'TimeSeriesSplit trains on earlier rows and tests on later ones.' : 'shuffle=False keeps the order. Make sure the rows are sorted by time before this line.',
          evidence: uniqEv(ordered.map(function (s) { return ev(s.start); })) });
      }
    }

    /* grouped rows split at random */
    if (ctx.group && splits.length) {
      if (!hasGroupSplit) {
        var who = ctx.group.replace(/_?ids?$/i, '').replace(/s$/i, '');
        add({ id: 'group', level: 'check', lab: 'patients-lab',
          title: 'Rows from one group may be split across train and test',
          detail: 'The code mentions "' + ctx.group + '" and uses a random split. If one ' + who + ' contributes several rows, the model can learn to recognise that ' + who + ' instead of the pattern you care about.',
          evidence: uniqEv(splits.map(function (s) { return ev(s.start); })),
          effect: 'The reported score is likely too high. The gap grows when rows from one group look alike.',
          source: 'Tougui et al. (2021)',
          fix: 'from sklearn.model_selection import GroupKFold, cross_val_score\ncv = GroupKFold(n_splits=5)\nscores = cross_val_score(model, X, y, groups=df["' + (/id/i.test(ctx.group) ? ctx.group : 'patient_id') + '"], cv=cv)' });
      } else {
        add({ id: 'group-ok', level: 'ok', title: 'The split keeps groups together',
          detail: 'A group-aware splitter or a groups argument is used, so rows from one group stay on one side.' });
      }
    }

    /* preprocessing fitted before the split, and fits on test data */
    var preVars = new Set();
    var varRe = new RegExp('(\\w+)\\s*=\\s*(?:\\w+\\.)*(?:' + PRE.join('|') + ')\\s*\\(', 'g');
    while ((m = varRe.exec(src))) preVars.add(m[1]);

    var preEv = [], testEv = [], resEv = [], resOk = false;
    var fitRe = /\.\s*(fit_transform|fit)\s*\(/g;
    while ((m = fitRe.exec(src))) {
      var o = m.index + m[0].length - 1, e2 = matchParen(src, o);
      var arg = firstArg(src.slice(o + 1, e2));
      if (/test/i.test(arg)) testEv.push(ev(m.index));
      else if (m.index < firstSplit && !/train|\btr\b|_tr\b|fold/i.test(arg) && receiverOf(src, m.index, preVars)) preEv.push(ev(m.index));
    }
    var fillRe = /\.\s*fillna\s*\(/g;
    while ((m = fillRe.exec(src))) {
      var fo = m.index + m[0].length - 1, fe = matchParen(src, fo);
      if (m.index < firstSplit && /\.\s*(?:mean|median|mode)\s*\(/.test(src.slice(fo, fe))) preEv.push(ev(m.index));
    }
    var resRe = /\.\s*fit_resample\s*\(/g;
    while ((m = resRe.exec(src))) {
      var ro = m.index + m[0].length - 1, re2 = matchParen(src, ro);
      var rarg = firstArg(src.slice(ro + 1, re2));
      if (m.index < firstSplit && !/train|\btr\b|_tr\b|fold/i.test(rarg)) resEv.push(ev(m.index)); else resOk = true;
    }

    if (testEv.length) {
      add({ id: 'fit-test', level: 'warn', title: 'A fit step uses test data',
        detail: 'The first argument of fit or fit_transform contains "test". Anything fitted on test rows makes the test score meaningless.',
        evidence: uniqEv(testEv),
        effect: 'The test score no longer measures performance on unseen data.',
        fix: '# fit on the training part only\nscaler.fit(X_train)\nX_train = scaler.transform(X_train)\nX_test = scaler.transform(X_test)   # transform only, never fit' });
    }
    if (preEv.length) {
      add({ id: 'pre', level: 'warn', title: 'Preprocessing is fitted before the split',
        detail: 'Scalers, imputers, encoders and feature selection learn numbers from the data they see. Fitted on all rows, they let information from the test rows into training.',
        evidence: uniqEv(preEv),
        effect: 'Often a small optimism for scaling. It can be large for feature selection, especially on small data.',
        fix: 'from sklearn.pipeline import make_pipeline\nmodel = make_pipeline(StandardScaler(), LogisticRegression())\nmodel.fit(X_train, y_train)   # the scaler learns from training rows only\nmodel.score(X_test, y_test)' });
    } else if (hasPipeline) {
      add({ id: 'pipe-ok', level: 'ok', title: 'A pipeline keeps preprocessing inside each fold',
        detail: 'Steps in a pipeline are fitted on the training part only.' });
    }
    if (resEv.length) {
      add({ id: 'resample', level: 'warn', title: 'Oversampling happens before the split',
        detail: 'Synthetic or repeated rows made from all the data put near-copies of test rows into training.',
        evidence: uniqEv(resEv),
        effect: 'Scores can be inflated a lot, because test rows have near-copies in training.',
        fix: 'from imblearn.pipeline import make_pipeline\nfrom imblearn.over_sampling import SMOTE\npipe = make_pipeline(SMOTE(), model)   # resamples inside each training fold only\nscores = cross_val_score(pipe, X, y, cv=cv)' });
    } else if (resOk) {
      add({ id: 'resample-ok', level: 'ok', title: 'Resampling is applied to training data', detail: 'Oversampling only the training part keeps the test rows untouched.' });
    }

    /* choosing settings by looping on the test score */
    var loopEv = [], testScoreRe = /(?:\.score\s*\(|(?:accuracy|f1|roc_auc|precision|recall|r2|mean_squared_error|mean_absolute_error)\w*\s*\()[^)\n]*test/i;
    var srcLines = src.split('\n');
    for (i = 0; i < srcLines.length; i++) {
      var ln = srcLines[i];
      if (!testScoreRe.test(ln)) continue;
      var ind = ln.match(/^\s*/)[0].length;
      if (!ind) continue;
      for (var b = i - 1; b >= 0 && b >= i - 25; b--) {
        var prev = srcLines[b];
        if (/^\s*for\s/.test(prev) && prev.match(/^\s*/)[0].length < ind) { loopEv.push({ line: i + 1, text: rawLines[i].trim().slice(0, 100) }); break; }
      }
    }
    if (loopEv.length) {
      add({ id: 'loop', level: 'check', title: 'Settings may be chosen by looping on the test score',
        detail: 'A loop scores the test set on every try. Keeping the best result means the test set helped choose the model.',
        evidence: loopEv.slice(0, 3),
        effect: 'The final test score is optimistic.',
        fix: 'X_tr, X_val, y_tr, y_val = train_test_split(X_train, y_train, test_size=0.25, random_state=0)\n# choose settings using (X_val, y_val)\n# score X_test once, at the end' });
    }

    /* best_score_ without nesting */
    if (ctx.tuning && /best_score_/.test(src)) {
      var sv = [], svRe = /(\w+)\s*=\s*(?:\w+\.)*\w*SearchCV\s*\(/g;
      while ((m = svRe.exec(src))) sv.push(m[1]);
      var nested = splits.some(function (s) {
        return /^cross_val/.test(s.name) && (/SearchCV/.test(s.text) || sv.some(function (v) { return new RegExp('\\b' + v + '\\b').test(s.text); }));
      });
      if (!nested) {
        var bi = src.search(/best_score_/);
        add({ id: 'nested', level: 'info', title: 'best_score_ is picked from the same folds it was scored on',
          detail: 'When a search tries many settings, its best score is the luckiest of them.',
          evidence: [ev(bi)],
          effect: 'The reported score is slightly optimistic. The gap grows with more settings and less data.',
          source: 'Del Pup et al. (2025)',
          fix: 'inner = GridSearchCV(model, param_grid, cv=3)\nscores = cross_val_score(inner, X, y, cv=5)   # outer loop gives the honest estimate\nprint(scores.mean(), scores.std())' });
      }
    }

    /* single split */
    var hasTTS = splits.some(function (s) { return s.name === 'train_test_split'; });
    var repeats = /ShuffleSplit|RepeatedKFold|RepeatedStratifiedKFold|cross_val|KFold|cross_validate|SearchCV|TimeSeriesSplit|GroupKFold|for\s+\w+\s+in\s+range/.test(src);
    if (hasTTS && !repeats) {
      var t1 = splits.filter(function (s) { return s.name === 'train_test_split'; })[0];
      add({ id: 'single', level: 'info', title: 'One split gives one number',
        detail: 'A single split can land on an easy or a hard test set. On small data the result can move a lot between splits.',
        evidence: [ev(t1.start)],
        effect: 'It does not bias the score, but one number hides how much it varies.',
        source: 'Xu and Goodacre (2018)',
        fix: 'from sklearn.model_selection import ShuffleSplit, cross_val_score\ncv = ShuffleSplit(n_splits=20, test_size=0.2, random_state=0)\nscores = cross_val_score(model, X, y, cv=cv)\nprint(scores.mean(), scores.min(), scores.max())' });
    }

    /* stratify */
    if (ctx.classification && !ctx.time) {
      var st = splits.filter(function (s) {
        return (s.name === 'train_test_split' && !/stratify\s*=/.test(s.text) && !/shuffle\s*=\s*False/.test(s.text)) || s.name === 'KFold';
      });
      if (st.length) {
        add({ id: 'strat', level: 'info', title: 'Consider stratifying the split',
          detail: 'The code looks like classification. If one class is rare, a random split can leave the test set with almost none of it.',
          evidence: uniqEv(st.map(function (s) { return ev(s.start); })),
          effect: 'Mostly makes the score more stable when a class is rare.',
          fix: ctx.group
            ? 'from sklearn.model_selection import StratifiedGroupKFold\ncv = StratifiedGroupKFold(n_splits=5)   # keeps groups together and class balance similar'
            : 'X_train, X_test, y_train, y_test = train_test_split(\n    X, y, test_size=0.2, stratify=y, random_state=0)' });
      }
    }

    /* nothing found */
    if (!splits.length && !testEv.length) {
      add({ id: 'none', level: 'info', title: 'No splitting code found',
        detail: 'Paste the part of your script that splits the data or runs cross-validation. This tool reads Python that uses scikit-learn.' });
    } else if (!F.some(function (f) { return f.level !== 'ok'; })) {
      add({ id: 'clean', level: 'ok', title: 'No common split problems found',
        detail: 'This is a short checklist, not a guarantee. Check that your data has no repeated people, no time order and no duplicate rows.' });
    }

    F.sort(function (a, b) { return LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]; });
    var counts = { warn: 0, check: 0, info: 0, ok: 0 };
    F.forEach(function (f) { counts[f.level]++; });
    return { findings: F, context: ctx, counts: counts };
  }

  /* ---------- five-question advisor ---------- */

  var QUESTIONS = [
    { k: 'q1', t: 'Does one person, device or site give you several rows?', h: 'For example several recordings per patient.', o: [['y', 'Yes'], ['n', 'No']], v: 'y' },
    { k: 'q3', t: 'Who will the model be used on?', h: 'Only asked when rows are grouped.', o: [['new', 'New people'], ['same', 'One calibrated person']], v: 'new', dep: 'q1' },
    { k: 'q2', t: 'Will the model predict the future from the past?', h: 'Forecasting, or anything where later data is unseen at use time.', o: [['y', 'Yes'], ['n', 'No']], v: 'n' },
    { k: 'q4', t: 'Is the dataset small?', h: 'For example a few hundred samples per class or fewer.', o: [['y', 'Yes'], ['n', 'No']], v: 'y' },
    { k: 'q5', t: 'Will you tune settings or compare models?', h: 'Any choice made by looking at validation results.', o: [['y', 'Yes'], ['n', 'No']], v: 'y' }
  ];

  function advise(a) {
    var main, also = [];
    if (a.q2 === 'y' && a.q1 === 'y') {
      main = { h: 'Split by time, and keep each person together',
        p: 'Train on earlier periods and test on later ones, and keep every row from one person on the same side. The test set can get small, so check it still has enough rows.',
        code: 'cutoff = df["date"].quantile(0.8)\ntrain = df[df["date"] <= cutoff]\ntest = df[df["date"] > cutoff]\n# keep people apart: drop test rows from people seen in training\ntest = test[~test["patient_id"].isin(train["patient_id"])]' };
    } else if (a.q2 === 'y') {
      main = { h: 'Temporal split',
        p: 'Train on the past and test on the future. Never shuffle.',
        code: 'from sklearn.model_selection import TimeSeriesSplit, cross_val_score\n# sort rows by time first\ncv = TimeSeriesSplit(n_splits=5)\nscores = cross_val_score(model, X, y, cv=cv)', lab: 'time-lab' };
    } else if (a.q1 === 'y' && a.q3 === 'new') {
      main = { h: 'Subject-wise (group) split',
        p: 'Keep all rows from one person together, so no person appears in both training and test.',
        code: 'from sklearn.model_selection import GroupKFold, cross_val_score\ncv = GroupKFold(n_splits=5)\nscores = cross_val_score(model, X, y, groups=patient_ids, cv=cv)',
        s: 'Tougui et al. (2021); Del Pup et al. (2025)', lab: 'patients-lab' };
    } else if (a.q1 === 'y') {
      main = { h: 'Within-subject split, stated clearly',
        p: 'Splitting inside one person can be acceptable when the model is calibrated to that person, as in BCI. Say so in your report, and split by session or block rather than by random row.',
        s: 'Del Pup et al. (2025)' };
    } else {
      main = { h: 'Random split, stratified by class',
        p: 'Rows are independent and time does not matter, so a shuffled train, validation and test split is a fair match.',
        code: 'X_train, X_test, y_train, y_test = train_test_split(\n    X, y, test_size=0.2, stratify=y, random_state=0)' };
    }
    if (a.q4 === 'y') also.push({ h: 'Report the spread, not one number',
      p: 'On small datasets the estimate from one split can sit far from performance on a blind test set. Repeat the split, report the range, and avoid systematic sampling such as Kennard-Stone or SPXY.',
      code: 'from sklearn.model_selection import ShuffleSplit   # GroupShuffleSplit if rows are grouped\ncv = ShuffleSplit(n_splits=20, test_size=0.2, random_state=0)', s: 'Xu and Goodacre (2018)' });
    if (a.q5 === 'y') also.push({ h: 'Use nested cross-validation',
      p: 'Tune inside the inner loop and evaluate only in the outer loop. Nested approaches were more reliable than non-nested ones.',
      code: 'inner = GridSearchCV(model, param_grid, cv=3)\nscores = cross_val_score(inner, X, y, cv=5)', s: 'Del Pup et al. (2025)' });
    else also.push({ h: 'Keep a test set you never touch', p: 'Use validation data for decisions and open the test set once, at the end.' });
    also.push({ h: 'Fit preprocessing on training data only',
      p: 'Scalers, imputers and feature selection learn from data. Fit them inside each training fold, then apply them to the held-out part.',
      code: 'from sklearn.pipeline import make_pipeline\nmodel = make_pipeline(StandardScaler(), LogisticRegression())' });
    also.push({ h: 'Check for duplicates and near-duplicates',
      p: 'Copies of the same example on both sides of a split give a score that cannot hold up on new data.' });
    return { main: main, also: also };
  }

  var api = { scan: scan, advise: advise, QUESTIONS: QUESTIONS, SPLIT_LAB_URL: SPLIT_LAB_URL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SplitAdvisor = api;
})(typeof window !== 'undefined' ? window : globalThis);
