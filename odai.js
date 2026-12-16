// お題の一覧。ここに足すと、アプリ（?o=ID）とポスター（poster/?o=ID）の両方で使える。
// id は英小文字・数字・ハイフンだけ（40文字まで）。cat はアプリのカテゴリのどれか。
// place はポスターとアプリに出る「どこのお題か」。active を false にすると一覧から外れる（URLはそのまま使える）。
export const ODAI = [
  { id: "gakushoku", q: "学食に1つだけ新メニューを足せるなら？", place: "広島工業大学", cat: "学食・お店", active: true },
  { id: "akikoma", q: "空きコマ、本当はどこで何をしたい？", place: "広島工業大学", cat: "学内・設備", active: true },
  { id: "toilet", q: "大学のトイレ、1個増やせるならどこにつくる？", place: "広島工業大学", cat: "学内・設備", active: true },
  { id: "mendou", q: "毎日「これ地味に面倒…」と思うことは？", place: "", cat: "通学・生活", active: true },
  { id: "under1000", q: "1000円以内で買えたらうれしい「あったらいいのに」は？", place: "", cat: "欲しいもの", active: true },
  { id: "hiroshima", q: "広島で「これがあればもっと住みやすい」と思うことは？", place: "", cat: "通学・生活", active: true },
  { id: "shop-menu", q: "このお店に「あったらうれしい」メニューや商品は？", place: "", cat: "学食・お店", active: true },
  { id: "shop-again", q: "このお店に、また来たくなるのはどんなとき？", place: "", cat: "学食・お店", active: true },
  // 団体のお題：集まった声は report/?o=ID の「声のレポート」で団体の集まりに返す
  { id: "dot-tsuzuke", q: "ドットの活動、「こうだったらもっと続けたい」と思うことは？", place: "ドットジェイピー広島第一支部", cat: "その他", active: true },
  { id: "kokotsuzu", q: "ここつづの食堂に「あったらうれしい」メニューや企画は？", place: "ここつづ多世代食堂", cat: "学食・お店", active: true }
];

export function findOdai(id) {
  return ODAI.find((o) => o.id === id) || null;
}
