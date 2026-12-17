const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { JSDOM } = require("jsdom");
const root = path.resolve(__dirname, "../..");
const makeStore = require("../journey-store.js");
const ops = require("../danny.js");
const data = require("../data.js");
function memory() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) || null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map,
  };
}
function boot(
  t,
  page = "index",
  local = memory(),
  session = memory(),
  hash = "",
  navigationState = null,
  motionOptions = null,
) {
  const html = fs.readFileSync(path.join(root, "html", page + ".html"), "utf8");
  const dom = new JSDOM(html, {
      url: "https://arg.test/html/" + page + ".html" + hash,
      runScripts: "outside-only",
    }),
    w = dom.window,
    d = w.document,
    errors = [],
    timers = new Map();
  let timerId = 0;
  if (navigationState)
    w.history.replaceState(navigationState, "", w.location.href);
  Object.defineProperty(w, "localStorage", { value: local });
  Object.defineProperty(w, "sessionStorage", { value: session });
  let clock = 0;
  w.setTimeout = (fn, delay) => {
    timerId += 1;
    const wait = Number(delay) || 0;
    timers.set(timerId, {
      fn,
      delay: wait,
      at: clock + wait,
      cancelled: false,
    });
    return timerId;
  };
  w.clearTimeout = (id) => {
    const timer = timers.get(id);
    if (timer) timer.cancelled = true;
  };
  const media = {
    matches: !!motionOptions?.systemReduced,
    listeners: [],
    addEventListener(type, fn) {
      if (type === "change") this.listeners.push(fn);
    },
    change(value) {
      this.matches = value;
      this.listeners.forEach((fn) => fn({ matches: value }));
    },
  };
  w.matchMedia = () => media;
  const effects = [];
  if (motionOptions?.animate) {
    w.HTMLElement.prototype.animate = function (frames, options) {
      if (motionOptions.fail) throw new Error("Animation unavailable");
      let resolve, reject;
      const finished = new Promise((a, b) => {
        resolve = a;
        reject = b;
      });
      const effect = {
        element: this,
        frames,
        options,
        finished,
        cancelled: false,
        complete: false,
        cancel() {
          this.cancelled = true;
          reject(new Error("cancelled"));
        },
        finish() {
          this.complete = true;
          resolve();
        },
      };
      effects.push(effect);
      return effect;
    };
  }
  if (motionOptions?.geometry) {
    const original = w.HTMLElement.prototype.getBoundingClientRect;
    w.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.matches("[data-event]"))
        return new w.DOMRect(
          0,
          [...this.parentElement.children].indexOf(this) * 50,
          300,
          44,
        );
      return original.call(this);
    };
  }
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.addEventListener("error", (e) => errors.push(e.error));
  for (const script of d.querySelectorAll("script[src]"))
    w.eval(
      fs.readFileSync(
        path.resolve(root, "html", script.getAttribute("src")),
        "utf8",
      ),
    );
  t.after(() => {
    assert.deepEqual(errors, []);
    w.close();
  });
  const $ = (s) => d.querySelector(s),
    click = (s) => {
      assert.ok($(s), "存在 " + s);
      $(s).click();
      flushWhisper();
    },
    set = (s, v) => {
      $(s).value = v;
      $(s).dispatchEvent(new w.Event("input", { bubbles: true }));
    },
    submit = (s) =>
      $(s).dispatchEvent(
        new w.Event("submit", { bubbles: true, cancelable: true }),
      );
  const flushWhisper = () => {
    for (const [id, timer] of [...timers]) {
      if (timer.delay < 1000 || timer.delay > 1500) continue;
      timers.delete(id);
      if (!timer.cancelled) timer.fn();
    }
  };
  return {
    w,
    d,
    effects,
    media,
    $,
    click,
    set,
    submit,
    local,
    session,
    state: () => w.ZHAOHUI_JOURNEY.read(),
    tick: () => {
      const due = [...timers.values()];
      timers.clear();
      due.forEach((timer) => {
        if (!timer.cancelled) timer.fn();
      });
    },
    /* 按虚拟时钟推进：只运行在 ms 之内到期的计时器。 */
    advance: (ms) => {
      const target = clock + ms;
      for (;;) {
        let pick = null;
        timers.forEach((timer, id) => {
          if (timer.cancelled || timer.at > target) return;
          if (!pick || timer.at < pick.timer.at) pick = { id, timer };
        });
        if (!pick) break;
        timers.delete(pick.id);
        clock = pick.timer.at;
        pick.timer.fn();
      }
      clock = target;
    },
    flushWhisper,
    search: (q, { settle = true } = {}) => {
      set("#search", q);
      submit("#search-form");
      if (settle) flushWhisper();
    },
  };
}
function login(t, local, session) {
  const a = boot(t, "danny", local, session, "#account");
  a.set("[name=account]", "Danny.LATE");
  a.set("[name=password]", "west1103");
  a.submit("#login-form");
  assert.match(a.$("#permission-label").textContent, /员工/);
  return a;
}
function cabinet(t, local, session) {
  const a = login(t, local, session);
  a.set("[name=code]", "5003");
  a.submit("#cabinet-form");
  a.click("[data-tab=archive]");
  return a;
}
function traverse(a, direction) {
  a.w.history[direction]();
  for (let i = 0; i < 4; i++) a.tick();
}
function choose(a, side, value) {
  a.set("#compare-" + side, value);
  a.$("#compare-" + side).dispatchEvent(
    new a.w.Event("change", { bubbles: true }),
  );
}
function compare(a) {
  choose(a, "left", "municipalA");
  choose(a, "right", "municipalB");
  a.$("[value=state]").checked = true;
  a.$("[value=department]").checked = true;
  a.submit("#difference-form");
}
function repair(a) {
  a.click("[data-tab=work]");
  for (const key of ["shift-ledger", "cache-index", "test-report"])
    a.click('[data-read="' + key + '"]');
  const include = a.$("[data-include=test]");
  if (include.checked) include.click();
  const target = ["keys", "wall", "reply", "draft", "door", "test"];
  target.forEach((id, index) => {
    while (a.state().danny.timeline.indexOf(id) > index)
      a.click('[data-move="' + id + '"][data-direction="-1"]');
  });
  a.click("#check-timeline");
  assert.ok(a.state().flags.includes("timeline"));
  a.click("[data-read=conversation]");
  if (a.state().flags.includes("cabinet")) a.click("[data-tab=archive]");
}
function chain(a) {
  a.set("[name=signer]", "Q-17");
  a.set("[name=subject]", "Q-17");
  a.set("[name=inheritance]", "岗位职责");
  a.submit("#chain-form");
}
test("完整调查在 Danny 同一网页中从游客升级员工，读档对照后回主站决定", (t) => {
  const local = memory(),
    session = memory(),
    main = boot(t, "index", local, session);
  main.submit("#intro-form");
  assert.equal(main.$("[data-anomaly]"), null);
  main.search("胶卷");
  main.click('[data-item="0810"]');
  assert.equal(main.$(".source-details a"), null);
  assert.match(main.$(".source-details").textContent, /转录批次/);
  assert.equal(main.$(".source-details").open, false);
  const site = boot(t, "danny", local, session);
  assert.match(site.$("#permission-label").textContent, /游客/);
  site.click("[data-read=rain]");
  const words = [...site.d.querySelectorAll(".entry-prose p")]
    .slice(0, 4)
    .map((x) => x.textContent[0])
    .join("")
    .toLowerCase();
  site.click("[data-tab=photos]");
  site.click("[data-read=door-front]");
  assert.equal(site.$("[data-read=door-back]").textContent, "翻到背面");
  site.click("[data-read=door-back]");
  assert.ok(site.state().clues.some((x) => x.id === "door-back"));
  const back = new JSDOM(
    fs.readFileSync(path.join(root, "assets/door-back.svg"), "utf8"),
    { contentType: "image/svg+xml" },
  );
  const date = back.window.document
    .querySelector("#first-night-date")
    .textContent.replace(/\D/g, "");
  back.window.close();
  site.click("[data-tab=guestbook]");
  site.click("[data-read=roster]");
  /* 值勤表不再列出班次代码；员工账号沿用既有凭证，密码规则稍后再改。 */
  site.click("[data-tab=account]");
  site.set("[name=account]", "danny.late");
  site.set("[name=password]", words + date);
  site.submit("#login-form");
  assert.equal(site.w.location.pathname, "/html/danny.html");
  assert.match(site.$("#site-main").textContent, /工作匣/);
  assert.ok(!JSON.stringify([...local.map]).includes("west1103"));
  for (const key of ["night", "plan", "intake", "draft"])
    site.click("[data-read=" + key + "]");
  assert.ok(site.state().clues.some((x) => x.id === "anomaly"));
  repair(site);
  const plan = new JSDOM(
    fs.readFileSync(path.join(root, "assets/hall-plan.svg"), "utf8"),
    { contentType: "image/svg+xml" },
  );
  site.set(
    "[name=code]",
    plan.window.document.querySelector("#project-number").textContent.trim(),
  );
  plan.window.close();
  site.submit("#cabinet-form");
  site.click("[data-tab=archive]");
  compare(site);
  for (const key of ["signed", "relist", "clause"])
    site.click("[data-read=" + key + "]");
  chain(site);
  assert.equal(site.$("#truth-result").hidden, false);
  assert.ok(site.state().flags.includes("verified"));
  const final = boot(t, "index", local, session, "#application");
  assert.equal(final.$("#application-panel").hidden, false);
  final.set("#claim-form [name=name]", "归来者");
  final.submit("#claim-form");
  assert.equal(final.state().ending, "");
  final.click("#confirm-choice");
  assert.equal(final.state().ending, "claimed");
  final.click("#return-home");
});
test("主页多种物品、同义词、地点、编号与描述可检索；入口不再跟随任意查询", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  for (const q of [
    "皮夹",
    "门匙",
    "雨伞",
    "胶卷",
    "证件套",
    "展览票",
    "0812",
    "白色",
    "旧馆站",
  ]) {
    a.search(q);
    assert.ok(a.d.querySelectorAll("[data-item]").length, q);
    assert.equal(a.$("[data-anomaly]"), null);
  }
  a.search("完全不相关的字符串");
  assert.equal(a.d.querySelectorAll("[data-item]").length, 0);
  assert.match(a.$("#results").textContent, /暂无匹配/);
  a.search("钱包");
  a.click('[data-item="0816"]');
  assert.equal(a.$(".source-details a"), null);
  a.click('.related-queries [data-search="旧馆站"]');
  assert.equal(a.$("#modal").open, false);
  assert.ok(a.$('[data-item="0807"]'));
  assert.ok(a.$('[data-item="0810"]'));
});
test("相机、证件套与票根的转录说明不再提供 Danny 网站入口", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  for (const id of ["0810", "0808", "0807"]) {
    a.search(id);
    a.click('[data-item="' + id + '"]');
    assert.equal(a.$(".source-details a"), null);
    assert.match(a.$(".source-details").textContent, /转录批次/);
    a.click("#close-modal");
  }
  assert.equal(a.state().clues.filter((c) => c.id.startsWith("public-")).length, 3);
  assert.ok(!a.state().clues.some((x) => x.id === "anomaly"));
});
test("全部失物详情仍正常展示，且不再包含 Danny 网站入口", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  assert.ok(data.items.every((item) => !("url" in item)));
  for (const item of data.items) {
    a.search(item.id);
    const card = a.$('[data-item="' + item.id + '"]');
    assert.ok(card, item.id);
    assert.match(card.textContent, /待认领/);
    a.click('[data-item="' + item.id + '"]');
    const body = a.$("#modal-body");
    assert.ok(body.textContent.includes(item.id), item.id);
    assert.ok(body.textContent.includes(item.name), item.id);
    assert.ok(body.textContent.includes(item.description), item.id);
    if (item.image) {
      const image = body.querySelector("img.detail-photo");
      assert.ok(image, item.id);
      assert.equal(image.getAttribute("src"), item.image);
    }
    assert.equal(body.querySelectorAll("a").length, 0, item.id + " 仍有链接");
    assert.equal(body.querySelectorAll("[data-source]").length, 0);
    assert.doesNotMatch(body.innerHTML, /danny\.html|dann-/);
    a.click("#close-modal");
  }
});
test("游客可乱序阅读多个主题，但搜索与直访都不泄漏员工材料", (t) => {
  const local = memory(),
    session = memory(),
    a = boot(t, "danny", local, session, "#work");
  assert.ok(!a.$("[data-read=night]"));
  assert.match(a.$("#site-main").textContent, /没有开放/);
  a.set("#site-search", "Q-17");
  a.submit("#site-search-form");
  assert.equal(a.d.querySelectorAll("[data-read]").length, 0);
  a.click("[data-tab=journal]");
  assert.ok(a.d.querySelectorAll("[data-read]").length >= 5);
  a.click("[data-read=tea]");
  assert.match(a.$("#reading-pane").textContent, /维修单号/);
  assert.ok(!a.state().clues.some((x) => x.id === "night"));
  const b = boot(t, "danny", local, session, "#archive");
  assert.match(b.$("#site-main").textContent, /未调取/);
  assert.ok(!b.$("#difference-form"));
});
test("旧口令、旧班次和照片上传日期均不通过；正确凭证不需要虚假的收集数量门槛", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#account");
  for (const [account, password] of [
    ["danny.night", "110317"],
    ["bluecoat", "west1103"],
    ["danny.night", "west1103"],
    ["danny.late", "west1109"],
    ["danny.late", "west1029"],
  ]) {
    a.set("[name=account]", account);
    a.set("[name=password]", password);
    a.submit("#login-form");
    assert.match(a.$("#login-status").textContent, /不匹配/);
    assert.equal(a.session.getItem("harrow-session"), null);
  }
  a.set("[name=account]", "DANNY.LATE");
  a.set("[name=password]", "west1103");
  a.submit("#login-form");
  assert.match(a.$("#permission-label").textContent, /员工/);
});
test("登录后同页搜索私有材料，刷新保留员工权限；退出后搜索恢复游客范围", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.set("#site-search", "西北角");
  a.submit("#site-search-form");
  assert.ok(a.d.querySelectorAll("[data-read]").length >= 3);
  a.click("[data-read=night]");
  const b = boot(t, "danny", local, session, "#work");
  assert.ok(b.$("[data-read=night]"));
  b.click("#logout");
  b.set("#site-search", "西北角");
  b.submit("#site-search-form");
  assert.equal(b.d.querySelectorAll("[data-read]").length, 0);
  assert.ok(b.state().clues.some((x) => x.id === "night"));
  assert.equal(
    boot(t, "danny", local, session, "#work").$("[data-read=night]"),
    null,
  );
});
test("旧会话不会绕过新版登录；旧线索与旧存档字段保留", (t) => {
  const local = memory(),
    session = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.collect(data.files.badge);
  store.update((x) => x.notes.push({ id: "note-old", title: "旧记录", body: "保留" }));
  session.setItem("harrow-session", "danny");
  const a = boot(t, "danny", local, session, "#work");
  assert.equal(a.$("[data-read=night]"), null);
  assert.equal(a.state().notes[0].title, "旧记录");
});
test("登录失败和访问工作匣不提前开放主站认领；实际读到查询快照后才出现", (t) => {
  const local = memory(),
    session = memory(),
    site = login(t, local, session);
  let main = boot(t, "index", local, session);
  assert.equal(main.$("#application-panel").hidden, true);
  site.click("[data-read=intake]");
  main = boot(t, "index", local, session);
  assert.equal(main.$("#application-panel").hidden, false);
});
test("干扰图纸编号不调取旧柜；选择错误材料或额外字段不开放附则", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.set("[name=code]", "5013");
  a.submit("#cabinet-form");
  assert.ok(!a.state().flags.includes("cabinet"));
  a.set("[name=code]", "5003");
  a.submit("#cabinet-form");
  a.click("[data-tab=archive]");
  choose(a, "left", "municipalA");
  choose(a, "right", "renovation");
  a.$("[value=state]").checked = true;
  a.$("[value=department]").checked = true;
  a.submit("#difference-form");
  assert.ok(!a.state().flags.includes("compared"));
  choose(a, "right", "municipalB");
  a.$("[value=name]").checked = true;
  a.submit("#difference-form");
  assert.ok(!a.state().flags.includes("compared"));
  a.$("[value=name]").checked = false;
  a.submit("#difference-form");
  assert.ok(a.$("[data-read=clause]"));
});
test("提前猜中终局关联也必须查阅原件，已核对状态可以刷新恢复", (t) => {
  const local = memory(),
    session = memory(),
    a = cabinet(t, local, session);
  chain(a);
  assert.ok(!a.state().flags.includes("verified"));
  compare(a);
  chain(a);
  assert.ok(!a.state().flags.includes("verified"));
  a.click("[data-read=clause]");
  const b = boot(t, "danny", local, session, "#archive");
  assert.ok(b.$("[data-read=clause]"));
  for (const key of ["signed", "relist"]) b.click("[data-read=" + key + "]");
  repair(b);
  b.set("[name=signer]", "q17");
  b.set("[name=subject]", "Ｑ－１７");
  b.set("[name=inheritance]", "岗位职责");
  b.submit("#chain-form");
  assert.ok(b.state().flags.includes("verified"));
});
test("突变只在第一次调取后进入旧柜时出现，减少效果会即时生效", (t) => {
  const local = memory(),
    session = memory(),
    a = cabinet(t, local, session);
  assert.equal(a.$("#archive-transition").hidden, false);
  a.tick();
  assert.equal(a.$("#archive-transition").hidden, true);
  assert.equal(
    boot(t, "danny", local, session, "#archive").$("#archive-transition")
      .hidden,
    true,
  );
  const l = memory(),
    s = memory();
  makeStore(l).update((x) => (x.settings.reduced = true));
  assert.equal(cabinet(t, l, s).$("#archive-transition").hidden, true);
});
test("未知地址不影响主页，已取得材料保留在本轮记录中", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.collect(data.files.badge);
  store.collect(data.files.receipt);
  store.collect(data.files.trace);
  const a = boot(t, "index", local, memory(), "#legacy-route");
  assert.equal(a.state().clues.length, 3);
});
test("输入法组词期间 Enter 不提交查询；提交后刷新保留查询", (t) => {
  const local = memory(),
    a = boot(t, "index", local);
  a.click("#intro-skip");
  a.$("#search").dispatchEvent(new a.w.Event("compositionstart"));
  a.set("#search", "钱包");
  a.submit("#search-form");
  assert.equal(a.state().lastQuery, "");
  a.$("#search").dispatchEvent(new a.w.Event("compositionend"));
  a.submit("#search-form");
  assert.equal(a.state().lastQuery, "钱包");
  assert.equal(boot(t, "index", local).$("#search").value, "钱包");
});
test("关闭终局确认不提交；放弃需确认，清档不触碰旧版存档", (t) => {
  const local = memory(),
    session = memory();
  local.setItem("zhaohui-story-v1", "old-save");
  const site = login(t, local, session);
  site.click("[data-read=intake]");
  const a = boot(t, "index", local, session);
  a.click("#intro-skip");
  a.click("#leave");
  a.click("#close-modal");
  assert.equal(a.state().ending, "");
  a.click("#leave");
  a.click("#confirm-choice");
  assert.equal(a.state().ending, "left");
  assert.match(a.$("#staff-count").textContent, /0/);
  a.click("#reset");
  a.click("#confirm-reset");
  assert.equal(a.state().ending, "");
  assert.equal(local.getItem("zhaohui-story-v1"), "old-save");
  assert.equal(session.getItem("harrow-session"), null);
  assert.ok(a.$("#intro").open);
});
test("存储写入被拒后继续使用内存；重复取得不覆盖已有线索字段", () => {
  const storage = memory(),
    store = makeStore(storage);
  store.collect(data.files.badge);
  store.update((x) => {
    x.clues[0].note = "推测";
    x.clues[0].starred = true;
  });
  storage.setItem = () => {
    throw Error("quota");
  };
  store.collect(data.files.badge);
  assert.equal(store.read().clues[0].note, "推测");
  assert.equal(store.read().clues[0].starred, true);
  store.reset();
  assert.equal(store.read().clues.length, 0);
});
test("终局存档不可重复覆盖，空姓名无法签署", () => {
  const store = makeStore(memory());
  store.mark("staff");
  store.finish("claimed", " ");
  assert.equal(store.read().ending, "");
  store.finish("left");
  store.finish("claimed", "张三");
  assert.equal(store.read().ending, "left");
});
test("口令、差异、证据算法拒绝相近错误答案", () => {
  assert.ok(ops.checkCredentials(" DANNY.LATE ", "west1103"));
  assert.equal(ops.checkCredentials("danny.night", "110318"), false);
  assert.equal(ops.checkDifferences(["state", "department", "name"]), false);
  assert.equal(ops.checkChain("Danny", "Q-17", "岗位职责"), false);
});
test("打包产物包含两个站点、每个页面与全部本地依赖", (t) => {
  const { buildSite } = require("../build-pages.cjs");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "arg-pages-"));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const manifest = buildSite(out);
  assert.ok(manifest["js/danny.js"]);
  const checkRefs = (base, pagePath, label) => {
    const dom = new JSDOM(fs.readFileSync(pagePath, "utf8"));
    for (const node of dom.window.document.querySelectorAll(
      "[src],a[href],link[href]",
    )) {
      const ref = node.getAttribute("src") || node.getAttribute("href");
      if (!ref || ref.startsWith("#") || /^(https?:|mailto:)/.test(ref))
        continue;
      assert.ok(
        fs.existsSync(path.resolve(base, ref.split(/[?#]/)[0])),
        label + " -> " + ref,
      );
    }
    dom.window.close();
  };
  const pages = fs
    .readdirSync(path.join(root, "html"))
    .filter((x) => x.endsWith(".html"));
  for (const page of pages)
    checkRefs(
      path.join(root, "html"),
      path.join(root, "html", page),
      "源码 " + page,
    );
  for (const page of pages.filter((x) => x !== "wanwuxunhuizhan.html"))
    checkRefs(
      path.join(out, "zhaohuiwang"),
      path.join(out, "zhaohuiwang", page),
      "找回网 " + page,
    );
  checkRefs(
    path.join(out, "wanwuxunhuizhan"),
    path.join(out, "wanwuxunhuizhan", "index.html"),
    "万物寻回站",
  );
  for (const page of pages.filter((x) => x !== "wanwuxunhuizhan.html"))
    checkRefs(
      path.join(out, "html"),
      path.join(out, "html", page),
      "旧地址 " + page,
    );
  checkRefs(path.join(out), path.join(out, "index.html"), "站点根入口");
  assert.match(
    fs.readFileSync(path.join(out, "index.html"), "utf8"),
    /url=zhaohuiwang\//,
  );
  assert.match(
    fs.readFileSync(path.join(out, "html", "danny.html"), "utf8"),
    /\.\.\/zhaohuiwang\/danny\.html/,
  );
  for (const page of pages.filter((x) => x !== "wanwuxunhuizhan.html"))
    assert.ok(
      !fs
        .readFileSync(path.join(out, "zhaohuiwang", page), "utf8")
        .includes("wanwuxunhuizhan"),
      page + " 不应链接旧站",
    );
  assert.ok(!fs.existsSync(path.join(out, "zhaohuiwang/wanwuxunhuizhan.html")));
  assert.ok(!fs.existsSync(path.join(out, "js/tests")));
  assert.ok(!fs.existsSync(path.join(out, "ARG storyline.docx")));
});

test("本机登记也可按描述检索，来源不会伪装成公开窗口", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  a.click("[data-nav=register]");
  a.set("#register-form [name=name]", "绿色水杯");
  a.set("#register-form [name=place]", "林间小路");
  a.set("#register-form [name=description]", "杯盖有银色猫咪");
  a.submit("#register-form");
  a.search("猫咪");
  a.click("[data-item]");
  assert.match(a.$(".source-details").textContent, /本机演示/);
  a.click("#close-modal");
  assert.match(a.state().clues.find((c) => c.title.includes("绿色水杯")).source, /本机/);
});

test("时间校订要排除旧日期并统一钟表，游客及未校订的员工搜不到会话正文", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.set("#site-search", "我只是想出去");
  a.submit("#site-search-form");
  assert.equal(a.$("[data-read=conversation]"), null);
  a.click("[data-tab=work]");
  a.click("#check-timeline");
  assert.ok(!a.state().flags.includes("timeline"));
  assert.match(a.$("#timeline-status").textContent, /钟表/);
  repair(a);
  a.set("#site-search", "我只是想出去");
  a.submit("#site-search-form");
  assert.ok(a.$("[data-read=conversation]"));
  a.click("#logout");
  a.set("#site-search", "我只是想出去");
  a.submit("#site-search-form");
  assert.equal(a.$("[data-read=conversation]"), null);
});
test("校订中的排列、排除项与双档案选择刷新后保留", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.click('[data-move=keys][data-direction="-1"]');
  a.$("[data-include=test]").click();
  const order = a.state().danny.timeline.join(",");
  const b = boot(t, "danny", local, session, "#work");
  assert.equal(
    [...b.d.querySelectorAll("[data-event]")]
      .map((x) => x.dataset.event)
      .join(","),
    order,
  );
  assert.equal(b.$("[data-include=test]").checked, false);
  b.set("[name=code]", "5003");
  b.submit("#cabinet-form");
  b.click("[data-tab=archive]");
  choose(b, "left", "municipalB");
  choose(b, "right", "municipalA");
  const c = boot(t, "danny", local, session, "#archive");
  assert.equal(c.$("#compare-left").value, "municipalB");
  assert.match(c.$("#compare-doc-right").textContent, /Elias Rook/);
});
test("阅读深链接恢复原文和已读状态，退出权限后深链接不泄漏私有正文", (t) => {
  const local = memory(),
    session = memory(),
    a = boot(t, "danny", local, session);
  a.click("[data-read=rain]");
  assert.match(a.w.location.hash, /journal--rain/);
  assert.ok(
    a
      .$(".entry-list [data-read=rain]")
      .closest("article")
      .classList.contains("is-read"),
  );
  const b = boot(t, "danny", local, session, a.w.location.hash);
  assert.equal(b.$("#reading-pane").hidden, false);
  assert.match(b.$("#reading-pane").textContent, /Windows stay/);
  b.click("#close-reading");
  assert.equal(b.$("#reading-pane").hidden, true);
  const employee = login(t, local, session);
  employee.click("[data-read=cache-index]");
  const deep = employee.w.location.hash;
  employee.click("#logout");
  const guest = boot(t, "danny", local, session, deep);
  assert.doesNotMatch(guest.$("#site-main").textContent, /比馆钟慢八分钟/);
  assert.equal(guest.$("#reading-pane"), null);
});
test("图片原位放大到上限并可缩回，不影响翻面", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#photos");
  a.click("[data-read=door-front]");
  for (let i = 0; i < 8; i++) a.click('[data-zoom="1"]');
  assert.equal(a.$(".zoom-level").textContent, "300%");
  assert.equal(a.$(".image-link img").style.width, "300%");
  for (let i = 0; i < 8; i++) a.click('[data-zoom="-1"]');
  assert.equal(a.$(".zoom-level").textContent, "100%");
  a.click("[data-read=door-back]");
  assert.match(a.$("#reading-pane").textContent, /背面/);
  assert.equal(a.$(".zoom-level").textContent, "100%");
});
test("相册使用真实照片：正门与员工证指向新图，缩略图与放大共用同一张", (t) => {
  assert.equal(
    data.files["door-front"].image,
    "../assets/images/danny-gallery/front-gallery.png",
  );
  assert.equal(
    data.files.badge.image,
    "../assets/images/danny-gallery/name-tag.png",
  );
  const a = boot(t, "danny", memory(), memory(), "#photos");
  a.click("[data-read=badge]");
  const imgs = a.d.querySelectorAll("#reading-pane .image-viewer img");
  assert.equal(imgs.length, 1);
  assert.equal(
    imgs[0].getAttribute("src"),
    "../assets/images/danny-gallery/name-tag.png",
  );
  assert.equal(
    a.$(".image-link").getAttribute("href"),
    "../assets/images/danny-gallery/name-tag.png",
  );
  a.click('[data-zoom="1"]');
  assert.equal(a.$(".zoom-level").textContent, "150%");
  assert.equal(
    a.$(".image-link img").getAttribute("src"),
    "../assets/images/danny-gallery/name-tag.png",
  );
  /* 4323 只存在于照片里，不写进标题、描述或关键词。 */
  assert.ok(!/4323/.test(JSON.stringify(data.files.badge)));
  /* 新路径能写入存档，重新进入后还能读回来。 */
  const saved = a.state().clues.find((x) => x.id === "badge");
  assert.equal(saved.image, "../assets/images/danny-gallery/name-tag.png");
  const b = boot(t, "danny", a.local, a.session, "#photos");
  const restored = b.state().clues.find((x) => x.id === "badge");
  assert.equal(restored.image, "../assets/images/danny-gallery/name-tag.png");
});
test("主站查询历史支持前后查阅、刷新恢复和分支替换", (t) => {
  const local = memory(),
    a = boot(t, "index", local);
  a.click("#intro-skip");
  for (const q of ["钱包", "旧馆站", "相机"]) a.search(q);
  assert.equal(a.$("#query-navigation").hidden, false);
  a.click("#query-back");
  assert.equal(a.$("#search").value, "旧馆站");
  a.click("#query-forward");
  assert.equal(a.$("#search").value, "相机");
  a.click("#query-back");
  a.search("雨伞");
  assert.deepEqual(Array.from(a.state().searchHistory), [
    "钱包",
    "旧馆站",
    "雨伞",
  ]);
  assert.equal(a.$("#query-forward").disabled, true);
  const b = boot(t, "index", local);
  assert.equal(b.$("#search").value, "雨伞");
  b.click("[data-nav=home]");
  assert.equal(boot(t, "index", local).$("#search").value, "");
});
test("物品分类有效且不会把分类按钮当成剧情入口", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  a.click("[data-nav=all]");
  a.click("[data-item-category=books]");
  assert.ok(a.d.querySelectorAll("[data-item]").length >= 2);
  assert.equal(a.$('[data-item="0816"]'), null);
  a.search("钱包");
  assert.ok(a.$('[data-item="0816"]'));
  assert.equal(a.$("[data-anomaly]"), null);
  a.click("[data-nav=all]");
  assert.ok(a.$("[data-nav=all]").classList.contains("active"));
});
test("多个检索条件必须同时满足，旧存档字段也在已知范围检索", () => {
  const index = require("../search-index.js");
  const rows = index.matches("旧馆 相机", data.items);
  assert.ok(rows.length);
  assert.ok(rows.every((row) => row.type === "相机"));
  assert.ok(!rows.some((row) => row.type === "钱包"));
  assert.equal(
    index.matches("未公开口令", [{ title: "公开随记", body: ["下雨了"] }])
      .length,
    0,
  );
  const timeline = require("../timeline.js");
  assert.equal(
    timeline.check(
      ["keys", "wall", "reply", "draft", "door", "test"],
      ["keys", "wall", "reply", "draft", "door"],
    ),
    true,
  );
  assert.equal(
    timeline.check(
      ["keys", "reply", "wall", "draft", "door", "test"],
      ["keys", "wall", "reply", "draft", "door"],
    ),
    false,
  );
  assert.equal(
    timeline.check(
      ["keys", "wall", "reply", "draft", "door", "test"],
      ["keys", "wall", "reply", "draft", "door", "test"],
    ),
    false,
  );
});

test("开场保留旧馆站来由，页面不再出现目标说明", (t) => {
  const a = boot(t);
  assert.match(a.$("#intro-description").textContent, /旧馆站/);
  assert.equal(a.$("#journey-guide"), null);
  a.click("#intro-skip");
  a.search("旧馆站");
  assert.ok(a.$('[data-item="0810"]'));
  a.click('[data-item="0816"]');
  assert.equal(a.$("#journey-guide"), null);
});
test("调查材料可以不同顺序查阅，绕过查询快照仍能在完整核验后作最后选择", (t) => {
  const local = memory(),
    session = memory(),
    site = cabinet(t, local, session);
  compare(site);
  for (const key of ["signed", "relist", "clause"])
    site.click("[data-read=" + key + "]");
  repair(site);
  chain(site);
  assert.ok(site.state().flags.includes("verified"));
  assert.ok(!site.state().clues.some((x) => x.id === "anomaly"));
  const main = boot(t, "index", local, session, "#application");
  assert.equal(main.$("#application-panel").hidden, false);
});

test("恢复会话后可通过深链接直接打开正文而非重新排序", (t) => {
  const local = memory(),
    session = memory();
  login(t, local, session);
  makeStore(local).mark("timeline");
  const a = boot(t, "danny", local, session, "#work--conversation");
  assert.match(a.$("#reading-pane").textContent, /修复的查询会话/);
});
test("其他窗口更新记录不清空登录输入，口令不进入存档", (t) => {
  const local = memory(),
    a = boot(t, "danny", local, memory(), "#account");
  a.set("[name=account]", "danny.late");
  a.set("[name=password]", "正在输入的口令");
  const form = a.$("#login-form");
  makeStore(local).update((x) => x.notes.push({ id: "note-other-1", title: "其他窗口", body: "新内容" }));
  a.w.dispatchEvent(
    new a.w.StorageEvent("storage", { key: a.w.ZHAOHUI_JOURNEY.key }),
  );
  assert.equal(a.$("#login-form"), form);
  assert.equal(a.$("[name=password]").value, "正在输入的口令");
  assert.ok(!JSON.stringify([...local.map]).includes("正在输入的口令"));
});
test("跨窗口进度刷新保留未提交姓名，清空输入和重新开始均清除草稿", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.mark("verified");
  const a = boot(t, "index", local);
  a.click("#intro-skip");
  a.set("#claim-form [name=name]", "尚未提交的名字");
  store.update((x) => x.notes.push({ id: "note-other-2", title: "其他窗口", body: "新材料" }));
  a.w.dispatchEvent(new a.w.StorageEvent("storage", { key: store.key }));
  assert.equal(a.$("#claim-form [name=name]").value, "尚未提交的名字");
  assert.equal(a.state().name, "");
  a.set("#claim-form [name=name]", "");
  a.w.dispatchEvent(new a.w.StorageEvent("storage", { key: store.key }));
  assert.equal(a.$("#claim-form [name=name]").value, "");
  a.set("#claim-form [name=name]", "应当被清除");
  a.click("#reset");
  a.click("#confirm-reset");
  assert.equal(a.$("#claim-form [name=name]").value, "");
});

test("跨窗口重新开始仍会立即撤回当前私有阅读权限", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.click("[data-read=night]");
  assert.ok(a.$("#reading-pane"));
  makeStore(local).reset();
  a.w.dispatchEvent(
    new a.w.StorageEvent("storage", { key: a.w.ZHAOHUI_JOURNEY.key }),
  );
  assert.equal(a.$("#reading-pane"), null);
  assert.equal(a.$("[data-read=night]"), null);
  assert.equal(session.getItem("harrow-session"), null);
  assert.match(a.$("#site-main").textContent, /本轮调查尚未开始/);
});

test("History API 后退与前进恢复各次查询，不制造新查询", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  a.search("钱包");
  a.search("耳机");
  traverse(a, "back");
  assert.equal(a.$("#search").value, "钱包");
  assert.ok(a.$('[data-item="0816"]'));
  traverse(a, "forward");
  assert.equal(a.$("#search").value, "耳机");
  assert.deepEqual(Array.from(a.state().searchHistory), ["钱包", "耳机"]);
});
test("首页与失物大厅地址和选中导航一致，后退不会恢复过期查询", (t) => {
  const local = memory(),
    a = boot(t, "index", local);
  a.click("#intro-skip");
  a.search("钱包");
  a.click("[data-nav=all]");
  assert.equal(a.w.location.hash, "#all");
  a.click("[data-nav=home]");
  assert.equal(a.w.location.hash, "#home");
  traverse(a, "back");
  assert.ok(a.$("[data-nav=all]").classList.contains("active"));
  assert.equal(a.$("#search").value, "");
  traverse(a, "back");
  assert.equal(a.$("#search").value, "钱包");
  const b = boot(t, "index", local, memory(), "#home");
  assert.equal(b.$("#search").value, "");
  assert.equal(b.state().lastQuery, "");
});
test("材料前后查阅保留同栏目工具草稿，收起后回到目录", (t) => {
  const a = login(t, memory(), memory());
  a.set("[name=code]", "正在核对");
  const form = a.$("#cabinet-form");
  a.click("[data-read=night]");
  a.click("[data-read=draft]");
  traverse(a, "back");
  assert.match(a.$("#reading-pane h2").textContent, /夜班日志/);
  assert.equal(a.$("#cabinet-form"), form);
  assert.equal(a.$("[name=code]").value, "正在核对");
  traverse(a, "forward");
  assert.match(a.$("#reading-pane h2").textContent, /草稿/);
  a.click("#close-reading");
  assert.equal(a.w.location.hash, "#work");
  assert.equal(a.$("#reading-pane").hidden, true);
});
test("工作匣和旧柜间切换保留工具草稿，退出员工模式会清除它们", (t) => {
  const local = memory(),
    session = memory(),
    a = cabinet(t, local, session);
  a.set("[name=signer]", "待核对的代号");
  a.set("[name=subject]", "另一个代号");
  a.click("[data-tab=work]");
  a.set("[name=code]", "柜号草稿");
  a.click("[data-tab=archive]");
  assert.equal(a.$("[name=signer]").value, "待核对的代号");
  assert.equal(a.$("[name=subject]").value, "另一个代号");
  a.click("[data-tab=work]");
  assert.equal(a.$("[name=code]").value, "柜号草稿");
  a.click("#logout");
  a.click("[data-tab=account]");
  a.set("[name=account]", "danny.late");
  a.set("[name=password]", "west1103");
  a.submit("#login-form");
  assert.equal(a.$("[name=code]").value, "");
  a.click("[data-tab=archive]");
  assert.equal(a.$("[name=signer]").value, "");
});
test("其他窗口更新不擅自提交正在编辑的主站搜索词", (t) => {
  const local = memory(),
    a = boot(t, "index", local);
  a.click("#intro-skip");
  a.search("钱包");
  a.set("#search", "还未提交的耳机");
  makeStore(local).update((x) => x.notes.push({ id: "note-other-3", title: "其他窗口", body: "更新" }));
  a.w.dispatchEvent(
    new a.w.StorageEvent("storage", { key: a.w.ZHAOHUI_JOURNEY.key }),
  );
  assert.equal(a.$("#search").value, "还未提交的耳机");
  assert.ok(a.$('[data-item="0816"]'));
  assert.equal(a.state().lastQuery, "钱包");
});

test("主站注销可取消，确认后清除本轮全部记录并回到初始引导", (t) => {
  const local = memory(),
    session = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.mark("verified");
  store.collect(data.files.truth);
  store.update((x) => x.notes.push({ id: "note-delete", title: "待删除的记录", body: "内容" }));
  store.update((s) => {
    s.goal = "旧失物";
    s.name = "旧名字";
    s.ending = "claimed";
    s.registrations.push({ id: "local-x", name: "本机物品", place: "某处" });
    s.settings.assist = true;
    s.introduced = true;
  });
  session.setItem("harrow-session", "danny-private-v3");
  local.setItem("unrelated-site", "keep");
  local.setItem("zhaohui-story-v1", "old-save");
  const a = boot(t, "index", local, session);
  a.click("[data-reset-game]");
  assert.ok(a.$("#modal").open);
  a.click("#cancel-choice");
  assert.equal(a.state().ending, "claimed");
  a.click("[data-reset-game]");
  a.click("#confirm-reset");
  const reset = a.state();
  assert.equal(reset.ending, "");
  assert.equal(reset.goal, "钱包");
  assert.equal(reset.name, "");
  assert.equal(reset.clues.length, 0);
  assert.equal(reset.notes.length, 0);
  assert.equal(reset.registrations.length, 0);
  assert.equal(reset.flags.length, 0);
  assert.equal(reset.searchHistory.length, 0);
  assert.equal(reset.settings.assist, false);
  assert.equal(session.getItem("harrow-session"), null);
  assert.equal(local.getItem("unrelated-site"), "keep");
  assert.equal(local.getItem("zhaohui-story-v1"), "old-save");
  assert.ok(a.$("#intro").open);
  assert.equal(a.w.location.hash, "#home");
  assert.equal(a.$("#intro-item"), null);
  assert.match(a.$("#intro").textContent, /找回的是钱包/);
  a.submit("#intro-form");
  assert.equal(a.state().goal, "钱包");
  assert.ok(a.state().introduced);
});
test("Danny 注销取消不丢进度，确认后退出会话并提供回到开场的原生链接", (t) => {
  const local = memory(),
    session = memory(),
    a = login(t, local, session);
  a.click("[data-read=night]");
  a.click("#restart-game");
  a.click("#keep-playing");
  assert.ok(a.state().flags.includes("staff"));
  a.click("#restart-game");
  a.d.addEventListener("click", (e) => {
    if (e.target.closest("#confirm-restart")) e.preventDefault();
  });
  a.click("#confirm-restart");
  assert.equal(a.$("#confirm-restart").getAttribute("href"), "index.html#home");
  assert.equal(a.state().clues.length, 0);
  assert.equal(a.state().flags.length, 0);
  assert.equal(session.getItem("harrow-session"), null);
  assert.equal(a.$("#restart-dialog").open, false);
  assert.match(a.$("#site-main").textContent, /本轮调查尚未开始/);
  const main = boot(t, "index", local, session, "#home");
  assert.ok(main.$("#intro").open);
  assert.equal(main.state().goal, "钱包");
});
test("注销后后退到旧查询不会恢复旧目标或旧存档字段", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  a.search("钱包");
  a.search("耳机");
  a.click("[data-reset-game]");
  a.click("#confirm-reset");
  const token = a.state().runToken;
  traverse(a, "back");
  assert.equal(a.w.location.hash, "#home");
  assert.equal(a.state().runToken, token);
  assert.equal(a.state().goal, "钱包");
  assert.equal(a.state().clues.length, 0);
  assert.ok(a.$("#intro").open);
});
test("注销后的旧材料深链接不会自动收集来源，开场完成后才恢复正常游客浏览", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.collect(data.files.plan);
  store.reset();
  const a = boot(t, "danny", local, memory(), "#work--plan");
  assert.equal(a.state().clues.length, 0);
  a.click("[data-tab=journal]");
  assert.equal(a.state().clues.length, 0);
  assert.equal(a.$("[data-read=rain]"), null);
  const main = boot(t, "index", local, memory(), "#home");
  main.submit("#intro-form");
  const b = boot(t, "danny", local, memory(), "#journal");
  assert.ok(b.$("[data-read=rain]"));
  assert.ok(b.state().clues.some((x) => x.id === "trace"));
});
function cachedPage(a) {
  const e = new a.w.Event("pageshow");
  Object.defineProperty(e, "persisted", { value: true });
  a.w.dispatchEvent(e);
}
test("缓存页面在注销后恢复时也回到开场状态，不复活私有正文", (t) => {
  const local = memory(),
    session = memory(),
    site = login(t, local, session);
  site.click("[data-read=night]");
  const main = boot(t, "index", local, session);
  main.click("#intro-skip");
  main.search("旧馆");
  makeStore(local).reset();
  session.removeItem("harrow-session");
  cachedPage(site);
  assert.equal(site.$("#reading-pane"), null);
  assert.match(site.$("#site-main").textContent, /本轮调查尚未开始/);
  cachedPage(main);
  assert.ok(main.$("#intro").open);
  assert.equal(main.$("#search").value, "");
  assert.equal(main.state().clues.length, 0);
});
test("其他窗口注销时，仍处于游客阅读的窗口也会清理旧正文和搜索内容", (t) => {
  const local = memory(),
    a = boot(t, "danny", local);
  a.click("[data-read=rain]");
  a.set("#site-search", "旧搜索");
  makeStore(local).reset();
  a.w.dispatchEvent(
    new a.w.StorageEvent("storage", { key: a.w.ZHAOHUI_JOURNEY.key }),
  );
  assert.equal(a.$("#reading-pane"), null);
  assert.equal(a.$("#site-search").value, "");
  assert.equal(a.state().clues.length, 0);
  assert.match(a.$("#site-main").textContent, /本轮调查尚未开始/);
});
test("刷新优先恢复本标签页的查询快照，不被另一个标签页的最后搜索覆盖", (t) => {
  const local = memory(),
    a = boot(t, "index", local);
  a.click("#intro-skip");
  a.search("钱包");
  const snapshot = JSON.parse(JSON.stringify(a.w.history.state));
  const other = boot(t, "index", local);
  other.search("耳机");
  const reloaded = boot(t, "index", local, memory(), "#search", snapshot);
  assert.equal(reloaded.$("#search").value, "钱包");
  assert.ok(reloaded.$('[data-item="0816"]'));
});
test("有重复关键词的历史记录按原次序恢复，不错误跳到第一次同名查询", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  for (const q of ["钱包", "耳机", "钱包", "相机"]) a.search(q);
  traverse(a, "back");
  assert.equal(a.$("#search").value, "钱包");
  assert.equal(a.state().searchCursor, 2);
  a.click("#query-back");
  assert.equal(a.$("#search").value, "耳机");
});
test("注销会清除临时通知，开场目标固定为钱包", (t) => {
  const a = boot(t);
  a.submit("#intro-form");
  a.search("钱包");
  a.click('[data-item="0816"]');
  a.click("#close-modal");
  a.click("[data-reset-game]");
  a.click("#confirm-reset");
  assert.equal(a.$("#toast").hidden, true);
  assert.equal(a.$("#intro").open, true);
  assert.equal(a.$("#intro-item"), null);
  assert.equal(a.state().goal, "钱包");
});

test("旧标签页的员工会话不会因新一轮在别处登录而重新生效", (t) => {
  const local = memory(),
    oldSession = memory();
  login(t, local, oldSession);
  const store = makeStore(local);
  store.reset();
  const main = boot(t, "index", local, memory(), "#home");
  main.submit("#intro-form");
  const newSession = memory();
  login(t, local, newSession);
  assert.notEqual(
    oldSession.getItem("harrow-run-token"),
    newSession.getItem("harrow-run-token"),
  );
  const stale = boot(t, "danny", local, oldSession, "#work");
  assert.equal(stale.$("[data-read=night]"), null);
  assert.match(stale.$("#permission-label").textContent, /游客/);
});

test("另一窗口已经放弃时，旧签署确认不会显示虚假的岗位移交", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.collect(data.files.clause);
  store.update((s) => (s.introduced = true));
  const a = boot(t, "index", local),
    b = boot(t, "index", local);
  a.set("#claim-form [name=name]", "窗口甲");
  a.submit("#claim-form");
  b.click("#leave");
  b.click("#confirm-choice");
  a.click("#confirm-choice");
  assert.equal(a.state().ending, "left");
  assert.equal(a.$("#ending").open, false);
  assert.match(a.$("#staff-count").textContent, /0/);
  assert.equal(a.$("#application-panel").hidden, true);
});
test("两份签署确认按已确定的姓名展示，迟到的确认不改写结局", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.collect(data.files.clause);
  store.update((s) => (s.introduced = true));
  const a = boot(t, "index", local),
    b = boot(t, "index", local);
  a.set("#claim-form [name=name]", "窗口甲");
  a.submit("#claim-form");
  b.set("#claim-form [name=name]", "窗口乙");
  b.submit("#claim-form");
  b.click("#confirm-choice");
  a.click("#confirm-choice");
  assert.equal(a.state().name, "窗口乙");
  assert.match(a.$("#ending-name").textContent, /窗口乙/);
  assert.doesNotMatch(a.$("#ending-name").textContent, /窗口甲/);
  assert.match(a.$("#toast").textContent, /已有结局/);
});
test("结束事件关闭其他窗口的旧确认，缓存恢复同一轮也同步实际终局", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.collect(data.files.clause);
  store.update((s) => (s.introduced = true));
  const a = boot(t, "index", local),
    b = boot(t, "index", local);
  a.click("#leave");
  b.set("#claim-form [name=name]", "旧确认");
  b.submit("#claim-form");
  store.finish("left");
  a.w.dispatchEvent(new a.w.StorageEvent("storage", { key: store.key }));
  assert.equal(a.$("#modal").open, false);
  assert.equal(a.$("#application-panel").hidden, true);
  cachedPage(b);
  assert.equal(b.$("#modal").open, false);
  assert.equal(b.$("#application-panel").hidden, true);
  assert.match(b.$("#staff-count").textContent, /0/);
  assert.equal(b.state().ending, "left");
});
test("注销后完成开场会解开其他游客窗口的重开提示，无须再次刷新或换栏目", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.reset();
  const site = boot(t, "danny", local, memory(), "#journal");
  assert.match(site.$("#site-main").textContent, /尚未开始/);
  const main = boot(t, "index", local, memory(), "#home");
  main.submit("#intro-form");
  site.w.dispatchEvent(new site.w.StorageEvent("storage", { key: store.key }));
  assert.ok(site.$("[data-read=rain]"));
  assert.ok(site.state().clues.some((x) => x.id === "trace"));
});
test("空格登记不会生成空白物品，错误字段保留在表单中并可继续修正", (t) => {
  const a = boot(t);
  a.click("#intro-skip");
  a.click("[data-nav=register]");
  a.set("#register-form [name=name]", "  ");
  a.set("#register-form [name=place]", "\u3000");
  a.set("#register-form [name=description]", "正常描述");
  a.submit("#register-form");
  assert.equal(a.state().registrations.length, 0);
  assert.ok(a.$("#modal").open);
  assert.equal(a.$("#register-error").hidden, false);
  assert.equal(a.d.activeElement, a.$("#register-form [name=name]"));
  a.set("#register-form [name=name]", "  手电  ");
  a.set("#register-form [name=place]", "门房");
  assert.equal(a.$("#register-error").hidden, true);
  a.submit("#register-form");
  assert.equal(a.state().registrations.length, 1);
  assert.equal(a.state().registrations[0].name, "手电");
  assert.equal(a.$("#modal").open, false);
});
test("旧轮次的确认不能结束新一轮，即使新一轮已经重新取得员工身份", () => {
  const store = makeStore(memory());
  store.mark("staff");
  const previous = store.read().runToken;
  store.reset();
  store.mark("staff");
  store.finish("claimed", "旧确认", previous);
  assert.equal(store.read().ending, "");
  store.finish("left", "", store.read().runToken);
  assert.equal(store.read().ending, "left");
});
test("注销后可完整重玩：开场、登录、两条调查线、核验与另一个结局", (t) => {
  const local = memory(),
    session = memory(),
    store = makeStore(local);
  store.mark("staff");
  store.finish("claimed", "上一轮");
  store.update((x) => x.notes.push({ id: "note-old-run", title: "上一轮记录", body: "不应留下" }));
  const main = boot(t, "index", local, session);
  main.click("[data-reset-game]");
  main.click("#confirm-reset");
  const token = main.state().runToken;
  assert.equal(main.state().clues.length, 0);
  assert.equal(main.state().notes.length, 0);
  main.submit("#intro-form");
  const site = cabinet(t, local, session);
  assert.equal(session.getItem("harrow-run-token"), token);
  compare(site);
  for (const key of ["signed", "relist", "clause"])
    site.click("[data-read=" + key + "]");
  repair(site);
  chain(site);
  assert.ok(site.state().flags.includes("verified"));
  const final = boot(t, "index", local, session, "#application");
  assert.equal(final.$("#application-panel").hidden, false);
  final.click("#leave");
  final.click("#confirm-choice");
  assert.equal(final.state().ending, "left");
  assert.equal(final.state().runToken, token);
  assert.equal(final.state().notes.length, 0);
  assert.match(final.$("#staff-count").textContent, /0/);
});

test("快速切换查询会取消旧动效，内容和输入在动画未完成时已经可用", (t) => {
  const a = boot(t, "index", memory(), memory(), "", null, { animate: true });
  a.click("#intro-skip");
  a.search("钱包");
  const previous = a.effects.findLast((x) =>
    x.element.matches('[data-item="0816"]'),
  );
  assert.ok(previous);
  assert.equal(previous.complete, false);
  a.search("耳机");
  assert.equal(previous.cancelled, true);
  assert.ok(a.$('[data-item="0814"]'));
  assert.equal(a.state().lastQuery, "耳机");
  assert.equal(a.$("#search").disabled, false);
  assert.ok(a.effects.findLast((x) => x.element.matches('[data-item="0814"]')));
});
test("材料展开与翻面不等待动效，连续操作会取消已移除内容的动画", (t) => {
  const a = boot(t, "danny", memory(), memory(), "", null, { animate: true });
  a.click("[data-read=rain]");
  const opening = a.effects.findLast((x) => x.element.id === "reading-pane");
  a.click("[data-read=tea]");
  assert.equal(opening.cancelled, true);
  assert.ok(a.state().clues.some((x) => x.id === "rain"));
  assert.ok(a.state().clues.some((x) => x.id === "tea"));
  a.click("[data-tab=photos]");
  a.click("[data-read=door-front]");
  a.click("[data-read=door-back]");
  const turning = a.effects.findLast((x) =>
    x.element.classList.contains("image-viewport"),
  );
  assert.ok(
    turning.frames.some((frame) => frame.transform?.includes("rotateY")),
  );
  assert.equal(turning.complete, false);
  assert.ok(a.state().clues.some((x) => x.id === "door-back"));
  assert.match(a.$("#reading-pane h2").textContent, /背面/);
});
test("手动和系统减少动态效果都会取消进行中的动画，操作逻辑继续即时生效", (t) => {
  const local = memory(),
    a = boot(t, "index", local, memory(), "", null, { animate: true });
  a.click("#intro-skip");
  a.search("钱包");
  a.click("#motion-toggle");
  assert.equal(a.w.document.documentElement.dataset.motion, "reduced");
  assert.equal(a.$("#motion-toggle").getAttribute("aria-pressed"), "true");
  assert.ok(a.effects.every((x) => x.cancelled));
  const count = a.effects.length;
  a.search("雨伞");
  assert.equal(a.effects.length, count);
  assert.ok(a.$('[data-item="0812"]'));
  a.click("#motion-toggle");
  a.search("相机");
  assert.ok(a.effects.length > count);
  a.media.change(true);
  assert.equal(a.w.document.documentElement.dataset.motion, "reduced");
  assert.ok(a.effects.every((x) => x.cancelled));
  const paused = a.effects.length;
  a.search("钥匙");
  assert.equal(a.effects.length, paused);
  a.media.change(false);
  assert.equal(a.w.document.documentElement.dataset.motion, "full");
});
test("动画 API 缺失或报错均不阻断调查，写入内容不依赖动画完成回调", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#photos", null, {
    animate: true,
    fail: true,
  });
  a.click("[data-read=door-front]");
  a.click("[data-read=door-back]");
  assert.equal(a.effects.length, 0);
  assert.ok(a.state().clues.some((x) => x.id === "door-back"));
  assert.match(a.$("#reading-pane h2").textContent, /背面/);
  const b = boot(t);
  b.click("#intro-skip");
  b.search("钱包");
  assert.ok(b.$('[data-item="0816"]'));
});
test("记录重排立即改变顺序并保留键盘焦点，动画只描绘位置变化", (t) => {
  const local = memory(),
    session = memory();
  login(t, local, session);
  const a = boot(t, "danny", local, session, "#work", null, {
    animate: true,
    geometry: true,
  });
  const before = a.state().danny.timeline.indexOf("keys");
  a.click('[data-move=keys][data-direction="-1"]');
  assert.equal(a.state().danny.timeline.indexOf("keys"), before - 1);
  assert.equal(a.d.activeElement.dataset.move, "keys");
  assert.ok(
    a.effects.some(
      (x) =>
        x.element.hasAttribute("data-event") &&
        x.frames.some((frame) => frame.transform?.includes("50px")),
    ),
  );
  assert.ok(!a.state().flags.includes("timeline"));
});
test("对照时仅更新换过的纸张，另一份材料的阅读位置不会被动画重置", (t) => {
  const a = cabinet(t, memory(), memory());
  choose(a, "left", "municipalA");
  const content = a.$("#compare-doc-left").firstElementChild;
  a.$("#compare-doc-left").scrollTop = 80;
  choose(a, "right", "municipalB");
  assert.equal(a.$("#compare-doc-left").firstElementChild, content);
  assert.equal(a.$("#compare-doc-left").scrollTop, 80);
});
test("其他窗口的普通更新不会重播列表入场，页面离开会清理仍在运行的动画", (t) => {
  const local = memory(),
    a = boot(t, "index", local, memory(), "", null, { animate: true });
  a.click("#intro-skip");
  a.search("钱包");
  const count = a.effects.length;
  makeStore(local).update((x) => x.notes.push({ id: "note-side", title: "旁页", body: "更新" }));
  a.w.dispatchEvent(
    new a.w.StorageEvent("storage", { key: a.w.ZHAOHUI_JOURNEY.key }),
  );
  assert.equal(a.effects.length, count);
  a.search("耳机");
  a.w.dispatchEvent(new a.w.Event("pagehide"));
  assert.ok(a.effects.every((x) => x.cancelled));
});
test("已经结束的动画会正常清理，后续取消不会再次操作它", async (t) => {
  const a = boot(t, "danny", memory(), memory(), "", null, { animate: true });
  a.click("[data-read=rain]");
  const effect = a.effects.findLast((x) => x.element.id === "reading-pane");
  effect.finish();
  await Promise.resolve();
  a.w.ZHAOHUI_MOTION.cancelAll();
  assert.equal(effect.cancelled, false);
  assert.equal(effect.complete, true);
});

test("扫描缩放可连续中断，键盘恢复与边界控件立即生效", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#photos", null, { animate: true });
  a.click("[data-read=door-front]");
  assert.equal(a.$('[data-zoom="-1"]').disabled, true);
  const viewport = a.$(".image-viewport"), img = viewport.querySelector("img");
  const key = (value, options = {}) => viewport.dispatchEvent(new a.w.KeyboardEvent("keydown", { key: value, bubbles: true, cancelable: true, ...options }));
  viewport.focus();
  key("+");
  const first = a.effects.findLast((x) => x.element === img);
  assert.equal(img.style.width, "150%");
  assert.match(first.frames[0].transform, /scale/);
  key("+");
  assert.equal(first.cancelled, true);
  assert.equal(img.style.width, "200%");
  key("+", { ctrlKey: true });
  assert.equal(img.style.width, "200%");
  key("+"); key("+"); key("+");
  assert.equal(img.style.width, "300%");
  assert.equal(a.$('[data-zoom="1"]').disabled, true);
  key("0");
  assert.equal(img.style.width, "100%");
  assert.equal(a.$('[data-zoom-fit]').disabled, true);
  key("-");
  assert.equal(img.style.width, "100%");
  a.click('[data-zoom="1"]');
  a.$('[data-zoom-fit]').focus();
  a.click('[data-zoom-fit]');
  assert.equal(a.d.activeElement, viewport);
});
test("缩放以当前阅读中心保持位置，减少动态时也立即更新尺寸", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#photos", null, { animate: true, systemReduced: true });
  a.click("[data-read=door-front]");
  const viewport = a.$(".image-viewport"), img = viewport.querySelector("img");
  Object.defineProperties(viewport, {
    clientWidth: { value: 200 }, clientHeight: { value: 200 },
    scrollWidth: { get: () => 200 * (Number(a.$('.image-viewer').dataset.scale) || 1) },
    scrollHeight: { get: () => 200 * (Number(a.$('.image-viewer').dataset.scale) || 1) },
  });
  viewport.getBoundingClientRect = () => new a.w.DOMRect(0, 0, 200, 200);
  img.getBoundingClientRect = () => {
    const size = 200 * (Number(a.$('.image-viewer').dataset.scale) || 1);
    return new a.w.DOMRect(-viewport.scrollLeft, -viewport.scrollTop, size, size);
  };
  a.click('[data-zoom="1"]');
  assert.equal(viewport.scrollLeft, 50);
  assert.equal(viewport.scrollTop, 50);
  a.click('[data-zoom-fit]');
  assert.equal(viewport.scrollLeft, 0);
  assert.equal(viewport.scrollTop, 0);
  assert.equal(a.effects.length, 0);
});
test("收起照片背面取消阅读动画并回到正面目录，关闭弹窗同样清理", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#photos", null, { animate: true });
  a.click('[data-read=door-front]');
  a.click('[data-read=door-back]');
  a.click('[data-zoom="1"]');
  const effects = a.effects.filter((x) => a.$('#reading-pane').contains(x.element));
  a.click('#close-reading');
  assert.equal(a.$('#reading-pane').hidden, true);
  assert.ok(effects.every((x) => x.cancelled));
  assert.equal(a.d.activeElement.dataset.read, 'door-front');
  assert.equal(a.w.location.hash, '#photos');
  const b = boot(t, 'index', memory(), memory(), '', null, { animate: true });
  b.click('#intro-skip');
  b.click('#reset');
  const paper = b.effects.findLast((x) => x.element.id === 'modal-body');
  b.click('#cancel-choice');
  assert.equal(paper.cancelled, true);
  assert.equal(b.$('#modal').open, false);
});

test("普通自动补全只列数据建议，点击建议仅填入搜索框而不提交", (t) => {
  const a = boot(t, "search", memory(), memory(), "?q=");
  a.set("#search", "钱包");
  assert.ok(a.$("#suggestions [data-suggestion]"));
  assert.equal(a.$("#suggestions .suggestion-response"), null);
  const before = a.state().searchHistory.length;
  const first = a.$("#suggestions [data-suggestion]").dataset.suggestion;
  a.click("#suggestions [data-suggestion]");
  assert.equal(a.$("#search").value, first);
  assert.equal(a.state().searchHistory.length, before);
  assert.equal(a.$("#suggestions").hidden, true);
  assert.equal(a.$("#suggestions").textContent, "");
});
test("独立结果页可直接打开与刷新，顶部搜索框保留查询并可再次提交", (t) => {
  const a = boot(
    t,
    "search",
    memory(),
    memory(),
    "?q=" + encodeURIComponent("棕色皮质钱包"),
  );
  assert.equal(a.$("#search").value, "棕色皮质钱包");
  assert.ok(a.$('[data-item="0816"]'));
  assert.match(a.$("#result-meta").textContent, /关键词：棕色皮质钱包/);
  a.set("#search", "钱包");
  a.submit("#search-form");
  assert.equal(a.$("#search").value, "钱包");
  assert.equal(new URLSearchParams(a.w.location.search).get("q"), "钱包");
  assert.ok(a.$('[data-item="0816"]'));
  const b = boot(t, "search", memory(), memory(), "?q=%E9%92%B1%E5%8C%85");
  assert.equal(b.$("#search").value, "钱包");
});
test("结果页小鹿只在钱包查询出现，其他查询保持隐藏", (t) => {
  const local = memory();
  const a = boot(t, "search", local, memory(), "?q=" + encodeURIComponent("钱包"));
  a.flushWhisper();
  assert.equal(a.$("#suggestions").hidden, false);
  assert.match(a.$("#suggestions").textContent, /救。。。我-- 旧--网站。。 dann-/);
  assert.equal(a.$("#suggestions .suggestion-response").tagName, "DIV");
  for (const query of ["小鹿", "旧站", "万物寻回站", "完全不相关的字符串"]) {
    const b = boot(t, "search", local, memory(), "?q=" + encodeURIComponent(query));
    b.flushWhisper();
    assert.equal(b.$("#suggestions").hidden, true, query);
  }
});
test("结果页无匹配显示旧式 404 与重新搜索和返回入口", (t) => {
  const a = boot(
    t,
    "search",
    memory(),
    memory(),
    "?q=" + encodeURIComponent("完全不相关的字符串"),
  );
  assert.match(a.$("#results").textContent, /404 - NOT FOUND/);
  assert.match(a.$("#results").textContent, /抱歉，未找到与您搜索内容相匹配的记录。/);
  assert.ok(a.$('#results .not-found-actions a[href="search.html"]'));
  assert.ok(a.$('#results .not-found-actions a[href="index.html"]'));
});
test("首页和结果页不再显示 Hint 提示入口", (t) => {
  for (const page of ["index", "search"]) {
    const a = boot(t, page, memory(), memory(), page === "search" ? "?q=" : "");
    assert.equal(a.$("#hint-panel"), null, page);
    assert.equal(a.$("#hint-panel-toggle"), null, page);
    assert.equal(a.$("#field-guide"), null, page);
    assert.equal(a.d.querySelectorAll("#journey-guide").length, 0, page);
  }
});
test("置顶公告独立于普通公告，位于主页标题之后且不含旧站链接", (t) => {
  const a = boot(t, "index", memory(), memory(), "#home");
  assert.equal(a.d.querySelectorAll(".pinned-notice").length, 1);
  assert.equal(a.d.querySelectorAll(".notice-routine").length, 1);
  assert.match(a.$(".pinned-notice").textContent, /重要公告/);
  assert.match(a.$(".pinned-notice").textContent, /置顶/);
  assert.match(
    a.$(".pinned-notice").textContent,
    /关于平台名称及访问地址调整的通知/,
  );
  assert.match(
    a.$(".pinned-notice").textContent,
    /新旧网址不同，请仔细甄别/,
  );
  assert.match(
    a.$(".pinned-notice").textContent,
    /旧网址已无相关资料留存，请勿访问/,
  );
  assert.equal(a.$(".pinned-body strong")?.textContent, "更名为");
  assert.match(
    a.$(".pinned-notice").textContent,
    /万物寻回站更名为找回网/,
  );
  assert.doesNotMatch(
    a.$(".pinned-notice").textContent,
    /旧站访问地址仍沿用原平台名称/,
  );
  assert.equal(a.$(".pinned-notice a"), null);
  assert.doesNotMatch(
    a.$(".pinned-notice").textContent,
    /wanwuxunhuizhan|zhaohuiwang/,
  );
  assert.ok(
    a.$(".home-hero").compareDocumentPosition(a.$(".pinned-notice")) & 4,
  );
  assert.ok(
    a.$(".pinned-notice").compareDocumentPosition(a.$(".notice-routine")) & 4,
  );
  assert.ok(
    a.$(".pinned-notice").compareDocumentPosition(a.$(".results-area")) & 4,
  );
  const b = boot(t, "search", memory(), memory(), "?q=钱包");
  assert.equal(b.d.querySelectorAll(".pinned-notice").length, 0);
});
test("主页展示找回网标题、宣言、公告与失物大厅入口", (t) => {
  const a = boot(t, "index", memory(), memory(), "#home");
  assert.match(a.$(".home-hero h1").textContent, /找回网/);
  assert.match(
    a.$(".hero-manifesto").textContent,
    /让每一件遗失的物品，都有重新回家的机会/,
  );
  assert.match(
    a.$(".home-hero .hero-copy").textContent,
    /高效、可靠的失物寻回平台/,
  );
  assert.match(a.$(".pinned-notice").textContent, /万物寻回站/);
  assert.match(a.$(".pinned-notice").textContent, /访问地址/);
  assert.ok(a.$("[data-nav=all].hero-cta"));
});
test("主页只展示两件最近拾获，失物大厅展示全部登记且不重复", (t) => {
  const a = boot(t, "index", memory(), memory(), "#home");
  assert.equal(a.d.querySelectorAll("#results [data-item]").length, 2);
  assert.deepEqual(
    Array.from(a.d.querySelectorAll("#results [data-item]"), (x) => x.dataset.item),
    ["0811", "0815"],
  );
  assert.equal(a.$('[data-item="0816"]'), null);
  assert.equal(a.$("#hall-heading").hidden, true);
  a.click("[data-nav=all]");
  const ids = Array.from(
    a.d.querySelectorAll("#results [data-item]"),
    (node) => node.dataset.item,
  );
  assert.equal(ids.length, data.items.length);
  assert.equal(new Set(ids).size, data.items.length);
  assert.equal(a.$("#hall-heading").hidden, false);
  assert.match(a.$("#hall-heading").textContent, /失物大厅/);
  assert.match(
    a.$("#hall-heading").textContent,
    /所有已登记的遗失与拾获信息均可在此查询/,
  );
  assert.equal(a.$("#show-all").hidden, true);
  a.click("[data-nav=home]");
  assert.equal(a.d.querySelectorAll("#results [data-item]").length, 2);
  assert.equal(a.$("#hall-heading").hidden, true);
});
test("首页提交搜索仍本地渲染，自动补全与小鹿回复互不覆盖", (t) => {
  const a = boot(t, "index", memory(), memory(), "#home");
  a.set("#search", "钱包");
  assert.ok(a.$("#suggestions [data-suggestion]"));
  assert.equal(a.$("#suggestions .suggestion-response"), null);
  a.submit("#search-form");
  a.flushWhisper();
  assert.ok(a.$('[data-item="0816"]'));
  assert.match(
    a.$("#suggestions").textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  assert.equal(a.$("#suggestions [data-suggestion]"), null);
});
test("小鹿第一次联系只在钱包搜索后出现一句中断的消息", (t) => {
  const a = boot(t);
  a.click('#intro-skip');
  a.search('钱包');
  assert.match(
    a.$('#suggestions').textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  assert.equal(a.d.querySelectorAll('.suggestion-response').length, 1);
  assert.equal(a.$('#suggestions .suggestion-response').tagName, 'DIV');
  assert.equal(a.$('#suggestions button.suggestion-response'), null);
  assert.ok(a.$('[data-item="0816"]'));
  const messages = a.state().clues.filter((c) => c.id.startsWith('xiaolu-'));
  assert.equal(messages.length, 1);
  assert.deepEqual(Array.from(messages[0].body), [
    '救。。。我-- 旧--网站。。 dann-',
  ]);
  a.search('钱包');
  assert.equal(
    a.state().clues.filter((c) => c.id.startsWith('xiaolu-')).length,
    1,
  );
  assert.equal(a.$('#suggestions').hidden, true);
  assert.equal(a.$('#suggestions').textContent, '');
  assert.ok(!a.state().flags.includes('staff'));
  assert.equal(a.$('#application-panel').hidden, true);
});
test("失物进展的回复线已移除，不再出现还在查一类消息", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  a.click("#intro-skip");
  a.search("钱包");
  assert.match(a.$("#suggestions").textContent, /救。。。我-- 旧--网站。。 dann-/);
  a.search("我的东西");
  assert.equal(a.$("#suggestions").hidden, true);
  a.search("钱包");
  assert.equal(a.$("#suggestions").hidden, true);
  makeStore(local).mark("staff");
  a.search("钱包");
  assert.equal(a.$("#suggestions").hidden, true);
  assert.equal(
    a.state().clues.filter((c) => c.id.startsWith("xiaolu-")).length,
    1,
  );
});
test("小鹿只在钱包查询出现，其他关键词与旧站词保持安静", (t) => {
  const wallet = boot(t);
  wallet.click('#intro-skip');
  wallet.search('钱包');
  assert.match(
    wallet.$('#suggestions').textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  const quiet = boot(t);
  quiet.click('#intro-skip');
  for (const query of [
    '相机',
    '你在哪',
    '你是谁',
    '小鹿',
    '客服',
    '我要关了',
    '帮帮我',
    '旧站',
    '万物寻回站',
    'Danny',
    '系统',
    '算法',
    '天气',
  ]) {
    quiet.search(query);
    assert.equal(quiet.$('#suggestions').hidden, true, query);
  }
  assert.equal(
    quiet.state().clues.filter((c) => c.id.startsWith('xiaolu-')).length,
    0,
  );
});
test("成就：首次访问持久化，完整展示后刷新不再重复弹出", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  assert.ok(a.w.AchievementSystem.isUnlocked("first-visit"));
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 1);
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), ["first-visit"]);
  assert.match(a.$(".achievement-toast").textContent, /初来乍到/);
  a.tick();
  a.tick();
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), []);
  const b = boot(t, "index", local);
  assert.equal(b.d.querySelectorAll(".achievement-toast").length, 0);
  assert.ok(b.w.AchievementSystem.isUnlocked("first-visit"));
});

test("成就：多个解锁依次排队，同一时刻只有一条提示", (t) => {
  const a = boot(t, "index", memory());
  a.w.AchievementSystem.unlock("first-search");
  a.w.AchievementSystem.unlock("collector");
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 1);
  assert.equal(a.$(".achievement-toast").dataset.achievement, "first-visit");
  a.tick();
  a.tick();
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 1);
  assert.equal(a.$(".achievement-toast").dataset.achievement, "first-search");
  a.tick();
  a.tick();
  assert.equal(a.$(".achievement-toast").dataset.achievement, "collector");
  a.tick();
  a.tick();
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 0);
});

test("成就：?resetAchievements=1 与控制台 reset 都能重置", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  a.w.AchievementSystem.unlock("collector");
  const b = boot(t, "index", local, memory(), "?resetAchievements=1");
  assert.equal(b.w.AchievementSystem.isUnlocked("collector"), false);
  // 重置会清空旧解锁与待显示队列；随后首访在本页重新解锁并进入队列。
  assert.deepEqual(Array.from(b.w.AchievementSystem.pending()), ["first-visit"]);
  assert.equal(b.d.querySelectorAll(".achievement-toast").length, 1);
  assert.equal(b.$(".achievement-toast").dataset.achievement, "first-visit");
  b.w.AchievementSystem.reset();
  assert.equal(b.d.querySelectorAll(".achievement-toast").length, 0);
  assert.equal(local.getItem("arg-laf-achievements-v1"), null);
  assert.equal(local.getItem("arg-laf-achievements-v1:pending"), null);
});

test("成就：主站搜索、转录说明、旧网页与公开登记打开在真实交互上触发", (t) => {
  const a = boot(t, "index", memory());
  a.search("胶卷");
  assert.ok(a.w.AchievementSystem.isUnlocked("first-search"));
  a.click('[data-item="0810"]');
  const details = a.$(".source-details");
  details.open = true;
  details.dispatchEvent(new a.w.Event("toggle"));
  assert.ok(a.w.AchievementSystem.isUnlocked("found-transcript"));
  assert.ok(a.w.AchievementSystem.isUnlocked("old-archive"));
  a.$("#modal").close();
  a.click('[data-item="0810"]');
  assert.ok(a.w.AchievementSystem.isUnlocked("collector"));
});

test("成就：游客区、员工登录、旧柜与原件副本核对接线在成功分支触发", (t) => {
  const local = memory(),
    session = memory();
  const guest = boot(t, "danny", local, session);
  assert.ok(guest.w.AchievementSystem.isUnlocked("danny-visitor"));
  const site = cabinet(t, local, session);
  for (const id of ["employee-pass", "workbox", "private-search", "old-cabinet"])
    assert.ok(site.w.AchievementSystem.isUnlocked(id), id);
  compare(site);
  assert.ok(site.w.AchievementSystem.isUnlocked("compare-materials"));
  assert.ok(site.w.AchievementSystem.isUnlocked("original-copy"));
});

test("成就：两种终局确认在成功分支触发", (t) => {
  function readyStore(local) {
    const s = boot(t, "index", local).w.ZHAOHUI_JOURNEY;
    s.update((state) => {
      if (!state.flags.includes("staff")) state.flags.push("staff");
      if (!state.clues.some((c) => c.id === "anomaly"))
        state.clues.push({ id: "anomaly", kind: "page", title: "附件", source: "测试", summary: "测试" });
    });
  }
  const signed = memory();
  readyStore(signed);
  const a = boot(t, "index", signed, memory(), "#application");
  a.set("#claim-form [name=name]", "测试者");
  a.submit("#claim-form");
  a.click("#confirm-choice");
  assert.ok(a.w.AchievementSystem.isUnlocked("final-sign"));
  const left = memory();
  readyStore(left);
  const b = boot(t, "index", left, memory(), "#application");
  b.click("#leave");
  b.click("#confirm-choice");
  assert.ok(b.w.AchievementSystem.isUnlocked("final-abandon"));
});

test("成就：解锁后立即跳页，通知会由下一页继续显示", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  // 模拟首访提示完整显示后，新成就在点击跳转前解锁但未及展示。
  a.tick();
  a.tick();
  a.w.AchievementSystem.unlock("collector");
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), ["collector"]);
  // 当前页已开始显示，但通知仍留在持久队列中；此时立刻跳页也不会丢失。
  assert.equal(a.$(".achievement-toast")?.dataset.achievement, "collector");
  const b = boot(t, "danny", local, memory());
  assert.equal(b.$(".achievement-toast")?.dataset.achievement, "collector");
  assert.match(b.$(".achievement-toast").textContent, /材料收藏家/);
  b.tick();
  b.tick();
  // Danny 游客区本身会解锁 danny-visitor，队列继续显示它。
  assert.deepEqual(Array.from(b.w.AchievementSystem.pending()), ["danny-visitor"]);
  b.tick();
  b.tick();
  assert.deepEqual(Array.from(b.w.AchievementSystem.pending()), []);
});

test("成就：多个成就快速解锁，跨页刷新后仍按顺序逐条显示", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  a.tick();
  a.tick();
  a.w.AchievementSystem.unlock("first-search");
  a.w.AchievementSystem.unlock("old-archive");
  a.w.AchievementSystem.unlock("collector");
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), [
    "first-search",
    "old-archive",
    "collector",
  ]);
  const b = boot(t, "search", local);
  assert.equal(b.$(".achievement-toast")?.dataset.achievement, "first-search");
  b.tick();
  b.tick();
  assert.equal(b.$(".achievement-toast")?.dataset.achievement, "old-archive");
  const c = boot(t, "search", local);
  assert.equal(c.$(".achievement-toast")?.dataset.achievement, "old-archive");
  c.tick();
  c.tick();
  assert.equal(c.$(".achievement-toast")?.dataset.achievement, "collector");
  c.tick();
  c.tick();
  assert.equal(c.d.querySelectorAll(".achievement-toast").length, 0);
  assert.deepEqual(Array.from(c.w.AchievementSystem.pending()), []);
});

test("成就：已展示完成的成就不会在换页或刷新后再次弹出", (t) => {
  const local = memory();
  const a = boot(t, "index", local);
  a.tick();
  a.tick();
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), []);
  const b = boot(t, "search", local);
  assert.equal(b.d.querySelectorAll(".achievement-toast").length, 0);
  assert.equal(b.w.AchievementSystem.isUnlocked("first-visit"), true);
  assert.equal(b.w.AchievementSystem.unlock("first-visit"), false);
  assert.deepEqual(Array.from(b.w.AchievementSystem.pending()), []);
});

test("成就：主站完整注销重置成就与待显示队列，取消注销则保留", (t) => {
  const local = memory(), session = memory();
  const a = boot(t, "index", local, session);
  for (const id of ["first-search", "old-archive", "collector"])
    assert.equal(a.w.AchievementSystem.unlock(id), true, id);
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), [
    "first-visit",
    "first-search",
    "old-archive",
    "collector",
  ]);
  a.click("#reset");
  a.click("#cancel-choice");
  assert.ok(a.w.AchievementSystem.isUnlocked("collector"));
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), [
    "first-visit",
    "first-search",
    "old-archive",
    "collector",
  ]);
  a.click("#reset");
  a.click("#confirm-reset");
  for (const id of ["first-visit", "first-search", "old-archive", "collector"])
    assert.equal(a.w.AchievementSystem.isUnlocked(id), false, id);
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), []);
  assert.equal(local.getItem("arg-laf-achievements-v1"), null);
  assert.equal(local.getItem("arg-laf-achievements-v1:pending"), null);
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 0);
  a.tick();
  a.tick();
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 0);
  const fresh = boot(t, "search", local, session);
  assert.equal(fresh.d.querySelectorAll(".achievement-toast").length, 0);
  assert.deepEqual(Array.from(fresh.w.AchievementSystem.pending()), []);
  assert.equal(fresh.w.AchievementSystem.unlock("first-visit"), true);
  assert.equal(fresh.$(".achievement-toast")?.dataset.achievement, "first-visit");
});

test("成就：Danny 完整注销重置成就与待显示队列，取消则保留", (t) => {
  const local = memory(), session = memory();
  const a = login(t, local, session);
  for (const id of ["collector", "old-cabinet", "final-sign"])
    assert.equal(a.w.AchievementSystem.unlock(id), true, id);
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), [
    "employee-pass",
    "workbox",
    "private-search",
    "collector",
    "old-cabinet",
    "final-sign",
  ]);
  a.click("#restart-game");
  a.click("#keep-playing");
  assert.ok(a.w.AchievementSystem.isUnlocked("final-sign"));
  assert.ok(a.w.AchievementSystem.pending().length > 0);
  a.click("#restart-game");
  a.d.addEventListener("click", (e) => {
    if (e.target.closest("#confirm-restart")) e.preventDefault();
  });
  a.click("#confirm-restart");
  for (const id of [
    "employee-pass",
    "workbox",
    "private-search",
    "collector",
    "old-cabinet",
    "final-sign",
  ])
    assert.equal(a.w.AchievementSystem.isUnlocked(id), false, id);
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()), []);
  assert.equal(local.getItem("arg-laf-achievements-v1"), null);
  assert.equal(local.getItem("arg-laf-achievements-v1:pending"), null);
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 0);
  a.tick();
  a.tick();
  assert.equal(a.d.querySelectorAll(".achievement-toast").length, 0);
  const fresh = boot(t, "search", local, session);
  assert.equal(fresh.d.querySelectorAll(".achievement-toast").length, 0);
  assert.deepEqual(Array.from(fresh.w.AchievementSystem.pending()), []);
  assert.equal(fresh.w.AchievementSystem.unlock("employee-pass"), true);
  assert.equal(fresh.$(".achievement-toast")?.dataset.achievement, "employee-pass");
});

test("成就：退出 Danny 员工模式只清除会话，不重置成就或待显示队列", (t) => {
  const local = memory(), session = memory();
  const a = login(t, local, session);
  const before = Array.from(a.w.AchievementSystem.pending());
  assert.ok(before.includes("employee-pass"));
  a.click("#logout");
  assert.equal(a.w.sessionStorage.getItem("harrow-session"), null);
  for (const id of ["danny-visitor", "employee-pass", "workbox", "private-search"])
    assert.ok(a.w.AchievementSystem.isUnlocked(id), id);
  const after = Array.from(a.w.AchievementSystem.pending());
  // 退出员工模式后回到游客区会新增 danny-visitor，但原有成就与队列不会被清空。
  assert.ok(before.every((id) => after.includes(id)));
  assert.deepEqual(Array.from(a.w.AchievementSystem.pending()).slice(0, before.length), before);
  assert.ok(a.d.querySelectorAll(".achievement-toast").length > 0);
});

test("失物登记：16 件物品都映射到对应的图片路径", (t) => {
  const ids = Array.from({ length: 16 }, (_, i) => "08" + String(16 - i).padStart(2, "0"));
  assert.equal(data.items.length, 16);
  for (const id of ids) {
    const item = data.items.find((x) => x.id === id);
    assert.ok(item, id);
    assert.equal(item.image, "../assets/images/lost-items/" + id + ".png");
  }
  assert.deepEqual(
    data.items.map((x) => x.id).sort(),
    ids.slice().sort(),
  );
});

test("富文本：材料正文中 **重点** 渲染为 strong", (t) => {
  const a = boot(t, "danny", memory(), memory());
  a.click('[data-read="camera"]');
  assert.match(a.$("#reading-pane").innerHTML, /<strong>[^<]+<\/strong>/);
});

test("富文本：Danny 材料正文中的 **重点** 也渲染为 strong", (t) => {
  const a = boot(t, "danny", memory(), memory());
  a.click('[data-read="camera"]');
  assert.match(a.$("#reading-pane").innerHTML, /<strong>[^<]+<\/strong>/);
});

test("开场固定寻找钱包：没有目标输入框，直接告知目标", (t) => {
  const a = boot(t, "index", memory());
  assert.ok(a.$("#intro").open);
  assert.equal(a.$("#intro-item"), null);
  assert.equal(a.$("#intro").querySelector("input"), null);
  assert.doesNotMatch(a.$("#intro").textContent, /你想找回什么/);
  assert.match(a.$("#intro").textContent, /钱包/);
  assert.match(a.$("#intro-form button").textContent, /钱包/);
  assert.equal(a.$("#search-objective"), null);
  assert.equal(a.$("#objective-name"), null);
  a.submit("#intro-form");
  assert.equal(a.state().goal, "钱包");
  assert.ok(a.state().introduced);
});

test("搜索其他物品不会改变固定目标，钱包仍是唯一目标", (t) => {
  const a = boot(t, "index", memory());
  a.click("#intro-skip");
  a.search("钥匙");
  assert.equal(a.state().goal, "钱包");
  a.search("耳机");
  assert.equal(a.state().goal, "钱包");
});

test("旧存档里的自定义寻找目标读取时归一为钱包", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.update((s) => {
    s.goal = "钥匙";
    s.introduced = true;
  });
  assert.equal(store.read().goal, "钱包");
  const a = boot(t, "index", local);
  assert.equal(a.state().goal, "钱包");
});

test("随身拾获物支线已移除：无入口、无数据、无残留存档接口", (t) => {
  assert.equal(data.foundItems, undefined);
  assert.equal(data.files["return-note"], undefined);
  assert.equal(data.files["found-receipt"], undefined);
  const local = memory(), store = makeStore(local);
  assert.equal(store.inspectFound, undefined);
  assert.equal(store.returnFound, undefined);
  assert.equal(store.read().belongings, undefined);
  const a = boot(t, "index", local);
  assert.doesNotMatch(a.$("#intro").textContent, /随身袋|三样小东西/);
  assert.match(a.$("#intro").textContent, /钱包/);
  a.click("#intro-skip");
  a.search("钱包");
  assert.equal(a.$(".found-pocket"), null);
  assert.equal(a.d.querySelector("[data-inspect-found]"), null);
  assert.doesNotMatch(a.$("#results").textContent, /随身拾获物/);
});

test("开场点击开始寻找钱包只回到主页，不自动搜索或显示小鹿", (t) => {
  const a = boot(t, "index", memory());
  a.submit("#intro-form");
  assert.equal(a.$("#intro").open, false);
  assert.equal(a.$("#search").value, "");
  assert.equal(a.state().lastQuery, "");
  assert.equal(a.state().goal, "钱包");
  assert.ok(a.state().introduced);
  assert.equal(a.w.location.hash, "#home");
  assert.equal(a.$("#suggestions").hidden, true);
  assert.equal(a.$("#suggestions").textContent, "");
  assert.equal(a.state().clues.filter((c) => c.id.startsWith("xiaolu-")).length, 0);
  assert.equal(a.d.querySelectorAll(".signal-glitch").length, 0);
});

test("小鹿回复在搜索后等待 1.5 秒，并触发一次克制的信号干扰", (t) => {
  const a = boot(t, "index", memory());
  a.click("#intro-skip");
  a.search("钱包", { settle: false });
  assert.equal(a.$("#suggestions").textContent, "");
  assert.equal(a.d.querySelectorAll(".signal-glitch").length, 0);
  assert.equal(a.state().clues.filter((c) => c.id.startsWith("xiaolu-")).length, 0);
  a.flushWhisper();
  assert.match(
    a.$("#suggestions").textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  assert.equal(a.d.querySelectorAll(".signal-glitch.is-active").length, 1);
  assert.equal(a.d.querySelectorAll(".glitch-flash").length, 1);
  assert.equal(a.d.querySelectorAll(".glitch-scanlines").length, 1);
  assert.equal(a.d.querySelectorAll(".glitch-noise").length, 1);
  assert.equal(a.d.querySelectorAll(".glitch-tear").length, 3);
  assert.equal(a.d.querySelectorAll(".glitch-rgb").length, 0);
  assert.ok(a.d.querySelector("#crt-split"), "存在整页位移滤镜");
  assert.equal(a.state().clues.filter((c) => c.id.startsWith("xiaolu-")).length, 1);
  a.tick();
  assert.equal(a.d.querySelectorAll(".signal-glitch.is-active").length, 0);
  assert.equal(a.d.querySelectorAll(".signal-glitch.is-soft").length, 1);
  assert.equal(a.d.body.getAttribute("style") || "", "");
});

test("没有小鹿回复的搜索不触发闪烁，也不留下待处理标记", (t) => {
  const a = boot(t, "index", memory());
  a.click("#intro-skip");
  a.search("系统", { settle: false });
  a.flushWhisper();
  assert.equal(a.$("#suggestions").textContent, "");
  assert.equal(a.d.querySelectorAll(".signal-glitch").length, 0);
  assert.equal(a.session.getItem("zhaohui-xiaolu-pending"), null);
});

test("跨页搜索用待处理标记接着等待剩余时间", (t) => {
  const local = memory(),
    session = memory(),
    store = makeStore(local);
  store.update((s) => (s.introduced = true));
  session.setItem(
    "zhaohui-xiaolu-pending",
    JSON.stringify({
      runToken: store.read().runToken,
      query: "钱包",
      at: Date.now(),
    }),
  );
  const a = boot(
    t,
    "search",
    local,
    session,
    "?q=" + encodeURIComponent("钱包"),
  );
  assert.equal(a.$("#suggestions").hidden, true);
  a.flushWhisper();
  assert.equal(a.$("#suggestions").hidden, false);
  assert.match(
    a.$("#suggestions").textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  assert.equal(a.session.getItem("zhaohui-xiaolu-pending"), null);
});

test("减少动态效果时保留回复，只显示轻微提醒", (t) => {
  const local = memory(),
    store = makeStore(local);
  store.update((s) => {
    s.introduced = true;
    s.settings.reduced = true;
  });
  const a = boot(t, "index", local);
  a.search("钱包", { settle: false });
  a.flushWhisper();
  assert.match(
    a.$("#suggestions").textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
  assert.equal(a.d.querySelectorAll(".signal-glitch.is-active").length, 0);
  assert.equal(a.d.querySelectorAll(".signal-glitch.is-soft").length, 1);
  assert.equal(a.d.querySelectorAll(".glitch-rgb").length, 0);
});

test("音频初始化失败时搜索与回复仍然正常", (t) => {
  const a = boot(t, "index", memory());
  a.click("#intro-skip");
  a.w.AudioContext = class {
    constructor() {
      throw new Error("audio blocked");
    }
  };
  a.search("钱包", { settle: false });
  a.flushWhisper();
  assert.match(
    a.$("#suggestions").textContent,
    /救。。。我-- 旧--网站。。 dann-/,
  );
});

test("主导航只包含现有入口", (t) => {
  const a = boot(t, "index");
  assert.deepEqual(
    Array.from(a.d.querySelectorAll(".nav"), (b) => b.textContent.trim().replace(/\s*↗$/, "")),
    ["首页", "失物大厅", "拾物登记", "认领须知", "注销"],
  );
});

test("留言簿按作者显示署名，标题不再带人名前缀", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#guestbook");
  const line = (id) =>
    a.$('[data-read="' + id + '"]').closest("article").querySelector(".entry-date")
      .textContent;
  const title = (id) =>
    a.$('[data-read="' + id + '"]').closest("article").querySelector("h3")
      .textContent;
  assert.match(line("roster"), /张主管/, "值勤表由张主管上传");
  assert.match(line("it-note"), /张主管/, "管理员留言由张主管写");
  assert.match(line("mara-note"), /Mara/);
  assert.match(line("mara-cup"), /Mara/);
  assert.match(line("site-copy"), /Mara/);
  assert.match(line("noel-note"), /Noel/);
  assert.ok(!/代管/.test(line("site-copy")), "去掉“代管”");
  assert.equal(title("mara-note"), "相片还给你了");
  assert.equal(title("mara-cup"), "保温杯别再忘了");
  assert.equal(title("noel-note"), "周日换班吗");
  assert.equal(a.$('[data-read="link-note"]'), null, "旧链接还在 已移除");
});

test("值勤表的员工信息仍可阅读", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#guestbook");
  a.click("[data-tab=guestbook]");
  a.click("[data-read=roster]");
  const keys = [...a.d.querySelectorAll("#reading-pane dt")].map(
    (node) => node.textContent,
  );
  assert.equal(keys[0], "员工 / 通讯录称呼");
  assert.match(a.$("#reading-pane").textContent, /Danny/);
});

/* ---- 小鹿第二阶段：Danny 站「随记」读完后的一次性干扰 ---- */
const XIAOLU_INTERFERENCE_KEY = "danny-xiaolu-interference-played-v1";
const JOURNAL_READ_ORDER = [
  ["journal", "receipt"],
  ["journal", "rain"],
  ["journal", "unresolved-7"],
  ["journal", "tea"],
  ["journal", "bus"],
  ["journal", "camera"],
  ["journal", "plants"],
  ["journal", "home-letter"],
  ["journal", "lost-book"],
];
/* 相册与留言簿：读完后不参与触发。 */
const OTHER_TABS_ORDER = [
  ["photos", "badge"],
  ["photos", "door-front"],
  ["photos", "repair"],
  ["guestbook", "roster"],
  ["guestbook", "it-note"],
  ["guestbook", "mara-note"],
  ["guestbook", "noel-note"],
  ["guestbook", "mara-cup"],
  ["guestbook", "site-copy"],
];
function readPublic(a, order = JOURNAL_READ_ORDER, { skip } = {}) {
  for (const [tab, id] of order) {
    if (id === skip) continue;
    a.click("[data-tab=" + tab + "]");
    a.click('[data-read="' + id + '"]');
  }
}
const crashed = (a) =>
  !!a.$("#xiaolu-takeover .xiao-crash:not([hidden])");
const takeover = (a) => a.$("#xiaolu-takeover");

test("小鹿第二阶段：只读一部分随记不会触发干扰", (t) => {
  const a = boot(t, "danny");
  readPublic(a, JOURNAL_READ_ORDER, { skip: "lost-book" });
  assert.equal(takeover(a), null);
  assert.equal(a.local.getItem(XIAOLU_INTERFERENCE_KEY), null);
  assert.equal(a.w.XIAOLU_INTERFERENCE.isRunning(), false);
});

test("小鹿第二阶段：只读完相册与留言簿不会触发干扰", (t) => {
  const a = boot(t, "danny");
  readPublic(a, OTHER_TABS_ORDER);
  assert.equal(takeover(a), null);
  assert.equal(a.local.getItem(XIAOLU_INTERFERENCE_KEY), null);
  assert.equal(a.w.XIAOLU_INTERFERENCE.isRunning(), false);
});

test("小鹿第二阶段：相册与留言簿全读完、随记差一篇仍不触发", (t) => {
  const a = boot(t, "danny");
  readPublic(a, OTHER_TABS_ORDER);
  readPublic(a, JOURNAL_READ_ORDER, { skip: "bus" });
  assert.equal(takeover(a), null);
  assert.equal(a.local.getItem(XIAOLU_INTERFERENCE_KEY), null);
  assert.equal(a.w.XIAOLU_INTERFERENCE.isRunning(), false);
});

test("小鹿第二阶段：读完最后一篇时立即启动，并在播放前记录标记", (t) => {
  const a = boot(t, "danny");
  const required = a.w.XIAOLU_INTERFERENCE.requiredIds(data.files);
  assert.equal(required.length, JOURNAL_READ_ORDER.length);
  assert.deepEqual(
    Array.from(required),
    JOURNAL_READ_ORDER.map(([, id]) => id),
  );
  readPublic(a, JOURNAL_READ_ORDER);
  assert.equal(a.local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
  assert.ok(takeover(a), "干扰层已挂载");
  assert.ok(a.d.documentElement.classList.contains("is-xiaolu-takeover"));
  assert.equal(a.$("#xiaolu-takeover .xiao-message"), null);
  assert.equal(a.$("#xiaolu-takeover .xiao-messages"), null);
});

test("小鹿第二阶段：按任意顺序读完都能触发", (t) => {
  const orders = [
    [...JOURNAL_READ_ORDER].reverse(),
    [JOURNAL_READ_ORDER[JOURNAL_READ_ORDER.length - 1], ...JOURNAL_READ_ORDER.slice(0, -1)],
    [JOURNAL_READ_ORDER[4], ...JOURNAL_READ_ORDER.filter((_, i) => i !== 4)],
    [JOURNAL_READ_ORDER[2], ...JOURNAL_READ_ORDER.filter((_, i) => i !== 2)],
  ];
  orders.forEach((order) => {
    const a = boot(t, "danny");
    readPublic(a, order);
    assert.equal(
      a.local.getItem(XIAOLU_INTERFERENCE_KEY),
      "1",
      "顺序 " + order.map(([, id]) => id).join(",") + " 应触发",
    );
    assert.ok(takeover(a));
  });
});

/* 9 篇随记的全部 362880 种顺序：只有最后一篇落下时才触发，且不会提前。 */
test("小鹿第二阶段：穷举全部阅读顺序，只在第 9 篇后触发", () => {
  const need = JOURNAL_READ_ORDER.map(([, id]) => id);
  const inter = require("../xiaolu-interference.js");
  let count = 0,
    early = 0,
    missed = 0;
  const walk = (prefix, rest) => {
    if (!rest.length) {
      const clues = [];
      let firedAt = -1;
      prefix.forEach((id, i) => {
        clues.push({ id });
        if (firedAt < 0 && inter.allRead(data.files, { clues })) firedAt = i;
      });
      count += 1;
      if (firedAt < 0) missed += 1;
      else if (firedAt !== prefix.length - 1) early += 1;
      return;
    }
    rest.forEach((id, i) =>
      walk([...prefix, id], [...rest.slice(0, i), ...rest.slice(i + 1)]),
    );
  };
  walk([], need);
  assert.equal(count, 362880);
  assert.equal(early, 0, "没有任何顺序会提前触发");
  assert.equal(missed, 0, "任何顺序都不会漏触发");
});


test("小鹿第二阶段：任缺一篇随记都不触发", (t) => {
  JOURNAL_READ_ORDER.forEach(([, skip]) => {
    const a = boot(t, "danny");
    readPublic(a, JOURNAL_READ_ORDER, { skip });
    assert.equal(
      a.local.getItem(XIAOLU_INTERFERENCE_KEY),
      null,
      "缺 " + skip + " 时不应触发",
    );
    assert.equal(takeover(a), null);
    assert.equal(a.w.XIAOLU_INTERFERENCE.isRunning(), false);
  });
});

test("小鹿第二阶段：随记读完后，相册与留言簿未读也能触发", (t) => {
  const a = boot(t, "danny");
  readPublic(a, JOURNAL_READ_ORDER);
  assert.equal(a.local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
  assert.ok(takeover(a));
  const state = a.w.XIAOLU_INTERFERENCE.status();
  assert.equal(state.played, true);
  assert.deepEqual(Array.from(state.missing), []);
  assert.equal(state.required.length, 9);
});

test("小鹿第二阶段：分几次登录读完随记也能触发", (t) => {
  const local = memory(),
    session = memory();
  const a = boot(t, "danny", local, session);
  readPublic(a, JOURNAL_READ_ORDER.slice(0, 5));
  assert.equal(takeover(a), null);
  const first = boot(t, "danny", local, session);
  assert.equal(takeover(first), null, "读一半刷新不触发");
  readPublic(first, JOURNAL_READ_ORDER.slice(5, 8));
  assert.equal(takeover(first), null);
  const second = boot(t, "danny", local, session);
  readPublic(second, JOURNAL_READ_ORDER.slice(8));
  assert.equal(local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
  assert.ok(takeover(second));
});

test("小鹿第二阶段：开场几秒把原有文字换成放大的求救词", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#journal");
  readPublic(a, JOURNAL_READ_ORDER);
  const elements = a.d.querySelectorAll(".site *").length;
  const msg = a.w.XIAOLU_INTERFERENCE.MESSAGES;
  const textNodes = () => {
    const walker = a.d.createTreeWalker(a.$(".site"), 4),
      out = [];
    while (walker.nextNode()) out.push(walker.currentNode);
    return out;
  };
  a.advance(900);
  const hits = textNodes()
    .filter((n) => msg.includes(n.nodeValue.trim()))
    .map((n) => n.parentElement);
  assert.ok(hits.length > 0, "已有文字被改为求救词");
  assert.ok(
    hits.some((el) => parseFloat(el.style.fontSize) > 1.2),
    "求救词所在文字被放大",
  );
  assert.equal(
    a.d.querySelectorAll(".site *").length,
    elements,
    "没有新增页面元素",
  );
  const overlay = a.$("#xiaolu-takeover").textContent;
  msg.forEach((m) => assert.ok(!overlay.includes(m), "覆盖层里没有漂浮的求救词"));
});

test("小鹿第二阶段：动画期间临时文字会在崩溃时还原，不改原文", (t) => {
  const a = boot(t, "danny", memory(), memory(), "#journal");
  const original = a.$(".masthead h1").textContent;
  const snapshot = () => {
    const walker = a.d.createTreeWalker(a.$(".site"), 4),
      out = [];
    while (walker.nextNode()) out.push(walker.currentNode.nodeValue);
    return out;
  };
  readPublic(a, JOURNAL_READ_ORDER);
  const textBefore = snapshot();
  a.advance(2000);
  assert.notDeepEqual(snapshot(), textBefore, "开场已经出现求救词");
  a.tick();
  assert.ok(crashed(a), "显示模拟崩溃画面");
  assert.match(a.$("#xiaolu-takeover .xiao-crash").textContent, /PAGE NOT RESPONDING/);
  assert.equal(a.$(".masthead h1").textContent, original);
  assert.equal(a.$(".masthead h1").style.fontSize, "");
  assert.equal(a.$(".masthead h1").style.fontFamily, "");
  assert.deepEqual(snapshot(), textBefore, "全部文字回到原文");
  assert.equal(
    [...a.d.querySelectorAll(".site *")].filter(
      (el) => el.style.fontSize || el.style.fontFamily,
    ).length,
    0,
    "没有残留字号或字体",
  );
  assert.equal(a.d.documentElement.classList.contains("is-xiaolu-crashed"), true);
  assert.equal(a.d.documentElement.classList.contains("is-xiaolu-split"), false);
});

test("小鹿第二阶段：播放完毕后重新进入网站不再触发", (t) => {
  const local = memory(),
    session = memory();
  const a = boot(t, "danny", local, session);
  readPublic(a, JOURNAL_READ_ORDER);
  a.tick();
  assert.ok(crashed(a));
  const b = boot(t, "danny", local, session);
  assert.equal(takeover(b), null);
  assert.equal(b.d.documentElement.classList.contains("is-xiaolu-crashed"), false);
  assert.equal(b.$(".entry-list"), b.$(".entry-list"));
  assert.match(b.$("#site-main").textContent, /随记/);
  assert.equal(b.local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
});

test("小鹿第二阶段：动画中途刷新也视为已播放", (t) => {
  const local = memory(),
    session = memory();
  const a = boot(t, "danny", local, session);
  readPublic(a, JOURNAL_READ_ORDER);
  assert.equal(local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
  /* 未推进任何计时器，相当于动画刚开始就刷新。 */
  const b = boot(t, "danny", local, session);
  assert.equal(takeover(b), null);
  assert.equal(b.d.documentElement.classList.contains("is-xiaolu-takeover"), false);
  assert.equal(b.d.documentElement.classList.contains("is-xiaolu-split"), false);
  assert.equal(b.w.XIAOLU_INTERFERENCE.isRunning(), false);
});

test("小鹿第二阶段：重新打开已读文章不会再次触发", (t) => {
  const a = boot(t, "danny");
  readPublic(a, JOURNAL_READ_ORDER);
  a.tick();
  a.click("[data-tab=journal]");
  a.click('[data-read="rain"]');
  assert.equal(a.w.XIAOLU_INTERFERENCE.isRunning(), false);
  assert.equal(a.d.querySelectorAll("#xiaolu-takeover").length, 1);
  assert.equal(a.d.querySelectorAll("#xiaolu-takeover .xiao-crash:not([hidden])").length, 1);
});

test("小鹿第二阶段：音频不可用时动画照常进行且不报错", (t) => {
  const a = boot(t, "danny");
  a.w.AudioContext = class {
    constructor() {
      throw new Error("audio blocked");
    }
  };
  readPublic(a, JOURNAL_READ_ORDER);
  assert.ok(takeover(a));
  a.tick();
  assert.ok(crashed(a));
});

test("小鹿第二阶段：已全部读完但未播放时，进入页面补播一次", (t) => {
  const local = memory(),
    store = makeStore(local);
  for (const [, id] of JOURNAL_READ_ORDER) {
    const entry = Object.values(data.files).find((f) => f.id === id);
    store.collect(entry);
  }
  const a = boot(t, "danny", local);
  assert.equal(local.getItem(XIAOLU_INTERFERENCE_KEY), "1");
  assert.ok(takeover(a));
  const b = boot(t, "danny", local);
  assert.equal(takeover(b), null);
});
