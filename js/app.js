(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    store = window.ZHAOHUI_JOURNEY,
    data = window.ZHAOHUI,
    matcher = window.ZHAOHUI_MATCHER,
    searchIndex = window.ZHAOHUI_SEARCH,
    motion = window.ZHAOHUI_MOTION;
  const esc = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const rich = (v) => esc(v).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  /* 本轮固定寻找钱包，开场不再询问玩家。 */
  const GOAL = "钱包";
  let mineFilter = "all",
    selected = [],
    mineQuery = "",
    deletedNotes = [],
    itemCategory = "all",
    currentNav = "home",
    displayedQuery = "",
    pendingChoice = null,
    claimDraft = "",
    toastTimer,
    navigationStamp = "";
  const searchPage = document.body.dataset.page === "search";
  // 小鹿的回复独立于自动补全；老页面若缺失回复区域则保留旧容器兼容。
  const responseTarget = () => $("#xiaolu-message") || $("#suggestions");
  const has = (id) => store.read().clues.some((c) => c.id === id);
  const unlockAchievement = (id) => window.AchievementSystem?.unlock(id);
  const label = {
    page: "页面入口",
    record: "档案",
    image: "图片",
    message: "留言",
    note: "个人推测",
  };
  function toast(message, undo = false) {
    clearTimeout(toastTimer);
    $("#toast").textContent = message;
    if (undo) {
      const button = document.createElement("button");
      button.id = "undo-note";
      button.textContent = "撤销";
      $("#toast").append(button);
    }
    $("#toast").hidden = false;
    toastTimer = setTimeout(
      () => ($("#toast").hidden = true),
      undo ? 15000 : 2600,
    );
  }
  function modal(title, html) {
    $("#modal-label").textContent = title;
    motion.cancelTree($("#modal-body"));
    $("#modal-body").innerHTML = html;
    $("#modal").classList.toggle(
      "comparison-dialog",
      !!$("#modal-body .comparison-columns"),
    );
    if (!$("#modal").open) $("#modal").showModal();
    motion.enter($("#modal-body"));
  }
  function fileBody(file) {
    return `${file.fields?.length ? `<dl class="detail-list">${file.fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}${file.image ? `<a href="${esc(file.image)}" target="_blank" rel="noopener"><img class="evidence-image" src="${esc(file.image)}" alt="${esc(file.title)}"></a>` : ""}${(file.body || []).map((t) => `<p>${rich(t)}</p>`).join("")}`;
  }
  function openFile(id) {
    const file = store.read().clues.find((x) => x.id === id);
    if (!file) return;
    modal(
      file.source,
      `<h2>${esc(file.title)}</h2>${fileBody(file)}<p class="source-note">已取得材料的副本。这里的阅读不会重新触发剧情。</p>${file.url ? `<a class="record-action" href="${esc(file.url)}">回到来源页面 &gt;&gt;</a>` : ""}<label class="personal-label">我的备注<textarea id="clue-note" data-id="${esc(id)}" maxlength="2000" placeholder="写下自己的推测，不会被当成已验证事实">${esc(file.note)}</textarea></label><span id="note-save-status" role="status"></span>`,
    );
  }
  function updateChrome() {
    const s = store.read();
    motion.sync();
    const motionToggle = $("#motion-toggle");
    if (motionToggle) {
      motionToggle.setAttribute("aria-pressed", String(s.settings.reduced));
      motionToggle.textContent = s.settings.reduced
        ? "已减少动态效果"
        : "减少动态效果";
    }
    let guide = $("#journey-guide");
    if (!guide) {
      guide = document.createElement("section");
      guide.id = "journey-guide";
      guide.className = "journey-guide";
      guide.setAttribute("aria-label", "当前调查目标");
      const slot = $("#hint-guide-slot");
      if (slot) slot.append(guide);
      else $(".content-grid").before(guide);
    }
    window.ZHAOHUI_GUIDE.render(guide, s, { page: "main" });
    $("#staff-count").textContent =
      s.ending === "left" ? "本站员工：0" : "本站员工：1";
    $("#search-objective").hidden = !s.goal || !!s.ending;
    $("#objective-name").textContent = s.goal;
    $("#ask-property").hidden = true;
    document.querySelectorAll(".nav").forEach((b) => {
      const active =
        b.dataset.nav ===
        (document.body.classList.contains("notebook-mode")
          ? "mine"
          : currentNav);
      b.classList.toggle("active", active);
    });
    const n = $("#my-count");
    if (n) n.textContent = String(s.clues.length + s.notes.length);
    const eyebrow = $(".section-heading .eyebrow");
    if (eyebrow)
      eyebrow.textContent = document.body.classList.contains("notebook-mode")
        ? "PERSONAL ARCHIVE / 已取得材料"
        : "PUBLIC RECORDS / 公开拾物登记";
    historyChrome();
  }
  // 普通自动补全：只读取公开登记和已经取得的材料，不混入小鹿对话。
  function renderSuggestions(query) {
    const node = $("#suggestions");
    if (!node) return;
    const text = String(query || "").trim();
    if (!text || composing) {
      node.hidden = true;
      node.replaceChildren();
      return;
    }
    const s = store.read();
    const words = searchIndex.suggest(text, [
      ...data.items,
      ...s.registrations,
      ...s.clues,
    ]);
    if (!words.length) {
      node.hidden = true;
      node.replaceChildren();
      return;
    }
    motion.cancelTree(node);
    node.innerHTML = words
      .map(
        (word) =>
          `<button type="button" data-suggestion="${esc(word)}"><span class="suggestion-word">${esc(word)}</span><span aria-hidden="true">↗</span></button>`,
      )
      .join("");
    node.hidden = false;
    motion.enter(node, { items: "button" });
  }
  function closeHint() {
    const panel = $("#hint-panel"),
      toggle = $("#hint-panel-toggle");
    if (!panel) return;
    panel.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
  }
  function syncQueryUrl(query, { replace = false } = {}) {
    if (!searchPage) return;
    const encoded = "?q=" + encodeURIComponent(query);
    const url = location.pathname + encoded + location.hash;
    const state = {
      zhaohui: 1,
      page: "search",
      runToken: store.read().runToken,
      query,
    };
    if (replace || location.search === encoded)
      history.replaceState(state, "", url);
    else history.pushState(state, "", url);
  }
  function clearMatch() {
    $("#clue-match").hidden = true;
    $("#clue-match-results").replaceChildren();
  }
  function matchInput(query, { submitted = false } = {}) {
    clearMatch();
    const s = store.read();
    if (!s.settings.assist || s.ending || !matcher.fold(query)) return;
    const candidates = [
      ...data.items.map((x) => ({
        key: x.name,
        label: x.name,
        forms: [x.type, ...(x.keywords || [])],
        query: x.type,
      })),
      ...s.clues.map((x) => ({
        key: x.id,
        label: x.title,
        forms: [x.id],
        query: x.title,
      })),
    ];
    const results = matcher.rank(query, candidates);
    if (!results.length) {
      if (submitted) {
        $("#clue-match").hidden = false;
        $("#clue-match-results").innerHTML =
          '<p class="clue-match-status">暂无接近的已知材料，可以到“我的”核对收集到的原文。</p>';
      }
      return;
    }
    $("#clue-match").hidden = false;
    $("#clue-match-results").innerHTML =
      (results.length > 1
        ? '<p class="clue-match-status">有多个接近方向，可以补充文字区分。</p>'
        : "") +
      results
        .map(
          (r) =>
            `<div class="clue-match-row"><div class="clue-match-summary"><strong class="clue-match-stage">${r.stage}</strong><span class="clue-match-fragment">${esc(r.text)}</span><span class="clue-match-percent">${r.percent}%</span></div><progress max="100" value="${r.percent}" aria-label="线索匹配度"></progress><p>${r.level === 3 ? "完整匹配，可以查询。" : { order: "相邻字符的顺序可能颠倒。", extra: "可能多输入了一个字符。", spelling: "可能有一处写法不同。", missing: "可能少了一个字符。", fragment: "这是已知内容的一部分，可以继续补全。" }[r.kind] || "接近一个已知方向，可以继续核对。"}</p>${r.level === 3 ? `<button class="clue-match-use" data-search="${esc(candidates.find((c) => c.key === r.key).query)}">使用线索查询 &gt;&gt;</button>` : ""}</div>`,
        )
        .join("");
  }
  const WHISPER_DELAY = 1500;
  const WHISPER_KEY = "zhaohui-xiaolu-pending";
  let whisperTimer = 0,
    whisperSeq = 0,
    whisperFlash = null,
    staticAudio = null;

  /* 先判断这次查询是否会得到小鹿的回应，避免没有回应时也播放干扰效果。 */
  function whisperPlan(s) {
    const query = String($("#search").value || "").trim();
    if (s.ending) return null;
    const early = () => {
      if (!query) return null;
      const records = searchIndex.matches(query, data.items);
      const reply = window.ZHAOHUI_XIAOLU.next(query, s, {
        itemMatch: records.length > 0,
      });
      return reply ? { type: "early", reply } : null;
    };
    if (
      !s.flags.includes("staff") &&
      !s.flags.includes("verified") &&
      !has("clause") &&
      !has("conversation")
    )
      return early();
    const q = matcher.fold(query);
    if (
      /你捡过|你也丢|你丢了什么|捡到的|你的失物|你的东西|还给你|能透光装在纸里|包纸的一角是焦的|我也丢过一样东西/.test(
        q,
      )
    )
      return early();
    const stage = s.flags.includes("verified")
      ? "truth"
      : has("conversation")
        ? "cache"
        : s.flags.includes("staff")
          ? "staff"
          : "first";
    const context =
      stage === "truth"
        ? "truth"
        : /danny|上一个|草稿|他问/.test(q) && has("draft")
          ? "danny"
          : /小鹿|客服|你是谁/.test(q)
            ? "identity"
            : q === matcher.fold(s.goal) || /我的东西|我的失物/.test(q)
              ? "property"
              : "arrival";
    const id = "whisper-" + context + "-" + stage;
    if (
      stage === "truth" &&
      s.clues.some((c) => c.id.startsWith("whisper-truth"))
    )
      return null;
    if (has(id)) return null;
    const words =
      stage === "truth"
        ? ["我没有找到你的东西。", "我只是想离开。", "你自己选。"]
        : context === "identity"
          ? ["我是小鹿。", "B3 没有白天。", "我只能碰到这里。"]
          : context === "danny"
            ? stage === "cache"
              ? ["他问过同样的问题。", "后来就没有输入了。"]
              : ["他把记录留下了。", "我不知道他现在在哪。"]
            : context === "property"
              ? ["要先通过审核。", "我才能替你查。"]
              : stage === "first"
                ? ["我是小鹿。", "旧记录还在。"]
                : ["你看到旧档了。", "我还在等。"];
    return {
      type: "late",
      id,
      title:
        stage === "truth"
          ? "查询建议里的最后几句话"
          : "异常查询建议 / " +
            (context === "arrival"
              ? "来访"
              : context === "property"
                ? "失物"
                : context === "identity"
                  ? "身份"
                  : "Danny"),
      words,
    };
  }

  function showWhisper(plan) {
    if (!plan) return false;
    const note = responseTarget();
    if (!note) return false;
    motion.cancelTree(note);
    note.hidden = false;
    if (plan.type === "early") {
      const reply = plan.reply;
      note.innerHTML = `<button type="button" class="suggestion-response" data-search="${esc(reply.text)}" title="用这句话继续查询">${esc(reply.text)}</button>`;
      motion.enter(note, { items: ".suggestion-response" });
      store.collect({
        id: reply.id,
        kind: "message",
        title: "查询建议 / " + reply.text,
        source: "找回网 · 实际显示的查询建议",
        summary: reply.text,
        body: [reply.text],
      });
    } else {
      note.innerHTML = plan.words
        .map((t) => `<div class="suggestion-response">${esc(t)}</div>`)
        .join("");
      motion.enter(note, { items: ".suggestion-response" });
      store.collect({
        id: plan.id,
        kind: "message",
        title: plan.title,
        source: "找回网 · 实际显示的查询建议",
        body: plan.words,
        summary: plan.words[0],
      });
    }
    updateChrome();
    return true;
  }

  /* 非搜索触发的回应（例如申请面板）沿用立即显示，不播放干扰效果。 */
  function whisper() {
    showWhisper(whisperPlan(store.read()));
  }

  function readWhisperMarker() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(WHISPER_KEY) || "null");
      return raw && typeof raw === "object" ? raw : null;
    } catch {
      return null;
    }
  }
  function clearWhisperMarker() {
    try {
      sessionStorage.removeItem(WHISPER_KEY);
    } catch {}
  }
  function clearWhisperTimer() {
    if (whisperTimer) {
      clearTimeout(whisperTimer);
      whisperTimer = 0;
    }
  }
  function cancelWhisper() {
    whisperSeq++;
    clearWhisperTimer();
    clearWhisperMarker();
  }
  function queueWhisper(s) {
    cancelWhisper();
    if (!whisperPlan(s)) return;
    const query = String($("#search").value || "").trim();
    try {
      sessionStorage.setItem(
        WHISPER_KEY,
        JSON.stringify({ runToken: s.runToken, query, at: Date.now() }),
      );
    } catch {}
    const seq = whisperSeq;
    whisperTimer = setTimeout(() => {
      whisperTimer = 0;
      if (seq !== whisperSeq) return;
      revealWhisper();
    }, WHISPER_DELAY);
  }
  function revealWhisper() {
    const pending = readWhisperMarker();
    const query = String($("#search").value || "").trim();
    if (pending && pending.query !== query) {
      clearWhisperMarker();
      return;
    }
    const plan = whisperPlan(store.read());
    clearWhisperMarker();
    if (!plan) return;
    signalFlash();
    signalStatic();
    showWhisper(plan);
  }
  /* 页面重新加载后接着等待剩余时间，定时器不依赖上一页是否还活着。 */
  function resumeWhisper() {
    const pending = readWhisperMarker();
    if (!pending) return;
    const query = String($("#search").value || "").trim();
    if (pending.runToken !== store.read().runToken || pending.query !== query) {
      clearWhisperMarker();
      return;
    }
    const elapsed = Date.now() - Number(pending.at || 0);
    if (!Number.isFinite(elapsed) || elapsed > WHISPER_DELAY + 8000) {
      clearWhisperMarker();
      return;
    }
    const remaining = Math.max(0, WHISPER_DELAY - elapsed);
    clearWhisperTimer();
    const seq = ++whisperSeq;
    whisperTimer = setTimeout(() => {
      whisperTimer = 0;
      if (seq !== whisperSeq) return;
      revealWhisper();
    }, remaining);
  }

  let glitchTimer = 0,
    glitchFrame = 0,
    crtFilter = null,
    crtShift = null,
    crtTurbulence = null;

  const SVG_NS = "http://www.w3.org/2000/svg";

  function svgNode(name, attrs) {
    const node = document.createElementNS(SVG_NS, name);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    return node;
  }

  /* 整页横向分区错位：把画面切进数条区域，用位移滤镜左右错开。 */
  function crtFilterNode() {
    if (crtFilter) return crtFilter;
    const svg = svgNode("svg", {
      class: "crt-filter",
      "aria-hidden": "true",
      width: "0",
      height: "0",
      focusable: "false",
    });
    svg.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    const filter = svgNode("filter", {
      id: "crt-split",
      x: "0",
      y: "0",
      width: "100%",
      height: "100%",
      "color-interpolation-filters": "sRGB",
    });
    const turbulence = svgNode("feTurbulence", {
      type: "turbulence",
      baseFrequency: "0.0012 0.018",
      numOctaves: "1",
      seed: "3",
      result: "turb",
    });
    const bands = svgNode("feComponentTransfer", { in: "turb", result: "bands" });
    bands.append(
      svgNode("feFuncR", {
        type: "discrete",
        tableValues: "0 0.2 0.4 0.6 0.8 1",
      }),
      svgNode("feFuncG", { type: "linear", slope: "0", intercept: "0.5" }),
      svgNode("feFuncB", { type: "linear", slope: "0", intercept: "0.5" }),
      svgNode("feFuncA", { type: "linear", slope: "0", intercept: "1" }),
    );
    const shift = svgNode("feDisplacementMap", {
      in: "SourceGraphic",
      in2: "bands",
      scale: "0",
      xChannelSelector: "R",
      yChannelSelector: "G",
    });
    filter.append(turbulence, bands, shift);
    svg.append(filter);
    document.documentElement.append(svg);
    crtFilter = filter;
    crtShift = shift;
    crtTurbulence = turbulence;
    return filter;
  }

  /* 分区错位的几个节拍：先切开，再左右错开，最后重新对齐。 */
  const CRT_STEPS = [
    [0, 0, 3],
    [34, 34, 11],
    [110, 24, 11],
    [175, 38, 5],
    [245, 20, 17],
    [315, 11, 7],
    [390, 0, 3],
  ];

  function startCrtShift() {
    crtFilterNode();
    window.cancelAnimationFrame?.(glitchFrame);
    const started = performance.now();
    let index = 0;
    const step = (now) => {
      const elapsed = now - started;
      while (index + 1 < CRT_STEPS.length && elapsed >= CRT_STEPS[index + 1][0])
        index += 1;
      crtShift.setAttribute("scale", String(CRT_STEPS[index][1]));
      crtTurbulence.setAttribute("seed", String(CRT_STEPS[index][2]));
      if (elapsed < 560) glitchFrame = window.requestAnimationFrame(step);
    };
    if (typeof window.requestAnimationFrame === "function") {
      glitchFrame = window.requestAnimationFrame(step);
    }
  }

  function glitchNode() {
    if (!whisperFlash) {
      whisperFlash = document.createElement("div");
      whisperFlash.className = "signal-glitch";
      whisperFlash.setAttribute("aria-hidden", "true");
      whisperFlash.innerHTML =
        '<span class="glitch-flash"></span>' +
        '<span class="glitch-scanlines"></span>' +
        '<span class="glitch-noise"></span>' +
        '<i class="glitch-tear tear-1"></i>' +
        '<i class="glitch-tear tear-2"></i>' +
        '<i class="glitch-tear tear-3"></i>';
    }
    if (!whisperFlash.isConnected) document.documentElement.append(whisperFlash);
    return whisperFlash;
  }

  /* 一次性的短促信号中断：闪白、分区错位、扫描线与几条撕裂线。 */
  function signalFlash() {
    const node = glitchNode();
    const root = document.documentElement;
    clearTimeout(glitchTimer);
    root.classList.remove("is-glitching");
    node.classList.remove("is-active", "is-soft");
    document.body.style.removeProperty("filter");
    void node.offsetWidth;
    if (motion.reduced()) {
      node.classList.add("is-soft");
      glitchTimer = setTimeout(() => node.classList.remove("is-soft"), 320);
      return;
    }
    crtFilterNode();
    root.classList.add("is-glitching");
    node.classList.add("is-active");
    document.body.style.filter = "url(#crt-split)";
    startCrtShift();
    glitchTimer = setTimeout(() => {
      window.cancelAnimationFrame?.(glitchFrame);
      root.classList.remove("is-glitching");
      node.classList.remove("is-active");
      document.body.style.removeProperty("filter");
    }, 600);
  }

  /* 本地合成的短促电流声；约半秒，与干扰同时开始，失败时静默跳过。 */
  function signalStatic() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!staticAudio) staticAudio = new Ctx();
      const ctx = staticAudio;
      const play = () => {
        try {
          const duration = 0.5;
          const now = ctx.currentTime;
          const level = motion.reduced() ? 0.1 : 0.3;
          const master = ctx.createGain();
          /* 两次短促的增益跌落，模拟无线电信号中断。 */
          master.gain.setValueAtTime(level, now);
          master.gain.setValueAtTime(level, now + 0.07);
          master.gain.linearRampToValueAtTime(level * 0.32, now + 0.1);
          master.gain.setValueAtTime(level, now + 0.14);
          master.gain.setValueAtTime(level, now + 0.22);
          master.gain.linearRampToValueAtTime(level * 0.45, now + 0.25);
          master.gain.setValueAtTime(level * 0.85, now + 0.29);
          master.gain.linearRampToValueAtTime(0.0001, now + duration);
          const limiter = ctx.createDynamicsCompressor();
          limiter.threshold.value = -16;
          limiter.knee.value = 10;
          limiter.ratio.value = 8;
          limiter.attack.value = 0.002;
          limiter.release.value = 0.18;
          master.connect(limiter);
          limiter.connect(ctx.destination);

          const noise = ctx.createBuffer(
            1,
            Math.max(1, Math.floor(ctx.sampleRate * duration)),
            ctx.sampleRate,
          );
          const data = noise.getChannelData(0);
          let last = 0;
          for (let i = 0; i < data.length; i++) {
            const white = Math.random() * 2 - 1;
            last = last * 0.62 + white * 0.38;
            const spike = Math.random() < 0.008 ? 1.6 : 0.7;
            data[i] = (white * 0.52 + last * 0.48) * spike;
          }
          const source = ctx.createBufferSource();
          source.buffer = noise;
          const band = ctx.createBiquadFilter();
          band.type = "bandpass";
          band.Q.value = 0.8;
          band.frequency.setValueAtTime(420, now);
          band.frequency.exponentialRampToValueAtTime(1900, now + 0.2);
          band.frequency.exponentialRampToValueAtTime(640, now + duration);
          const top = ctx.createBiquadFilter();
          top.type = "lowpass";
          top.frequency.value = 4800;
          const noiseGain = ctx.createGain();
          noiseGain.gain.setValueAtTime(0.0001, now);
          noiseGain.gain.exponentialRampToValueAtTime(1, now + 0.025);
          noiseGain.gain.setValueAtTime(1, now + duration * 0.35);
          noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
          source.connect(band);
          band.connect(top);
          top.connect(noiseGain);
          noiseGain.connect(master);
          source.start(now);
          source.stop(now + duration);

          const rumble = ctx.createOscillator();
          rumble.type = "sawtooth";
          rumble.frequency.setValueAtTime(58, now);
          rumble.frequency.linearRampToValueAtTime(42, now + duration);
          const low = ctx.createBiquadFilter();
          low.type = "lowpass";
          low.frequency.value = 150;
          const rumbleGain = ctx.createGain();
          rumbleGain.gain.setValueAtTime(0.0001, now);
          rumbleGain.gain.exponentialRampToValueAtTime(0.13, now + 0.06);
          rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
          rumble.connect(low);
          low.connect(rumbleGain);
          rumbleGain.connect(master);
          rumble.start(now);
          rumble.stop(now + duration);

          /* 爆裂声与画面错位的几个节拍对齐。 */
          [0.01, 0.09, 0.17, 0.27, 0.37].forEach((offset, i) => {
            const at = now + offset + (i ? Math.random() * 0.012 : 0);
            const length = 0.012 + Math.random() * 0.025;
            const burst = ctx.createBuffer(
              1,
              Math.max(1, Math.floor(ctx.sampleRate * length)),
              ctx.sampleRate,
            );
            const burstData = burst.getChannelData(0);
            for (let j = 0; j < burstData.length; j++)
              burstData[j] =
                (Math.random() * 2 - 1) * (1 - j / burstData.length);
            const pop = ctx.createBufferSource();
            pop.buffer = burst;
            const popHigh = ctx.createBiquadFilter();
            popHigh.type = "highpass";
            popHigh.frequency.value = 900;
            const popGain = ctx.createGain();
            popGain.gain.setValueAtTime(i ? 0.4 : 0.5, at);
            popGain.gain.exponentialRampToValueAtTime(0.0001, at + length);
            pop.connect(popHigh);
            popHigh.connect(popGain);
            popGain.connect(master);
            pop.start(at);
            pop.stop(at + length);
          });
        } catch {}
      };
      if (ctx.state === "suspended") {
        const resumed = ctx.resume();
        if (resumed?.then) resumed.then(play, () => {});
        else play();
      } else play();
    } catch {}
  }

  const iconPaths = {
    钱包: "M5 8h23v19H5z M5 8V5h20v3 M20 15h8v7h-8z",
    钥匙: "M17 10a6 6 0 1 1-12 0a6 6 0 1 1 12 0 M15 14l13 13 M22 21l3-3 M25 24l3-3",
    雨伞: "M3 15a13 13 0 0 1 26 0 M3 15q4-4 8 0q5-4 10 0q4-4 8 0 M16 15v11q0 5 5 2",
    相机: "M4 10h24v17H4z M10 10l2-5h8l2 5 M21 18a5 5 0 1 1-10 0a5 5 0 1 1 10 0",
    旧书: "M3 6q7-3 13 1q6-4 13-1v21q-7-3-13 1q-6-4-13-1z M16 7v21",
    证件: "M6 4h20v24H6z M11 11a3 3 0 1 0 6 0a3 3 0 1 0-6 0 M9 21q5-8 10 0 M22 10h1 M21 15h2 M21 20h2",
    耳机: "M5 22v-7a11 11 0 0 1 22 0v7 M5 15h5v12H5z M22 15h5v12h-5z",
    水杯: "M8 4h16v25H8z M8 8h16 M24 11h3v10h-3",
    文件: "M7 3h13l6 6v20H7z M20 3v7h6 M11 15h11 M11 20h11 M11 25h7",
  };
  function card(item) {
    const path = iconPaths[item.type] || iconPaths.文件;
    const image = item.image
      ? `<img class="item-photo" src="${esc(item.image)}" alt="${esc(item.name)} 登记照片" loading="lazy" onerror="this.parentElement.classList.add('is-fallback'); this.style.display='none';" />`
      : "";
    return `<button class="item" data-item="${esc(item.id)}"><span class="item-image${item.image ? "" : " is-fallback"}">${image}<svg class="item-icon" viewBox="0 0 32 32" aria-hidden="true"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="item-register-id">${esc(item.id)}</span></span><span class="item-body"><span class="item-title"><strong>${esc(item.name)}</strong><span class="badge">待认领</span></span><span class="item-description">${rich(item.description)}</span><span class="item-meta"><span>${esc(item.place)}</span><span>${esc(item.date)}</span></span></span></button>`;
  }
  function renderResults(query = "") {
    displayedQuery = query;
    const s = store.read(),
      q = matcher.fold(query);
    const items = searchIndex
      .matches(query, [...s.registrations, ...data.items])
      .filter(
        (item) =>
          itemCategory === "all" ||
          (
            {
              personal: [
                "钱包",
                "钥匙",
                "耳机",
                "雨伞",
                "围巾",
                "相机",
                "水杯",
                "收音机",
                "纸袋",
              ],
              papers: ["证件", "票根", "文件", "明信片"],
              books: ["旧书"],
            }[itemCategory] || []
          ).includes(item.type),
      );
    const clues = s.clues.filter(
      (x) => q && matcher.fold(x.title + x.id + x.summary).includes(q),
    );
    $("#results-title").textContent = query ? "查询结果" : "最近拾获";
    $("#result-meta").hidden = !query;
    $("#result-meta").textContent =
      `关键词：${query} · ${items.length} 条公开登记 · ${clues.length} 份已收集材料`;
    let html = `<div class="items">${items.map(card).join("")}</div>`;
    const related = query ? searchIndex.related(items, query) : [];
    if (related.length)
      html += `<div class="related-queries"><span>相关查询</span>${related.map((q) => `<button data-search="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
    if (clues.length)
      html += `<div class="collected-search"><h3>我的已收集材料</h3>${clues.map((c) => `<button class="record-action" data-file="${esc(c.id)}">${esc(c.title)}</button>`).join("")}</div>`;
    if (!items.length && !clues.length)
      html = searchPage
        ? '<section class="not-found" role="alert"><span class="not-found-code">404 - NOT FOUND</span><h3>这条记录不在索引里</h3><p>抱歉，未找到与您搜索内容相匹配的记录。</p><div class="not-found-actions"><a href="search.html">重新搜索 ↗</a><a href="index.html">返回找回网首页 ↗</a></div></section>'
        : '<div class="empty"><h3>暂无匹配记录</h3><p>可以更换物品名称，或在“我的”回看已取得材料。</p></div>';
    if (s.ending === "claimed")
      html =
        `<article class="record"><h3>${esc(s.name)} / 客服 0001</h3><p>状态：待认领。岗位已经移交。</p></article>` +
        html;
    const filters = `<div class="item-filters" role="group" aria-label="物品类别">${[
      ["all", "全部登记"],
      ["personal", "随身物品"],
      ["papers", "证件票据"],
      ["books", "书籍资料"],
    ]
      .map(
        ([id, name]) =>
          `<button data-item-category="${id}" aria-pressed="${itemCategory === id}">${name}</button>`,
      )
      .join("")}</div>`;
    motion.cancelTree($("#results"));
    $("#results").innerHTML = filters + html;
    renderApplication();
  }
  function historyChrome() {
    const s = store.read(),
      history = s.searchHistory;
    $("#history-panel").hidden = !history.length;
    $("#history-list").innerHTML = history
      .slice()
      .reverse()
      .map((q) => `<button data-search="${esc(q)}">${esc(q)}</button>`)
      .join("");
    $("#query-navigation").hidden =
      document.body.classList.contains("notebook-mode") ||
      !displayedQuery ||
      history.length < 2;
    $("#query-back").disabled = s.searchCursor <= 0;
    $("#query-forward").disabled = s.searchCursor >= history.length - 1;
    $("#query-position").textContent = history.length
      ? s.searchCursor < 0
        ? "独立查阅"
        : `${s.searchCursor + 1} / ${history.length}`
      : "";
  }
  function stampNavigation() {
    return location.hash + "|" + JSON.stringify(history.state);
  }
  function commitView(hash, { replace = false } = {}) {
    if (searchPage) {
      syncQueryUrl(displayedQuery, { replace });
      return;
    }
    const state = {
      zhaohui: 1,
      runToken: store.read().runToken,
      hash,
      query: displayedQuery,
      cursor: store.read().searchCursor,
    };
    if (replace) history.replaceState(state, "", hash);
    else if (
      location.hash !== hash ||
      JSON.stringify(history.state) !== JSON.stringify(state)
    )
      history.pushState(state, "", hash);
    navigationStamp = stampNavigation();
  }
  function search(query, { record = true, syncUrl = true, respond = true, navigate = false } = {}) {
    query = String(query).trim().slice(0, 80);
    if (!query) {
      $("#search").focus();
      return;
    }
    document.body.classList.remove("notebook-mode");
    itemCategory = "all";
    currentNav = "all";
    clearMatch();
    $("#search").value = query;
    $("#suggestions").hidden = true;
    $("#suggestions").replaceChildren();
    const note = responseTarget();
    if (note) {
      motion.cancelTree(note);
      note.hidden = true;
      note.replaceChildren();
    }
    store.update((s) => {
      s.lastQuery = query;
      if (record && s.searchHistory[s.searchCursor] !== query) {
        s.searchHistory = s.searchHistory.slice(0, s.searchCursor + 1);
        s.searchHistory.push(query);
        s.searchHistory = s.searchHistory.slice(-12);
        s.searchCursor = s.searchHistory.length - 1;
      }
    });
    renderResults(query);
    updateChrome();
    if (respond) queueWhisper(store.read());
    matchInput(query, { submitted: true });
    if (syncUrl) {
      if (searchPage) syncQueryUrl(query);
      else commitView("#search");
    }
    motion.enter($("#results"), { items: ".item" });
    // 提交搜索后进入独立结果页；本页仍保留一次本地渲染，供历史记录与无脚本回退使用。
    if (navigate && !searchPage)
      location.href = "search.html?q=" + encodeURIComponent(query);
  }
  function home({ remember = true, section = "home", syncUrl = true } = {}) {
    itemCategory = "all";
    currentNav = section;
    if (remember) store.update((s) => (s.lastQuery = ""));
    document.body.classList.remove("notebook-mode");
    $("#search").value = "";
    $("#suggestions").hidden = true;
    $("#suggestions").replaceChildren();
    const note = responseTarget();
    if (note) {
      motion.cancelTree(note);
      note.hidden = true;
      note.replaceChildren();
    }
    clearMatch();
    renderResults();
    updateChrome();
    if (syncUrl) {
      if (searchPage) location.href = "index.html#" + section;
      else commitView(section === "all" ? "#all" : "#home");
    }
    motion.enter($("#results"), { items: ".item" });
  }
  function renderApplication() {
    const s = store.read();
    let panel = $("#application-panel");
    if (!panel) {
      panel = document.createElement("section");
      panel.id = "application-panel";
      $(".content-grid").after(panel);
    }
    claimDraft = s.ending
      ? ""
      : (panel.querySelector("[name=name]")?.value ?? claimDraft);
    panel.hidden =
      !s.flags.includes("staff") ||
      !(has("anomaly") || has("clause") || s.flags.includes("verified")) ||
      !!s.ending;
    panel.innerHTML = `<h2>特殊人员认领申请</h2><p>员工站附件关联到客服 0001 的人员认领。这不是你失物的领取单。${s.flags.includes("verified") ? "你已经完成归档关系核验。" : "资料尚未全部核对，可以继续调查后再决定。"}</p><a href="danny.html#archive">回归档室核对材料 &gt;&gt;</a><form id="claim-form" class="claim-form"><label>认领对象<input value="小鹿 / 客服 0001" readonly></label><label>认领人姓名<input name="name" value="${esc(claimDraft)}" required maxlength="30" autocomplete="off"></label><label class="claim-terms">认领人承担该对象在系统中遗留的全部责任、义务与岗位职责。提交前将再次核对。</label><button class="record-action" type="submit">核对并准备签署</button><button class="text-link" type="button" id="leave">放弃本次认领</button></form>`;
  }
  function renderMine({ animate = false } = {}) {
    document.body.classList.add("notebook-mode");
    $("#suggestions").hidden = true;
    clearMatch();
    const s = store.read();
    $("#results-title").textContent = "我的 · 已收集线索";
    $("#result-meta").hidden = true;
    const entries = searchIndex
      .matches(mineQuery, s.clues)
      .filter(
        (c) =>
          mineFilter === "all" ||
          (mineFilter === "starred" && c.starred) ||
          c.kind === mineFilter,
      );
    const notes = searchIndex.matches(mineQuery, s.notes);
    motion.cancelTree($("#results"));
    $("#results").innerHTML =
      `<section class="notebook"><div class="notebook-top"><p>这里保存已经取得的材料。个人备注仅代表推测，不会自动解锁剧情。</p><button class="text-link" id="notebook-return">返回查阅 &gt;&gt;</button></div><form id="notebook-search-form" class="notebook-search"><label class="sr-only" for="notebook-search">搜索收藏与备注</label><input id="notebook-search" value="${esc(mineQuery)}" placeholder="搜索标题、正文、字段和自己的备注" maxlength="80"><button>查找材料</button>${mineQuery ? '<button type="button" id="clear-notebook-search">清除筛选</button>' : ""}</form><div class="notebook-tabs">${[
        ["all", "全部"],
        ["page", "页面"],
        ["record", "档案"],
        ["image", "图片"],
        ["message", "留言"],
        ["note", "我的笔记"],
        ["starred", "重点"],
      ]
        .map(
          ([id, name]) =>
            `<button data-filter="${id}" aria-pressed="${mineFilter === id}">${name}</button>`,
        )
        .join(
          "",
        )}</div><div class="compare-toolbar"><span id="compare-count">已选 ${selected.length} / 2 份材料</span><button id="compare-files" ${selected.length !== 2 ? "disabled" : ""}>并排对照</button><button id="new-note">写一条笔记</button><button id="export-notebook">导出线索与笔记</button></div>${mineFilter !== "note" ? entries.map((c) => `<article class="notebook-card"><div class="notebook-card-head"><span>${label[c.kind]}</span><button data-star="${esc(c.id)}" aria-pressed="${c.starred}">${c.starred ? "★ 已标重点" : "☆ 标记重点"}</button></div><h3>${esc(c.title)}</h3><p>${rich(c.summary)}</p><small>来源：${esc(c.source)}</small>${c.note ? `<blockquote>我的备注：${esc(c.note)}</blockquote>` : ""}<div class="notebook-card-actions"><button data-file="${esc(c.id)}">查看副本 / 备注</button>${c.url ? `<a href="${esc(c.url)}">来源页面 &gt;&gt;</a>` : ""}<label><input type="checkbox" data-compare="${esc(c.id)}" ${selected.includes(c.id) ? "checked" : ""}> 选入对照</label></div></article>`).join("") : ""}${["all", "note", "starred"].includes(mineFilter) && mineFilter !== "starred" ? notes.map((n) => `<article class="notebook-card personal-note"><span>个人推测</span><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><div class="notebook-card-actions"><button data-edit-note="${esc(n.id)}">修改笔记</button><button data-delete-note="${esc(n.id)}">移除笔记</button></div></article>`).join("") : ""}${!(mineFilter === "note" ? notes.length : entries.length + (mineFilter === "all" ? notes.length : 0)) ? '<div class="empty"><h3>这个分类还没有材料</h3><p>保存公开登记或阅读站内附件，取得的材料会出现在这里。</p></div>' : ""}</section>`;
    updateChrome();
    if (animate) motion.enter($("#results"), { items: ".notebook-card" });
  }
  function compare() {
    const files = selected
      .map((id) => store.read().clues.find((c) => c.id === id))
      .filter(Boolean);
    if (files.length !== 2) return;
    const keys = [...new Set(files.flatMap((c) => c.fields.map((x) => x[0])))];
    modal(
      "我的 · 材料对照",
      `<h2>两份已取得材料</h2><div class="comparison-columns">${files.map((c) => `<section><h3>${esc(c.title)}</h3>${fileBody(c)}</section>`).join("")}</div>${keys.length ? `<div class="comparison-table-scroll" tabindex="0" role="region" aria-label="材料字段对照"><table class="comparison-table"><thead><tr><th>字段</th>${files.map((c) => `<th>${esc(c.title)}</th>`).join("")}</tr></thead><tbody>${keys.map((k) => `<tr><th>${esc(k)}</th>${files.map((c) => `<td>${esc(c.fields.find((x) => x[0] === k)?.[1] || "未记录")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}<p>对照不会替你作出判断。可以把推测写进每份材料的备注。</p>`,
    );
  }
  function review(ending, name = "") {
    pendingChoice = { ending, name, runToken: store.read().runToken };
    modal(
      "最后确认",
      `<h2>${ending === "claimed" ? "确认签署这份人员认领？" : "确认放弃本次认领？"}</h2><p>${ending === "claimed" ? `认领人：${esc(name)}。对象为小鹿 / 客服 0001，按完整附则继受责任与岗位。` : "确认后本次特殊申请结束。关闭这个窗口则保留待决定状态。"}</p><button class="record-action" id="confirm-choice">确认${ending === "claimed" ? "签署" : "放弃"}</button><button class="text-link" id="cancel-choice">返回继续查阅</button>`,
    );
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button,a");
    if (!b) return;
    const openHint = $("#hint-panel");
    if (
      openHint &&
      !openHint.hidden &&
      b.id !== "hint-panel-toggle" &&
      !b.closest("#hint-panel")
    )
      closeHint();
    const localTarget =
      b.tagName === "A" &&
      /^index\.html#(mine|application|search)$/.exec(
        b.getAttribute("href") || "",
      );
    if (localTarget && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const hash = "#" + localTarget[1];
      if (hash === "#search") $("#search").value = displayedQuery;
      commitView(hash);
      navigateToHash(hash);
    }
    if (b.dataset.suggestion) {
      // 下拉建议只填词，是否搜索由用户再次提交决定。
      e.preventDefault();
      $("#search").value = b.dataset.suggestion;
      $("#suggestions").hidden = true;
      $("#suggestions").replaceChildren();
      $("#search").focus({ preventScroll: true });
      return;
    }
    if (b.dataset.search) {
      e.preventDefault();
      if ($("#modal").open) $("#modal").close();
      search(b.dataset.search, { navigate: !searchPage });
    }
    if (b.id === "query-back" || b.id === "query-forward") {
      const s = store.read(),
        cursor = s.searchCursor + (b.id === "query-back" ? -1 : 1);
      if (cursor >= 0 && cursor < s.searchHistory.length) {
        store.update((x) => (x.searchCursor = cursor));
        search(s.searchHistory[cursor], { record: false, respond: false });
      }
    }
    if (b.id === "clear-notebook-search") {
      mineQuery = "";
      renderMine({ animate: true });
      $("#notebook-search").focus({ preventScroll: true });
    }
    if (b.dataset.editNote) {
      const n = store.read().notes.find((n) => n.id === b.dataset.editNote);
      if (n)
        modal(
          "我的 · 修改笔记",
          `<h2>修改个人推测</h2><form id="edit-note-form" data-id="${esc(n.id)}" class="register-form"><label>标题<input name="title" required maxlength="80" value="${esc(n.title)}"></label><label>内容<textarea name="body" required maxlength="3000">${esc(n.body)}</textarea></label><button class="record-action">保存修改</button></form>`,
        );
    }
    if (b.dataset.deleteNote) {
      const n = store.read().notes.find((n) => n.id === b.dataset.deleteNote);
      if (n) {
        deletedNotes.push(n);
        store.update((s) => (s.notes = s.notes.filter((x) => x.id !== n.id)));
        renderMine();
        toast("笔记已移除。", true);
      }
    }
    if (b.id === "undo-note") {
      const n = deletedNotes.pop();
      if (n) {
        store.update((s) => {
          if (s.notes.length < 50 && !s.notes.some((x) => x.id === n.id))
            s.notes.push(n);
        });
        renderMine();
        toast("笔记已恢复。", !!deletedNotes.length);
      }
    }
    if (b.id === "export-notebook") {
      const s = store.read(),
        snapshot = {
          format: "zhaohui-notebook",
          version: 1,
          clues: s.clues,
          notes: s.notes,
        };
      modal(
        "导出线索与笔记",
        `<h2>材料与个人笔记副本</h2><p>可复制保存为文本。这里只导出已取得的材料与备注。</p><textarea id="notebook-export" readonly aria-label="导出的线索与笔记">${esc(JSON.stringify(snapshot, null, 2))}</textarea><button id="select-export" class="record-action">全选导出内容</button>`,
      );
    }
    if (b.id === "select-export") {
      $("#notebook-export").focus();
      $("#notebook-export").select();
      toast("已全选，可以复制保存。");
    }
    if (b.dataset.itemCategory) {
      itemCategory = b.dataset.itemCategory;
      renderResults(displayedQuery);
      updateChrome();
    }
    if (b.dataset.nav) {
      e.preventDefault();
      if (b.dataset.nav === "mine") {
        renderMine({ animate: true });
        commitView("#mine");
      } else if (["home", "all"].includes(b.dataset.nav))
        home({ section: b.dataset.nav });
      else if (b.dataset.nav === "guide")
        modal(
          "认领须知",
          "<h2>认领前请核对归属</h2><p>物品认领与特殊人员认领分别登记。先看对象，再读附则。本站不收取认领费用。</p>",
        );
      else if (b.dataset.nav === "register")
        modal(
          "拾物登记",
          '<h2>登记拾获物品</h2><form id="register-form" class="register-form"><label>物品名称<input name="name" required maxlength="60"></label><label>拾获地点<input name="place" required maxlength="80"></label><label>描述<textarea name="description" required maxlength="300"></textarea></label><p>本机演示登记，不会发送到服务器。</p><p id="register-error" class="form-error" role="alert" hidden></p><button class="record-action">保存本机登记</button></form>',
        );
    }
    if (b.hasAttribute("data-anomaly")) {
      store.collect(data.files.anomaly);
      modal(
        "未分类登记",
        `<h2>未分类登记 / 0001</h2>${fileBody(data.files.anomaly)}<a class="record-action" href="danny.html#journal">打开登记修订记录 &gt;&gt;</a><p>原始附件仍保留，可以从来源继续核对。</p>`,
      );
      updateChrome();
    }
    if (b.dataset.item) {
      const item = [...store.read().registrations, ...data.items].find(
        (x) => x.id === b.dataset.item,
      );
      if (item) {
        const source = item.archive
          ? '<p>转录批次 HH / 0417。原始网页保留了归还照片与登记人随记。</p><a href="danny.html#journal" target="_blank" rel="noopener" data-source="' +
            esc(item.id) +
            '">网页存档</a>'
          : item.id.startsWith("local-")
            ? "<p>来源：本机演示登记，未发送到公开平台。</p>"
            : "<p>转录来源：城市拾物登记窗口。暂未收到更多附件。</p>";
        modal(
          "失物详情",
          `<h2>${esc(item.name)}</h2>${item.image ? `<img class="detail-photo" src="${esc(item.image)}" alt="${esc(item.name)} 登记照片" onerror="this.style.display='none';" />` : ""}<p>${rich(item.description)}</p><dl class="detail-list"><dt>登记编号</dt><dd>${esc(item.id)}</dd><dt>拾获地点</dt><dd>${esc(item.place)}</dd><dt>登记日期</dt><dd>${esc(item.date)}</dd></dl><p>请先核对特征，示例登记不一定属于你。</p><details class="source-details"><summary>登记来源与转录说明</summary>${source}</details><div class="related-queries"><span>同类 / 同地点</span>${searchIndex
            .related([item], item.name)
            .map((q) => `<button data-search="${esc(q)}">${esc(q)}</button>`)
            .join(
              "",
            )}</div><button data-save-record="${esc(item.id)}" class="text-link">保存这份登记</button>`,
        );
        const transcript = $("#modal-body .source-details");
        transcript?.addEventListener("toggle", () => {
          if (!transcript.open) return;
          // achievement: found-transcript
          unlockAchievement("found-transcript");
        });
      }
    }
    if (b.dataset.source || b.dataset.saveRecord) {
      const id = b.dataset.source || b.dataset.saveRecord;
      const item = [...store.read().registrations, ...data.items].find(
        (x) => x.id === id,
      );
      if (item) {
        store.collect({
          id: "public-" + id,
          title: item.name + " / " + id,
          kind: "record",
          source: item.id.startsWith("local-")
            ? "找回网 · 本机登记"
            : "找回网 · 公开登记",
          summary: item.description,
          fields: [
            ["编号", id],
            ["地点", item.place],
          ],
          body: [item.description],
          url: item.archive ? "danny.html#journal" : "index.html#search",
        });
        updateChrome();
        if (b.dataset.source && item.archive) {
          // achievement: old-archive
          unlockAchievement("old-archive");
        }
        if (b.dataset.saveRecord) {
          // achievement: collector
          unlockAchievement("collector");
          toast("登记已保存到“我的”。");
        }
      }
    }
    if (b.dataset.file) openFile(b.dataset.file);
    if (b.dataset.filter) {
      mineFilter = b.dataset.filter;
      renderMine({ animate: true });
      document.querySelector(`[data-filter="${mineFilter}"]`).focus({ preventScroll: true });
    }
    if (b.dataset.star) {
      const id = b.dataset.star;
      store.star(id);
      renderMine();
      const target = [...document.querySelectorAll("[data-star]")].find((n) => n.dataset.star === id)
        || document.querySelector(`[data-filter="${mineFilter}"]`);
      target.focus({ preventScroll: true });
      motion.feedback(target);
    }
    if (b.id === "compare-files") compare();
    if (b.id === "new-note")
      modal(
        "我的 · 新建笔记",
        '<h2>记录自己的推测</h2><form id="personal-note-form" class="register-form"><label>标题<input name="title" required maxlength="80"></label><label>内容<textarea name="body" required maxlength="3000"></textarea></label><button class="record-action">保存笔记</button></form>',
      );
    if (b.id === "notebook-return") {
      document.body.classList.remove("notebook-mode");
      displayedQuery ? search(displayedQuery, { respond: false }) : home({ section: currentNav });
    }
    if (b.id === "close-modal" || b.id === "cancel-choice") {
      $("#modal").close();
      pendingChoice = null;
    }
    if (b.id === "leave") review("left");
    if (b.id === "confirm-choice" && pendingChoice) {
      const choice = pendingChoice;
      pendingChoice = null;
      const result = store.finish(choice.ending, choice.name, choice.runToken);
      $("#modal").close();
      if (result.runToken !== choice.runToken) {
        restoreNavigation();
        refreshSharedState();
        return;
      }
      home();
      if (
        result.ending !== choice.ending ||
        (result.ending === "claimed" && result.name !== choice.name)
      )
        toast("本轮已有结局，已恢复当前保存的记录。");
      else {
        // achievement: final-sign / final-abandon
        unlockAchievement(
          choice.ending === "claimed" ? "final-sign" : "final-abandon",
        );
      }
      if (result.ending === "claimed") {
        $("#ending-reveal").hidden = false;
        $("#ending-status").textContent = "认领完成 / 岗位移交";
        $("#ending-name").textContent = `客服 0001 / ${result.name}`;
        $("#ending").showModal();
      }
    }
    if (b.id === "return-home") $("#ending").close();
    if (b.id === "motion-toggle") {
      store.update((s) => (s.settings.reduced = !s.settings.reduced));
      motion.sync();
      updateChrome();
    }
    if (b.id === "match-toggle") {
      store.update((s) => (s.settings.assist = !s.settings.assist));
      syncAssist();
      matchInput($("#search").value);
      if (store.read().settings.assist) {
        // achievement: clue-assist
        unlockAchievement("clue-assist");
      }
    }
    if (b.id === "hint-panel-toggle" || b.id === "hint-panel-close") {
      e.preventDefault();
      const panel = $("#hint-panel");
      if (!panel) return;
      panel.hidden = b.id === "hint-panel-close" ? true : !panel.hidden;
      $("#hint-panel-toggle")?.setAttribute(
        "aria-expanded",
        String(!panel.hidden),
      );
      if (!panel.hidden && b.id === "hint-panel-toggle")
        $("#hint-guide-slot [data-guide-toggle]")?.focus?.();
    }
    if (b.id === "hint-toggle") {
      $("#hint-content").hidden = !$("#hint-content").hidden;
      b.setAttribute("aria-expanded", String(!$("#hint-content").hidden));
      $("#hint-body").textContent = has("plan")
        ? "注意材料的年代和适用范围。同地点的记录未必属于同一件事。"
        : has("trace")
          ? "个人站的公开随记、相册与留言可能相互解释。过期信息可以用生效日期排除。"
          : "除了名称，也可以试试描述里的地点和物品特征，登记通常保留了来源说明。";
    }
    if (b.hasAttribute("data-reset-game")) $("#reset").click();
    if (b.id === "reset")
      modal(
        "注销并重新开始",
        '<h2>注销并从头开始游戏？</h2><p>本轮的进度、线索、笔记、登记和结局将被清除，员工登录也会退出。确认后回到开场引导。</p><button id="confirm-reset" class="record-action">确认注销并重新开始</button><button id="cancel-choice" class="text-link">取消，继续本轮游戏</button>',
      );
    if (b.id === "confirm-reset") {
      motion.cancelAll();
      store.reset();
      // achievement: 完整注销时重置成就与待显示通知
      window.AchievementSystem?.reset();
      try {
        sessionStorage.removeItem("harrow-session");
        sessionStorage.removeItem("harrow-run-token");
      } catch {}
      selected = [];
      mineQuery = "";
      mineFilter = "all";
      deletedNotes = [];
      claimDraft = "";
      $("#application-panel")?.remove();
      document.querySelectorAll("dialog[open]").forEach((d) => d.close());
      home({ syncUrl: false });
      commitView("#home", { replace: true });
      syncAssist();
      clearTimeout(toastTimer);
      $("#toast").hidden = true;
      $("#toast").replaceChildren();
      closeHint();
      $("#hint-content").hidden = true;
      $("#hint-toggle").setAttribute("aria-expanded", "false");
      $("#hint-body").textContent = "";
      $("#ending-reveal").hidden = true;
      $("#ending-name").textContent = "";
      if (!$("#intro").open) $("#intro").showModal();
    }
  });
  document.addEventListener("change", (e) => {
    const id = e.target.dataset.compare;
    if (!id) return;
    if (e.target.checked) {
      if (selected.length === 2) {
        e.target.checked = false;
        toast("一次请选择两份材料对照。");
        return;
      }
      selected.push(id);
    } else selected = selected.filter((x) => x !== id);
    $("#compare-count").textContent = `已选 ${selected.length} / 2 份材料`;
    $("#compare-files").disabled = selected.length !== 2;
  });
  document.addEventListener("input", (e) => {
    const registration = e.target.closest("#register-form");
    if (registration && e.target.value.trim()) {
      e.target.removeAttribute("aria-invalid");
      if (!registration.querySelector("[aria-invalid=true]"))
        $("#register-error").hidden = true;
    }
    if (e.target.id === "clue-note") {
      store.annotate(e.target.dataset.id, e.target.value);
      $("#note-save-status").textContent = "备注已保存在本机。";
    }
  });
  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (form.id === "notebook-search-form") {
      e.preventDefault();
      mineQuery = $("#notebook-search").value.trim();
      renderMine({ animate: true });
      $("#notebook-search").focus({ preventScroll: true });
    }
    if (form.id === "edit-note-form") {
      e.preventDefault();
      const f = new FormData(form),
        title = String(f.get("title")).trim(),
        body = String(f.get("body")).trim();
      if (!title || !body) return;
      store.update((s) => {
        const n = s.notes.find((n) => n.id === form.dataset.id);
        if (n) {
          n.title = title.slice(0, 80);
          n.body = body.slice(0, 3000);
        }
      });
      $("#modal").close();
      renderMine();
    }
    if (form.id === "search-form") {
      e.preventDefault();
      if (!composing) {
        if (!searchPage) {
          // achievement: first-search
          unlockAchievement("first-search");
        }
        search($("#search").value, { navigate: !searchPage });
      }
    }
    if (form.id === "intro-form") {
      e.preventDefault();
      store.update((s) => {
        s.goal = GOAL;
        s.introduced = true;
      });
      $("#intro").close();
      cancelWhisper();
      if (searchPage) {
        location.href = "index.html#home";
        return;
      }
      home();
      $(".search-section").scrollIntoView?.({ block: "start" });
      $("#search").focus({ preventScroll: true });
    }
    if (form.id === "personal-note-form") {
      e.preventDefault();
      const f = new FormData(form);
      if (!String(f.get("title")).trim() || !String(f.get("body")).trim())
        return;
      store.addNote(String(f.get("title")), String(f.get("body")));
      $("#modal").close();
      mineFilter = "all";
      renderMine();
    }
    if (form.id === "register-form") {
      e.preventDefault();
      const f = new FormData(form),
        values = {
          name: String(f.get("name")).trim(),
          place: String(f.get("place")).trim(),
          description: String(f.get("description")).trim(),
        };
      let invalid = false;
      for (const [name, value] of Object.entries(values)) {
        if (!value) {
          invalid = true;
          form.elements[name].setAttribute("aria-invalid", "true");
        } else form.elements[name].removeAttribute("aria-invalid");
      }
      if (invalid) {
        $("#register-error").textContent =
          "请补全物品名称、拾获地点和描述，不能只填写空格。";
        $("#register-error").hidden = false;
        form.querySelector("[aria-invalid=true]").focus();
        return;
      }
      store.update((s) =>
        s.registrations.push({
          id: "local-" + Date.now(),
          ...values,
          type: "其他",
          date: "本机登记",
        }),
      );
      $("#modal").close();
      home();
    }
    if (form.id === "claim-form") {
      e.preventDefault();
      const name = form.elements.name.value.trim();
      if (name) review("claimed", name);
    }
  });
  function syncAssist() {
    const b = $("#match-toggle");
    if (b) {
      b.setAttribute("aria-pressed", String(store.read().settings.assist));
      b.textContent = store.read().settings.assist
        ? "关闭线索辅助"
        : "需要时开启线索辅助";
    }
  }
  let composing = false;
  $("#search").addEventListener("compositionstart", () => {
    composing = true;
    clearMatch();
    renderSuggestions("");
  });
  $("#search").addEventListener("compositionend", () => {
    composing = false;
    renderSuggestions($("#search").value);
    matchInput($("#search").value);
  });
  $("#search").addEventListener("input", () => {
    if (!composing) {
      renderSuggestions($("#search").value);
      matchInput($("#search").value);
    }
  });
  $("#search").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      clearMatch();
      $("#suggestions").hidden = true;
      $("#suggestions").replaceChildren();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("#hint-panel") && !$("#hint-panel").hidden)
      closeHint();
  });
  function dismissIntro() {
    store.update((s) => (s.introduced = true));
    $("#intro").close();
  }
  $("#close-intro").addEventListener("click", dismissIntro);
  $("#intro-skip").addEventListener("click", dismissIntro);
  $("#intro").addEventListener("cancel", (e) => {
    e.preventDefault();
    dismissIntro();
  });
  $(".brand").addEventListener("click", (e) => {
    e.preventDefault();
    home();
  });
  $("#show-all").addEventListener("click", () => home({ section: "all" }));
  $("#ending").addEventListener("cancel", (e) => {
    e.preventDefault();
    $("#ending").close();
  });
  function refreshSharedState() {
    if (
      history.state?.zhaohui === 1 &&
      (history.state.runToken || "initial") !== store.read().runToken
    ) {
      restoreNavigation();
      return;
    }
    if (store.read().ending && pendingChoice) {
      $("#modal").close();
      pendingChoice = null;
      toast("本轮已在其他窗口结束，已更新为当前记录。");
    }
    syncAssist();
    if (store.read().ending) {
      motion.cancelTree($("#suggestions"));
      $("#suggestions").hidden = true;
      const note = responseTarget();
      motion.cancelTree(note);
      note.hidden = true;
      note.replaceChildren();
    }
    if (store.read().ending || !store.read().settings.assist) clearMatch();
    if (document.body.classList.contains("notebook-mode")) {
      const input = $("#notebook-search"),
        editing = document.activeElement === input,
        draft = input?.value,
        start = input?.selectionStart,
        end = input?.selectionEnd;
      renderMine();
      if (editing) {
        const restored = $("#notebook-search");
        restored.value = draft;
        restored.focus({ preventScroll: true });
        restored.setSelectionRange(start, end);
      }
    } else {
      renderResults(displayedQuery);
      updateChrome();
    }
  }
  window.addEventListener("storage", (e) => {
    if (e.key === store.key) refreshSharedState();
  });
  $("#modal").addEventListener("close", () => {
    motion.cancelTree($("#modal-body"));
    pendingChoice = null;
  });
  const startupState = history.state;
  const urlQuery = searchPage
    ? String(new URLSearchParams(location.search).get("q") || "").slice(0, 80)
    : "";
  const expiredNavigation =
    !searchPage &&
    startupState?.zhaohui === 1 &&
    (startupState.runToken || "initial") !== store.read().runToken;
  if (expiredNavigation) history.replaceState(null, "", "#home");
  const savedQuery = searchPage
    ? urlQuery
    : expiredNavigation
      ? ""
      : startupState?.zhaohui === 1 && startupState.hash === location.hash
        ? String(startupState.query || "").slice(0, 80)
        : store.read().lastQuery;
  if (!searchPage) {
    // achievement: first-visit
    unlockAchievement("first-visit");
  }
  home({ remember: false, syncUrl: false });
  syncAssist();
  if (searchPage) {
    history.replaceState(
      {
        zhaohui: 1,
        page: "search",
        runToken: store.read().runToken,
        query: savedQuery,
      },
      "",
      location.pathname +
        (savedQuery ? "?q=" + encodeURIComponent(savedQuery) : "") +
        location.hash,
    );
  }
  if (savedQuery) {
    search(savedQuery, {
      record: !store.read().searchHistory.length,
      syncUrl: false,
      respond: false,
    });
    /* 直接打开结果页时也沿用延迟回应；跨页搜索则由待处理标记接着等待。 */
    if (searchPage && !readWhisperMarker()) queueWhisper(store.read());
  }
  resumeWhisper();
  function navigateToHash(hash) {
    if (searchPage) return;
    if ($("#modal").open) $("#modal").close();
    if (hash === "#mine") {
      renderMine({ animate: true });
      $("#results-title").scrollIntoView?.({ block: "start" });
      return;
    }
    if (hash === "#application") {
      document.body.classList.remove("notebook-mode");
      renderResults(displayedQuery);
      updateChrome();
      if (!$("#application-panel").hidden) {
        $("#application-panel").scrollIntoView?.({ block: "start" });
        if (store.read().flags.includes("verified")) whisper();
      }
      return;
    }
    if (hash === "#home" || hash === "#all") {
      home({ section: hash === "#all" ? "all" : "home", syncUrl: false });
      return;
    }
    if (hash === "#search" || !hash) {
      document.body.classList.remove("notebook-mode");
      const query = $("#search").value;
      if (query) search(query, { record: false, syncUrl: false, respond: false });
      else home({ remember: false, syncUrl: false });
      if (hash) {
        $(".search-section").scrollIntoView?.({ block: "start" });
        $("#search").focus({ preventScroll: true });
      }
    }
  }
  function restoreNavigation() {
    if (searchPage) return;
    const snapshot = history.state;
    if (
      snapshot?.zhaohui === 1 &&
      (snapshot.runToken || "initial") !== store.read().runToken
    ) {
      document.querySelectorAll("dialog[open]").forEach((d) => d.close());
      claimDraft = "";
      $("#application-panel")?.remove();
      home({ remember: false, syncUrl: false });
      commitView("#home", { replace: true });
      if (!store.read().introduced) $("#intro").showModal();
      return;
    }
    if (navigationStamp === stampNavigation()) return;
    navigationStamp = stampNavigation();
    const saved = history.state;
    if (saved?.zhaohui === 1 && saved.hash === location.hash) {
      $("#search").value = String(saved.query || "").slice(0, 80);
      if (location.hash === "#search") {
        const queries = store.read().searchHistory,
          query = $("#search").value;
        const cursor =
          queries[saved.cursor] === query
            ? saved.cursor
            : queries.lastIndexOf(query);
        store.update((s) => (s.searchCursor = cursor));
      }
    }
    navigateToHash(location.hash);
  }
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      restoreNavigation();
      refreshSharedState();
    }
  });
  window.addEventListener("popstate", restoreNavigation);
  window.addEventListener("hashchange", restoreNavigation);
  if (!searchPage && !store.read().introduced) $("#intro").showModal();
  if (
    !searchPage &&
    ["#mine", "#application", "#search", "#home", "#all"].includes(
      location.hash,
    )
  )
    navigateToHash(location.hash);
  if (!searchPage)
    commitView(location.hash || ($("#search").value ? "#search" : "#home"), {
      replace: true,
    });
})();
