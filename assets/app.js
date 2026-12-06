/* 马原刷题 · 应用逻辑 */
(function () {
  "use strict";

  var COURSES = Array.isArray(window.SZ_COURSES) ? window.SZ_COURSES : [];
  var CFG = null;            // 当前课程配置
  var BANK = [];             // 当前课程题库
  var CH_NAMES = [];         // 当前课程章节短名
  var CH_FULL = [];
  var LS_KEY = "sz-quiz-v1"; // 实际存储键 = LS_KEY + ":" + 课程 id
  function storageKey() { return LS_KEY + ":" + (CFG ? CFG.id : "none"); }
  var TYPE_NAME = { single: "单选题", multi: "多选题", judge: "判断题" };
  var LETTERS = ["A", "B", "C", "D", "E", "F"];

  /* ---------------- 主题 ---------------- */
  var THEME_KEY = "sz-ui-theme";
  function systemTheme() {
    try { return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; }
    catch (e) { return "light"; }
  }
  function currentTheme() {
    var de = document.documentElement;
    return de && de.getAttribute && de.getAttribute("data-theme") === "dark" ? "dark" : "light";
  }
  function readTheme() {
    try { return localStorage.getItem(THEME_KEY) === "dark" ? "dark" : (localStorage.getItem(THEME_KEY) === "light" ? "light" : null); }
    catch (e) { return null; }
  }
  function applyTheme(t) {
    var dark = t === "dark";
    var de = document.documentElement;
    if (de && de.setAttribute) de.setAttribute("data-theme", dark ? "dark" : "light");
    var m = document.querySelector && document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", dark ? "#171512" : "#f6f2e9");
  }
  function saveTheme(t) {
    try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
  }
  function toggleTheme() {
    var t = currentTheme() === "dark" ? "light" : "dark";
    applyTheme(t); saveTheme(t); render();
  }

  var storageOK = true;
  function loadStore() {
    var base = {
      version: 3,
      wrong: {},
      stats: { answered: 0, correct: 0, chapters: {}, types: {} },
      seen: {},
      qstat: {},
      session: null,
      settings: { autoRemove: true, shuffle: true },
      read: { marked: {}, pos: {}, auto: false }
    };
    try {
      var raw = localStorage.getItem(storageKey());
      if (!raw && CFG && CFG.migrateFrom) {
        var oldRaw = localStorage.getItem(CFG.migrateFrom);
        if (oldRaw) { raw = oldRaw; try { localStorage.setItem(storageKey(), oldRaw); } catch (e2) {} }
      }
      if (!raw) return base;
      var s = JSON.parse(raw);
      if (!s || typeof s !== "object") return base;
      base.wrong = s.wrong || {};
      base.stats = Object.assign(base.stats, s.stats || {});
      base.stats.chapters = (s.stats && s.stats.chapters) || {};
      base.stats.types = (s.stats && s.stats.types) || {};
      base.seen = s.seen || {};
      base.qstat = s.qstat || {};
      base.session = s.session || null;
      base.settings = Object.assign(base.settings, s.settings || {});
      base.read = s.read || base.read;
      base.read.marked = (s.read && s.read.marked) || {};
      base.read.pos = (s.read && s.read.pos) || {};
      base.read.auto = !!base.read.auto;
      Object.keys(base.seen).forEach(function (id) {
        if (base.qstat[id]) return;
        var n = base.seen[id] || 0;
        base.qstat[id] = { n: n, ok: base.wrong[id] ? Math.max(n - 1, 0) : n, last: 0 };
      });
      return base;
    } catch (e) {
      storageOK = false;
      return base;
    }
  }
  function save() {
    if (!storageOK) return;
    try {
      localStorage.setItem(storageKey(), JSON.stringify(store));
    } catch (e) {
      storageOK = false;
    }
  }

  var store = null;
  var bankById = {};

  var ui = {
    tab: "home", chapter: "all", type: "all", count: 20, freshOnly: false,
    read: { chapter: "all", type: "all", idx: 0, reveal: false }
  };
  var session = null;

  /* ---------------- 工具 ---------------- */
  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k === "text") el.textContent = v;
        else if (k === "html") el.innerHTML = v;
        else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
        else if (k === "dataset") Object.keys(v).forEach(function (d) { el.dataset[d] = v[d]; });
        else el.setAttribute(k, v);
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    });
    return el;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  /* 抽题权重：没做过最高，错题本次之，做对过的很低（还会随时间轻微回升） */
  var DAY = 24 * 60 * 60 * 1000;
  function qWeight(id) {
    var st = store.qstat[id];
    var w;
    if (!st || !st.n) w = 3;
    else if (store.wrong[id]) w = 2.2;
    else {
      var rate = st.ok / st.n;
      if (rate >= 0.999) w = st.n >= 2 ? 0.12 : 0.3;   // 连对两次几乎不再出现
      else w = 1.2 + 0.8 * (1 - rate);
    }
    if (st && st.last && Date.now() - st.last > 2 * DAY) w *= 1.3;
    return w;
  }
  /* 加权无放回抽样：Efraimidis-Spirakis，key = random^(1/w)，按 key 降序 */
  function weightedOrder(list) {
    return list
      .map(function (q) { return { q: q, k: Math.pow(Math.random(), 1 / qWeight(q.id)) }; })
      .sort(function (a, b) { return b.k - a.k; })
      .map(function (x) { return x.q; });
  }
  function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }
  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var x = a.slice().sort().join(","), y = b.slice().sort().join(",");
    return x === y;
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    function p(n) { return n < 10 ? "0" + n : "" + n; }
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function chapterShort(ch) { return CH_NAMES[ch] || ("第" + ch + "章"); }

  function filteredBank() {
    return BANK.filter(function (q) {
      if (ui.chapter !== "all" && String(q.chapter) !== String(ui.chapter)) return false;
      if (ui.type !== "all" && q.type !== ui.type) return false;
      if (ui.freshOnly && store.seen[q.id]) return false;
      return true;
    });
  }

  /* ---------------- 组卷 ---------------- */
  function startSession(opts) {
    var list = opts.list;
    if (!list || !list.length) { alert("当前筛选条件下没有题目，请换个范围试试。"); return; }
    var ids = list.map(function (q) { return q.id; });
    if (opts.shuffle !== false && !opts.ordered) ids = shuffle(ids);
    if (opts.limit && opts.limit < ids.length) ids = ids.slice(0, opts.limit);
    session = {
      ids: ids,
      idx: 0,
      picks: {},
      judged: {},
      mode: opts.mode || "practice",
      title: opts.title || "练习",
      started: Date.now()
    };
    store.session = session;
    save();
    ui.tab = "quiz";
    render();
  }

  /* 混合题型组卷：单选 → 多选 → 判断，三类题量近似相等 */
  var TYPE_ORDER = ["single", "multi", "judge"];

  function mixedPlan(list, limit) {
    var cap = { single: 0, multi: 0, judge: 0 };
    list.forEach(function (q) { if (cap[q.type] !== undefined) cap[q.type]++; });
    var capacity = cap.single + cap.multi + cap.judge;
    var total = limit && limit > 0 ? Math.min(limit, capacity) : capacity;
    var base = Math.floor(total / 3);
    var rem = total - base * 3;
    var picked = { single: 0, multi: 0, judge: 0 };
    TYPE_ORDER.forEach(function (t, i) {
      picked[t] = Math.min(base + (i < rem ? 1 : 0), cap[t]);
    });
    // 某一类不够时把缺额补给还有余量的题型，保证总题量不缩水
    var shortfall = total - (picked.single + picked.multi + picked.judge);
    while (shortfall > 0) {
      var added = false;
      for (var i = 0; i < TYPE_ORDER.length && shortfall > 0; i++) {
        var t = TYPE_ORDER[i];
        if (picked[t] < cap[t]) { picked[t]++; shortfall--; added = true; }
      }
      if (!added) break;
    }
    return { single: picked.single, multi: picked.multi, judge: picked.judge, total: total };
  }

  function buildMixedList(list, limit) {
    var plan = mixedPlan(list, limit);
    var out = [];
    TYPE_ORDER.forEach(function (t) {
      var pool = weightedOrder(list.filter(function (q) { return q.type === t; }));
      out = out.concat(pool.slice(0, plan[t]));
    });
    return out;
  }

  function startPractice() {
    var list = filteredBank();
    var mixed = ui.type === "all";
    var title = (ui.chapter === "all" ? "全部章节" : chapterShort(ui.chapter)) + " · " +
      (mixed ? "单选→多选→判断" : TYPE_NAME[ui.type]);
    var limit = ui.count === "all" ? 0 : ui.count;
    var chosen = mixed ? buildMixedList(list, limit)
      : weightedOrder(list).slice(0, limit > 0 ? Math.min(limit, list.length) : list.length);
    if (!chosen.length) { alert("当前筛选条件下没有题目，请换个范围试试。"); return; }
    startSession({ list: chosen, mode: "practice", title: title, ordered: true });
  }

  function startWrong(cid) {
    var ids;
    if (cid) ids = [cid];
    else ids = Object.keys(store.wrong).filter(function (id) { return bankById[id]; });
    var list = ids.map(function (id) { return bankById[id]; });
    if (!list.length) { alert("错题本是空的，先去做几道题吧。"); return; }
    startSession({ list: list, mode: "wrong", title: "错题重练（" + list.length + " 题）" });
  }

  /* ---------------- 轻提示 ---------------- */
  function flashTip() {
    var el = document.querySelector ? document.querySelector(".multi-tip") : null;
    if (!el) { toast("这是多选题，至少要选两项"); return; }
    el.className = "hint multi-tip";
    void el.offsetWidth;
    el.className = "hint multi-tip flash";
    clearTimeout(flashTip._t);
    flashTip._t = setTimeout(function () { el.className = "hint multi-tip"; }, 900);
  }
  function toast(text) {
    var el = document.getElementById("toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "toast";
      el.className = "toast";
      if (document.body) document.body.appendChild(el);
    }
    el.textContent = text;
    el.className = "toast show";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.className = "toast"; }, 1900);
  }

  /* ---------------- 作答 ---------------- */
  function currentQ() {
    if (!session) return null;
    return bankById[session.ids[session.idx]] || null;
  }
  function togglePick(q, i) {
    if (session.judged[q.id]) return;
    var cur = session.picks[q.id] || [];
    if (q.type === "multi") {
      var at = cur.indexOf(i);
      if (at >= 0) cur.splice(at, 1); else cur.push(i);
      session.picks[q.id] = cur.sort(function (a, b) { return a - b; });
    } else {
      session.picks[q.id] = [i];
    }
    keepScroll = true;
    save();
    render();
  }
  function submitAnswer() {
    var q = currentQ();
    if (!q || session.judged[q.id]) return;
    var pick = session.picks[q.id] || [];
    if (!pick.length) return;
    if (q.type === "multi" && pick.length < 2) { flashTip(); return; }
    var ok = sameSet(pick, q.answer);
    session.judged[q.id] = true;
    session.results = session.results || {};
    session.results[q.id] = ok;

    // 统计
    store.stats.answered += 1;
    if (ok) store.stats.correct += 1;
    var ck = String(q.chapter), tk = q.type;
    store.stats.chapters[ck] = store.stats.chapters[ck] || { a: 0, c: 0 };
    store.stats.chapters[ck].a += 1;
    if (ok) store.stats.chapters[ck].c += 1;
    store.stats.types[tk] = store.stats.types[tk] || { a: 0, c: 0 };
    store.stats.types[tk].a += 1;
    if (ok) store.stats.types[tk].c += 1;
    store.seen[q.id] = (store.seen[q.id] || 0) + 1;
    var qs = store.qstat[q.id] || { n: 0, ok: 0, last: 0 };
    qs.n += 1;
    if (ok) qs.ok += 1;
    qs.last = Date.now();
    store.qstat[q.id] = qs;

    if (!ok) {
      var w = store.wrong[q.id] || { count: 0, last: 0 };
      w.count += 1;
      w.last = Date.now();
      w.picks = pick.slice();
      store.wrong[q.id] = w;
    } else if (session.mode === "wrong" && store.settings.autoRemove) {
      delete store.wrong[q.id];
    }
    pendingVerdictScroll = true;
    save();
    render();
  }
  function nextQuestion() {
    if (!session) return;
    if (session.idx + 1 >= session.ids.length) {
      finishSession();
      return;
    }
    session.idx += 1;
    save();
    scrollToCard = true;
    render();
  }
  function prevQuestion() {
    if (!session || session.idx === 0) return;
    session.idx -= 1;
    save();
    scrollToCard = true;
    render();
  }
  function finishSession() {
    var total = session.ids.length;
    var done = 0, right = 0;
    session.ids.forEach(function (id) {
      if (session.judged[id]) {
        done += 1;
        if (session.results && session.results[id]) right += 1;
      }
    });
    var summary = { total: total, done: done, right: right, mode: session.mode, title: session.title, at: Date.now() };
    session = null;
    store.session = null;
    save();
    ui.tab = "done";
    ui.summary = summary;
    render();
  }
  function quitSession() {
    if (!confirm("退出本次练习？已作答的统计会保留。")) return;
    session = null;
    store.session = null;
    save();
    ui.tab = "home";
    render();
  }

  /* ---------------- 键盘 ---------------- */
  document.addEventListener("keydown", function (e) {
    var tagName = (e.target && e.target.tagName) || "";
    if (ui.tab === "read") {
      if (tagName === "INPUT" || tagName === "TEXTAREA") return;
      if (e.key === " " || e.key === "Spacebar") { e.preventDefault(); readToggleReveal(); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); readNext(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); readPrev(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); readToggleReveal(); return; }
      return;
    }
    if (ui.tab !== "quiz" || !session) return;
    var q = currentQ();
    if (!q) return;
    var tag = (e.target && e.target.tagName) || "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    var judged = !!session.judged[q.id];
    if (e.key === "Enter") {
      e.preventDefault();
      if (judged) nextQuestion(); else submitAnswer();
      return;
    }
    if (judged) {
      if (e.key === "ArrowRight") { e.preventDefault(); nextQuestion(); }
      if (e.key === "ArrowLeft") { e.preventDefault(); prevQuestion(); }
      return;
    }
    var idx = -1;
    if (/^[1-9]$/.test(e.key)) idx = Number(e.key) - 1;
    else if (/^[a-fA-F]$/.test(e.key)) idx = e.key.toLowerCase().charCodeAt(0) - 97;
    if (idx >= 0 && idx < q.options.length) { e.preventDefault(); togglePick(q, idx); }
  });

  /* ---------------- 视图渲染 ---------------- */
  var app = null;
  var pendingVerdictScroll = false;
  var keepScroll = false;
  var scrollToCard = false;

  function render() {
    var prevY = typeof window.scrollY === "number" ? window.scrollY : 0;
    app = document.getElementById("app");
    clear(app);
    app.appendChild(topbar());
    var body = h("div", { class: "body" });
    if (!CFG) body.appendChild(viewCourses());
    else if (ui.tab === "home") body.appendChild(viewHome());
    else if (ui.tab === "quiz") body.appendChild(viewQuiz());
    else if (ui.tab === "read") body.appendChild(viewRead());
    else if (ui.tab === "wrong") body.appendChild(viewWrong());
    else if (ui.tab === "stats") body.appendChild(viewStats());
    else if (ui.tab === "done") body.appendChild(viewDone());
    app.appendChild(body);
    app.appendChild(footnote());
    if (scrollToCard) {
      scrollToCard = false;
      var anchorEl = app.querySelector ? app.querySelector("[data-anchor='q']") : null;
      if (anchorEl && anchorEl.getBoundingClientRect) {
        var anchorY = anchorEl.getBoundingClientRect().top + (typeof window.scrollY === "number" ? window.scrollY : 0) - 14;
        window.scrollTo(0, anchorY > 0 ? anchorY : 0);
      }
    } else if (keepScroll) {
      keepScroll = false;
      window.scrollTo(0, prevY);
    } else if (!pendingVerdictScroll) {
      window.scrollTo(0, 0);
    }
    if (pendingVerdictScroll) {
      pendingVerdictScroll = false;
      var v = app.querySelector ? app.querySelector(".verdict") : null;
      if (v && v.scrollIntoView) setTimeout(function () { v.scrollIntoView({ block: "center", behavior: "smooth" }); }, 40);
    }
  }

  function themeButton() {
    var dark = currentTheme() === "dark";
    var label = dark ? "切换到浅色模式" : "切换到暗色模式";
    return h("button", {
      class: "theme-btn", type: "button", title: label, "aria-label": label,
      text: dark ? "\u2600" : "\u263e",
      onclick: toggleTheme
    });
  }

  function topbar() {
    var tabs = [
      ["home", "练习"],
      ["read", "背题"],
      ["wrong", "错题本" + (Object.keys(store.wrong).length ? " " + Object.keys(store.wrong).length : "")],
      ["stats", "统计"]
    ];
    return h("div", { class: "topbar" }, [
      h("div", { class: "brand" }, [
        CFG ? h("button", { class: "brand-back", type: "button", title: "切换课程", "aria-label": "切换课程", text: "←", onclick: function () { location.hash = "#/"; } }) : null,
        h("h1", { text: CFG ? ("思政刷题 · " + CFG.short) : "思政刷题" }),
        h("div", { class: "sub", text: CFG ? CFG.book : "思政课机考题库" })
      ]),
      themeButton(),
      CFG ? h("div", { class: "tabs" }, tabs.map(function (t) {
        return h("button", {
          class: "tab" + (ui.tab === t[0] || (ui.tab === "quiz" && t[0] === "home") || (ui.tab === "done" && t[0] === "home") ? " active" : ""),
          text: t[1],
          onclick: function () {
            if (ui.tab === "quiz" && session && t[0] !== "quiz") {
              if (!confirm("离开当前练习？进度已自动保存，可以回来继续。")) return;
            }
            ui.tab = t[0];
            render();
          }
        });
      })) : null
    ]);
  }

  function footnote() {
    if (!CFG) return h("div", { class: "footnote", text: "题库来自公开课件与教材整理，仅供复习使用。" });
    var t = CFG.note + " · 共 " + BANK.length + " 题";
    if (!storageOK) t = "⚠ 浏览器禁用了本地存储，本次答题记录无法保存 · " + t;
    return h("div", { class: "footnote", text: t });
  }

  /* ---------------- 首页 ---------------- */
  function viewHome() {
    var wrap = h("div", {});
    var wrongCount = Object.keys(store.wrong).length;
    var seenCount = Object.keys(store.seen).length;

    wrap.appendChild(h("div", { class: "stats-row" }, [
      h("div", { class: "stat" }, [h("div", { class: "num", text: String(BANK.length) }), h("div", { class: "lab", text: "题库总题数" })]),
      h("div", { class: "stat" }, [h("div", { class: "num", text: String(seenCount) }), h("div", { class: "lab", text: "已做过的题" })]),
      h("div", { class: "stat green" }, [h("div", { class: "num", text: pct(store.stats.correct, store.stats.answered) + "%" }), h("div", { class: "lab", text: "总正确率" })]),
      h("div", { class: "stat red" }, [h("div", { class: "num", text: String(wrongCount) }), h("div", { class: "lab", text: "错题本" })])
    ]));

    // 继续上次
    if (session) {
      var q = currentQ();
      wrap.appendChild(h("div", { class: "card" }, [
        h("div", { class: "section-title", text: "未完成的练习" }),
        h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap" }, [
          h("div", {}, [
            h("div", { style: "font-family:var(--serif);font-size:16px", text: session.title }),
            h("div", { class: "hint", text: "进度 " + (session.idx + 1) + " / " + session.ids.length + (q ? " ｜ 当前：" + q.stem.slice(0, 24) + "…" : "") })
          ]),
          h("div", { style: "display:flex;gap:8px" }, [
            h("button", { class: "btn ghost small", text: "放弃", onclick: function () { session = null; store.session = null; save(); render(); } }),
            h("button", { class: "btn primary small", text: "继续练习", onclick: function () { ui.tab = "quiz"; render(); } })
          ])
        ])
      ]));
    }

    // 设置筛选
    // 章节与题型互相过滤：选了题型后章节数字跟着变，选了章节后题型数字跟着变
    var chapterCounts = {}, chapterDone = {}, typeCounts = {};
    var byTypeTotal = 0, byTypeDone = 0, byChapterTotal = 0;
    BANK.forEach(function (q) {
      var typeOK = ui.type === "all" || q.type === ui.type;
      var chOK = ui.chapter === "all" || String(q.chapter) === String(ui.chapter);
      if (typeOK) {
        chapterCounts[q.chapter] = (chapterCounts[q.chapter] || 0) + 1;
        byTypeTotal += 1;
        if (store.seen[q.id]) { chapterDone[q.chapter] = (chapterDone[q.chapter] || 0) + 1; byTypeDone += 1; }
      }
      if (chOK) { typeCounts[q.type] = (typeCounts[q.type] || 0) + 1; byChapterTotal += 1; }
    });
    var chapters = [["all", "全部"]].concat(Object.keys(CH_NAMES).map(function (i) { return [i, CH_NAMES[i]]; }));

    var filterCard = h("div", { class: "card" }, [
      Object.keys(CH_NAMES).length > 1 ? h("div", { class: "section-title", text: /套/.test(CH_NAMES[0] || "") ? "套题" : "章节" }) : null,
      Object.keys(CH_NAMES).length > 1 ? h("div", { class: "chips" }, chapters.map(function (c) {
        var n = c[0] === "all" ? byTypeTotal : (chapterCounts[c[0]] || 0);
        var done = c[0] === "all" ? byTypeDone : (chapterDone[c[0]] || 0);
        return h("button", {
          class: "chip" + (String(ui.chapter) === String(c[0]) ? " active" : ""),
          text: c[1] + " " + (done && c[0] !== "all" ? done + "/" + n : n),
          onclick: function () { ui.chapter = c[0]; render(); }
        });
      })) : null,
      h("div", { class: "section-title", style: "margin-top:22px", text: "题型" }),
      h("div", { class: "chips" }, [["all", "全部"], ["single", "单选"], ["multi", "多选"], ["judge", "判断"]].map(function (t) {
        var n = t[0] === "all" ? byChapterTotal : (typeCounts[t[0]] || 0);
        return h("button", {
          class: "chip" + (ui.type === t[0] ? " active" : ""),
          text: t[1] + " " + n,
          onclick: function () { ui.type = t[0]; render(); }
        });
      })),
      h("div", { class: "section-title", style: "margin-top:22px", text: "题量" }),
      h("div", { class: "chips" }, [10, 20, 30, 50, "all"].map(function (n) {
        return h("button", {
          class: "chip" + (String(ui.count) === String(n) ? " active" : ""),
          text: n === "all" ? "全部" : n + " 题",
          onclick: function () { ui.count = n; render(); }
        });
      }).concat([
        h("button", {
          class: "chip toggle" + (ui.freshOnly ? " active" : ""),
          text: (ui.freshOnly ? "✓ " : "") + "只看没做过的",
          onclick: function () { ui.freshOnly = !ui.freshOnly; render(); }
        })
      ]))
    ]);

    var filtered = filteredBank();
    var startRow = h("div", { class: "start-row" }, [
      h("button", {
        class: "btn primary",
        text: "开始练习 →",
        disabled: filtered.length === 0,
        onclick: startPractice
      }),
      h("button", {
        class: "btn",
        text: "背题模式 →",
        onclick: function () { ui.tab = "read"; render(); }
      }),
      h("span", { class: "hint", text: (function () {
        if (ui.type !== "all") {
          return "当前范围共 " + filtered.length + " 题，随机抽 " + (ui.count === "all" ? filtered.length : Math.min(ui.count, filtered.length)) + " 题" + (ui.freshOnly ? "（已排除做过的题）" : "（优先抽没做过、做错的题）");
        }
        var plan = mixedPlan(filtered, ui.count === "all" ? 0 : ui.count);
        return "当前范围共 " + filtered.length + " 题，本次抽 " + plan.total + " 题：单选 " + plan.single +
          " / 多选 " + plan.multi + " / 判断 " + plan.judge + "（按 单选→多选→判断 顺序）" + (ui.freshOnly ? "（已排除做过的题）" : "（优先抽没做过、做错的题）");
      })() })
    ]);
    filterCard.appendChild(startRow);

    if (wrongCount) {
      filterCard.appendChild(h("div", { style: "margin-top:18px;padding-top:16px;border-top:1px dashed var(--line)" }, [
        h("button", { class: "btn ghost", text: "重做错题本（" + wrongCount + " 题）", onclick: function () { startWrong(); } })
      ]));
    }

    wrap.appendChild(filterCard);

    wrap.appendChild(h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "快捷键" }),
      h("div", { class: "hint desk-only", html: "<span class='kbd'>1</span>~<span class='kbd'>4</span> 或 <span class='kbd'>A</span>~<span class='kbd'>D</span> 选择 · <span class='kbd'>Enter</span> 提交 / 下一题 · <span class='kbd'>←</span> <span class='kbd'>→</span> 前后翻题" })
    ]));

    return wrap;
  }

  /* ---------------- 答题 ---------------- */
  function viewQuiz() {
    if (!session) { ui.tab = "home"; return viewHome(); }
    var q = currentQ();
    if (!q) { finishSession(); return h("div"); }
    var judged = !!session.judged[q.id];
    var pick = session.picks[q.id] || [];
    var wrap = h("div", {});

    var head = h("div", { class: "quiz-head" }, [
      h("div", { class: "meta-tags" }, [
        h("span", { class: "tag type-" + q.type, text: TYPE_NAME[q.type] }),
        q.tag ? h("span", { class: "tag tag-recall", text: q.tag }) : null,
        q.tagWarn ? h("span", { class: "tag tag-warn", text: q.tagWarn }) : null,
        h("span", { class: "tag", text: q.chapterName || chapterShort(q.chapter) }),
        q.section ? h("span", { class: "tag", text: q.section }) : null,
        q.page && !q.quote ? h("span", { class: "tag tag-page", text: "教材 p" + (q.pageNote || q.page) }) : null,
        q.difficulty ? h("span", { class: "tag", text: "难度 " + "★".repeat(q.difficulty) }) : null
      ]),
      h("div", { class: "counter", html: "<b>" + (session.idx + 1) + "</b> / " + session.ids.length })
    ]);

    var prog = h("div", { class: "progress" }, [h("i", { style: "width:" + pct(session.idx + (judged ? 1 : 0), session.ids.length) + "%" })]);

    var opts = h("div", { class: "options" });
    q.options.forEach(function (txt, i) {
      var cls = "opt";
      if (judged) {
        cls += " locked";
        if (q.answer.indexOf(i) >= 0) cls += " correct";
        else if (pick.indexOf(i) >= 0) cls += " wrong";
        else cls += " dim";
      } else if (pick.indexOf(i) >= 0) cls += " selected";
      opts.appendChild(h("div", {
        class: cls,
        onclick: judged ? null : function () { togglePick(q, i); }
      }, [
        q.type === "judge" ? h("span", { class: "badge mark", text: i === 0 ? "✓" : "✕" }) : h("span", { class: "badge", text: LETTERS[i] }),
        h("span", { text: txt })
      ]));
    });

    var card = h("div", { class: "card", "data-anchor": "q" }, [
      head, prog,
      h("div", { class: "stem", text: q.stem }),
      opts
    ]);

    if (!judged) {
      var multiShort = q.type === "multi" && pick.length === 1;
      if (multiShort) {
        card.appendChild(h("div", { class: "hint multi-tip", text: "这是多选题：需要选出全部正确项（至少两项），只选一项不会提交。" }));
      }
      card.appendChild(h("div", { class: "answer-bar" }, [
        h("button", {
          class: "btn primary",
          text: pick.length ? (multiShort ? "请再选一项" : "提交答案 (Enter)") : "请选择答案",
          disabled: pick.length === 0 || multiShort,
          onclick: submitAnswer
        }),
        h("button", { class: "btn ghost small", text: "跳过", onclick: function () { session.idx++; save(); if (session.idx >= session.ids.length) finishSession(); else { scrollToCard = true; render(); } } })
      ]));
    } else {
      var ok = sameSet(pick, q.answer);
      var answerText = q.type === "judge" ? (q.answer[0] === 0 ? "正确" : "错误") : q.answer.map(function (i) { return LETTERS[i]; }).join("");
      var exp = explainBlock(q);
      card.appendChild(h("div", { class: "verdict " + (ok ? "ok" : "no") }, [
        h("span", { class: "dot" }),
        h("span", { text: (ok ? "回答正确" : "回答错误") + "　正确答案：" + answerText })
      ]));
      if (exp) card.appendChild(exp);
      card.appendChild(h("div", { class: "answer-bar" }, [
        h("button", { class: "btn primary", text: session.idx + 1 >= session.ids.length ? "完成练习" : "下一题 (Enter) →", onclick: nextQuestion }),
        h("button", { class: "btn ghost small", text: "← 上一题", disabled: session.idx === 0, onclick: prevQuestion }),
        !ok ? h("span", { class: "hint", text: "已自动加入错题本，可以稍后重做" }) : null
      ]));
    }

    wrap.appendChild(card);
    return wrap;
  }

  /* ---------------- 解析卡片 ---------------- */
  function explainBlock(q) {
    var hasExp = !!(q.explanation && String(q.explanation).trim());
    var hasQuote = !!q.quote;
    if (!hasExp && !hasQuote) return null;
    var kids = [];
    if (hasExp) {
      kids.push(h("h4", { text: "解析" }));
      kids.push(h("p", { text: q.explanation }));
    }
    if (hasQuote) {
      var book = (CFG && CFG.book) ? CFG.book : "教材";
      kids.push(h("div", { class: "quote" }, [
        h("span", { text: "「" + q.quote + "」" }),
        h("span", { class: "src", html: book + (q.page ? " <b>第 " + q.page + " 页</b> · " : " · ") + (q.chapterName || "") + " " + (q.section || "") })
      ]));
    }
    return h("div", { class: "explain" }, kids);
  }

  /* ---------------- 背题模式 ---------------- */
  function readKey() { return ui.read.chapter + "|" + ui.read.type; }
  function readPool() {
    return BANK.filter(function (q) {
      if (ui.read.chapter !== "all" && String(q.chapter) !== String(ui.read.chapter)) return false;
      if (ui.read.type !== "all" && q.type !== ui.read.type) return false;
      return true;
    });
  }
  function readPos(pool) {
    if (!pool.length) { ui.read.idx = 0; return 0; }
    if (ui.read.idx > pool.length - 1) ui.read.idx = pool.length - 1;
    if (ui.read.idx < 0) ui.read.idx = 0;
    return ui.read.idx;
  }
  function readGoto(idx) {
    var pool = readPool();
    if (!pool.length) return;
    ui.read.idx = Math.max(0, Math.min(pool.length - 1, idx));
    ui.read.reveal = false;
    store.read.pos[readKey()] = ui.read.idx;
    save();
    scrollToCard = true;
    render();
  }
  function readNext() { readGoto(ui.read.idx + 1); }
  function readPrev() { readGoto(ui.read.idx - 1); }
  function readToggleReveal() { ui.read.reveal = !ui.read.reveal; keepScroll = true; render(); }
  function readToggleAuto() { store.read.auto = !store.read.auto; ui.read.reveal = false; save(); keepScroll = true; render(); }
  function readToggleMark(q) {
    if (store.read.marked[q.id]) delete store.read.marked[q.id];
    else store.read.marked[q.id] = Date.now();
    save();
    keepScroll = true;
    render();
  }
  function readSwitch(kind, val) {
    ui.read[kind] = val;
    ui.read.reveal = false;
    ui.read.idx = store.read.pos[readKey()] || 0;
    render();
  }

  function viewRead() {
    var wrap = h("div", {});
    var pool = readPool();
    var auto = !!store.read.auto;
    var markedCount = Object.keys(store.read.marked).length;
    var chCount = {}, tyCount = {}, chTotal = 0, tyTotal = 0;
    BANK.forEach(function (q) {
      if (ui.read.type === "all" || q.type === ui.read.type) { chCount[q.chapter] = (chCount[q.chapter] || 0) + 1; chTotal++; }
      if (ui.read.chapter === "all" || String(q.chapter) === String(ui.read.chapter)) { tyCount[q.type] = (tyCount[q.type] || 0) + 1; tyTotal++; }
    });

    var jumpBox = null;
    if (pool.length > 1) {
      jumpBox = h("span", { class: "read-jump" }, [
        h("span", { class: "hint", text: "跳到第" }),
        h("input", {
          type: "number", class: "read-jump-input", min: "1", max: String(pool.length),
          value: String(Math.min(ui.read.idx + 1, pool.length)),
          onchange: function (ev) {
            var v = parseInt(ev.target.value, 10);
            if (v >= 1) readGoto(v - 1);
          }
        }),
        h("span", { class: "hint", text: "题 / 共 " + pool.length + " 题" })
      ]);
    }

    var rangeCard = h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "背题范围" }),
      h("div", { class: "chips" }, [["all", "全部"]].concat(Object.keys(CH_NAMES).map(function (i) { return [i, CH_NAMES[i]]; })).map(function (c) {
        var n = c[0] === "all" ? chTotal : (chCount[c[0]] || 0);
        return h("button", {
          class: "chip" + (String(ui.read.chapter) === String(c[0]) ? " active" : ""),
          text: c[1] + " " + n,
          onclick: function () { readSwitch("chapter", c[0]); }
        });
      })),
      h("div", { class: "section-title", style: "margin-top:18px", text: "题型" }),
      h("div", { class: "chips" }, [["all", "全部"], ["single", "单选"], ["multi", "多选"], ["judge", "判断"]].map(function (t) {
        var n = t[0] === "all" ? tyTotal : (tyCount[t[0]] || 0);
        return h("button", {
          class: "chip" + (ui.read.type === t[0] ? " active" : ""),
          text: t[1] + " " + n,
          onclick: function () { readSwitch("type", t[0]); }
        });
      })),
      h("div", { class: "read-tools" }, [
        h("span", { class: "hint", text: "已标记背会 " + markedCount + " 题" + (pool.length ? "" : "") }),
        h("label", { class: "switch-row", title: "打开后答案与解析一直可见，不再遮挡" }, [
          h("span", { text: "直接显示答案" }),
          h("button", {
            type: "button", class: "switch" + (auto ? " on" : ""),
            "aria-pressed": auto ? "true" : "false", "aria-label": "直接显示答案",
            onclick: function (ev) { ev.preventDefault(); readToggleAuto(); }
          }, [h("i", {})])
        ]),
        jumpBox
      ])
    ]);
    wrap.appendChild(rangeCard);

    if (!pool.length) {
      wrap.appendChild(h("div", { class: "card empty" }, [
        h("div", { class: "big", text: "○" }),
        h("div", { style: "margin-top:10px", text: "这个范围里没有题目" }),
        h("div", { class: "hint", text: "换个章节或题型试试" })
      ]));
      return wrap;
    }

    var i = readPos(pool);
    var q = pool[i];
    var marked = !!store.read.marked[q.id];
    var ansText = q.type === "judge" ? (q.answer[0] === 0 ? "正确" : "错误") : q.answer.map(function (k) { return LETTERS[k]; }).join("");

    var head = h("div", { class: "quiz-head" }, [
      h("div", { class: "meta-tags" }, [
        h("span", { class: "tag type-" + q.type, text: TYPE_NAME[q.type] }),
        q.tag ? h("span", { class: "tag tag-recall", text: q.tag }) : null,
        q.tagWarn ? h("span", { class: "tag tag-warn", text: q.tagWarn }) : null,
        h("span", { class: "tag", text: q.chapterName || chapterShort(q.chapter) }),
        q.section ? h("span", { class: "tag", text: q.section }) : null,
        q.page && !q.quote ? h("span", { class: "tag tag-page", text: "教材 p" + (q.pageNote || q.page) }) : null,
        q.difficulty ? h("span", { class: "tag", text: "难度 " + "★".repeat(q.difficulty) }) : null
      ]),
      h("div", { class: "read-head-right" }, [
        h("div", { class: "counter", html: "<b>" + (i + 1) + "</b> / " + pool.length }),
        h("button", {
          class: "btn ghost small read-mark" + (marked ? " on" : ""),
          text: marked ? "✓ 已背会" : "标记背会",
          onclick: function () { readToggleMark(q); }
        })
      ])
    ]);

    var prog = h("div", { class: "progress" }, [h("i", { style: "width:" + pct(i + 1, pool.length) + "%" })]);

    var show = auto || ui.read.reveal;
    var opts = h("div", { class: "options" });
    q.options.forEach(function (txt, k) {
      var isAns = q.answer.indexOf(k) >= 0;
      var cls = "opt locked" + (show ? (isAns ? " correct" : " dim") : " hide-answer");
      opts.appendChild(h("div", { class: cls }, [
        q.type === "judge" ? h("span", { class: "badge mark", text: k === 0 ? "✓" : "✕" }) : h("span", { class: "badge", text: LETTERS[k] }),
        h("span", { text: txt })
      ]));
    });

    var card = h("div", { class: "card", "data-anchor": "q" }, [head, prog, h("div", { class: "stem", text: q.stem }), opts]);

    if (!show) {
      card.appendChild(h("div", {
        class: "read-prompt", role: "button", tabindex: "0",
        onclick: readToggleReveal,
        onkeydown: function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); readToggleReveal(); } }
      }, [
        h("div", { class: "rp-main", text: "显示答案与解析" }),
        h("div", { class: "rp-sub", text: "先在心里回忆一遍，再点这里 · 空格键 / ↑↓ 也可以" })
      ]));
    } else {
      card.appendChild(h("div", { class: "verdict ok" }, [
        h("span", { class: "dot" }),
        h("span", { text: "正确答案：" + ansText })
      ]));
      var expBlock = explainBlock(q);
      if (expBlock) card.appendChild(expBlock);
      if (!auto) {
        card.appendChild(h("div", { class: "read-hide" }, [
          h("button", { type: "button", class: "linkbtn", text: "收起答案", onclick: readToggleReveal })
        ]));
      }
    }

    card.appendChild(h("div", { class: "answer-bar" }, [
      h("button", { class: "btn ghost small", text: "← 上一题", disabled: i === 0, onclick: readPrev }),
      h("button", { class: "btn", text: i + 1 >= pool.length ? "已是最后一题" : "下一题 →", disabled: i + 1 >= pool.length, onclick: readNext })
    ]));

    wrap.appendChild(card);
    return wrap;
  }

  /* ---------------- 结果页 ---------------- */
  function viewDone() {
    var s = ui.summary || { total: 0, done: 0, right: 0 };
    var rate = pct(s.right, s.done);
    return h("div", { class: "card", style: "text-align:center;padding:44px 24px" }, [
      h("div", { style: "font-family:var(--serif);font-size:18px;color:var(--ink-soft);letter-spacing:2px", text: s.title }),
      h("div", { style: "font-family:var(--serif);font-size:56px;color:" + (rate >= 80 ? "var(--green)" : rate >= 60 ? "var(--gold)" : "var(--red)") + ";margin:10px 0", text: rate + "%" }),
      h("div", { class: "hint", text: "本次共 " + s.total + " 题，作答 " + s.done + " 题，答对 " + s.right + " 题" }),
      h("div", { style: "display:flex;gap:10px;justify-content:center;margin-top:28px;flex-wrap:wrap" }, [
        h("button", { class: "btn primary", text: "再来一组", onclick: function () { ui.tab = "home"; render(); } }),
        h("button", { class: "btn ghost", text: "查看错题本", onclick: function () { ui.tab = "wrong"; render(); } })
      ])
    ]);
  }

  /* ---------------- 错题本 ---------------- */
  function viewWrong() {
    var ids = Object.keys(store.wrong).filter(function (id) { return bankById[id]; });
    var wrap = h("div", {});
    var chapters = {};
    ids.forEach(function (id) { var q = bankById[id]; chapters[q.chapter] = (chapters[q.chapter] || 0) + 1; });

    var head = h("div", { class: "card" }, [
      h("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap" }, [
        h("div", {}, [
          h("div", { style: "font-family:var(--serif);font-size:18px;font-weight:700", text: "错题本 · " + ids.length + " 题" }),
          h("div", { class: "hint", text: "做错的题会自动收录。答对后可按设置自动移出。" })
        ]),
        h("div", { style: "display:flex;gap:8px;flex-wrap:wrap" }, [
          h("button", { class: "btn primary small", text: "重练全部", disabled: !ids.length, onclick: function () { startWrong(); } }),
          h("button", {
            class: "btn ghost small danger", text: "清空",
            disabled: !ids.length,
            onclick: function () { if (confirm("确定清空错题本？此操作不可撤销。")) { store.wrong = {}; save(); render(); } }
          })
        ])
      ])
    ]);

    if (Object.keys(chapters).length > 1) {
      head.appendChild(h("div", { class: "chips", style: "margin-top:14px" }, Object.keys(chapters).sort().map(function (ch) {
        return h("span", { class: "tag", text: chapterShort(Number(ch)) + "：" + chapters[ch] + " 题" });
      })));
    }
    wrap.appendChild(head);

    if (!ids.length) {
      wrap.appendChild(h("div", { class: "card empty" }, [
        h("div", { class: "big", text: "✓" }),
        h("div", { style: "margin-top:10px", text: "错题本是空的" }),
        h("div", { class: "hint", text: "去练习页做几道题，做错的会自动出现在这里" }),
        h("button", { class: "btn ghost small", style: "margin-top:16px", text: "去练习", onclick: function () { ui.tab = "home"; render(); } })
      ]));
      return wrap;
    }

    ids.sort(function (a, b) { return store.wrong[b].last - store.wrong[a].last; });
    var list = h("div", { class: "list" });
    ids.forEach(function (id) {
      var q = bankById[id], w = store.wrong[id];
      list.appendChild(h("div", { class: "wrong-item" }, [
        h("div", { class: "wi-main" }, [
          h("div", { class: "wi-stem", text: q.stem }),
          h("div", { class: "wi-meta" }, [
            h("span", { text: TYPE_NAME[q.type] }),
            h("span", { text: chapterShort(q.chapter) + (q.section ? " · " + q.section : "") }),
            h("span", { class: "times", text: "错 " + w.count + " 次" }),
            h("span", { text: fmtDate(w.last) })
          ])
        ]),
        h("div", { class: "wi-actions" }, [
          h("button", { class: "btn ghost small", text: "重做", onclick: function () { startWrong(id); } }),
          h("button", {
            class: "btn ghost small danger", text: "移除",
            onclick: function () { delete store.wrong[id]; save(); render(); }
          })
        ])
      ]));
    });
    wrap.appendChild(h("div", { class: "card" }, [list]));
    return wrap;
  }

  /* ---------------- 统计 ---------------- */
  function viewStats() {
    var wrap = h("div", {});
    var st = store.stats;
    wrap.appendChild(h("div", { class: "stats-row" }, [
      h("div", { class: "stat" }, [h("div", { class: "num", text: String(st.answered) }), h("div", { class: "lab", text: "累计作答" })]),
      h("div", { class: "stat" }, [h("div", { class: "num", text: String(st.correct) }), h("div", { class: "lab", text: "累计答对" })]),
      h("div", { class: "stat green" }, [h("div", { class: "num", text: pct(st.correct, st.answered) + "%" }), h("div", { class: "lab", text: "总正确率" })]),
      h("div", { class: "stat red" }, [h("div", { class: "num", text: String(Object.keys(store.wrong).length) }), h("div", { class: "lab", text: "待消化错题" })])
    ]));

    var chCard = h("div", { class: "card" }, [h("div", { class: "section-title", text: /套/.test(CH_NAMES[0] || "") ? "各套正确率" : "各章正确率" })]);
    var bars = h("div", { class: "bars" });
    var any = false;
    CH_NAMES.forEach(function (name, i) {
      var c = st.chapters[String(i)];
      if (!c || !c.a) return;
      any = true;
      var r = pct(c.c, c.a);
      bars.appendChild(h("div", { class: "bar-row" }, [
        h("div", { class: "name", text: name }),
        h("div", { class: "bar-track" }, [h("div", { class: "bar-fill" + (r < 60 ? " warn" : ""), style: "width:" + r + "%" })]),
        h("div", { class: "pct", text: r + "%" })
      ]));
    });
    chCard.appendChild(any ? bars : h("div", { class: "hint", text: "还没有做题记录" }));
    if (CH_NAMES.length > 1) wrap.appendChild(chCard);

    var tCard = h("div", { class: "card" }, [h("div", { class: "section-title", text: "各题型正确率" })]);
    var grid = h("div", { class: "review-grid" });
    ["single", "multi", "judge"].forEach(function (t) {
      var c = st.types[t] || { a: 0, c: 0 };
      grid.appendChild(h("div", { class: "review-cell" }, [
        h("div", { class: "k", text: TYPE_NAME[t] }),
        h("div", { class: "v", text: c.a ? pct(c.c, c.a) + "%" : "—" }),
        h("div", { class: "k", text: c.a + " 题" })
      ]));
    });
    tCard.appendChild(grid);
    wrap.appendChild(tCard);

    var readCount = Object.keys(store.read.marked).length;
    wrap.appendChild(h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "背题模式" }),
      h("div", { class: "hint", text: "已标记背会 " + readCount + " / " + BANK.length + " 题。背题模式只翻题看答案与解析，不判分、不写错题本。" }),
      h("div", { style: "margin-top:14px" }, [
        h("button", { class: "btn ghost small", text: "去背题", onclick: function () { ui.tab = "read"; render(); } })
      ])
    ]));

    var setCard = h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "设置" }),
      h("label", { style: "display:flex;gap:10px;align-items:center;cursor:pointer;font-size:14px" }, [
        h("input", {
          type: "checkbox", checked: store.settings.autoRemove ? "checked" : null,
          onchange: function (e) { store.settings.autoRemove = e.target.checked; save(); }
        }),
        h("span", { text: "错题重练答对后，自动从错题本移出" })
      ]),
      h("div", { style: "margin-top:18px;display:flex;gap:10px;flex-wrap:wrap" }, [
        h("button", {
          class: "btn ghost small danger", text: "清空所有记录",
          onclick: function () {
            if (!confirm("将清空错题本、作答记录与统计，确定吗？")) return;
            store.wrong = {}; store.stats = { answered: 0, correct: 0, chapters: {}, types: {} }; store.seen = {}; store.qstat = {}; store.session = null;
            session = null; save(); render();
          }
        })
      ])
    ]);
    var syncCard = h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "跨设备同步" }),
      h("div", { class: "hint", text: "做题进度存在这台设备的浏览器里，换手机、换电脑不会自动带过去。换设备时：旧设备点「导出进度」，把下载的文件发到新设备（微信「文件传输助手」就行），新设备点「导入进度」。" }),
      h("div", { class: "sync-actions" }, [
        h("button", { class: "btn small", text: "导出进度", onclick: exportProgress }),
        h("button", { class: "btn ghost small", text: "导入进度", onclick: pickProgressFile })
      ]),
      h("details", { class: "sync-code" }, [
        h("summary", { text: "也可以复制一段「同步码」（不方便传文件时用）" }),
        h("div", { class: "sync-actions" }, [
          h("button", { class: "btn ghost small", text: "生成同步码", onclick: makeSyncCode }),
          h("button", { class: "btn ghost small", text: "复制同步码", onclick: copySyncCode }),
          h("button", { class: "btn ghost small", text: "粘贴后恢复", onclick: restoreSyncCode })
        ]),
        h("textarea", { class: "sync-text", id: "syncText", rows: "4", placeholder: "点「生成同步码」，这里会出现一段文字，复制发到另一台设备；或者在别处复制的同步码粘贴到这里，再点「粘贴后恢复」" })
      ])
    ]);
    wrap.appendChild(syncCard);

    wrap.appendChild(setCard);
    return wrap;
  }

  /* ---------------- 进度备份 / 跨设备同步 ---------------- */
  function progressPayload() {
    return {
      app: "sizheng-quiz", version: 3, at: new Date().toISOString(), course: CFG ? CFG.id : "",
      wrong: store.wrong, stats: store.stats, seen: store.seen,
      qstat: store.qstat, session: store.session,
      read: { marked: store.read.marked, pos: store.read.pos, auto: store.read.auto },
      settings: store.settings
    };
  }

  function courseMismatch(data) {
    if (!data || !data.course || !CFG) return false;
    if (data.course === CFG.id) return false;
    var other = null;
    COURSES.forEach(function (c) { if (c.id === data.course) other = c; });
    toast("这是「" + (other ? other.short : data.course) + "」的进度，请先切换到那门课再导入");
    return true;
  }

  function applyProgress(data) {
    if (!data || typeof data !== "object" || !data.stats) return false;
    store.wrong = data.wrong || {};
    var st = data.stats || {};
    store.stats = {
      answered: st.answered || 0, correct: st.correct || 0,
      chapters: st.chapters || {}, types: st.types || {}
    };
    store.seen = data.seen || {};
    store.qstat = data.qstat || {};
    store.session = data.session || null;
    if (data.read) {
      store.read.marked = data.read.marked || {};
      store.read.pos = data.read.pos || {};
      store.read.auto = !!data.read.auto;
    }
    if (data.settings) store.settings = Object.assign(store.settings, data.settings);
    session = store.session;
    save();
    return true;
  }

  function progressFileName() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    return "思政刷题-" + ((CFG && CFG.short) || "进度") + "-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + ".json";
  }

  function exportProgress() {
    try {
      var blob = new Blob([JSON.stringify(progressPayload(), null, 2)], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = progressFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      toast("已导出，把下载的文件发到另一台设备再导入");
    } catch (e) {
      toast("导出失败，可能是浏览器限制了下载");
    }
  }

  function pickProgressFile() {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".json,application/json";
    inp.onchange = function () {
      var f = inp.files && inp.files[0];
      if (!f) return;
      var fr = new FileReader();
      fr.onload = function () {
        var data;
        try { data = JSON.parse(String(fr.result)); }
        catch (e) { toast("这不是导出的进度文件"); return; }
        confirmImport(data);
      };
      fr.readAsText(f);
    };
    inp.click();
  }

  function confirmImport(data) {
    var a = (data && data.stats && data.stats.answered) || 0;
    var w = data && data.wrong ? Object.keys(data.wrong).length : 0;
    var when = data && data.at ? String(data.at).slice(0, 10) : "";
    var msg = "导入会覆盖本机当前的进度。" + "\n\n" + "将导入：累计作答 " + a + " 题、错题 " + w + " 道" + (when ? "（导出于 " + when + "）" : "") + "\n\n" + "继续吗？";
    if (courseMismatch(data)) return;
    if (!confirm(msg)) return;
    if (!applyProgress(data)) { toast("这份数据不完整，没有导入"); return; }
    render();
    toast("进度已导入");
  }

  function b64FromBytes(bytes) {
    var s = "", chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(s);
  }
  function bytesFromB64(str) {
    var bin = atob(String(str).replace(/\s+/g, ""));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function makeSyncCode() {
    var bytes = new TextEncoder().encode(JSON.stringify(progressPayload()));
    var show = function (out) {
      var box = document.getElementById("syncText");
      if (box) { box.value = out; box.focus(); box.select(); }
      toast("同步码已生成，复制后发到另一台设备");
    };
    try {
      if (window.CompressionStream) {
        var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        new Response(stream).arrayBuffer().then(function (buf) {
          show("MYQ1:" + b64FromBytes(new Uint8Array(buf)));
        }).catch(function () { show("MYQ0:" + b64FromBytes(bytes)); });
        return;
      }
    } catch (e) { /* 回退 */ }
    show("MYQ0:" + b64FromBytes(bytes));
  }

  function copySyncCode() {
    var box = document.getElementById("syncText");
    if (!box || !box.value) { toast("先点「生成同步码」"); return; }
    var done = function () { toast("已复制，粘贴到微信发给自己就行"); };
    var fallback = function () {
      try { box.focus(); box.select(); document.execCommand("copy"); done(); }
      catch (e) { toast("复制失败，请手动全选复制"); }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(box.value).then(done, fallback);
      return;
    }
    fallback();
  }

  function restoreSyncCode() {
    var box = document.getElementById("syncText");
    var raw = (box && box.value) || "";
    var code = raw.trim();
    if (!code) { toast("先把同步码粘贴到下面这个框里"); return; }
    var m = /^(MYQ[01]):([\s\S]+)$/.exec(code);
    var body = m ? m[2] : code;
    var finish = function (bytes) {
      var data;
      try { data = JSON.parse(new TextDecoder().decode(bytes)); }
      catch (e) { toast("同步码不完整或已损坏"); return; }
      confirmImport(data);
    };
    var bytes;
    try { bytes = bytesFromB64(body); }
    catch (e) { toast("同步码格式不对"); return; }
    if (m && m[1] === "MYQ1") {
      if (!window.DecompressionStream) { toast("当前浏览器不支持这种同步码，请改用导出进度文件"); return; }
      var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      new Response(stream).arrayBuffer().then(function (buf) {
        finish(new Uint8Array(buf));
      }).catch(function () { toast("同步码解压失败，可能复制时漏了字符"); });
      return;
    }
    finish(bytes);
  }

  /* ---------------- 水印 ---------------- */
  var WM_TEXT = "(NH<sub>4</sub>)<sub>2</sub>S<sub>2</sub>O<sub>8</sub> · 完全免费";
  var wmTimer = null;
  function buildWatermark() {
    var box = document.getElementById("wm");
    if (!box) return;
    var w = window.innerWidth || 375;
    var h = window.innerHeight || 667;
    var cols = Math.max(2, Math.ceil(w / 168) + 1);
    var rows = Math.max(3, Math.ceil(h / 104) + 1);
    var one = "<span>" + WM_TEXT + "</span>";
    box.innerHTML = new Array(cols * rows + 1).join(one);
  }
  window.addEventListener("resize", function () {
    clearTimeout(wmTimer);
    wmTimer = setTimeout(buildWatermark, 200);
  });

  /* ---------------- 课程选择 ---------------- */
  function courseProgress(cfg) {
    var out = { seen: 0, answered: 0, correct: 0 };
    var read = function (key) {
      try {
        var raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    };
    var s = read(LS_KEY + ":" + cfg.id);
    if (!s && cfg.migrateFrom) s = read(cfg.migrateFrom);
    if (!s) return out;
    out.seen = Object.keys(s.seen || {}).length;
    out.answered = (s.stats && s.stats.answered) || 0;
    out.correct = (s.stats && s.stats.correct) || 0;
    return out;
  }

  function viewCourses() {
    var wrap = h("div", {});
    wrap.appendChild(h("div", { class: "card" }, [
      h("div", { class: "section-title", text: "选择课程" }),
      h("div", { class: "hint", text: "每门课的题库和做题进度各自独立，换课不会互相影响。手机和电脑的进度可以用「统计 → 跨设备同步」带过去。" })
    ]));

    var grid = h("div", { class: "course-grid" });
    COURSES.forEach(function (c) {
      var p = courseProgress(c);
      var ready = (c.count || 0) > 0;
      var rate = p.answered ? Math.round(p.correct / p.answered * 100) : 0;
      grid.appendChild(h("button", {
        class: "course-card" + (ready ? "" : " pending"),
        type: "button",
        onclick: function () {
          if (!ready) { toast(c.short + "的题库还在整理中，先把有的课刷起来"); return; }
          location.hash = "#/" + c.id;
        }
      }, [
        h("div", { class: "cc-top" }, [
          h("span", { class: "cc-name", text: c.name }),
          h("span", { class: "cc-badge", text: ready ? "共 " + c.count + " 题" : "整理中" })
        ]),
        h("div", { class: "cc-sub", text: c.book }),
        h("div", { class: "cc-meta", text: ready ? ("已做 " + p.seen + " 题" + (p.answered ? " ｜ 正确率 " + rate + "%" : "")) : "还没收集到这门课的机考题，之后补上" }),
        h("div", { class: "cc-bar" }, [h("i", { style: "width:" + (ready ? Math.min(100, p.seen / c.count * 100) : 0) + "%" })])
      ]));
    });
    wrap.appendChild(grid);
    return wrap;
  }

  function loadCourse(id) {
    var cfg = null;
    COURSES.forEach(function (c) { if (c.id === id) cfg = c; });
    if (!cfg || !(cfg.count > 0)) { CFG = null; render(); return; }
    if (window.SZ_BANK && window.SZ_BANK[cfg.id] && window.SZ_BANK[cfg.id].length) { initCourse(cfg); return; }
    var s = document.createElement("script");
    s.src = cfg.bank;
    s.onload = function () { initCourse(cfg); };
    s.onerror = function () {
      document.getElementById("app").innerHTML = '<div class="card" style="max-width:720px;margin:60px auto"><div class="section-title">题库加载失败</div><div class="hint">没有取到 ' + cfg.bank + '，请检查文件是否上传完整，或刷新页面重试。</div></div>';
    };
    document.head.appendChild(s);
  }

  function initCourse(cfg) {
    CFG = cfg;
    BANK = (window.SZ_BANK && window.SZ_BANK[cfg.id]) || [];
    CH_NAMES = cfg.chapters.map(function (c) { return c.short; });
    CH_FULL = cfg.chapters.map(function (c) { return c.full; });
    BANK.forEach(function (q, i) {
      if (!q.id) q.id = cfg.id + (i + 1);
      if (!Array.isArray(q.answer)) q.answer = [q.answer];
      q.answer = q.answer.map(Number).filter(function (n) { return !isNaN(n); });
      if (!Array.isArray(q.options)) q.options = [];
      if (typeof q.chapter !== "number") q.chapter = 0;
      if (!q.chapterName) q.chapterName = (CH_FULL[q.chapter] || CH_NAMES[q.chapter] || "");
      if (!q.section) q.section = "";
    });
    bankById = {};
    BANK.forEach(function (q) { bankById[q.id] = q; });
    ui = { tab: "home", chapter: "all", type: "all", count: 20, freshOnly: false, read: { chapter: "all", type: "all", idx: 0, reveal: false } };
    store = loadStore();
    session = store.session || null;
    document.title = "思政刷题 · " + cfg.short;
    try { localStorage.setItem(LS_KEY + ":last", cfg.id); } catch (e) {}
    render();
  }

  function route() {
    var id = (location.hash || "").replace(/^#\/?/, "").trim();
    if (!id) { CFG = null; session = null; document.title = "思政刷题"; render(); return; }
    loadCourse(id);
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    applyTheme(readTheme() || systemTheme());
    buildWatermark();
    store = loadStore();
    window.addEventListener("hashchange", route);
    route();
  }

  window.addEventListener("DOMContentLoaded", boot);
})();