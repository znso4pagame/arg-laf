/* 小鹿第二阶段干扰：Danny 站「随记」全部读完后播放一次。
   其他栏目（相册、留言簿）读完不参与判定。
   开场约 3.5 秒先把页面上原有的文字换成放大的求救词，再逐级失真到崩溃。
   只持久保存“已播放”标记；动画状态全部留在当前页面，刷新即清空。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(null);
  else root.XIAOLU_INTERFERENCE = factory(root);
})(typeof globalThis !== "undefined" ? globalThis : this, function (w) {
  "use strict";
  const KEY = "danny-xiaolu-interference-played-v1";
  /* 只有随记参与判定；相册与留言簿读完不会触发。 */
  const TRIGGER_TABS = ["journal"];
  /* 相册背面的翻转页不单独占列表；保险起见排除，保持与现有列表一致。 */
  const SKIP_IDS = ["door-back"];
  const MESSAGES = ["救我", "我在这", "帮帮我", "快点", "好痛"];
  const CHAOS = "▓▒░█▌▐■□╳〓¤※〄?!#%&@$*";

  /* 必读集合直接取自现有数据与已读记录（journey 存档的 clues）。 */
  function requiredIds(files) {
    return Object.entries(files || {})
      .filter(
        ([key, f]) =>
          f &&
          TRIGGER_TABS.includes(f.tab) &&
          f.access === "guest" &&
          !SKIP_IDS.includes(key),
      )
      .map(([, f]) => f.id);
  }
  function allRead(files, state) {
    const ids = requiredIds(files);
    const have = new Set(((state && state.clues) || []).map((c) => c.id));
    return ids.length > 0 && ids.every((id) => have.has(id));
  }
  function readFlag() {
    if (!w) return memoryFlag;
    try {
      return w.localStorage.getItem(KEY) === "1";
    } catch {
      return memoryFlag;
    }
  }
  function writeFlag() {
    memoryFlag = true;
    if (!w) return;
    try {
      w.localStorage.setItem(KEY, "1");
    } catch {}
  }

  let memoryFlag = false,
    running = false,
    crashed = false,
    overlay = null,
    timers = new Set(),
    audio = null,
    audioNodes = [],
    audioGain = null,
    originals = null,
    tokens = null,
    styles = null,
    styleTokens = null,
    filterSvg = null,
    filterShift = null,
    filterSeed = null;

  function later(fn, delay) {
    const id = w.setTimeout(() => {
      timers.delete(id);
      try {
        fn();
      } catch {}
    }, Math.max(0, delay));
    timers.add(id);
    return id;
  }
  function clearTimers() {
    timers.forEach((id) => w.clearTimeout(id));
    timers.clear();
  }
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  /* 画面失真：把整页切进分区并左右错开，效果随阶段加强。 */
  function ensureFilter() {
    if (filterSvg || !w.document) return;
    try {
      const ns = "http://www.w3.org/2000/svg";
      const make = (name, attrs) => {
        const node = w.document.createElementNS(ns, name);
        for (const key in attrs) node.setAttribute(key, attrs[key]);
        return node;
      };
      const svg = make("svg", {
        id: "xiao-split-source",
        class: "xiao-split-source",
        "aria-hidden": "true",
        width: "0",
        height: "0",
        focusable: "false",
      });
      const filter = make("filter", {
        id: "xiao-split",
        x: "0",
        y: "0",
        width: "100%",
        height: "100%",
        "color-interpolation-filters": "sRGB",
      });
      const turbulence = make("feTurbulence", {
        type: "turbulence",
        baseFrequency: "0.0025 0.05",
        numOctaves: "1",
        seed: "7",
        result: "turb",
      });
      const bands = make("feComponentTransfer", {
        in: "turb",
        result: "bands",
      });
      bands.append(
        make("feFuncR", {
          type: "discrete",
          tableValues: "0 0.2 0.4 0.6 0.8 1",
        }),
        make("feFuncG", { type: "linear", slope: "0", intercept: "0.5" }),
        make("feFuncB", { type: "linear", slope: "0", intercept: "0.5" }),
        make("feFuncA", { type: "linear", slope: "0", intercept: "1" }),
      );
      const shift = make("feDisplacementMap", {
        in: "SourceGraphic",
        in2: "bands",
        scale: "0",
        xChannelSelector: "R",
        yChannelSelector: "G",
      });
      filter.append(turbulence, bands, shift);
      svg.append(filter);
      w.document.documentElement.append(svg);
      filterSvg = svg;
      filterShift = shift;
      filterSeed = turbulence;
    } catch {}
  }
  function dropFilter() {
    if (filterSvg) {
      try {
        filterSvg.remove();
      } catch {}
    }
    filterSvg = filterShift = filterSeed = null;
  }
  function softMotion() {
    try {
      return !!w.ZHAOHUI_MOTION?.reduced?.();
    } catch {
      return false;
    }
  }
  function shiftStep(scale, seed) {
    try {
      if (filterShift)
        filterShift.setAttribute(
          "scale",
          String(softMotion() ? Math.min(scale, 20) : scale),
        );
      if (filterSeed) filterSeed.setAttribute("seed", String(seed));
    } catch {}
  }

  /* 声音：本地合成的电流噪声，逐阶段增强，崩溃时立即切断。 */
  function startAudio() {
    try {
      const Ctx = w.AudioContext || w.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audio = ctx;
      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.045, now + 0.5);
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -20;
      limiter.knee.value = 12;
      limiter.ratio.value = 10;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.2;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      audioGain = master;

      const noise = ctx.createBuffer(
        1,
        Math.max(1, Math.floor(ctx.sampleRate * 2.4)),
        ctx.sampleRate,
      );
      const data = noise.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = Math.random() * 2 - 1;
        last = last * 0.72 + white * 0.28;
        data[i] = (white * 0.35 + last * 0.65) * 0.8;
      }
      const source = ctx.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.Q.value = 0.7;
      band.frequency.setValueAtTime(360, now);
      band.frequency.linearRampToValueAtTime(1500, now + 8);
      const top = ctx.createBiquadFilter();
      top.type = "lowpass";
      top.frequency.setValueAtTime(2600, now);
      top.frequency.linearRampToValueAtTime(6200, now + 8);
      source.connect(band);
      band.connect(top);
      top.connect(master);
      source.start(now);
      audioNodes.push(source);

      const hum = ctx.createOscillator();
      hum.type = "sawtooth";
      hum.frequency.setValueAtTime(54, now);
      hum.frequency.linearRampToValueAtTime(38, now + 9);
      const low = ctx.createBiquadFilter();
      low.type = "lowpass";
      low.frequency.value = 160;
      const humGain = ctx.createGain();
      humGain.gain.setValueAtTime(0.0001, now);
      humGain.gain.exponentialRampToValueAtTime(0.05, now + 1.2);
      hum.connect(low);
      low.connect(humGain);
      humGain.connect(master);
      hum.start(now);
      audioNodes.push(hum);

      if (ctx.state === "suspended") {
        const resumed = ctx.resume();
        if (resumed && resumed.then) resumed.then(null, () => {});
      }
    } catch {
      audio = null;
    }
  }
  function rampAudio(level) {
    try {
      if (!audio || !audioGain) return;
      const now = audio.currentTime;
      audioGain.gain.cancelScheduledValues(now);
      audioGain.gain.setValueAtTime(
        Math.max(0.0001, audioGain.gain.value),
        now,
      );
      audioGain.gain.linearRampToValueAtTime(level, now + 0.8);
    } catch {}
  }
  function pop() {
    try {
      if (!audio || !audioGain) return;
      const ctx = audio;
      const at = ctx.currentTime;
      const length = 0.02 + Math.random() * 0.06;
      const buffer = ctx.createBuffer(
        1,
        Math.max(1, Math.floor(ctx.sampleRate * length)),
        ctx.sampleRate,
      );
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const high = ctx.createBiquadFilter();
      high.type = "highpass";
      high.frequency.value = 700 + Math.random() * 1400;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.35, at);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      source.connect(high);
      high.connect(gain);
      gain.connect(audioGain);
      source.start(at);
      source.stop(at + length);
    } catch {}
  }
  function stopAudio() {
    try {
      if (audioGain) {
        const now = audio?.currentTime ?? 0;
        audioGain.gain.cancelScheduledValues(now);
        audioGain.gain.setValueAtTime(0.0001, now);
      }
    } catch {}
    audioNodes.forEach((node) => {
      try {
        node.stop();
      } catch {}
    });
    audioNodes = [];
    try {
      audio?.close?.();
    } catch {}
    audio = null;
    audioGain = null;
  }

  /* 只改文本节点的值，不改结构；随时可以按原值还原。 */
  function collectTextNodes() {
    const scope = w.document.querySelector(".site");
    if (!scope) return [];
    const walker = w.document.createTreeWalker(scope, 4, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return 2;
        if (parent.closest("script,style,noscript,textarea,select,option,svg"))
          return 2;
        if (!node.nodeValue || node.nodeValue.trim().length < 2) return 2;
        return 1;
      },
    });
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }
  function snapshotText() {
    /* 只记录第一次的原始文本；开场求救词阶段之后不再重拍，避免把乱码当原文。 */
    if (originals) return;
    originals = new Map();
    tokens = new WeakMap();
    styles = new Map();
    styleTokens = new WeakMap();
    collectTextNodes().forEach((node) =>
      originals.set(node, node.nodeValue),
    );
  }
  function restoreText() {
    if (originals) {
      originals.forEach((value, node) => {
        try {
          if (node.isConnected && node.nodeValue !== value) node.nodeValue = value;
        } catch {}
      });
    }
    originals = null;
    tokens = null;
  }
  /* 只改现有文字所在元素的大小与字体，时间到或崩溃时还原。 */
  const FONTS = [
    '"Courier New", monospace',
    'Georgia, "Times New Roman", serif',
    'Arial, "SimSun", sans-serif',
  ];
  const PLEA_SIZES = ["1.7em", "2.1em", "2.6em", "3em"];
  function restyle(node, emphasis) {
    const el = node && node.parentElement;
    if (!el || !styles || styleTokens.has(el)) return;
    if (el.closest("#xiaolu-takeover")) return;
    const token = {};
    styles.set(el, {
      fontSize: el.style.fontSize,
      fontFamily: el.style.fontFamily,
    });
    styleTokens.set(el, token);
    el.style.fontSize = emphasis
      ? pick(PLEA_SIZES)
      : (0.7 + Math.random() * 1.2).toFixed(2) + "em";
    if (emphasis || Math.random() < 0.5) el.style.fontFamily = pick(FONTS);
    later(() => {
      if (!styleTokens || styleTokens.get(el) !== token) return;
      const original = styles.get(el);
      el.style.fontSize = original.fontSize;
      el.style.fontFamily = original.fontFamily;
      styles.delete(el);
      styleTokens.delete(el);
    }, emphasis ? 620 + Math.random() * 520 : 220 + Math.random() * 500);
  }
  function restoreStyles() {
    if (styles)
      styles.forEach((original, el) => {
        try {
          el.style.fontSize = original.fontSize;
          el.style.fontFamily = original.fontFamily;
        } catch {}
      });
    styles = null;
    styleTokens = null;
  }
  function scramble(value) {
    let out = "";
    for (const ch of value) {
      if (/\s/.test(ch)) out += ch;
      else out += Math.random() < 0.72 ? pick(CHAOS) : ch;
    }
    return out;
  }
  function mutate(node, value, delay) {
    const token = {};
    tokens.set(node, token);
    node.nodeValue = value;
    later(() => {
      if (tokens && tokens.get(node) === token)
        node.nodeValue = originals.get(node);
    }, delay);
  }
  /* 只替换页面上已有的文字：改写字符串或换成求救词，不新增文本元素。 */
  function corruptTick(interval, messageChance) {
    if (!running || crashed || !originals) return;
    const nodes = [...originals.keys()].filter((node) => node.isConnected);
    const count = Math.min(nodes.length, 2 + Math.floor(Math.random() * 4));
    for (let i = 0; i < count && nodes.length; i++) {
      const node = nodes.splice(Math.floor(Math.random() * nodes.length), 1)[0];
      const original = originals.get(node);
      if (original === undefined) continue;
      const delay = 130 + Math.random() * 300;
      if (Math.random() < messageChance) mutate(node, pick(MESSAGES), delay);
      else mutate(node, scramble(original), delay);
      if (Math.random() < 0.55) restyle(node);
    }
    later(() => corruptTick(interval, messageChance), interval);
  }

  /* 开场几秒：把页面上原有的文字逐处换成求救词，并把字号放大突出。 */
  function pleaTick(interval, remaining) {
    if (!running || crashed || !originals || remaining <= 0) return;
    const nodes = [...originals.keys()].filter((node) => node.isConnected);
    const count = Math.min(nodes.length, 2 + Math.floor(Math.random() * 3));
    for (let i = 0; i < count && nodes.length; i++) {
      const node = nodes.splice(Math.floor(Math.random() * nodes.length), 1)[0];
      const original = originals.get(node);
      if (original === undefined) continue;
      if (MESSAGES.includes(original.trim())) continue;
      mutate(node, pick(MESSAGES), 360 + Math.random() * 460);
      restyle(node, true);
    }
    later(() => pleaTick(interval, remaining - interval), interval);
  }

  /* 撕裂：持续随机改写位移与噪声种子，越到后面幅度越大。 */
  function shiftStorm(interval, spread) {
    if (!running || crashed) return;
    shiftStep(40 + Math.random() * spread, 1 + Math.floor(Math.random() * 60));
    later(() => shiftStorm(interval, spread), interval);
  }

  function buildOverlay() {
    const node = w.document.createElement("div");
    node.id = "xiaolu-takeover";
    node.className = "xiaolu-takeover stage-a";
    node.setAttribute("aria-hidden", "true");
    node.innerHTML =
      '<span class="xiao-flash"></span>' +
      '<span class="xiao-scanlines"></span>' +
      '<span class="xiao-noise"></span>' +
      '<div class="xiao-crash" hidden>' +
      '<div class="xiao-crash-window" role="alert">' +
      '<div class="xiao-crash-bar"><span>找回网 / 浏览窗口</span><span>×</span></div>' +
      '<div class="xiao-crash-body">' +
      '<p class="xiao-crash-code">PAGE NOT RESPONDING</p>' +
      '<p>danny.html 没有响应。</p>' +
      '<p class="xiao-crash-sub">SIGNAL LOST / 连接已中断</p>' +
      '<p class="xiao-crash-hint">请刷新页面重新载入。</p>' +
      "</div></div></div>";
    w.document.body.append(node);
    return node;
  }

  function crash() {
    if (!running) return;
    crashed = true;
    clearTimers();
    stopAudio();
    restoreText();
    restoreStyles();
    const rootEl = w.document.documentElement;
    rootEl.classList.remove("is-xiaolu-takeover", "is-xiaolu-split");
    rootEl.classList.add("is-xiaolu-crashed");
    try {
      delete rootEl.dataset.xiaoStage;
    } catch {}
    try {
      w.document.body.style.removeProperty("filter");
    } catch {}
    dropFilter();
    if (overlay) {
      overlay.className = "xiaolu-takeover is-crashed";
      const panel = overlay.querySelector(".xiao-crash");
      if (panel) panel.hidden = false;
    }
    running = false;
  }

  function start() {
    const doc = w.document;
    if (!doc || !doc.body) return;
    overlay = buildOverlay();
    doc.documentElement.classList.add("is-xiaolu-takeover");
    rootClass("stage-a");
    startAudio();

    ensureFilter();

    /* 开场 3.6 秒：只有求救词，逐处替换原有文字并放大，密度逐渐变高。 */
    snapshotText();
    later(() => pleaTick(300, 1800), 180);
    later(() => pleaTick(180, 1800), 1800);

    /* 阶段 B：求救词收尾后开始明显失真，文字夹杂乱码。 */
    later(() => {
      rootClass("stage-b");
      doc.documentElement.classList.add("is-xiaolu-split");
      rampAudio(0.1);
      snapshotText();
      corruptTick(260, 0.4);
      let seed = 3;
      const steps = [
        [24, 9],
        [58, 14],
        [40, 21],
        [76, 7],
      ];
      steps.forEach(([scale, next], i) =>
        later(() => shiftStep(scale, (seed = next)), 220 * i),
      );
      later(() => shiftStep(18, 11), 900);
    }, 3800);

    /* 阶段 C：错乱与撕裂加强，电流声变大。 */
    later(() => {
      if (!running || crashed) return;
      rootClass("stage-c");
      corruptTick(170, 0.46);
      rampAudio(0.18);
      shiftStorm(260, 80);
      [0, 1, 2, 3].forEach((i) => later(pop, 200 * i));
    }, 5800);

    /* 阶段 D 之前：求救词再次密集出现。 */
    later(() => {
      if (!running || crashed) return;
      corruptTick(150, 0.5);
      rampAudio(0.22);
      [0, 1, 2, 3, 4, 5].forEach((i) => later(() => pop(), i * 150));
    }, 7000);

    /* 最后的高压阶段：最大撕裂、闪白与爆裂声。 */
    later(() => {
      rootClass("stage-d");
      rampAudio(0.26);
      fewPops(10, 120);
      shiftStorm(120, 180);
      later(() => shiftStep(190, 27), 130);
      later(() => shiftStep(120, 51), 380);
      later(() => shiftStep(210, 8), 640);
    }, 8100);

    /* 崩溃：声音立即切断，页面停在模拟错误画面。 */
    later(crash, 9400);
  }

  function rootClass(stage) {
    if (!overlay) return;
    overlay.className = "xiaolu-takeover " + stage;
    try {
      w.document.documentElement.dataset.xiaoStage = stage.slice(-1);
    } catch {}
  }
  function fewPops(count, gap) {
    for (let i = 0; i < count; i++) later(pop, i * gap);
  }

  /* 排查用：返回判定所需的全部 id、还差哪几篇、是否已播放过。 */
  function status() {
    const files = (w && w.ZHAOHUI && w.ZHAOHUI.files) || {};
    let clues = [];
    try {
      clues = (w && w.ZHAOHUI_JOURNEY && w.ZHAOHUI_JOURNEY.read().clues) || [];
    } catch {}
    const required = requiredIds(files);
    const have = new Set(clues.map((c) => c.id));
    return Object.freeze({
      played: readFlag(),
      running,
      crashed,
      required,
      missing: required.filter((id) => !have.has(id)),
    });
  }
  function maybeStart() {
    if (running || crashed) return false;
    const store = w?.ZHAOHUI_JOURNEY;
    const files = w?.ZHAOHUI?.files;
    if (!store || !files) return false;
    if (readFlag()) return false;
    if (!allRead(files, store.read())) return false;
    /* 先落盘“已播放”，即使动画中途刷新也不会重复。 */
    writeFlag();
    running = true;
    try {
      start();
    } catch {
      crash();
    }
    return true;
  }

  function stop() {
    if (!running) return;
    running = false;
    clearTimers();
    stopAudio();
    restoreText();
    restoreStyles();
    dropFilter();
    try {
      const rootEl = w.document.documentElement;
      rootEl.classList.remove(
        "is-xiaolu-takeover",
        "is-xiaolu-split",
        "is-xiaolu-crashed",
      );
      delete rootEl.dataset.xiaoStage;
      w.document.body?.style.removeProperty("filter");
    } catch {}
    if (overlay) {
      try {
        overlay.remove();
      } catch {}
    }
    overlay = null;
    crashed = false;
  }

  if (w) {
    try {
      w.addEventListener("pagehide", () => {
        if (running && !crashed) stop();
        else if (crashed) {
          clearTimers();
          stopAudio();
        }
      });
    } catch {}
  }

  return Object.freeze({
    KEY,
    MESSAGES,
    requiredIds,
    allRead,
    status,
    played: readFlag,
    maybeStart,
    stop,
    isRunning: () => running,
  });
});
