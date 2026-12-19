// お題ごとの共有用ページ（o/<id>/index.html）を作る。
// LINEやXのリンクプレビューはJavaScriptを読まないので、お題ごとに静的なページを置いて
// og:title にお題を入れ、開いたらアプリ（?o=<id>）へ移動させる。
// 使い方：node tools/make-odai-pages.mjs  （odai.js を変えたら実行してコミット）
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ODAI } from "../odai.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://hone88.github.io/voiceup/";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

for (const o of ODAI) {
  const q = esc(o.q);
  const place = o.place ? esc(o.place) + "のお題・" : "";
  const dest = "../../?o=" + encodeURIComponent(o.id);
  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${q}｜VOICEUP</title>
<meta name="description" content="${place}匿名で30秒、声で答えられます。">
<meta property="og:type" content="website">
<meta property="og:site_name" content="VOICEUP">
<meta property="og:title" content="${q}">
<meta property="og:description" content="${place}匿名で30秒、声で答えられます。">
<meta property="og:url" content="${SITE}o/${o.id}/">
<meta name="twitter:card" content="summary">
<meta http-equiv="refresh" content="0; url=${dest}">
<link rel="canonical" href="${SITE}?o=${encodeURIComponent(o.id)}">
<script>location.replace(${JSON.stringify(dest)});</script>
</head>
<body><p><a href="${dest}">「${q}」に答える</a></p></body>
</html>
`;
  const dir = join(root, "o", o.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), html);
  console.log("o/" + o.id + "/");
}
