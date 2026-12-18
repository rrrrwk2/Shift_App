// =========================================================
// 一覧画面とシフト作成画面の両方で使う「判定」と「表示名」
// （作成担当用の画面だけで読み込む。スタッフ側では使わない）
// =========================================================

// 性別・レベルの表示（作成担当だけが見る）
const GENDER_SHORT = { male: "男", female: "女" };
const LEVEL_SHORT = { new: "新人", regular: "通常", veteran: "ベテラン" };

// 週の日数の希望を文章にする
function weeklyText(sub) {
  const min = sub.min_days_per_week;
  const max = sub.max_days_per_week;
  if (min && max) return min === max ? `週${min}日` : `週${min}〜${max}日`;
  if (min) return `週${min}日以上`;
  if (max) return `週${max}日まで`;
  return "-";
}

// ---------------------------------------------------------
// 毎日のルールの判定
//
// 1日ごとに、項目（定員・男性・女性・ベテラン）ごとの判定をまとめて返す
//   checks:  項目ごとの判定 { capacity: "good", male: "warn", ... }（チェックしない項目は入らない）
//            "good" … 条件どおり（うすい緑）
//            "warn" … 惜しい：あと1人足りない・1人多い、または△の人も入れば足りる（黄色）
//            "ng"   … 2人以上足りない・多い（赤）
//   items:   問題がある項目（warn・ng）だけ { key, label, level, text, over, short } の形で入る
//            over: 多すぎるとき true（足りないときは false）、short: 「0/4人」のような短い書き方
//   level:   その日全体の判定（いちばん悪い項目。ng → warn → good）
//   targets: 項目ごとの目標人数（表の下に「3/5」のように出すため）
//   special: その日だけの設定（date_overrides）があるか
//
// 特定の日の設定（rules.date_overrides["2026-12-24"] = { capacity: 6, min_male: null, ..., closed: false }）
//   空欄（null）の項目はいつもの設定のまま。closed なら、その日はチェックしない
// ---------------------------------------------------------
const MIN_ITEMS = [
  { key: "male", rule: "min_male", label: "男性" },
  { key: "female", rule: "min_female", label: "女性" },
  { key: "veteran", rule: "min_veteran", label: "ベテラン" },
];

// 表の日付の見出し（判定の色。祝日は「祝」、定休日は「休」、その日だけの設定がある日は「＊」）
function dayHeaderCell(date, judge) {
  const wd = weekdayOf(date);
  const holiday = isHoliday(date);
  const dayCls = wd === 0 || holiday ? "sun" : wd === 6 ? "sat" : "";
  const notes = judge.items.map((i) => i.text);
  if (judge.special) notes.unshift("この日だけの設定あり");
  if (judge.closed) notes.unshift("定休日");
  const mark = judge.special ? '<span class="special-mark">＊</span>' : "";
  const label = judge.closed ? "休" : holiday ? "祝" : WEEKDAYS[wd];
  return `<th class="${dayCls} ${judge.closed ? "closed" : judge.level}" title="${escapeHtml(
    notes.join("、")
  )}">${Number(date.slice(-2))}${mark}<br>${label}</th>`;
}

// その日だけの設定（なければ undefined）
function specialOf(date, rules) {
  return rules.date_overrides?.[date];
}

// お店の定休日か
//   その日だけの設定があればそれに従う（毎週の定休日の曜日でも、設定で定休日を外せば営業日）
//   なければ毎週の定休日（closed_weekdays）
function isClosedDay(date, rules) {
  const special = specialOf(date, rules);
  return special ? !!special.closed : rules.closed_weekdays.includes(weekdayOf(date));
}

// その日の定員（その日だけの設定 → 祝日の人数 → 曜日の人数 の順に見る）
function capacityOf(date, rules) {
  const special = specialOf(date, rules)?.capacity;
  if (special != null) return special;
  const key = isHoliday(date) ? "holiday" : String(weekdayOf(date));
  const cap = rules.capacity?.[key];
  return cap === undefined ? null : cap;
}

// その日の最低人数（ベテラン・男性・女性）。その日だけの設定があればそちら
function minOf(date, rules, ruleKey) {
  const special = specialOf(date, rules)?.[ruleKey];
  return special != null ? special : rules[ruleKey];
}

function judgeDay(date, count, rules) {
  const result = { level: "", items: [], targets: {}, checks: {}, special: !!specialOf(date, rules), closed: false };
  // 定休日はチェックしない
  if (isClosedDay(date, rules)) {
    result.closed = true;
    return result;
  }

  // 項目の判定を記録する（問題があるものは items にも入れる）
  const add = (key, label, level, text = "", over = false, short = "") => {
    result.checks[key] = level;
    if (level !== "good") result.items.push({ key, label, level, text, over, short });
  };

  // 足りているかを調べる
  //   足りている → good、あと1人 or △の人も入れば足りる → warn、それ以外 → ng
  const checkMin = (key, label, counter, need) => {
    result.targets[key] = need;
    const ok = count.ok[counter][date];
    if (ok >= need) return add(key, label, "good");
    const short = need - ok;
    const coveredByMaybe = ok + count.maybe[counter][date] >= need;
    const level = short === 1 || coveredByMaybe ? "warn" : "ng";
    add(key, label, level, `${label} ${ok}/${need}人（${coveredByMaybe ? "△を入れれば足りる" : `あと${short}人`}）`, false, `${ok}/${need}人`);
  };

  // 定員：少なすぎと多すぎ（1人多いだけなら warn、2人以上多いなら ng）
  const cap = capacityOf(date, rules);
  if (cap !== null) {
    const ok = count.ok.all[date];
    if (ok > cap) {
      result.targets.capacity = cap;
      const over = ok - cap;
      add("capacity", "定員", over === 1 ? "warn" : "ng", `定員 ${ok}/${cap}人（${over}人多い）`, true, `${ok}/${cap}人`);
    } else {
      checkMin("capacity", "定員", "all", cap);
    }
  }

  // 最低限必要な人数（男性・女性・ベテラン）
  for (const item of MIN_ITEMS) {
    const need = minOf(date, rules, item.rule);
    if (need === null || need === undefined) continue; // この項目はチェックしない
    checkMin(item.key, item.label, item.key, need);
  }

  const levels = Object.values(result.checks);
  result.level = levels.includes("ng") ? "ng" : levels.includes("warn") ? "warn" : levels.length ? "good" : "";
  return result;
}

// ---------------------------------------------------------
// 調整が必要な日を、原因ごとにまとめて表示する（希望の一覧・シフト作成で共通）
//   「ベテランが足りない日（28日）」のように1行にまとめ、押すと日付が並ぶ
//   extra: 日付ではないもの（人ごとの問題など） [{ title, level, lines: [{ who, text }] }]
//   返す値：{ html, count }（count はまとめた行の数）
// ---------------------------------------------------------
const ISSUE_TITLES = {
  capacity: ["定員より少ない日", "定員より多い日"],
  male: ["男性が足りない日"],
  female: ["女性が足りない日"],
  veteran: ["ベテランが足りない日"],
};

function issueGroupsHtml(dates, judged, extra = []) {
  const groups = new Map();
  for (const d of dates) {
    for (const item of judged[d].items) {
      const id = `${item.key}:${item.over ? "over" : "short"}`;
      if (!groups.has(id)) {
        const titles = ISSUE_TITLES[item.key] ?? [item.label];
        groups.set(id, { title: item.over ? titles[1] ?? titles[0] : titles[0], level: "warn", days: [] });
      }
      const g = groups.get(id);
      if (item.level === "ng") g.level = "ng";
      g.days.push({ date: d, level: item.level, short: item.short, text: item.text });
    }
  }
  const dayLabel = (d) => `${formatDate(d)}${isHoliday(d) ? "祝" : ""}`;
  let html = "";
  for (const g of groups.values()) {
    // 下の小さい文字：最初の何日かだけ
    const preview = g.days.slice(0, 4).map((x) => dayLabel(x.date)).join("、") + (g.days.length > 4 ? " …" : "");
    html += `<details class="issue-group">
      <summary><span class="dot ${g.level}"></span><span class="row-main">${escapeHtml(g.title)}<span class="row-sub">${escapeHtml(
        preview
      )}</span></span><span class="row-value">${g.days.length}日</span></summary>
      <div class="issue-days">${g.days
        .map((x) => `<span class="issue-chip ${x.level}" title="${escapeHtml(x.text)}">${dayLabel(x.date)} ${escapeHtml(x.short)}</span>`)
        .join("")}</div>
    </details>`;
  }
  for (const g of extra) {
    if (!g.lines.length) continue;
    const preview = g.lines.slice(0, 3).map((l) => l.who).join("、") + (g.lines.length > 3 ? " …" : "");
    html += `<details class="issue-group">
      <summary><span class="dot ${g.level}"></span><span class="row-main">${escapeHtml(g.title)}<span class="row-sub">${escapeHtml(
        preview
      )}</span></span><span class="row-value">${g.lines.length}件</span></summary>
      <ul class="issue-lines">${g.lines
        .map((l) => `<li><span class="issue-who">${escapeHtml(l.who)}</span>${escapeHtml(l.text)}</li>`)
        .join("")}</ul>
    </details>`;
  }
  return { html, count: groups.size + extra.filter((g) => g.lines.length).length };
}
