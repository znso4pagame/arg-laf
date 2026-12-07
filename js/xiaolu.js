/* 小鹿只保留第一次钱包搜索时的求救信息；其余回复已移除。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ZHAOHUI_XIAOLU = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const fold = (v) => String(v ?? "").normalize("NFKC").toLowerCase()
    .replace(/[\p{White_Space}\p{Punctuation}\p{Symbol}]/gu, "");
  function next(query, state) {
    const q = fold(query);
    if (state.ending) return null;
    if (state.flags.includes("staff") || state.flags.includes("verified") ||
      state.clues.some((c) => ["clause", "conversation"].includes(c.id))) return null;
    if (!q || /^(系统|网站|算法|天气|system)$/.test(q)) return null;
    if (q !== fold(state.goal)) return null;
    if (state.clues.some((c) => c.id === "xiaolu-first-contact")) return null;
    return {
      id: "xiaolu-first-contact",
      text: "救。。。我-- 旧--网站。。 dann-",
      interrupt: true,
    };
  }
  return { next };
});
