// GitHub Pages 打包：源码仍可双击打开；线上资源以内容指纹命名。
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const hash = (bytes) =>
  crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
const legacyPage = "wanwuxunhuizhan.html";

/* 旧地址的兼容跳转：保留查询串与锚点，无脚本时仍能通过 meta 刷新进入。 */
function redirectPage(target) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta http-equiv="refresh" content="0;url=${target}" />
    <title>找回网</title>
  </head>
  <body>
    <p><a href="${target}">继续前往找回网</a></p>
    <script>location.replace(${JSON.stringify(target)} + location.search + location.hash);</script>
  </body>
</html>
`;
}

function buildSite(destination = path.join(root, "_site")) {
  const out = path.resolve(destination);
  if (
    out === root ||
    [
      path.join(root, "html"),
      path.join(root, "css"),
      path.join(root, "js"),
    ].includes(out)
  )
    throw new Error("不能把构建输出写入源码目录");
  fs.rmSync(out, { recursive: true, force: true });
  for (const dir of [
    "html",
    "zhaohuiwang",
    "wanwuxunhuizhan",
    "css",
    "js",
    "assets",
  ])
    fs.mkdirSync(path.join(out, dir), { recursive: true });
  const assets = [
    ...fs
      .readdirSync(path.join(root, "css"))
      .filter((x) => x.endsWith(".css") && x !== "wanwuxunhuizhan.css")
      .map((x) => `css/${x}`),
    "js/app.js",
    "js/xiaolu.js",
    "js/data.js",
    "js/clue-matcher.js",
    "js/journey-store.js",
    "js/danny.js",
    "js/xiaolu-interference.js",
    "js/timeline.js",
    "js/motion.js",
    "js/search-index.js",
    "js/achievements.js",
  ];
  const manifest = {};
  for (const file of assets) {
    const contents = fs.readFileSync(path.join(root, file));
    const extension = path.extname(file);
    const fingerprinted =
      file.slice(0, -extension.length) + "." + hash(contents) + extension;
    fs.writeFileSync(path.join(out, fingerprinted), contents);
    // 兼容仍缓存着上个版本 HTML 的旧地址。
    fs.writeFileSync(path.join(out, file), contents);
    manifest[file] = fingerprinted;
  }
  const images = fs
    .readdirSync(path.join(root, "assets"))
    .filter((x) => x.endsWith(".svg"))
    .sort();
  for (const image of images)
    fs.copyFileSync(
      path.join(root, "assets", image),
      path.join(out, "assets", image),
    );
  const achievementIconsDir = path.join(root, "assets", "achievements");
  const achievementIcons = fs.existsSync(achievementIconsDir)
    ? fs
        .readdirSync(achievementIconsDir)
        .filter((x) => x.endsWith(".png"))
        .sort()
        .map((x) => `assets/achievements/${x}`)
    : [];
  for (const image of achievementIcons) {
    fs.mkdirSync(path.dirname(path.join(out, image)), { recursive: true });
    fs.copyFileSync(path.join(root, image), path.join(out, image));
  }
  const lostItemImagesDir = path.join(root, "assets", "images");
  if (fs.existsSync(lostItemImagesDir)) {
    fs.cpSync(lostItemImagesDir, path.join(out, "assets", "images"), {
      recursive: true,
    });
  }
  const revision = hash(
    JSON.stringify(manifest) +
      fs
        .readdirSync(path.join(root, "html"))
        .sort()
        .map((x) => fs.readFileSync(path.join(root, "html", x)))
        .join("") +
      images.map((x) => fs.readFileSync(path.join(root, "assets", x))).join("") +
      achievementIcons
        .map((x) => fs.readFileSync(path.join(root, x)))
        .join("") +
      fs.readFileSync(path.join(root, "css", "wanwuxunhuizhan.css")),
  );
  const pageFiles = fs
    .readdirSync(path.join(root, "html"))
    .filter((x) => x.endsWith(".html"));
  const versionHtml = (html) =>
    html
      .replace(
        /\b(href|src)="\.\.\/(css|js)\/([^"?#]+)"/g,
        (match, attr, dir, name) => {
          const asset = manifest[`${dir}/${name}`];
          if (!asset) throw new Error("未打包的资源：" + match);
          return `${attr}="../${asset}"`;
        },
      )
      .replace(
        "</head>",
        `  <meta name="site-revision" content="${revision}">\n</head>`,
      )
      .replace(/href="guide\.html"/g, `href="guide.html?rev=${revision}"`)
      .replace(
        /href="index\.html#search"/g,
        `href="index.html?rev=${revision}#search"`,
      );
  // 新版找回网的正式地址是 /zhaohuiwang/，页面本身位于该目录下。
  for (const file of pageFiles.filter((x) => x !== legacyPage)) {
    const versioned = versionHtml(
      fs.readFileSync(path.join(root, "html", file), "utf8"),
    );
    fs.writeFileSync(path.join(out, "zhaohuiwang", file), versioned);
    // 旧地址 /html/*.html 继续可访问，跳转到对应页面。
    const target =
      file === "index.html" ? "../zhaohuiwang/" : `../zhaohuiwang/${file}`;
    fs.writeFileSync(path.join(out, "html", file), redirectPage(target));
  }
  // 旧版万物寻回站：独立页面与样式，地址为 /wanwuxunhuizhan/。
  fs.writeFileSync(
    path.join(out, "wanwuxunhuizhan", "index.html"),
    fs
      .readFileSync(path.join(root, "html", legacyPage), "utf8")
      .replace(
        'href="../css/wanwuxunhuizhan.css"',
        'href="legacy.css"',
      )
      .replace(
        "</head>",
        `  <meta name="site-revision" content="${revision}">\n</head>`,
      ),
  );
  fs.copyFileSync(
    path.join(root, "css", "wanwuxunhuizhan.css"),
    path.join(out, "wanwuxunhuizhan", "legacy.css"),
  );
  // 站点根入口保留，跳转到新版找回网。
  fs.writeFileSync(path.join(out, "index.html"), redirectPage("zhaohuiwang/"));
  fs.writeFileSync(path.join(out, ".nojekyll"), "");
  return manifest;
}
if (require.main === module) {
  const manifest = buildSite();
  console.log(
    `静态页面已打包到 _site；${Object.keys(manifest).length} 个资源已添加内容指纹。`,
  );
}
module.exports = { buildSite };
