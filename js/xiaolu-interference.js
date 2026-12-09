/* 小鹿第二阶段干扰：Danny 站公开内容全部读完后播放一次。
   只持久保存“已播放”标记；动画状态全部留在当前页面，刷新即清空。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(null);
  else root.XIAOLU_INTERFERENCE = factory(root);
})(typeof globalThis !== "undefined" ? globalThis : this, function (w) {
  "use strict";
  const KEY = "danny-xiaolu-interference-played-v1";
  const PUBLIC_TABS = ["journal", "photos", "guestbook"];
  /* 相册背面的翻转页不单独占列表；与现有列表一致，不计入必读。 */
  const SKIP_IDS = ["door-back"];
  const MESSAGES = ["救我", "我在这", "帮帮我", "快点", "好痛"];
  const CHAOS = "▓▒░█▌▐■□╳〓¤※〄?!#%&@$*";

  /* 必读集合直接取自现有数据与已读记录（journey 存档的 clues）。 */
  function requiredIds(files) {
    return Object.entries(files || {})
      .filter(
        ([key, f]) =>
          f &&
          PUBLIC_TABS.includes(f.tab) &&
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
        baseFrequency: "0.002 0.028",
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
    originals = new Map();
    tokens = new WeakMap();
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
  function corruptTick(interval) {
    if (!running || crashed || !originals) return;
    const nodes = [...originals.keys()].filter((node) => node.isConnected);
    const count = Math.min(nodes.length, 2 + Math.floor(Math.random() * 3));
    for (let i = 0; i < count && nodes.length; i++) {
      const node = nodes.splice(Math.floor(Math.random() * nodes.length), 1)[0];
      const original = originals.get(node);
      if (original === undefined) continue;
      const delay = 150 + Math.random() * 320;
      if (Math.random() < 0.42) mutate(node, pick(MESSAGES), delay);
      else mutate(node, scramble(original), delay);
    }
    later(() => corruptTick(interval), interval);
  }

  function spawnMessage(layer) {
    if (!layer || !w.document) return;
    const span = w.document.createElement("span");
    span.className = "xiao-message";
    span.textContent = pick(MESSAGES);
    const left = 4 + Math.random() * 84;
    const top = 6 + Math.random() * 84;
    const size = 12 + Math.random() * 22;
    const tilt = (Math.random() * 32 - 16).toFixed(1);
    span.style.left = left + "%";
    span.style.top = top + "%";
    span.style.fontSize = size.toFixed(0) + "px";
    span.style.transform = "rotate(" + tilt + "deg)";
    layer.append(span);
    later(() => {
      try {
        span.remove();
      } catch {}
    }, 260 + Math.random() * 520);
  }
  function messageTick(layer, interval) {
    if (!running || crashed || !layer) return;
    spawnMessage(layer);
    if (Math.random() < 0.6) spawnMessage(layer);
    later(() => messageTick(layer, interval), interval);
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
      '<span class="xiao-tears"><i></i><i></i><i></i><i></i></span>' +
      '<span class="xiao-messages"></span>' +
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
      overlay.querySelectorAll(".xiao-message").forEach((m) => m.remove());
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

    const layer = overlay.querySelector(".xiao-messages");
    ensureFilter();

    /* 阶段 A：闪白、轻微抖动、信号撕裂。 */
    later(() => {
      rootClass("stage-b");
      doc.documentElement.classList.add("is-xiaolu-split");
      rampAudio(0.1);
      let seed = 3;
      const steps = [
        [18, 9],
        [46, 14],
        [30, 21],
        [62, 7],
      ];
      steps.forEach(([scale, next], i) =>
        later(() => shiftStep(scale, (seed = next)), 220 * i),
      );
      later(() => {
        shiftStep(0, 5);
      }, 980);
    }, 2400);

    /* 阶段 B：明显失真，文字开始错乱。 */
    later(() => {
      rootClass("stage-c");
      snapshotText();
      corruptTick(240);
      messageTick(layer, 340);
      rampAudio(0.16);
      doc.documentElement.classList.add("is-xiaolu-split");
      [0, 1, 2, 3].forEach((i) =>
        later(() => {
          shiftStep(28 + i * 16, 2 + i * 7);
          pop();
        }, i * 260),
      );
      later(() => shiftStep(12, 17), 1100);
    }, 4200);

    /* 阶段 C：求救信息密集出现，电流声加强。 */
    later(() => {
      if (!running || crashed) return;
      corruptTick(170);
      messageTick(layer, 210);
      rampAudio(0.22);
      [0, 1, 2, 3, 4, 5].forEach((i) => later(() => pop(), i * 170));
    }, 6300);

    /* 最后的高压阶段：快速位移、闪白与爆裂声。 */
    later(() => {
      rootClass("stage-d");
      rampAudio(0.26);
      fewPops(9, 130);
      later(() => shiftStep(70, 31), 220);
      later(() => shiftStep(34, 12), 460);
      later(() => shiftStep(84, 6), 700);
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
    played: readFlag,
    maybeStart,
    stop,
    isRunning: () => running,
  });
});
