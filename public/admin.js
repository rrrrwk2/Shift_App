// =========================================================
// 作成担当用の一覧画面の動き
// =========================================================

const $ = (id) => document.getElementById(id);
const els = {
  content: $("content"),
  periodSelect: $("period-select"),
  summary: $("summary"),
  reloadButton: $("reload-button"),
  grid: $("grid"),
  staffName: $("staff-name"),
  staffAdd: $("staff-add"),
  staffHelp: $("staff-help"),
  staffMessage: $("staff-message"),
  staffList: $("staff-list"),
  remindHint: $("remind-hint"),
  remindLog: $("remind-log"),
  remindButton: $("remind-button"),
  unsubmittedTitle: $("unsubmitted-title"),
  unsubmittedList: $("unsubmitted-list"),
  checkAllLabel: $("check-all-label"),
  checkAll: $("check-all"),
  remindMessage: $("remind-message"),
  lineQuota: $("line-quota"),
  requestsCard: $("requests-card"),
  requestsTitle: $("requests-title"),
  requestsList: $("requests-list"),
  ruleCapacity: $("rule-capacity"),
  ruleVeteran: $("rule-veteran"),
  ruleMale: $("rule-male"),
  ruleFemale: $("rule-female"),
  ruleClosed: $("rule-closed"),
  ruleDates: $("rule-dates"),
  monthCap: $("month-cap"),
  monthCapTitle: $("month-cap-title"),
  monthCapText: $("month-cap-text"),
  monthCapFill: $("month-cap-fill"),
  monthCapMessage: $("month-cap-message"),
  wishPdfButton: $("wish-pdf-button"),
  pdfMessage: $("pdf-message"),
  printSheet: $("print-sheet"),
  ruleDateAdd: $("rule-date-add"),
  rulesSave: $("rules-save"),
  rulesMessage: $("rules-message"),
  issuesCard: $("issues-card"),
  issuesTitle: $("issues-title"),
  issuesList: $("issues-list"),
  adminList: $("admin-list"),
  adminInvite: $("admin-invite"),
  adminMessage: $("admin-message"),
  codeDialog: $("code-dialog"),
  noteDialog: $("note-dialog"),
  noteTitle: $("note-title"),
  noteBody: $("note-body"),
  noteClose: $("note-close"),
  codeTitle: $("code-title"),
  codeValue: $("code-value"),
  codeMessage: $("code-message"),
  codeCopy: $("code-copy"),
  codeCopyResult: $("code-copy-result"),
  codeClose: $("code-close"),
};

init();

async function init() {
  els.periodSelect.addEventListener("change", load);
  els.reloadButton.addEventListener("click", load);
  els.staffAdd.addEventListener("click", onAddStaff);
  els.remindButton.addEventListener("click", onRemindNow);
  els.rulesSave.addEventListener("click", onSaveRules);
  els.wishPdfButton.addEventListener("click", () => {
    if (!gridData) return;
    els.pdfMessage.textContent = "";
    const { period, staff, subs, rules } = gridData;
    return withPdfButton(
      els.wishPdfButton,
      async () => {
        renderWishSheet(els.printSheet, { period, staff, subs, rules });
        await downloadSheetPdf(els.printSheet, `シフト希望_${formatPeriod(period)}.pdf`);
      },
      (message) => (els.pdfMessage.textContent = message)
    );
  });
  els.ruleDateAdd.addEventListener("click", () => {
    els.ruleDates.append(dateRuleRow("", {}));
    els.ruleDates.lastElementChild.querySelector("input[type=date]").focus();
  });
  els.monthCapFill.addEventListener("click", onFillMonthCap);
  els.monthCapText.addEventListener("keydown", (e) => {
    if (e.key === "Enter") onFillMonthCap();
  });
  els.monthCap.addEventListener("input", (e) => {
    if (e.target.matches("input[data-date]")) markMonthCapDay(e.target);
  });
  els.ruleDates.addEventListener("click", (e) => {
    if (e.target.closest(".date-rule-remove")) e.target.closest("li").remove();
  });
  els.grid.addEventListener("click", onGridClick);
  els.noteClose.addEventListener("click", () => els.noteDialog.close());
  els.adminInvite.addEventListener("click", onInviteAdmin);
  els.codeCopy.addEventListener("click", copyCodeMessage);
  els.codeClose.addEventListener("click", () => els.codeDialog.close());
  els.checkAll.addEventListener("change", () => {
    for (const box of checkableBoxes()) box.checked = els.checkAll.checked;
    updateRemindButton();
  });
  els.staffName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") onAddStaff();
  });

  // LINEでログインして、管理者だと確認できたら読み込む（admin-auth.js）
  await adminLogin(async () => {
    // 作成担当の画面は「来月」を最初に選んでおく（11月に開いたら12月）
    const periods = await api("/api/periods");
    fillPeriodSelect(els.periodSelect, { ...periods, initial: periods.next ?? periods.initial });
    await load();
  });
}

function handleError(err) {
  if (err instanceof AuthError || err.status === 403) {
    handleAuthError(err); // 本人確認が切れた・管理者でなくなった（admin-auth.js）
  } else {
    els.summary.textContent = err.message;
  }
}

// ---------------------------------------------------------
// データを読み込んで表と名簿を描く
// ---------------------------------------------------------
async function load() {
  const period = els.periodSelect.value;
  try {
    const data = await adminApi(`/api/admin/submissions?period=${period}`);
    drafts = new Set(data.drafts ?? []);
    const subs = new Map(data.submissions.map((s) => [s.staff_id, s]));
    // ヘルプの人は希望を出さないので、希望の一覧には出さない（出してくれた場合だけ出す）
    const wishStaff = data.staff.filter((p) => !p.is_help || subs.has(p.id));
    gridData = { period, staff: wishStaff, subs, rules: data.rules };
    renderGrid(period, wishStaff, data.submissions, data.period_info, data.rules);
    renderRulesForm(data.rules);
    renderRequests(data.change_requests);
    renderReminders(data);
    loadLineQuota(); // 待たずに裏で読み込む（LINEに問い合わせるので少し時間がかかる）
    renderStaffList(data.staff);
    renderAdmins((await adminApi("/api/admin/admins")).admins);
  } catch (err) {
    handleError(err);
  }
}

// 表の名前・備考をタップしたとき
function onGridClick(e) {
  if (!gridData) return;
  const edit = e.target.closest("[data-edit-staff]");
  if (edit) {
    const person = gridData.staff.find((p) => p.id === Number(edit.dataset.editStaff));
    const { period, rules } = gridData;
    const closedDates = new Set(
      Array.from({ length: daysInMonth(period) }, (_, i) => toDate(period, i + 1)).filter((d) => isClosedDay(d, rules))
    );
    const onSaved = async (message) => {
      await load();
      els.summary.textContent = `${message} ・ ${els.summary.textContent}`;
    };
    openWishEditor(person, period, gridData.subs.get(person.id) ?? null, onSaved, closedDates);
    return;
  }
  const note = e.target.closest("[data-note-staff]");
  if (note) {
    const id = Number(note.dataset.noteStaff);
    const person = gridData.staff.find((p) => p.id === id);
    els.noteTitle.textContent = `${person.name} さんの備考`;
    els.noteBody.textContent = gridData.subs.get(id)?.note ?? "";
    els.noteDialog.showModal();
  }
}

// 下書きだけ保存して、まだ提出していない人（staff_id の集まり）
let drafts = new Set();
// 今表示している一覧のデータ（{ period, staff, subs: Map(staff_id → 希望) }）
let gridData = null;

function renderGrid(period, staff, submissions, periodInfo, rules) {
  const total = daysInMonth(period);
  const dates = Array.from({ length: total }, (_, i) => toDate(period, i + 1));

  // staff_id → 提出内容 の対応表を作る
  const byStaff = new Map(submissions.map((s) => [s.staff_id, s]));

  // 日ごとに ○△ の人数を、全体・男性・女性・ベテランに分けて数える
  //   count.ok.all["2026-12-03"]     → その日に○の人の数
  //   count.ok.veteran["2026-12-03"] → そのうちベテランの数
  const zero = () => Object.fromEntries(dates.map((d) => [d, 0]));
  const newCounter = () => ({ all: zero(), male: zero(), female: zero(), veteran: zero() });
  const count = { ok: newCounter(), maybe: newCounter() };

  // 定休日（グレーにする。希望が残っていても人数には数えない）
  const closed = new Set(dates.filter((d) => isClosedDay(d, rules)));

  // ---- 1人1行（先に数えてから見出しを作るので、行は別にためておく） ----
  let body = "<tbody>";
  let submittedCount = 0;
  for (const person of staff) {
    const sub = byStaff.get(person.id);
    if (sub) submittedCount++;
    const dayMap = new Map((sub?.days ?? []).map((d) => [d.date, d]));

    // 名前をタップすると、希望を代わりに入力・修正できる（wish-editor.js）
    body += `<tr class="${sub ? "" : "unsubmitted"}"><td class="name"><button type="button" class="name-link" data-edit-staff="${
      person.id
    }" title="希望を入力・修正">${escapeHtml(person.name)}</button></td>`;
    body += `<td>${GENDER_SHORT[person.gender] ?? "-"}</td>`;
    body += `<td class="${person.level === "veteran" ? "level-veteran" : ""}">${LEVEL_SHORT[person.level] ?? "-"}</td>`;
    body += `<td>${sub ? weeklyText(sub) : drafts.has(person.id) ? "下書き中" : "未提出"}</td>`;
    body += `<td>${sub ? escapeHtml(formatRange(sub.default_start, sub.default_end) || "-") : ""}</td>`;
    for (const date of dates) {
      const d = dayMap.get(date);
      if (closed.has(date)) {
        body += `<td class="closed">${d ? (d.status === "ok" ? "○" : "△") : ""}</td>`;
        continue;
      }
      if (!d) {
        body += "<td></td>";
        continue;
      }
      const c = count[d.status]; // ○なら count.ok、△なら count.maybe
      c.all[date]++;
      if (person.gender === "male") c.male[date]++;
      if (person.gender === "female") c.female[date]++;
      if (person.level === "veteran") c.veteran[date]++;
      const mark = d.status === "ok" ? "○" : "△";
      // その日だけの時間がなければ、その人の基本の時間を出す（全員が同じ形で並ぶように）
      const time = shortRange(d.start_time || sub.default_start, d.end_time || sub.default_end);
      body += `<td class="${d.status}">${mark}${
        time ? `<span class="time">${escapeHtml(time)}</span>` : ""
      }</td>`;
    }
    // 備考は長いと表がくずれるので1行に省略し、タップで全文を出す
    body += sub?.note
      ? `<td class="note" data-note-staff="${person.id}" title="${escapeHtml(sub.note)}">${escapeHtml(sub.note)}</td>`
      : "<td class='note'></td>";
    // 更新日時（管理者が代わりに入力したものは「代理」と付ける）
    body += `<td>${sub ? escapeHtml(formatUpdated(sub.updated_at)) : ""}${
      sub?.entered_by
        ? `<span class="proxy-badge" title="代理入力：${escapeHtml(sub.entered_by)}">代理</span>`
        : ""
    }</td></tr>`;
  }
  body += "</tbody>";

  // ---- ルールの判定（日ごと） ----
  const judged = Object.fromEntries(dates.map((date) => [date, judgeDay(date, count, rules)]));

  // ---- 見出し（調整が必要な日は色をつける。祝日は「祝」と表示） ----
  let head =
    "<thead><tr><th class='name'>名前</th><th>性別</th><th>レベル</th><th>週の希望</th><th>基本の時間</th>";
  for (const date of dates) head += dayHeaderCell(date, judged[date]);
  head += "<th>備考</th><th>更新</th></tr></thead>";

  // ---- 合計（日ごとの人数） ----
  //   ruleKey を渡した行は、その項目（定員・男性・女性・ベテラン）の判定で色をつける
  //   → どの行が色付きかを見れば、何が原因かが分かる
  const footRow = (label, values, cls = "", ruleKey = null) => {
    let row = `<tr class="${cls}"><td class='name'>${label}</td><td colspan='4'></td>`;
    for (const date of dates) {
      const level = judged[date].closed ? "closed" : ruleKey ? judged[date].checks[ruleKey] ?? "" : "";
      const target = ruleKey ? judged[date].targets[ruleKey] : null;
      const text = values[date] || (target != null ? "0" : "");
      row += `<td class="${level}">${text}${
        target != null ? `<span class="target">/${target}</span>` : ""
      }</td>`;
    }
    return row + "<td colspan='2'></td></tr>";
  };
  let foot = "<tfoot>";
  foot += footRow("○の人数（定員）", count.ok.all, "", "capacity");
  foot += footRow("　うち男性", count.ok.male, "sub-count", "male");
  foot += footRow("　うち女性", count.ok.female, "sub-count", "female");
  foot += footRow("　うちベテラン", count.ok.veteran, "sub-count", "veteran");
  foot += footRow("△の人数", count.maybe.all);
  foot += footRow("　うち男性", count.maybe.male, "sub-count");
  foot += footRow("　うち女性", count.maybe.female, "sub-count");
  foot += footRow("　うちベテラン", count.maybe.veteran, "sub-count");
  foot += "</tfoot>";

  els.grid.innerHTML = head + body + foot;
  renderIssues(dates, judged);

  const deadline = periodInfo.open
    ? `提出期限 ${periodInfo.deadline}まで`
    : `提出期限 ${periodInfo.deadline}（締切済み）`;
  const noGender = staff.filter((p) => !p.gender).length;
  const noLevel = staff.filter((p) => !p.level).length;
  els.summary.textContent =
    `${formatPeriod(period)}：提出済み ${submittedCount} / ${staff.length}人 ・ ${deadline}` +
    (noGender ? ` ・ 性別未設定 ${noGender}人` : "") +
    (noLevel ? ` ・ レベル未設定 ${noLevel}人` : "");
}

// 調整が必要な日を、原因ごとに色のついたラベルで一覧にする（スマホでも分かるように）
function renderIssues(dates, judged) {
  const bad = dates.filter((d) => judged[d].items.length);
  els.issuesCard.hidden = bad.length === 0;
  els.issuesTitle.textContent = `調整が必要な日（${bad.length}日）`;
  els.issuesList.innerHTML = bad
    .map(
      (d) =>
        `<li><span class="issue-date">${formatDate(d)}${isHoliday(d) ? "祝" : ""}</span>${judged[d].items
          .map((i) => `<span class="issue-chip ${i.level}">${escapeHtml(i.text)}</span>`)
          .join("")}</li>`
    )
    .join("");
}

// ---------------------------------------------------------
// ルールの設定欄
// ---------------------------------------------------------
let currentRules = null;

// 定員の入力欄：月〜日・祝の順に並べる
const CAPACITY_FIELDS = [
  ["1", "月"], ["2", "火"], ["3", "水"], ["4", "木"], ["5", "金"], ["6", "土"], ["0", "日"], ["holiday", "祝"],
];

function renderRulesForm(rules) {
  currentRules = rules;
  els.ruleCapacity.innerHTML = CAPACITY_FIELDS.map(
    ([key, label]) =>
      `<label class="${key === "0" || key === "holiday" ? "sun" : key === "6" ? "sat" : ""}">${label}<input type="number" min="0" max="99" inputmode="numeric" data-key="${key}" value="${
        rules.capacity?.[key] ?? ""
      }" />人</label>`
  ).join("");
  els.ruleVeteran.value = rules.min_veteran ?? "";
  els.ruleMale.value = rules.min_male ?? "";
  els.ruleFemale.value = rules.min_female ?? "";
  els.ruleClosed.innerHTML = WEEKDAYS.map(
    (w, i) =>
      `<label class="check-row"><input type="checkbox" value="${i}" ${
        rules.closed_weekdays.includes(i) ? "checked" : ""
      } />${w}</label>`
  ).join("");

  renderMonthCap(rules);

  // 特定の日だけの最低人数（日付の順に並べる。人数・休みだけの日は「日ごとの定員」のほうで見る）
  els.ruleDates.innerHTML = "";
  const overrides = rules.date_overrides ?? {};
  for (const date of Object.keys(overrides).sort()) {
    if (DATE_RULE_FIELDS.some(([field]) => overrides[date][field] != null)) {
      els.ruleDates.append(dateRuleRow(date, overrides[date]));
    }
  }
}

// ---------------------------------------------------------
// 日ごとの定員（上で選んでいる月のカレンダーに、1日ずつ人数を入れる）
//   空欄 … いつもの曜日（祝日）の人数。0 … お店の休み
//   保存すると、特定の日の設定（date_overrides）の capacity / closed として保存する
// ---------------------------------------------------------

// 毎週の定休日の曜日か（その日だけの設定は見ない）
function weeklyClosed(date, closedWeekdays) {
  return closedWeekdays.includes(weekdayOf(date));
}

// その日のいつもの定員（曜日・祝日の人数）。capacity は { "0": 3, …, holiday: 3 }
function usualCapacity(date, capacity) {
  return capacity?.[isHoliday(date) ? "holiday" : String(weekdayOf(date))] ?? null;
}

function renderMonthCap(rules) {
  const period = els.periodSelect.value;
  els.monthCapTitle.textContent = `日ごとの定員（${formatPeriod(period)}）`;
  els.monthCapMessage.textContent = "";
  let html = WEEKDAYS.map((w, i) => `<div class="head${i === 0 ? " sun" : i === 6 ? " sat" : ""}">${w}</div>`).join("");
  html += "<div></div>".repeat(firstWeekday(period));
  for (let day = 1; day <= daysInMonth(period); day++) {
    const date = toDate(period, day);
    const special = specialOf(date, rules);
    const value = special?.closed ? 0 : special?.capacity ?? "";
    const usual = weeklyClosed(date, rules.closed_weekdays) ? "休" : usualCapacity(date, rules.capacity) ?? "";
    const wd = weekdayOf(date);
    const cls = wd === 0 || isHoliday(date) ? "sun" : wd === 6 ? "sat" : "";
    html += `<label class="day ${cls}"><span class="num">${day}</span><input type="number" min="0" max="99" inputmode="numeric" data-date="${date}" value="${value}" placeholder="${usual}" aria-label="${formatDate(date)}の定員" /></label>`;
  }
  els.monthCap.innerHTML = html;
  for (const input of els.monthCap.querySelectorAll("input[data-date]")) markMonthCapDay(input);
}

// 0（休み）の日はグレー、いつも（うすい数字）と違う人数の日は枠に色をつける
function markMonthCapDay(input) {
  const day = input.closest(".day");
  day.classList.toggle("closed", input.value === "0");
  day.classList.toggle("changed", input.value !== "" && input.value !== "0" && input.value !== input.placeholder);
}

// 「0 0 0 4 4 5 …」のような1日から順の人数を、カレンダーにまとめて入れる
function onFillMonthCap() {
  const period = els.periodSelect.value;
  const days = daysInMonth(period);
  const text = els.monthCapText.value.normalize("NFKC").trim();
  const setMessage = (message, type) => {
    els.monthCapMessage.textContent = message;
    els.monthCapMessage.className = `message ${type}`;
  };
  if (!text) return setMessage("人数を1日から順に入れてください", "error");
  // 区切りは空白・タブ・カンマ・改行。「休」は0、「-」は空欄（いつもの人数）
  const tokens = text.split(/[\s,、]+/).filter(Boolean);
  const values = [];
  for (const token of tokens) {
    if (/^\d{1,2}$/.test(token)) values.push(String(Number(token)));
    else if (token === "休") values.push("0");
    else if (/^[-ー]$/.test(token)) values.push("");
    else return setMessage(`「${token}」は人数として読めません（数字か「休」で入れてください）`, "error");
  }
  if (values.length !== days) {
    return setMessage(`${formatPeriod(period)}は${days}日まであるので、${days}個入れてください（いまは${values.length}個）`, "error");
  }
  els.monthCap.querySelectorAll("input[data-date]").forEach((input, i) => {
    input.value = values[i];
    markMonthCapDay(input);
  });
  setMessage("カレンダーに入れました。まちがいがないか見て、下の「保存」を押してください", "success");
}

// 保存する「特定の日の設定」を作る（日ごとの定員 ＋ 特定の日だけの最低人数）
//   いつもの曜日の人数と同じ日は保存しない（表の「＊」が、本当にいつもと違う日だけに付くように）
function buildDateOverrides(num, closedWeekdays, capacity) {
  const blank = (date) => ({ closed: weeklyClosed(date, closedWeekdays), capacity: null, min_veteran: null, min_male: null, min_female: null });
  const result = {};
  // ほかの月の人数・休みは今のまま（最低人数は、下の一覧の内容で入れ直す）
  for (const [date, rule] of Object.entries(currentRules.date_overrides ?? {})) {
    result[date] = { ...blank(date), closed: !!rule.closed, capacity: rule.capacity ?? null };
  }
  // 表示している月の日ごとの定員
  for (const input of els.monthCap.querySelectorAll("input[data-date]")) {
    const date = input.dataset.date;
    const value = num(input);
    const rule = result[date] ?? blank(date);
    const usual = !weeklyClosed(date, closedWeekdays) && value === usualCapacity(date, capacity);
    if (value === 0) Object.assign(rule, { closed: true, capacity: null });
    else if (value !== null && !usual) Object.assign(rule, { closed: false, capacity: value });
    else Object.assign(rule, { closed: weeklyClosed(date, closedWeekdays), capacity: null });
    result[date] = rule;
  }
  // 特定の日だけの最低人数
  for (const [date, mins] of Object.entries(readDateRules(num))) {
    result[date] = { ...(result[date] ?? blank(date)), ...mins };
  }
  // 何も変えていない日（人数の設定がなく、休みかどうかもいつもの曜日どおり）は保存しない
  for (const [date, rule] of Object.entries(result)) {
    const none = ["capacity", ...DATE_RULE_FIELDS.map(([field]) => field)].every((f) => rule[f] == null);
    if (none && rule.closed === weeklyClosed(date, closedWeekdays)) delete result[date];
  }
  return result;
}

// 特定の日の最低人数の1行（日付・ベテラン・男性・女性・削除）
const DATE_RULE_FIELDS = [
  ["min_veteran", "ベテラン", "人以上"],
  ["min_male", "男性", "人以上"],
  ["min_female", "女性", "人以上"],
];

function dateRuleRow(date, rule) {
  const li = document.createElement("li");
  li.innerHTML = `
    <input type="date" aria-label="日付" />
    ${DATE_RULE_FIELDS.map(
      ([field, label, unit]) =>
        `<label>${label}<input type="number" min="0" max="99" inputmode="numeric" data-field="${field}" />${unit}</label>`
    ).join("")}
    <button type="button" class="date-rule-remove danger-outline">削除</button>`;
  li.querySelector("input[type=date]").value = date;
  for (const [field] of DATE_RULE_FIELDS) li.querySelector(`[data-field="${field}"]`).value = rule[field] ?? "";
  return li;
}

// 特定の日の最低人数を、{ "2026-12-24": { min_veteran: 2, ... } } の形にまとめる
function readDateRules(num) {
  const result = {};
  for (const li of els.ruleDates.children) {
    const date = li.querySelector("input[type=date]").value;
    const rule = {};
    for (const [field] of DATE_RULE_FIELDS) rule[field] = num(li.querySelector(`[data-field="${field}"]`));
    const empty = DATE_RULE_FIELDS.every(([field]) => rule[field] === null);
    if (!date) {
      if (empty) continue; // 何も入れていない行は無視する
      throw new Error("「特定の日だけの最低人数」で日付が入っていない行があります");
    }
    if (result[date]) throw new Error(`「特定の日だけの最低人数」で ${formatDate(date)} が2つあります`);
    if (!empty) result[date] = rule;
  }
  return result;
}

async function onSaveRules() {
  const num = (input) => (input.value === "" ? null : Number(input.value));
  const capacity = Object.fromEntries(
    [...els.ruleCapacity.querySelectorAll("input")].map((input) => [input.dataset.key, num(input)])
  );
  const closedWeekdays = [...els.ruleClosed.querySelectorAll("input:checked")].map((b) => Number(b.value));
  let dateOverrides;
  try {
    dateOverrides = buildDateOverrides(num, closedWeekdays, capacity);
  } catch (err) {
    setRulesMessage(err.message, "error");
    return;
  }
  const body = {
    capacity,
    min_veteran: num(els.ruleVeteran),
    min_male: num(els.ruleMale),
    min_female: num(els.ruleFemale),
    closed_weekdays: closedWeekdays,
    date_overrides: dateOverrides,
  };
  els.rulesSave.disabled = true;
  try {
    await adminApi("/api/admin/rules", { method: "POST", body });
    await load();
    setRulesMessage("保存しました", "success");
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setRulesMessage(err.message, "error");
  } finally {
    els.rulesSave.disabled = false;
  }
}

function setRulesMessage(text, type = "") {
  els.rulesMessage.textContent = text;
  els.rulesMessage.className = "message" + (type ? ` ${type}` : "");
}

// ---------------------------------------------------------
// 提出のお願い（LINEでのリマインド）
// ---------------------------------------------------------
const REMIND_LABELS = { "3days": "自動（3日前）", "1day": "自動（前日）", manual: "手動" };

// 送れる状態か（設定済み・締切前）を覚えておく
let remindAvailable = false;

function renderReminders(data) {
  // ---- 送信記録 ----
  els.remindLog.innerHTML = data.reminders.length
    ? data.reminders
        .map(
          (r) =>
            `<li><span>${escapeHtml(formatUpdated(r.sent_at))}</span><span>${
              REMIND_LABELS[r.kind] ?? r.kind
            }</span><span>${r.recipients}人に送信</span></li>`
        )
        .join("")
    : "<li class='hint' style='margin:0'>この月はまだ送っていません</li>";

  // ---- 未提出の人の一覧（チェックを付けて送る） ----
  const submitted = new Set(data.submissions.map((s) => s.staff_id));
  // ヘルプの人には提出のお願いを送らない
  const unsubmitted = data.staff.filter((p) => !p.is_help && !submitted.has(p.id));
  remindAvailable = data.period_info.open && data.reminder_ready;

  els.unsubmittedTitle.textContent = `未提出の人（${unsubmitted.length}人）`;
  els.unsubmittedList.innerHTML = "";
  if (unsubmitted.length === 0) {
    els.unsubmittedList.innerHTML = "<li class='hint' style='margin:0'>全員提出済みです</li>";
  }
  for (const person of unsubmitted) {
    const li = document.createElement("li");
    const label = document.createElement("label");
    label.className = "check-row";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = person.id;
    // LINE連携していない人には送れないので、チェックできないようにする
    box.disabled = !person.linked || !remindAvailable;
    box.addEventListener("change", updateRemindButton);
    const name = document.createElement("span");
    name.textContent = person.name + (drafts.has(person.id) ? "（下書き中）" : "");
    label.append(box, name);
    if (!person.linked) {
      const note = document.createElement("span");
      note.className = "hint";
      note.style.margin = "0";
      note.textContent = "（LINE未連携のため送れません）";
      label.append(note);
    }
    li.append(label);
    els.unsubmittedList.append(li);
  }

  els.checkAll.checked = false;
  els.checkAllLabel.hidden = checkableBoxes().length === 0;
  updateRemindButton();

  if (!data.reminder_ready) {
    setRemindMessage("LINEで送るための設定（LINE_MESSAGING_TOKEN）がまだのため、送信できません", "error");
  } else if (!data.period_info.open) {
    setRemindMessage("この月は締め切り済みです");
  } else {
    setRemindMessage("");
  }
}

// チェックできる（＝送れる）チェックボックス
function checkableBoxes() {
  return [...els.unsubmittedList.querySelectorAll("input[type=checkbox]:not(:disabled)")];
}

// チェックした人数に合わせてボタンの表示を変える
function updateRemindButton() {
  const count = checkableBoxes().filter((b) => b.checked).length;
  els.remindButton.textContent = count ? `選んだ${count}人に送る` : "選んだ人に送る";
  els.remindButton.disabled = !remindAvailable || count === 0;
}

async function onRemindNow() {
  const period = els.periodSelect.value;
  const staffIds = checkableBoxes()
    .filter((b) => b.checked)
    .map((b) => Number(b.value));
  if (staffIds.length === 0) return;
  if (!confirm(`選んだ${staffIds.length}人に、LINEで${formatPeriod(period)}分の提出のお願いを送ります。よろしいですか？`)) {
    return;
  }
  els.remindButton.disabled = true;
  try {
    const res = await adminApi("/api/admin/remind", {
      method: "POST",
      body: { period, staff_ids: staffIds },
    });
    await load();
    setRemindMessage(`${res.recipients}人に送りました`, "success");
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setRemindMessage(err.message, "error");
    updateRemindButton();
  }
}

// 今月のLINEの送信数（無料プランは月200通まで）
async function loadLineQuota() {
  try {
    const q = await adminApi("/api/admin/line-quota");
    if (!q.ready) {
      els.lineQuota.textContent = "";
      return;
    }
    if (q.error) {
      els.lineQuota.textContent = `今月のLINE送信数：${q.error}`;
      return;
    }
    const limit = q.limit ? ` / ${q.limit}通` : "通";
    const left = q.limit ? q.limit - q.used : null;
    els.lineQuota.textContent =
      `今月のLINE送信数：${q.used}${limit}` + (left !== null && left < 30 ? `（残り${left}通。足りなくなると送れなくなります）` : "");
    els.lineQuota.classList.toggle("status-alert", left !== null && left < 30);
  } catch {
    els.lineQuota.textContent = "";
  }
}

function setRemindMessage(text, type = "") {
  els.remindMessage.textContent = text;
  els.remindMessage.className = "message" + (type ? ` ${type}` : "");
}

// ---------------------------------------------------------
// 変更の申請
// ---------------------------------------------------------
function renderRequests(requests) {
  const openCount = requests.filter((r) => r.status === "open").length;
  els.requestsCard.hidden = requests.length === 0;
  els.requestsTitle.textContent = `変更の申請（未対応 ${openCount}件）`;
  els.requestsList.innerHTML = "";

  for (const r of requests) {
    const li = document.createElement("li");
    const done = r.status === "done";
    li.innerHTML = `
      <div class="request-head">
        <span class="${done ? "status-done" : "status-open"}">${done ? "対応済み" : "未対応"}</span>
        <strong>${escapeHtml(r.name)}</strong>
        <span class="hint" style="margin:0">${escapeHtml(formatUpdated(r.created_at))}</span>
      </div>
      <div class="request-body">${escapeHtml(r.message)}</div>
    `;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = done ? "未対応に戻す" : "対応済みにする";
    button.style.marginTop = "8px";
    button.addEventListener("click", () => setRequestStatus(r.id, done ? "open" : "done"));
    li.append(button);
    els.requestsList.append(li);
  }
}

async function setRequestStatus(id, status) {
  try {
    await adminApi("/api/admin/change-request/status", {
      method: "POST",
      body: { id, status },
    });
    await load();
  } catch (err) {
    handleError(err);
  }
}

// ---------------------------------------------------------
// スタッフの登録・削除
// ---------------------------------------------------------
function renderStaffList(staff) {
  els.staffList.innerHTML = "";
  for (const person of staff) {
    const li = document.createElement("li");
    li.dataset.id = person.id;

    // ドラッグするときにつかむところ
    const handle = document.createElement("span");
    handle.className = "drag-handle";
    handle.textContent = "⋮⋮";
    handle.title = "ドラッグして並び替え";
    handle.hidden = typeof Sortable === "undefined"; // 部品が読み込めなかったときは出さない

    // 名前と、どのLINEアカウントと結びついているか
    const info = document.createElement("div");
    const name = document.createElement("div");
    name.textContent = person.name;
    if (person.is_help) {
      const badge = document.createElement("span");
      badge.className = "help-badge";
      badge.textContent = "ヘルプ";
      name.append(" ", badge);
    }
    const line = document.createElement("div");
    line.className = "hint";
    line.style.margin = "0";
    if (person.linked) {
      line.textContent = `LINE連携済み：${person.line_name || "（表示名なし）"}`;
    } else if (person.invite_expires_at) {
      line.textContent = `招待中（${formatUpdated(person.invite_expires_at)}まで有効）`;
    } else {
      line.textContent = "LINE未連携";
    }
    info.append(name, line);

    const buttons = document.createElement("div");
    buttons.style.display = "flex";
    buttons.style.gap = "6px";

    // 性別（日ごとの男女の人数に使う。スタッフ側の画面には出ない）
    const gender = document.createElement("select");
    gender.className = "gender-select";
    gender.setAttribute("aria-label", `${person.name} さんの性別`);
    gender.innerHTML =
      '<option value="">性別</option><option value="male">男性</option><option value="female">女性</option>';
    gender.value = person.gender ?? "";
    gender.addEventListener("change", () => onChangeGender(person, gender.value || null));
    buttons.append(gender);

    // レベル（ベテランが少ない日を見つけるため。スタッフ側の画面には出ない）
    const level = document.createElement("select");
    level.className = "gender-select";
    level.setAttribute("aria-label", `${person.name} さんのレベル`);
    level.innerHTML =
      '<option value="">レベル</option><option value="new">新人</option><option value="regular">通常</option><option value="veteran">ベテラン</option>';
    level.value = person.level ?? "";
    level.addEventListener("change", () => onChangeLevel(person, level.value || null));
    buttons.append(level);

    // ヘルプ（ほかの店などから応援に来る人）かどうか。シフト表では通常の人の下に分けて出す
    const kind = document.createElement("select");
    kind.className = "gender-select";
    kind.setAttribute("aria-label", `${person.name} さんの区分`);
    kind.innerHTML = '<option value="0">通常</option><option value="1">ヘルプ</option>';
    kind.value = person.is_help ? "1" : "0";
    kind.addEventListener("change", () => onChangeHelp(person, kind.value === "1"));
    buttons.append(kind);
    if (person.linked) {
      const unlink = document.createElement("button");
      unlink.type = "button";
      unlink.textContent = "連携を解除";
      unlink.addEventListener("click", () => onUnlinkStaff(person));
      buttons.append(unlink);
    } else {
      // まだLINE連携していない人には、招待コードを発行して本人に渡す
      const invite = document.createElement("button");
      invite.type = "button";
      invite.textContent = person.invite_expires_at ? "招待コードを再発行" : "招待コード";
      invite.addEventListener("click", () => onInviteStaff(person));
      buttons.append(invite);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "外す";
    remove.addEventListener("click", () => onRemoveStaff(person));
    buttons.append(remove);
    const erase = document.createElement("button");
    erase.type = "button";
    erase.className = "danger-outline";
    erase.textContent = "完全に削除";
    erase.addEventListener("click", () => onDeleteStaff(person));
    buttons.append(erase);

    li.append(handle, info, buttons);
    els.staffList.append(li);
  }
  setupSortable();
}

// ---------------------------------------------------------
// ドラッグで並び替える
// ---------------------------------------------------------
let sortable = null;

function setupSortable() {
  if (sortable || typeof Sortable === "undefined") return; // 準備は最初の1回だけ
  sortable = Sortable.create(els.staffList, {
    handle: ".drag-handle", // 「⋮⋮」をつかんだときだけ動かせる（ボタンを押し間違えないように）
    animation: 150,
    forceFallback: true, // パソコンでもスマホでも同じ動き方にする
    onEnd: async (event) => {
      if (event.oldIndex === event.newIndex) return; // 動いていない
      const ids = [...els.staffList.children].map((li) => Number(li.dataset.id));
      try {
        await adminApi("/api/admin/staff/order", { method: "POST", body: { ids } });
        setStaffMessage("並び順を保存しました", "success");
        await load(); // 一覧表も新しい順番で描き直す
      } catch (err) {
        if (err instanceof AuthError) handleError(err);
        else setStaffMessage(err.message, "error");
        await load(); // 保存できなかったら元の順番に戻す
      }
    },
  });
}

// 性別を保存して、一覧表の人数を数え直す
async function onChangeGender(person, gender) {
  try {
    await adminApi("/api/admin/staff/gender", { method: "POST", body: { id: person.id, gender } });
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

// レベルを保存して、一覧表を数え直す
async function onChangeLevel(person, level) {
  try {
    await adminApi("/api/admin/staff/level", { method: "POST", body: { id: person.id, level } });
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

// ---------------------------------------------------------
// 招待コード（スタッフ用・管理者用）
//   コードはこの画面で1回だけ表示する（サーバーには元に戻せない形でしか保存していない）
// ---------------------------------------------------------
async function onInviteStaff(person) {
  try {
    const res = await adminApi("/api/admin/staff/invite", { method: "POST", body: { id: person.id } });
    showCode(
      `${person.name} さんの招待コード`,
      res.code,
      `シフト提出の招待コードです。\n${res.code}\n公式アカウントのメニューから「シフト提出」を開いて、このコードを入れてください（${res.days}日間有効・1回だけ使えます）。\nこのコードは他の人に見せないでください。`
    );
    await load();
  } catch (err) {
    if (err instanceof AuthError || err.status === 403) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

async function onInviteAdmin() {
  if (!confirm("管理者の招待コードを発行します。このコードを使った人は、全員の希望やシフトを見られる管理者になります。よろしいですか？")) {
    return;
  }
  try {
    const res = await adminApi("/api/admin/admins/invite", { method: "POST" });
    showCode(
      "管理者の招待コード",
      res.code,
      `シフトアプリの管理者の招待コードです。\n${res.code}\n${location.origin}/admin を開いてLINEでログインし、このコードを入れてください（${res.hours}時間有効・1回だけ使えます）。\nこのコードは他の人に見せないでください。`
    );
  } catch (err) {
    if (err instanceof AuthError || err.status === 403) handleError(err);
    else setAdminMessage(err.message, "error");
  }
}

function showCode(title, code, message) {
  els.codeTitle.textContent = title;
  els.codeValue.textContent = code;
  els.codeMessage.value = message;
  els.codeCopyResult.textContent = "";
  els.codeDialog.showModal();
}

async function copyCodeMessage() {
  try {
    await navigator.clipboard.writeText(els.codeMessage.value);
    els.codeCopyResult.textContent = "コピーしました。本人にだけ、個別のトークで送ってください。";
  } catch {
    els.codeMessage.select(); // コピーできない環境では、文字を選んだ状態にする
    els.codeCopyResult.textContent = "コピーできなかったので、選んだ状態にしました。長押しでコピーしてください。";
  }
}

// 1人分のデータを完全に削除する（名前をもう一度入力して確認）
async function onDeleteStaff(person) {
  const typed = prompt(
    `${person.name} さんの名前・希望・シフト・申請をすべて削除します。元に戻せません。\n本当に削除する場合は、名前「${person.name}」を入力してください。`
  );
  if (typed === null) return;
  if (typed.trim() !== person.name) {
    setStaffMessage("名前が一致しなかったので、削除しませんでした", "error");
    return;
  }
  try {
    await adminApi("/api/admin/staff/delete", { method: "POST", body: { id: person.id } });
    setStaffMessage(`${person.name} さんのデータを削除しました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError || err.status === 403) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

// ---------------------------------------------------------
// 管理者の一覧
// ---------------------------------------------------------
function renderAdmins(admins) {
  els.adminList.innerHTML = "";
  for (const a of admins) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    info.innerHTML = `<div>${escapeHtml(a.name)}${a.is_me ? "（あなた）" : ""}</div><div class="hint" style="margin:0">${escapeHtml(
      formatUpdated(a.added_at)
    )} に登録</div>`;
    li.append(info);
    if (!a.is_me) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "管理者から外す";
      remove.addEventListener("click", () => onRemoveAdmin(a));
      li.append(remove);
    }
    els.adminList.append(li);
  }
}

async function onRemoveAdmin(a) {
  if (!confirm(`${a.name} さんを管理者から外しますか？（この画面に入れなくなります）`)) return;
  try {
    await adminApi("/api/admin/admins/remove", { method: "POST", body: { line_user_id: a.line_user_id } });
    setAdminMessage(`${a.name} さんを管理者から外しました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError || err.status === 403) handleError(err);
    else setAdminMessage(err.message, "error");
  }
}

function setAdminMessage(text, type = "") {
  els.adminMessage.textContent = text;
  els.adminMessage.className = "message" + (type ? ` ${type}` : "");
}

// 間違ったLINEアカウントと結びついたときに解除する
async function onUnlinkStaff(person) {
  if (
    !confirm(
      `${person.name} さんとLINE「${person.line_name || ""}」の連携を解除しますか？（解除したら、新しい招待コードを発行して本人に渡してください）`
    )
  ) {
    return;
  }
  try {
    await adminApi("/api/admin/staff/unlink", { method: "POST", body: { id: person.id } });
    setStaffMessage(`${person.name} さんの連携を解除しました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

async function onAddStaff() {
  const name = els.staffName.value.trim();
  if (!name) return;
  const isHelp = els.staffHelp.checked;
  els.staffAdd.disabled = true;
  try {
    await adminApi("/api/admin/staff", { method: "POST", body: { name, is_help: isHelp } });
    els.staffName.value = "";
    els.staffHelp.checked = false;
    setStaffMessage(`${name} さんを${isHelp ? "ヘルプとして" : ""}追加しました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  } finally {
    els.staffAdd.disabled = false;
  }
}

async function onChangeHelp(person, isHelp) {
  try {
    await adminApi("/api/admin/staff/help", { method: "POST", body: { id: person.id, is_help: isHelp } });
    setStaffMessage(`${person.name} さんを${isHelp ? "ヘルプ" : "通常"}にしました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

async function onRemoveStaff(person) {
  if (!confirm(`${person.name} さんを一覧から外しますか？（これまでの提出データは残ります）`)) return;
  try {
    await adminApi("/api/admin/staff/deactivate", {
      method: "POST",
      body: { id: person.id },
    });
    setStaffMessage(`${person.name} さんを外しました`, "success");
    await load();
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else setStaffMessage(err.message, "error");
  }
}

function setStaffMessage(text, type = "") {
  els.staffMessage.textContent = text;
  els.staffMessage.className = "message" + (type ? ` ${type}` : "");
}
