import { firebaseConfig } from "./firebase-config.js";
import { findOdai } from "./odai.js";

// reCAPTCHA (Fraud Defense) site key for App Check. Public by design; it only works on hone88.github.io.
const RECAPTCHA_SITE_KEY = "6LctOzwuAAAAAA0ntdn0vYRYqmHrbbdSan84kEh2";

const CATS = ["学内・設備", "学食・お店", "授業・勉強", "通学・生活", "欲しいもの", "その他"];
const KINDS = {
  same: { label: "わたしも", sub: "状況を足す", ph: "わたしも！どんな時に困った？", cls: "kind-same" },
  idea: { label: "アイデア", sub: "解決策", ph: "こうしたら解決しそう、を書いてみて", cls: "kind-idea" },
  want: { label: "使いたい", sub: "使う・払う", ph: "いくらなら？どれくらい使いたい？", cls: "kind-want" }
};
const now = Date.now();
const SAMPLE = [
  { id: "s1", text: "空きコマが微妙に長いけど、大学の近くで1時間だけ使える安い休憩スペースがあったらいいなと思う。", cat: "学内・設備", at: now - 36e5 * 3, n: 7 },
  { id: "s2", text: "学食のメニュー、前日に分かるようにしてほしい。行ってから売り切れに気づくのがつらい。", cat: "学食・お店", at: now - 36e5 * 20, n: 12 },
  { id: "s3", text: "雨の日のバス停、屋根が足りなくて濡れる。並ぶ場所だけでも屋根が欲しい。", cat: "通学・生活", at: now - 36e5 * 30, n: 5 },
  { id: "s4", text: "猫とだらだらしてる時に、スマホなしで一瞬を撮れる小さいカメラが欲しい。", cat: "欲しいもの", at: now - 36e5 * 50, n: 3 }
];
const SAMPLE_REPLIES = [
  { id: "sr1", postId: "s1", postUid: "s1", uid: "x1", kind: "same", text: "わかる。2限と4限のあいだが特に長い。", name: "", at: now - 36e5 * 2 },
  { id: "sr2", postId: "s1", postUid: "s1", uid: "x2", kind: "want", text: "1時間300円くらいなら週2で使うと思う。", name: "", at: now - 36e5 * 1.5 },
  { id: "sr3", postId: "s2", postUid: "s2", uid: "x3", kind: "idea", text: "学食のSNSで前日の夜にメニューを出すだけでも助かりそう。", name: "", at: now - 36e5 * 10 }
];

// お題モード：?o=ID で開くと、そのお題に答える画面になる（QRポスターから来た人向け）
const ODAI_NOW = findOdai(new URLSearchParams(location.search).get("o"));

const $ = (id) => document.getElementById(id);
const S = {
  mode: "loading", uid: null, posts: [], replies: [], cat: ODAI_NOW && CATS.includes(ODAI_NOW.cat) ? ODAI_NOW.cat : CATS[0], anon: true, filter: "すべて", sort: "new",
  odaiOnly: !!ODAI_NOW,
  local: null, reported: new Set(), open: null, kind: "same", replyAnon: true,
  seenPosts: store("voiceup-seen-posts") || {}
};
let api = null;

/* ---------- helpers ---------- */
function toast(m) { const t = $("toast"); t.textContent = m; t.hidden = false; clearTimeout(toast._); toast._ = setTimeout(() => (t.hidden = true), 2400); }
function status(m, kind) { const s = $("status"); if (!m) { s.hidden = true; return; } s.textContent = m; s.dataset.kind = kind || ""; s.hidden = false; }
function ago(t) {
  const m = Math.floor((Date.now() - t) / 6e4);
  if (m < 1) return "今"; if (m < 60) return m + "分"; const h = Math.floor(m / 60);
  if (h < 24) return h + "時間"; const d = Math.floor(h / 24); if (d < 7) return d + "日";
  const x = new Date(t); return (x.getMonth() + 1) + "/" + x.getDate();
}
function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
function avatar(el, name, seed) {
  el.className = "av"; el.textContent = ""; el.style.background = "";
  if (!name) { el.classList.add("av-anon"); return; }
  el.textContent = [...name][0];
  el.style.background = "var(--av-" + (1 + (hash(seed || name) % 5)) + ")";
}
function autosize(el, min) { el.style.height = "auto"; el.style.height = Math.max(min, el.scrollHeight) + "px"; }
const nickSaved = () => (store("voiceup-nick") || "").trim();

/* ---------- voice input, shared by post + reply ----------
   iPhone/iPad: record with the mic and turn it into text with Gemini (Firebase AI Logic),
   because Safari's own speech recognition is refused on many iPhones (service-not-allowed).
   Other browsers: live speech recognition, switching to recording if it is refused. */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const IN_APP = /Line\/|Instagram|FBAN|FBAV|Barcelona|Threads|Twitter|TikTok|musical_ly|BytedanceWebview/i.test(navigator.userAgent);
const CAN_RECORD = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const MAX_SEC = 60;
let stopActive = null;          // stops whatever voice input is running
let aiModel = null;             // set once Firebase is ready (see start)

function useSpeechRecognition() { return !!SR && !IS_IOS && !store("voiceup-sr-off"); }

async function transcribe(blob) {
  if (!aiModel) throw Object.assign(new Error("ai-not-ready"), { code: "ai-not-ready" });
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onloadend = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
  const mimeType = (blob.type || "audio/mp4").split(";")[0];
  const prompt = "この音声を日本語で文字起こししてください。話した内容をそのまま、句読点をつけて書いてください。前置きや説明は書かず、文字起こしした文章だけを出力してください。何も聞き取れない場合は何も出力しないでください。";
  const result = await aiModel.generateContent([prompt, { inlineData: { data, mimeType } }]);
  return (result.response.text() || "").trim();
}

function voice({ btn, field, max, hintEl, onChange, onState }) {
  const hint = (m) => { hintEl.textContent = m; hintEl.hidden = !m; };
  let busy = false, running = null;
  const put = (text) => {
    if (!text) return;
    const base = field.value ? field.value.replace(/\s+$/, "") + "\n" : "";
    field.value = (base + text).slice(0, max); onChange();
  };
  const finish = () => { busy = false; running = null; btn.classList.remove("rec"); onState?.(false); if (stopActive === stopMe) stopActive = null; };
  const stopMe = () => running?.stop();

  async function recordMode() {
    if (!CAN_RECORD) { hint("このブラウザでは録音できません。入力欄をタップして、キーボードのマイクから話してね。"); field.focus(); return finish(); }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (err) {
      hint(err && err.name === "NotAllowedError"
        ? "マイクがブロックされています。iPhoneの「設定 > アプリ > Safari > マイク」を「確認」か「許可」にして、このページを開き直してね。"
        : "マイクを使えませんでした。直接書いても送れます。（" + (err && err.name) + "）");
      field.focus(); return finish();
    }
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = []; let sec = 0;
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const tick = setInterval(() => { sec++; onState?.("rec", sec); if (sec >= MAX_SEC) rec.stop(); }, 1000);
    rec.onstop = async () => {
      clearInterval(tick); stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: rec.mimeType || type || "audio/mp4" });
      if (blob.size < 1500) { hint("声が録れませんでした。もう一度タップして話してね。"); return finish(); }
      onState?.("busy"); hint("文字にしています…");
      try {
        const text = await transcribe(blob);
        if (text) { put(text); hint(""); } else hint("声が聞き取れませんでした。もう一度タップして話してね。");
      } catch (err) {
        console.error(err);
        const why = String(err.code || err.message || err.name || err);
        const setup = /ai-not-ready|api-not-enabled|PERMISSION_DENIED|403|App ?Check|not been used|disabled/i.test(why);
        hint((setup ? "声を文字にする機能が、まだ準備中です。" : "文字にできませんでした。") + "キーボードのマイクで話すか、直接書いても送れます。（" + why.slice(0, 80) + "）");
        field.focus();
      }
      finish();
    };
    running = { stop: () => { if (rec.state === "recording") rec.stop(); } };
    rec.start(1000);
    btn.classList.add("rec"); onState?.("rec", 0); hint("");
  }

  function speechMode() {
    const rec = new SR();
    rec.lang = "ja-JP"; rec.interimResults = true; rec.continuous = false;
    const base = field.value ? field.value.replace(/\s+$/, "") + "\n" : "";
    let finalText = "", started = false;
    const watchdog = setTimeout(() => { if (!started) { try { rec.abort(); } catch (e) {} switchToRecording(); } }, 5000);
    const switchToRecording = () => { clearTimeout(watchdog); store("voiceup-sr-off", true); running = null; recordMode(); };
    rec.onstart = () => { started = true; clearTimeout(watchdog); btn.classList.add("rec"); hint(""); onState?.("live"); };
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; }
      field.value = (base + finalText + interim).slice(0, max); onChange();
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { switchToRecording(); return; }
      clearTimeout(watchdog);
      if (e.error === "no-speech") hint("声が聞き取れませんでした。もう一度タップして話してね。");
      else if (e.error !== "aborted") hint("音声入力がうまく動きませんでした。直接書いても送れます。（" + e.error + "）");
    };
    rec.onend = () => { clearTimeout(watchdog); if (running && running.rec === rec) finish(); };
    running = { rec, stop: () => rec.stop() };
    try { rec.start(); } catch (e) { switchToRecording(); }
  }

  btn.addEventListener("click", () => {
    if (running) { running.stop(); return; }
    if (busy) return;
    if (IN_APP) { hint("アプリの中のブラウザでは音声入力が使えないことがあります。右下の「…」から「Safariで開く」を選んでね。"); }
    if (stopActive) stopActive();
    busy = true; stopActive = stopMe;
    onState?.("wait"); hint("");
    if (useSpeechRecognition()) speechMode(); else recordMode();
  });
}
function stopVoice() { if (stopActive) stopActive(); }

/* ---------- compose sheet ---------- */
let lastFocus = null;
function openCompose() {
  lastFocus = document.activeElement;
  $("composeView").hidden = false; document.body.style.overflow = "hidden";
  setTimeout(() => ta.focus(), 50);
}
function closeCompose() {
  stopVoice();
  $("composeView").hidden = true; document.body.style.overflow = "";
  lastFocus?.focus?.();
}
$("openCompose").onclick = openCompose;
$("openCompose2").onclick = openCompose;
$("cancel").onclick = closeCompose;

function chips(el, list, cur, on) {
  el.innerHTML = "";
  for (const c of list) { const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = c; b.setAttribute("aria-pressed", c === cur); b.onclick = () => on(c); el.appendChild(b); }
}
function renderCats() { chips($("catChips"), CATS, S.cat, (c) => { S.cat = c; renderCats(); }); }
renderCats();

const ta = $("text");
const nick = $("nick");
nick.value = nickSaved();
function syncDraft() {
  $("cnt").textContent = ta.value.length;
  const nm = S.anon ? "" : nick.value.trim();
  $("draftName").textContent = nm || (S.anon ? "匿名" : "ニックネーム未入力");
  $("footWho").textContent = S.anon ? "匿名で投稿されます" : (nm ? nm + " として投稿" : "ニックネームを入れてね");
  avatar($("draftAv"), nm, nm);
  $("submit").disabled = ta.value.trim().length < 3 || (!S.anon && !nm);
  autosize(ta, 96);
}
ta.addEventListener("input", syncDraft);
nick.addEventListener("input", syncDraft);
$("whoToggle").onclick = () => {
  S.anon = !S.anon;
  nick.hidden = S.anon;
  $("whoToggle").textContent = S.anon ? "ニックネームにする" : "匿名にする";
  if (!S.anon) nick.focus();
  syncDraft();
};
syncDraft();
voice({
  btn: $("micBtn"), field: ta, max: 400, hintEl: $("micHint"), onChange: syncDraft,
  onState: (st, sec) => {
    const b = $("micBtn");
    b.classList.toggle("busy", st === "busy" || st === "wait");
    const L = { wait: "準備中…", rec: "聞いてるよ…", live: "聞いてるよ…", busy: "文字にしています…" };
    $("micLabel").textContent = L[st] || "タップして話す";
    $("micSub").textContent = st === "rec" ? "0:" + String(sec || 0).padStart(2, "0") + "　話し終わったらタップ"
      : st === "live" ? "話し終わったらタップ" : st === "busy" || st === "wait" ? "少し待ってね" : "もう一度タップで止まるよ";
  }
});

$("submit").onclick = async () => {
  const item = { text: ta.value.trim(), cat: S.cat, name: S.anon ? "" : nick.value.trim() };
  if (ODAI_NOW) item.odai = ODAI_NOW.id;
  if (!S.anon) store("voiceup-nick", item.name);
  $("submit").disabled = true;
  try {
    if (S.mode === "live") {
      const col = api.collection(api.db, "posts");
      try {
        await api.addDoc(col, { ...item, uid: S.uid, at: api.serverTimestamp(), empathizers: [] });
      } catch (err) {
        // サーバーのルールがまだお題に対応していないときは、お題なしで送る（投稿だけは必ず届ける）
        if (!(item.odai && err && err.code === "permission-denied")) throw err;
        console.warn("odai field refused by rules; posting without it");
        const { odai, ...rest } = item;
        await api.addDoc(col, { ...rest, uid: S.uid, at: api.serverTimestamp(), empathizers: [] });
      }
    } else {
      S.local.posts.unshift({ ...item, id: "l" + Date.now(), at: Date.now() });
      saveLocal(); renderAll();
    }
    ta.value = ""; $("micHint").hidden = true; syncDraft(); closeCompose();
    S.sort = "new"; renderFeed(); window.scrollTo(0, 0);
    if (ODAI_NOW) { $("odaiThanks").hidden = false; toast("投稿しました。友だちにも聞いてみよう"); }
    else toast("投稿しました");
  } catch (e) {
    console.error(e); toast("投稿できませんでした。通信を確認してもう一度試してね");
    syncDraft();
  }
};

/* ---------- data views ---------- */
function myUid() { return S.mode === "live" ? S.uid : "me"; }
function allPosts() {
  if (S.mode === "live") return S.posts.map((p) => ({ ...p, n: p.empathizers.length, mine: p.uid === S.uid, empd: p.empathizers.includes(S.uid) }));
  const e = new Set(S.local.emp);
  return [
    ...S.local.posts.map((p) => ({ ...p, uid: "me", n: e.has(p.id) ? 1 : 0, mine: true, empd: e.has(p.id) })),
    ...SAMPLE.map((p) => ({ ...p, name: "", uid: p.id, n: p.n + (e.has(p.id) ? 1 : 0), mine: false, empd: e.has(p.id), sample: true }))
  ];
}
function allReplies() {
  if (S.mode === "live") return S.replies;
  return [...S.local.replies, ...SAMPLE_REPLIES.map((r) => ({ ...r, sample: true }))];
}
function repliesOf(postId) { return allReplies().filter((r) => r.postId === postId).sort((a, b) => a.at - b.at); }
function replyCounts() { const c = {}; for (const r of allReplies()) c[r.postId] = (c[r.postId] || 0) + 1; return c; }
// A reply counts as new until its thread has been opened after it arrived (seen time kept per post, per device).
function newRepliesForMe() {
  const me = myUid();
  return allReplies().filter((r) => r.postUid === me && r.uid !== me && r.at > (S.seenPosts[r.postId] || 0));
}

/* ---------- feed ---------- */
const ICON = {
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.6-4.6-9.4-9.3C1.3 7.9 3.4 4.5 6.8 4.5c2.2 0 3.9 1.3 5.2 3 1.3-1.7 3-3 5.2-3 3.4 0 5.5 3.4 4.2 6.7-1.8 4.7-9.4 9.3-9.4 9.3z"/></svg>',
  reply: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6a8.3 8.3 0 0 1-12.2 7.3L3.5 20.5l1.6-4.6A8.3 8.3 0 1 1 20.5 11.6z"/></svg>',
  dots: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>'
};

function renderAll() { renderFeed(); if (S.open) { renderThread(); markSeen(); } renderNotif(); }

function renderFeed() {
  chips($("filterChips"), ["すべて", ...CATS], S.filter, (c) => { S.filter = c; renderFeed(); });
  document.querySelectorAll("[data-sort]").forEach((b) => b.setAttribute("aria-selected", b.dataset.sort === S.sort));
  const list = $("list");
  if (S.mode === "loading") { list.innerHTML = '<div class="empty">みんなの声を読み込み中…</div>'; $("stat").textContent = ""; return; }
  let ps = allPosts();
  $("stat").textContent = ps.length ? "ぜんぶで " + ps.length + " 件の声" : "";
  renderOdai(ps);
  if (S.odaiOnly && ODAI_NOW) ps = ps.filter((p) => p.odai === ODAI_NOW.id);
  if (S.filter !== "すべて") ps = ps.filter((p) => p.cat === S.filter);
  ps.sort(S.sort === "new" ? (a, b) => b.at - a.at : (a, b) => b.n - a.n || b.at - a.at);
  list.innerHTML = "";
  if (!ps.length) {
    list.innerHTML = '<div class="empty">' + (S.odaiOnly && ODAI_NOW && S.filter === "すべて" ? "このお題の声はまだありません。<br>「声で答える」から、最初のひとつを出してみよう。"
      : S.filter === "すべて" ? "まだ声がありません。<br>右下の ＋ から、最初のひとつを投稿してみよう。" : "このカテゴリの声はまだありません。") + "</div>";
    return;
  }
  const rc = replyCounts();
  for (const p of ps) list.appendChild(rowEl(p, rc[p.id] || 0, false));
}

function rowEl(p, nReplies, inThread) {
  const r = document.createElement("article"); r.className = "row";
  r.innerHTML =
    '<span class="av"></span>' +
    '<div class="row-main">' +
      '<div class="row-head"><span class="name"></span><span class="time"></span>' +
        '<button type="button" class="more" aria-label="その他の操作" aria-haspopup="menu">' + ICON.dots + "</button></div>" +
      '<span class="cat"></span>' + (p.odai ? '<span class="tag-odai">お題</span>' : "") + (p.sample ? '<span class="tag-sample">サンプル</span>' : "") +
      '<p class="body"></p>' +
      '<div class="acts">' +
        '<button type="button" class="act emp">' + ICON.heart + '<span class="n"></span><span class="lbl">わかる</span></button>' +
        '<button type="button" class="act rep">' + ICON.reply + '<span class="rn"></span><span class="lbl">返信</span></button>' +
      "</div>" +
    "</div>";
  avatar(r.querySelector(".av"), p.name, p.uid);
  r.querySelector(".name").textContent = (p.name || "匿名") + (p.mine ? "（あなた）" : "");
  r.querySelector(".time").textContent = ago(p.at);
  r.querySelector(".cat").textContent = p.cat;
  const to = r.querySelector(".tag-odai");
  if (to) { const o = findOdai(p.odai); to.textContent = o ? "お題：" + o.q : "お題への声"; }
  r.querySelector(".body").textContent = p.text;
  const e = r.querySelector(".emp");
  e.setAttribute("aria-pressed", p.empd);
  e.setAttribute("aria-label", "わかる " + p.n + "件");
  r.querySelector(".n").textContent = p.n || "";
  e.onclick = (ev) => { ev.stopPropagation(); toggleEmp(p); };
  const rep = r.querySelector(".rep");
  rep.setAttribute("aria-label", "返信 " + nReplies + "件");
  r.querySelector(".rn").textContent = nReplies || "";
  rep.onclick = (ev) => { ev.stopPropagation(); if (inThread) $("replyText").focus(); else openThread(p.id); };
  const more = r.querySelector(".more");
  if (p.sample) more.hidden = true;
  more.onclick = (ev) => { ev.stopPropagation(); openMenu(more, p.mine, p.id, () => delPost(p)); };
  if (!inThread) r.onclick = (ev) => { if (!ev.target.closest(".menu")) openThread(p.id); };
  return r;
}

/* ---------- odai (お題) bar ---------- */
// LINEなどで送るときは /o/<id>/ を使う（リンクのプレビューにお題が出る）
function odaiShareUrl() { return new URL("o/" + ODAI_NOW.id + "/", new URL("./", location.href)).href; }
async function shareOdai() {
  const url = odaiShareUrl();
  const text = ODAI_NOW.q + "\n匿名で30秒、声で答えられるよ。";
  if (navigator.share) {
    try { await navigator.share({ title: ODAI_NOW.q, text, url }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(text + "\n" + url); toast("リンクをコピーしました。LINEに貼って送ってね"); }
  catch (e) { location.href = "https://line.me/R/share?text=" + encodeURIComponent(text + "\n" + url); }
}
function renderOdai(ps) {
  const bar = $("odaiBar");
  if (!ODAI_NOW) { bar.hidden = true; return; }
  bar.hidden = false;
  const n = ps.filter((p) => p.odai === ODAI_NOW.id).length;
  $("odaiCount").textContent = S.mode === "loading" ? "" : "このお題の声 " + n + " 件";
  $("odaiToggle").textContent = S.odaiOnly ? "ほかの声も見る" : "このお題の声だけ見る";
}
if (ODAI_NOW) {
  $("odaiPlace").textContent = ODAI_NOW.place ? ODAI_NOW.place + "のお題" : "お題";
  $("odaiQ").textContent = ODAI_NOW.q;
  $("odaiAnswer").onclick = openCompose;
  $("odaiToggle").onclick = () => { S.odaiOnly = !S.odaiOnly; renderFeed(); };
  $("odaiShare").onclick = shareOdai;
  document.querySelector("#composeView .ask").textContent = ODAI_NOW.q;
  document.querySelector("#composeView .ask-sub").textContent = "30秒でOK。思いついたことを、そのまま話してみよう";
  $("composeTitle").textContent = "お題に答える";
  document.querySelector("#openCompose2 .prompt-body span").textContent = ODAI_NOW.q;
  document.title = ODAI_NOW.q + "｜VOICEUP";
  renderOdai([]); // show the question at once, before posts finish loading
}

/* menu: delete own / report others (posts and replies) */
function closeMenus() { document.querySelectorAll(".menu").forEach((m) => m.remove()); }
document.addEventListener("click", closeMenus);
function openMenu(anchor, mine, targetId, onDelete) {
  const was = anchor.querySelector(".menu"); closeMenus(); if (was) return;
  const m = document.createElement("div"); m.className = "menu"; m.setAttribute("role", "menu");
  m.onclick = (ev) => ev.stopPropagation();
  const b = document.createElement("button"); b.type = "button"; b.setAttribute("role", "menuitem");
  if (mine) {
    b.className = "danger"; b.textContent = "削除";
    b.onclick = () => { if (b.dataset.arm) { closeMenus(); onDelete(); } else { b.dataset.arm = "1"; b.textContent = "本当に削除する"; } };
  } else if (S.reported.has(targetId)) {
    b.textContent = "通報済み"; b.disabled = true;
  } else {
    b.className = "danger"; b.textContent = "通報する";
    b.onclick = () => { closeMenus(); report(targetId); };
  }
  m.appendChild(b); anchor.appendChild(m); b.focus();
}

const busy = new Set();
async function toggleEmp(p) {
  if (S.mode !== "live") {
    const s = new Set(S.local.emp); s.has(p.id) ? s.delete(p.id) : s.add(p.id); S.local.emp = [...s]; saveLocal(); renderAll(); return;
  }
  if (busy.has(p.id)) return; busy.add(p.id);
  try {
    await api.updateDoc(api.doc(api.db, "posts", p.id), { empathizers: p.empd ? api.arrayRemove(S.uid) : api.arrayUnion(S.uid) });
  } catch (e) { console.error(e); toast("共感を保存できませんでした"); }
  finally { busy.delete(p.id); }
}
async function delPost(p) {
  if (S.open === p.id) closeThread();
  if (S.mode !== "live") {
    S.local.posts = S.local.posts.filter((x) => x.id !== p.id);
    S.local.replies = S.local.replies.filter((x) => x.postId !== p.id);
    saveLocal(); renderAll(); toast("削除しました"); return;
  }
  try { await api.deleteDoc(api.doc(api.db, "posts", p.id)); toast("削除しました"); }
  catch (e) { console.error(e); toast("削除できませんでした"); }
}
async function report(targetId) {
  try {
    if (S.mode === "live") await api.setDoc(api.doc(api.db, "reports", targetId + "_" + S.uid), { postId: targetId, uid: S.uid, at: api.serverTimestamp() });
    S.reported.add(targetId); store("voiceup-reported", [...S.reported]);
    toast("運営に通報しました");
  } catch (e) { console.error(e); toast("通報できませんでした"); }
}

document.querySelectorAll("[data-sort]").forEach((b) => (b.onclick = () => { S.sort = b.dataset.sort; renderFeed(); }));

/* ---------- reply notification ---------- */
function renderNotif() {
  const fresh = newRepliesForMe();
  const n = $("notif");
  if (!fresh.length || S.mode === "loading") { n.hidden = true; return; }
  $("notifText").textContent = "あなたの声に返信が " + fresh.length + " 件つきました";
  n.hidden = false;
}
$("notif").onclick = () => {
  const fresh = newRepliesForMe().sort((a, b) => b.at - a.at);
  if (fresh[0]) openThread(fresh[0].postId);
};
function markSeen() {
  if (!S.open) return;
  const latest = Math.max(Date.now(), ...repliesOf(S.open).map((r) => r.at));
  if ((S.seenPosts[S.open] || 0) >= latest) return;
  S.seenPosts[S.open] = latest;
  store("voiceup-seen-posts", S.seenPosts);
}

/* ---------- thread view ---------- */
const rt = $("replyText");
let threadReturnFocus = null;

function openThread(postId, fromHash) {
  if (!allPosts().some((p) => p.id === postId)) { if (S.mode !== "loading") toast("この声は削除されました"); return; }
  closeMenus();
  if (!S.open) threadReturnFocus = document.activeElement;
  S.open = postId;
  $("threadView").hidden = false; document.body.style.overflow = "hidden"; document.body.classList.add("thread-open");
  renderThread();
  $("threadBody").scrollTop = 0;
  if (!fromHash && location.hash !== "#post-" + postId) history.pushState(null, "", "#post-" + postId);
  markSeen(); renderNotif();
}
function closeThread(fromHash) {
  if (!S.open) return;
  stopVoice();
  S.open = null;
  $("threadView").hidden = true; document.body.style.overflow = ""; document.body.classList.remove("thread-open");
  if (!fromHash && location.hash.startsWith("#post-")) history.back();
  threadReturnFocus?.focus?.();
  renderFeed();
}
$("threadBack").onclick = () => closeThread();
window.addEventListener("popstate", () => {
  const m = location.hash.match(/^#post-(.+)$/);
  if (m) openThread(m[1], true); else closeThread(true);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!$("composeView").hidden) closeCompose(); else if (S.open) closeThread();
});

function renderThread() {
  const p = allPosts().find((x) => x.id === S.open);
  if (!p) { closeThread(); return; }
  const reps = repliesOf(p.id);
  const box = $("threadPost"); box.innerHTML = "";
  box.appendChild(rowEl(p, reps.length, true));

  // 共感の数を主役に
  const eb = $("empBig"); eb.innerHTML =
    '<div class="eb-num"></div><div class="eb-lbl"></div>' +
    '<button type="button" class="eb-btn">' + ICON.heart + '<span></span></button>';
  eb.querySelector(".eb-num").textContent = p.n || 0;
  eb.querySelector(".eb-lbl").textContent = p.n ? "人が「わかる」と言っています" : "まだ「わかる」はありません";
  const ebb = eb.querySelector(".eb-btn");
  ebb.setAttribute("aria-pressed", p.empd);
  ebb.querySelector("span").textContent = p.empd ? "わかる済み" : "わかる";
  ebb.onclick = () => toggleEmp(p);

  const counts = { same: 0, idea: 0, want: 0 };
  for (const r of reps) if (counts[r.kind] !== undefined) counts[r.kind]++;
  $("replyHead").innerHTML = "";
  const h = document.createElement("span"); h.textContent = "返信"; $("replyHead").appendChild(h);
  if (reps.length) {
    for (const k of Object.keys(KINDS)) {
      if (!counts[k]) continue;
      const s = document.createElement("span"); s.className = "kc"; s.textContent = KINDS[k].label + " " + counts[k]; $("replyHead").appendChild(s);
    }
  }

  const list = $("replyList"); list.innerHTML = "";
  if (!reps.length) {
    list.innerHTML = '<p class="reply-empty">まだ返信はありません。<br>「わたしも」「アイデア」「使いたい」から選んで、最初の返信をしてみよう。</p>';
  }
  const me = myUid();
  for (const r of reps) {
    const el = document.createElement("div"); el.className = "reply" + (r.uid === me ? " me" : "");
    const k = KINDS[r.kind] || KINDS.same;
    el.innerHTML =
      '<span class="av"></span><div class="row-main">' +
        '<div class="row-head"><span class="name"></span><span class="time"></span>' +
          '<button type="button" class="more" aria-label="その他の操作" aria-haspopup="menu">' + ICON.dots + "</button></div>" +
        '<span class="kind ' + k.cls + '"></span>' +
        '<p class="body"></p></div>';
    avatar(el.querySelector(".av"), r.name, r.uid);
    const nm = el.querySelector(".name");
    nm.textContent = (r.name || "匿名") + (r.uid === me ? "（あなた）" : "");
    if (r.uid === p.uid) { const b = document.createElement("span"); b.className = "badge-op"; b.textContent = "投稿者"; nm.after(b); }
    el.querySelector(".time").textContent = ago(r.at);
    el.querySelector(".kind").textContent = k.label;
    el.querySelector(".body").textContent = r.text;
    const more = el.querySelector(".more");
    if (r.sample) more.hidden = true;
    more.onclick = (ev) => { ev.stopPropagation(); openMenu(more, r.uid === me, r.id, () => delReply(r)); };
    list.appendChild(el);
  }
}

/* reply composer */
function renderKinds() {
  const el = $("kindChips"); el.innerHTML = "";
  for (const [key, k] of Object.entries(KINDS)) {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip";
    b.setAttribute("role", "radio"); b.setAttribute("aria-checked", key === S.kind);
    b.innerHTML = "<span></span><small></small>";
    b.querySelector("span").textContent = k.label; b.querySelector("small").textContent = k.sub;
    b.onclick = () => { S.kind = key; renderKinds(); rt.focus(); };
    el.appendChild(b);
  }
  rt.placeholder = KINDS[S.kind].ph;
}
renderKinds();
function syncReply() {
  autosize(rt, 40);
  const nm = S.replyAnon ? "" : nickSaved();
  $("replyWho").textContent = S.replyAnon ? "匿名で返信" : (nm ? nm + " として返信" : "ニックネーム未設定（投稿画面で設定できます）");
  $("replyWhoToggle").textContent = S.replyAnon ? "ニックネームにする" : "匿名にする";
  $("replySend").disabled = rt.value.trim().length < 1 || (!S.replyAnon && !nm);
}
rt.addEventListener("input", syncReply);
$("replyWhoToggle").onclick = () => { S.replyAnon = !S.replyAnon; syncReply(); };
syncReply();
voice({ btn: $("replyMic"), field: rt, max: 300, hintEl: $("replyHint"), onChange: syncReply, onState: (st) => $("replyMic").classList.toggle("busy", st === "busy" || st === "wait") });

$("replySend").onclick = async () => {
  const p = allPosts().find((x) => x.id === S.open);
  if (!p) return;
  const item = { text: rt.value.trim(), kind: S.kind, name: S.replyAnon ? "" : nickSaved() };
  $("replySend").disabled = true;
  try {
    if (S.mode === "live") {
      await api.addDoc(api.collection(api.db, "posts", p.id, "replies"), { ...item, uid: S.uid, postUid: p.uid, at: api.serverTimestamp() });
    } else {
      S.local.replies.push({ ...item, id: "lr" + Date.now(), postId: p.id, postUid: p.uid, uid: "me", at: Date.now() });
      saveLocal(); renderAll();
    }
    rt.value = ""; $("replyHint").hidden = true; syncReply();
    const body = $("threadBody"); body.scrollTop = body.scrollHeight;
    toast("返信しました");
  } catch (e) {
    console.error(e);
    toast(e && e.code === "permission-denied"
      ? "返信できませんでした（サーバーのルールが返信に対応していません）"
      : "返信できませんでした。通信を確認してもう一度試してね");
    syncReply();
  }
};
async function delReply(r) {
  if (S.mode !== "live") { S.local.replies = S.local.replies.filter((x) => x.id !== r.id); saveLocal(); renderAll(); toast("削除しました"); return; }
  try { await api.deleteDoc(api.doc(api.db, "posts", r.postId, "replies", r.id)); toast("削除しました"); }
  catch (e) { console.error(e); toast("削除できませんでした"); }
}

/* ---------- storage / boot ---------- */
function saveLocal() { store("voiceup-demo", S.local); }
function demo(msg) {
  const d = store("voiceup-demo");
  S.local = d && d.posts ? d : { posts: [], emp: [] };
  S.local.replies = S.local.replies || [];
  S.mode = "demo"; status(msg); renderAll(); openFromHash();
}
function openFromHash() { const m = location.hash.match(/^#post-(.+)$/); if (m) openThread(m[1], true); }

async function start() {
  S.reported = new Set(store("voiceup-reported") || []);
  renderFeed();
  if (!firebaseConfig.projectId) { demo("お試しモード：Firebaseが未設定のため、投稿はこの端末の中だけに保存されます。"); return; }
  try {
    const fb = await import("./vendor/firebase.js");
    const { initializeApp } = fb, auth = fb, fs = fb;
    const app = initializeApp(firebaseConfig);
    try { fb.initializeAppCheck(app, { provider: new fb.ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true }); }
    catch (e) { console.error("App Check unavailable", e); }
    try { aiModel = fb.getGenerativeModel(fb.getAI(app, { backend: new fb.GoogleAIBackend() }), { model: "gemini-3.5-flash-lite" }); }
    catch (e) { console.error("AI Logic unavailable", e); }
    const cred = await auth.signInAnonymously(auth.getAuth(app));
    S.uid = cred.user.uid;
    // #me を付けて開くと、この端末のIDを表示する（自分の投稿を数から外すため）
    if (location.hash === "#me") setTimeout(() => window.prompt("この端末のID（コピーして送ってね）", S.uid), 300);
    api = { db: fs.getFirestore(app), ...fs };
    S.mode = "live";
    const timer = setTimeout(() => status("まだデータに接続できていません。通信状況を確認してね。", "warn"), 10000);
    let first = true;
    const q = fs.query(fs.collection(api.db, "posts"), fs.orderBy("at", "desc"), fs.limit(300));
    fs.onSnapshot(q, (snap) => {
      clearTimeout(timer); status("");
      S.posts = snap.docs.map((d) => {
        const x = d.data();
        return { id: d.id, text: x.text || "", cat: x.cat || "その他", odai: x.odai || "", name: x.name || "", uid: x.uid, empathizers: x.empathizers || [], at: x.at ? x.at.toMillis() : Date.now() };
      });
      renderAll();
      if (first) { first = false; openFromHash(); }
    }, (err) => { clearTimeout(timer); console.error(err); status("みんなの声を読み込めませんでした。時間をおいて開き直してね。", "warn"); });

    fs.onSnapshot(fs.query(fs.collectionGroup(api.db, "replies"), fs.limit(2000)), (snap) => {
      S.replies = snap.docs.map((d) => {
        const x = d.data();
        return { id: d.id, postId: d.ref.parent.parent.id, postUid: x.postUid, uid: x.uid, kind: x.kind || "same", text: x.text || "", name: x.name || "", at: x.at ? x.at.toMillis() : Date.now() };
      });
      renderAll();
    }, (err) => { console.error(err); });
  } catch (e) {
    console.error(e);
    demo("サーバーにつながらなかったため、お試しモードで動いています（投稿はこの端末だけに保存）。");
  }
}
start();
