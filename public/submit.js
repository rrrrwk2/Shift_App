// =========================================================
// スタッフの画面（シフト希望の提出・シフトを見る）の動き
//
// 「希望を出す」は、状況によって4つの表示を切り替える
//   form    : 入力画面（まだ出していない／修正中）
//   done    : 提出済み（完了）画面
//   closed  : 締切を過ぎていて、まだ出していない人向けの画面
//   request : 締切後の「変更の申請」を書く画面
//
// まだ提出していないあいだは、入力するたびに自動で「下書き」として保存する
// （送信ボタンを押すまでは、提出したことにはならない）
// =========================================================

// 画面の部品をまとめて取っておく
const $ = (id) => document.getElementById(id);
const els = {
  bootSection: $("boot-section"),
  bootMessage: $("boot-message"),
  bootReload: $("boot-reload"),
  linkSection: $("link-section"),
  linkHint: $("link-hint"),
  linkCode: $("link-code"),
  linkConsent: $("link-consent"),
  linkButton: $("link-button"),
  linkMessage: $("link-message"),
  app: $("app"),
  meName: $("me-name"),
  periodSelect: $("period-select"),
  deadlineInfo: $("deadline-info"),
  flash: $("flash"),
  loading: $("loading"),
  // 入力画面
  formView: $("form-view"),
  defaultStart: $("default-start"),
  defaultEnd: $("default-end"),
  startChips: $("start-chips"),
  endChips: $("end-chips"),
  calendar: $("calendar"),
  closedHint: $("closed-hint"),
  copyLastButton: $("copy-last-button"),
  clearDaysButton: $("clear-days-button"),
  dayListCard: $("day-list-card"),
  dayListCount: $("day-list-count"),
  dayList: $("day-list"),
  minDays: $("min-days"),
  maxDays: $("max-days"),
  minDaysText: $("min-days-text"),
  maxDaysText: $("max-days-text"),
  note: $("note"),
  barCount: $("bar-count"),
  barStatus: $("bar-status"),
  submitButton: $("submit-button"),
  cancelEditButton: $("cancel-edit-button"),
  formMessage: $("form-message"),
  // 完了画面
  doneView: $("done-view"),
  doneBanner: $("done-banner"),
  doneTitle: $("done-title"),
  doneUpdated: $("done-updated"),
  summary: $("summary"),
  summaryDays: $("summary-days"),
  editButton: $("edit-button"),
  requestButtonDone: $("request-button-done"),
  // 締切後・未提出
  closedView: $("closed-view"),
  closedText: $("closed-text"),
  requestButtonClosed: $("request-button-closed"),
  // 変更の申請
  requestView: $("request-view"),
  requestMessage: $("request-message"),
  requestSend: $("request-send"),
  requestCancel: $("request-cancel"),
  requestMessageArea: $("request-message-area"),
  myRequests: $("my-requests"),
  myRequestsList: $("my-requests-list"),
  // シフトを見る
  tabSubmit: $("tab-submit"),
  tabShift: $("tab-shift"),
  shiftView: $("shift-view"),
  shiftMonths: document.querySelectorAll(".shift-month"),
  shiftUpdated: $("shift-updated"),
  nextShift: $("next-shift"),
  nextLabel: $("next-label"),
  nextDay: $("next-day"),
  nextTime: $("next-time"),
  nextLeft: $("next-left"),
  myShiftList: $("my-shift-list"),
  calendarButton: $("calendar-button"),
  allShiftCard: $("all-shift-card"),
  allShiftTable: $("all-shift-table"),
};

// 時間のボタン（よく使う時間）。ここにない時間は「ほかの時間」で入れる
const START_PRESETS = ["16:00", "17:00", "18:00", "19:00"];
const END_PRESETS = ["", "22:00"]; // "" はラストまで

// 画面の状態
let idToken = ""; // LINEが発行した「本人の証明書」。サーバーに送って本人確認してもらう
let periodList = []; // サーバーから受け取った月ごとの締切情報
let current = null; // 今選んでいる月の { submission, change_requests, period_info, can_edit, closed_dates }
// 入力中の日： "2026-12-03" → { status: "ok" | "maybe", start_time, end_time }
let days = new Map();
let editingSubmitted = false; // 提出済みの内容を直しているところか（このときは自動で下書き保存しない）
let shiftData = null; // 公開されたシフト（シフトを見る）

// ---------------------------------------------------------
// 起動
// ---------------------------------------------------------
init();

async function init() {
  els.bootReload.addEventListener("click", () => location.reload());
  els.linkButton.addEventListener("click", onLink);
  els.periodSelect.addEventListener("change", onPeriodChanged);
  els.tabSubmit.addEventListener("click", () => switchTab("submit"));
  els.tabShift.addEventListener("click", () => switchTab("shift"));
  els.formView.addEventListener("submit", onSubmit);
  els.cancelEditButton.addEventListener("click", () => {
    editingSubmitted = false;
    renderDone();
    showView("done");
  });
  els.editButton.addEventListener("click", startEditing);
  els.requestButtonDone.addEventListener("click", startRequest);
  els.requestButtonClosed.addEventListener("click", startRequest);
  els.requestView.addEventListener("submit", onSendRequest);
  els.requestCancel.addEventListener("click", decideView);
  els.copyLastButton.addEventListener("click", onCopyLastMonth);
  els.clearDaysButton.addEventListener("click", onClearDays);
  els.calendarButton.addEventListener("click", onAddToCalendar);

  // 時間のボタン
  els.startChips.addEventListener("click", (e) => onTimeChip(e, els.defaultStart, START_PRESETS));
  els.endChips.addEventListener("click", (e) => onTimeChip(e, els.defaultEnd, END_PRESETS));
  for (const input of [els.defaultStart, els.defaultEnd]) {
    input.addEventListener("input", () => {
      renderTimeChips();
      renderDayList();
      onFormChanged();
    });
  }
  // 週の日数の −／＋
  for (const button of els.formView.querySelectorAll("[data-step]")) {
    button.addEventListener("click", () => stepDays(button.dataset.step, Number(button.dataset.delta)));
  }
  els.note.addEventListener("input", onFormChanged);

  // ブラウザの「戻る」「進む」で古い画面がそのまま出てこないよう、
  // キャッシュから表示されたときは読み込み直す
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });

  try {
    // 1. LINEにつなぐための設定（LIFF ID）をサーバーからもらう
    const { liff_id } = await api("/api/config");
    if (!liff_id) {
      showBoot("LINE連携の設定がまだ終わっていません。作成担当に連絡してください。");
      return;
    }

    // 2. LINEの部品を準備する
    if (typeof liff === "undefined") {
      showBoot("LINEの部品を読み込めませんでした。通信状態を確認してください。", true);
      return;
    }
    await liff.init({ liffId: liff_id });

    // 3. LINEにログインしていなければ、ログイン画面へ（LINEアプリの中なら自動でログイン済み）
    if (!liff.isLoggedIn()) {
      liff.login({ redirectUri: location.href });
      return;
    }

    // 4. 本人の証明書（IDトークン）を受け取る
    idToken = liff.getIDToken();
    if (!idToken) {
      showBoot("LINEから本人確認の情報を受け取れませんでした。LINEから開き直してください。", true);
      return;
    }

    await loadMe();
  } catch (err) {
    handleError(err);
  }
}

// 自分がどの名前と結びついているかを確かめて、次の画面に進む
async function loadMe() {
  const me = await api("/api/me", { token: idToken });
  if (!me.linked) {
    showLinkSection(me);
    return;
  }
  els.meName.textContent = `${me.staff.name} さん`;

  const periodsData = await api("/api/periods");
  periodList = periodsData.periods;
  fillPeriodSelect(els.periodSelect, periodsData);
  // タブごとに最初に出す月：希望を出す＝締切前の一番近い月、シフトを見る＝今月
  defaultPeriod = { submit: periodsData.initial, shift: periodList[0].period };

  // LINEの「シフト公開」のお知らせのリンク（?view=shift&period=…）から開いたとき
  const params = new URLSearchParams(location.search);
  const wanted = params.get("period");
  if (params.get("view") === "shift") {
    setTab("shift");
    els.periodSelect.value = defaultPeriod.shift;
  }
  if (wanted && periodList.some((p) => p.period === wanted)) els.periodSelect.value = wanted;

  els.bootSection.hidden = true;
  els.linkSection.hidden = true;
  els.app.hidden = false;
  await onPeriodChanged();
}

// 起動中のお知らせを出す（reload が true なら「もう一度読み込む」ボタンも出す）
function showBoot(message, reload = false) {
  els.app.hidden = true;
  els.linkSection.hidden = true;
  els.bootSection.hidden = false;
  els.bootMessage.textContent = message;
  els.bootReload.hidden = !reload;
  document.body.classList.remove("has-submit-bar");
}

// どの画面でも共通のエラー処理
function handleError(err) {
  if (err instanceof AuthError) {
    // LINEの本人確認が切れたなど
    showBoot(err.message, true);
  } else {
    showBoot(`読み込みに失敗しました：${err.message}`, true);
  }
}

// ---------------------------------------------------------
// 最初の1回だけ：名前とLINEアカウントを結びつける
// ---------------------------------------------------------
function showLinkSection(me) {
  els.bootSection.hidden = true;
  els.app.hidden = true;
  els.linkSection.hidden = false;
  els.linkHint.textContent = `LINE「${me.line_name || "あなた"}」として登録します。作成担当から届いた招待コードを入れてください。`;
  els.linkCode.focus();
}

async function onLink() {
  const code = els.linkCode.value.trim();
  if (!code) {
    els.linkMessage.textContent = "招待コードを入れてください";
    return;
  }
  if (!els.linkConsent.checked) {
    els.linkMessage.textContent = "個人情報の取り扱いに同意してください";
    return;
  }
  els.linkMessage.textContent = "";
  await withBusy(els.linkButton, "登録しています…", async () => {
    try {
      await api("/api/me/link", { method: "POST", body: { code, consent: true }, token: idToken });
      await loadMe();
    } catch (err) {
      els.linkMessage.textContent = err.message;
    }
  });
}

// ---------------------------------------------------------
// 月が変わったら、その月の状況を読み込む
// ---------------------------------------------------------
async function onPeriodChanged() {
  // 月を選ぶ前の入力は、選ぶ欄を押したとき（focus）に保存してある。ここで残っている予約は捨てる
  // （残したままだと、前の月の入力が新しい月の下書きとして保存されてしまう）
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  hideFlash();
  renderDeadlineInfo();
  if (tab === "shift") await loadShift();
  else await refresh();
}

// ---------------------------------------------------------
// 「希望を出す」と「シフトを見る」の切り替え
// ---------------------------------------------------------
let tab = "submit";
let defaultPeriod = { submit: "", shift: "" };

function setTab(name) {
  tab = name;
  els.tabSubmit.setAttribute("aria-selected", String(name === "submit"));
  els.tabShift.setAttribute("aria-selected", String(name === "shift"));
  els.deadlineInfo.hidden = name === "shift"; // 締切はシフトを見るときには関係ない
}

async function switchTab(name) {
  if (name === tab) return;
  await flushAutosave(); // 入力中の下書きは、切りかえる前に保存しておく
  setTab(name);
  // タブを切りかえたら、そのタブで最初に出す月にする（シフトを見る＝今月）
  if (defaultPeriod[name]) els.periodSelect.value = defaultPeriod[name];
  await onPeriodChanged();
}

// 締切：「締切 1/15(金) 23:59」と「あと3日」
function renderDeadlineInfo() {
  const info = periodList.find((p) => p.period === els.periodSelect.value);
  els.deadlineInfo.classList.toggle("closed", Boolean(info && !info.open));
  if (!info) {
    els.deadlineInfo.textContent = "";
    return;
  }
  if (!info.open) {
    els.deadlineInfo.textContent = `締切済み（${info.deadline}）`;
    return;
  }
  const deadline = info.deadline_at ? new Date(info.deadline_at) : null;
  els.deadlineInfo.innerHTML = `締切 ${escapeHtml(info.deadline)}`;
  if (deadline) {
    const ms = deadline.getTime() - Date.now();
    const daysLeft = Math.floor(ms / 86400000);
    const text = ms < 0 ? "締切済み" : daysLeft < 1 ? `あと${Math.max(1, Math.floor(ms / 3600000))}時間` : `あと${daysLeft}日`;
    els.deadlineInfo.insertAdjacentHTML(
      "beforeend",
      `<span class="left${daysLeft <= 3 ? " soon" : ""}">${escapeHtml(text)}</span>`
    );
  }
}

// ---------------------------------------------------------
// 公開されたシフトを見る
// ---------------------------------------------------------
async function loadShift() {
  showView(null);
  els.shiftView.hidden = true;
  els.loading.hidden = false;
  try {
    shiftData = await api(`/api/schedule?period=${els.periodSelect.value}`, { token: idToken });
    renderShift(shiftData);
    els.shiftView.hidden = false;
    scrollToToday(); // 表が見えるようになってから、今日の列までスクロールする
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else showFlash(err.message, "error");
  } finally {
    els.loading.hidden = true;
  }
}

function renderShift(data) {
  const period = els.periodSelect.value;
  for (const el of els.shiftMonths) el.textContent = `（${Number(period.slice(5))}月）`;
  if (!data.published) {
    els.shiftUpdated.textContent = "";
    els.nextShift.hidden = true;
    els.calendarButton.hidden = true;
    els.myShiftList.innerHTML = `<li class="empty">${formatPeriod(period)}のシフトは、まだ公開されていません。</li>`;
    els.allShiftCard.hidden = true;
    return;
  }
  // 見出しに「（12月）」と、いつ公開（更新）されたか
  els.shiftUpdated.textContent = `${formatUpdated(data.published_at)} 更新`;
  els.allShiftCard.hidden = false;

  // ---- 次の出勤（今日より後で一番近い日。今日の分があれば今日） ----
  const mine = data.assignments.filter((a) => a.staff_id === data.me).sort((a, b) => a.date.localeCompare(b.date));
  const today = todayDate();
  const next = mine.find((a) => a.date >= today);
  els.nextShift.hidden = !next;
  if (next) {
    const left = Math.round((new Date(`${next.date}T00:00:00`) - new Date(`${today}T00:00:00`)) / 86400000);
    els.nextLabel.textContent = left === 0 ? "今日の出勤" : "次の出勤";
    els.nextDay.textContent = formatDate(next.date);
    els.nextTime.textContent = next.start_time ? formatRange(next.start_time, next.end_time || "ラスト") : "時間は未定";
    els.nextLeft.textContent = left === 0 ? "今日" : left === 1 ? "明日" : `あと${left}日`;
  }

  // ---- 自分のシフト ----
  els.myShiftList.innerHTML = mine.length
    ? mine
        .map(
          (a) =>
            `<li><span>${formatDate(a.date)}</span><span></span><span>${escapeHtml(
              a.start_time ? formatRange(a.start_time, a.end_time || "ラスト") : "時間は未定"
            )}</span></li>`
        )
        .join("")
    : '<li class="empty">この月のシフトはありません。</li>';
  els.calendarButton.hidden = mine.length === 0;

  // ---- みんなのシフト（名前 × 日付の表。横にスクロール） ----
  //   どの日の列も同じ幅。マスの真ん中に始まりの時間。終わりの時間がある日だけ、下にうっすら小さく書く
  //   今日の日付は色を変えて、開いたときに今日の列までスクロールする。自分の行は色をつける
  const dates = Array.from({ length: daysInMonth(period) }, (_, i) => toDate(period, i + 1));
  const byKey = new Map(data.assignments.map((a) => [`${a.staff_id}|${a.date}`, a]));

  let html = "<thead><tr><th class='name'>名前</th>";
  for (const d of dates) {
    const wd = weekdayOf(d);
    const holiday = isHoliday(d);
    const cls = [wd === 0 || holiday ? "sun" : wd === 6 ? "sat" : "", d === today ? "today" : ""].join(" ");
    html += `<th class="${cls}">${Number(d.slice(-2))}<br>${holiday ? "祝" : WEEKDAYS[wd]}</th>`;
  }
  html += "</tr></thead><tbody>";
  // ヘルプの人（help: 1）は、通常の人の下に「ヘルプ」の区切りを入れて出す
  const ordered = [...data.staff.filter((p) => !p.help), ...data.staff.filter((p) => p.help)];
  let helpLabelDone = false;
  for (const person of ordered) {
    // シフトが1日もない人は表に出さない
    if (!dates.some((d) => byKey.has(`${person.id}|${d}`))) continue;
    if (person.help && !helpLabelDone) {
      helpLabelDone = true;
      html += `<tr class="help-sep"><td class="name">ヘルプ</td><td colspan="${dates.length}"></td></tr>`;
    }
    html += `<tr class="${person.id === data.me ? "me-row" : ""}"><td class="name">${escapeHtml(person.name)}</td>`;
    for (const d of dates) {
      const a = byKey.get(`${person.id}|${d}`);
      const todayCls = d === today ? " today" : "";
      // 終わりの時間がある日（ラストまでではない日）だけ、下にうっすら小さく「〜15」と書く
      const end = a?.end_time ? `<span class="v-end">〜${escapeHtml(shortTime(a.end_time))}</span>` : "";
      html += a
        ? `<td class="on${todayCls}">${a.start_time ? escapeHtml(shortTime(a.start_time)) : "○"}${end}</td>` // 時間が決まっていない日は ○
        : `<td class="${todayCls.trim()}"></td>`;
    }
    html += "</tr>";
  }
  html += "</tbody>";
  els.allShiftTable.innerHTML = html;
}

// 今日の日付（"2026-12-05" の形。スマホの時計で見る）
function todayDate() {
  return toYmd(new Date());
}

// 今日の列が、名前のすぐ右に来るように横スクロールする（今日がその月でなければ何もしない）
function scrollToToday() {
  const wrap = els.allShiftTable.closest(".table-wrap");
  const todayHead = els.allShiftTable.querySelector("th.today");
  if (!todayHead) {
    wrap.scrollLeft = 0;
    return;
  }
  const nameWidth = els.allShiftTable.querySelector("th.name").offsetWidth;
  wrap.scrollLeft = todayHead.offsetLeft - nameWidth;
}

// 自分のシフトをスマホのカレンダーに入れる
//   本人だけが使えるURL（15分で使えなくなる）をサーバーで作って、LINEの外のブラウザで開く
//   iPhoneならSafariが「カレンダーに追加」の画面を出す
async function onAddToCalendar() {
  await withBusy(els.calendarButton, "準備しています…", async () => {
    try {
      const { url } = await api("/api/me/calendar-link", {
        method: "POST",
        body: { period: els.periodSelect.value },
        token: idToken,
      });
      if (typeof liff !== "undefined" && liff.isInClient()) liff.openWindow({ url, external: true });
      else location.href = url;
    } catch (err) {
      if (err instanceof AuthError) handleError(err);
      else showToast(err.message, "error");
    }
  });
}

// ---------------------------------------------------------
// 希望を出す：サーバーから最新の状況を読み込んで、表示を決め直す
// ---------------------------------------------------------
async function refresh() {
  els.loading.hidden = false;
  els.shiftView.hidden = true;
  showView(null);
  try {
    current = await api(`/api/submission?period=${els.periodSelect.value}`, { token: idToken });
    decideView();
  } catch (err) {
    if (err instanceof AuthError) {
      handleError(err);
    } else {
      showFlash(err.message, "error");
    }
  } finally {
    els.loading.hidden = true;
  }
}

// 状況に合わせて、どの画面を出すか決める
function decideView() {
  if (!current) return;
  hideFlash(); // 前に出ていたお知らせを消してから、画面に合ったものを出す
  renderMyRequests();
  const sub = current.submission;
  editingSubmitted = false;
  if (sub?.submitted_at) {
    // 提出済み
    renderDone();
    showView("done");
  } else if (current.can_edit) {
    // まだ提出していない（下書きがあれば、その続きから）
    loadIntoForm(sub);
    showView("form");
    if (sub) setBarStatus(`下書き（${formatUpdated(sub.updated_at)}）・未提出`);
  } else {
    els.closedText.textContent = `${formatPeriod(els.periodSelect.value)}分の提出期限（${current.period_info.deadline}）を過ぎたため、ここからは提出できません。入れる日がある場合は、変更の申請で作成担当に伝えてください。`;
    showView("closed");
  }
}

// 画面の切り替え（name が null なら全部隠す）
function showView(name) {
  els.formView.hidden = name !== "form";
  els.doneView.hidden = name !== "done";
  els.closedView.hidden = name !== "closed";
  els.requestView.hidden = name !== "request";
  // 自分の申請一覧は、完了画面と締切後の画面のときだけ出す
  els.myRequests.hidden = !(name === "done" || name === "closed") || !current?.change_requests?.length;
  // 入力画面のときだけ、下に送信のバーを出す
  document.body.classList.toggle("has-submit-bar", name === "form");
}

// ---------------------------------------------------------
// 完了画面
// ---------------------------------------------------------
function renderDone({ just = false } = {}) {
  const sub = current.submission;
  els.doneTitle.textContent = just ? "提出しました" : "提出済みです";
  els.doneBanner.classList.toggle("just", just);
  els.doneUpdated.textContent = `${formatUpdated(sub.updated_at)} に提出${current.can_edit ? "・締切までは直せます" : ""}`;

  const rows = [
    ["対象の月", formatPeriod(sub.period)],
    ["基本の時間", sub.default_start ? formatRange(sub.default_start, sub.default_end || "ラスト") : "指定なし"],
    ["週の日数", weeklyText(sub)],
    ["備考", sub.note || "なし"],
  ];
  els.summary.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`).join("");

  if (sub.days.length === 0) {
    els.summaryDays.innerHTML = '<li class="empty">入れる日はありません</li>';
  } else {
    els.summaryDays.innerHTML = sub.days
      .map((d) => {
        const mark = d.status === "ok" ? '<span class="badge-ok">○</span>' : '<span class="badge-maybe">△</span>';
        const time = formatRange(d.start_time, d.end_time);
        return `<li><span>${formatDate(d.date)}</span>${mark}<span style="color: var(--muted)">${escapeHtml(time)}</span></li>`;
      })
      .join("");
  }

  // 締切前なら修正、締切後なら申請
  els.editButton.hidden = !current.can_edit;
  els.requestButtonDone.hidden = current.can_edit;
}

function weeklyText(sub) {
  const min = sub.min_days_per_week;
  const max = sub.max_days_per_week;
  if (min && max) return min === max ? `週${min}日` : `週${min}〜${max}日`;
  if (min) return `週${min}日以上`;
  if (max) return `週${max}日まで`;
  return "指定なし";
}

// 自分が出した変更申請の一覧
function renderMyRequests() {
  const list = current?.change_requests ?? [];
  els.myRequestsList.innerHTML = list
    .map(
      (r) => `<li>
        <div class="request-head">
          <span class="${r.status === "done" ? "status-done" : "status-open"}">${r.status === "done" ? "対応済み" : "未対応"}</span>
          <span class="hint" style="margin:0">${escapeHtml(formatUpdated(r.created_at))}</span>
        </div>
        <div class="request-body">${escapeHtml(r.message)}</div>
      </li>`
    )
    .join("");
}

// 「内容を直す」を押したとき
function startEditing() {
  hideFlash();
  loadIntoForm(current.submission, { submitted: true });
  showView("form");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------
// 入力画面
// ---------------------------------------------------------

// 入力欄に内容を入れる（sub が null なら空の状態にする）
//   submitted: 提出済みの内容を直すときは true（自動で下書き保存しない）
function loadIntoForm(sub, { submitted = false } = {}) {
  setFormMessage("");
  setBarStatus("");
  clearTimeout(autosaveTimer);
  editingSubmitted = submitted;
  days = new Map();
  els.defaultStart.value = sub ? sub.default_start ?? "" : "17:00";
  els.defaultEnd.value = sub?.default_end ?? "";
  els.defaultStart.dataset.custom = "";
  els.defaultEnd.dataset.custom = "";
  els.minDays.value = sub?.min_days_per_week ?? "";
  els.maxDays.value = sub?.max_days_per_week ?? "";
  els.note.value = sub?.note ?? "";
  for (const d of sub?.days ?? []) {
    if (isClosedDate(d.date)) continue; // あとから定休日になった日の希望は外す
    days.set(d.date, { status: d.status, start_time: d.start_time ?? "", end_time: d.end_time ?? "" });
  }
  // 提出済みの内容を直しているときだけ「やめる」を出す
  els.cancelEditButton.hidden = !submitted;
  els.submitButton.textContent = submitted ? "直して送信" : "送信する";
  renderTimeChips();
  renderStepper();
  renderCalendar();
  renderDayList();
  renderBarCount();
}

// お店の定休日か（作成担当が設定した日。サーバーから closed_dates で受け取る）
function isClosedDate(date) {
  return (current?.closed_dates ?? []).includes(date);
}

// カレンダー：曜日の見出しもボタン（押すとその曜日をまとめて○）
function renderCalendar() {
  const period = els.periodSelect.value;
  const today = todayDate();
  els.closedHint.hidden = (current?.closed_dates ?? []).length === 0;
  els.clearDaysButton.hidden = days.size === 0;

  let html = WEEKDAYS.map(
    (w, i) =>
      `<button type="button" class="head${i === 0 ? " sun" : i === 6 ? " sat" : ""}" data-weekday="${i}" aria-label="${w}曜日をまとめて○にする">${w}</button>`
  ).join("");
  html += "<div></div>".repeat(firstWeekday(period));

  for (let day = 1; day <= daysInMonth(period); day++) {
    const date = toDate(period, day);
    const wd = weekdayOf(date);
    const dayCls = (wd === 0 || isHoliday(date) ? " sun" : wd === 6 ? " sat" : "") + (date === today ? " today" : "");
    if (isClosedDate(date)) {
      // 定休日は選べない
      html += `<button type="button" class="day closed${dayCls}" disabled aria-label="${formatDate(date)} お店の休み">
        <span class="num">${day}</span><span class="mark">休</span></button>`;
      continue;
    }
    const status = days.get(date)?.status;
    html += `<button type="button" class="day${dayCls}${status ? ` ${status}` : ""}" data-date="${date}" aria-label="${formatDate(
      date
    )} ${statusLabel(status)}">
      <span class="num">${day}</span><span class="mark">${status === "ok" ? "○" : status === "maybe" ? "△" : ""}</span></button>`;
  }
  els.calendar.innerHTML = html;
}

els.calendar.addEventListener("click", (e) => {
  const head = e.target.closest("[data-weekday]");
  if (head) {
    toggleWeekday(Number(head.dataset.weekday));
    return;
  }
  const cell = e.target.closest("[data-date]");
  if (cell) toggleDay(cell.dataset.date);
});

// タップするたびに 空欄 → ○ → △ → 空欄 と切り替える
function toggleDay(date) {
  if (isClosedDate(date)) return;
  const now = days.get(date);
  if (!now) {
    days.set(date, { status: "ok", start_time: "", end_time: "" });
  } else if (now.status === "ok") {
    now.status = "maybe";
  } else {
    days.delete(date);
  }
  afterDaysChanged();
}

// 曜日の見出しを押したとき：その曜日がまだ全部○でなければ全部○に、全部○なら全部空欄にする
function toggleWeekday(weekday) {
  const period = els.periodSelect.value;
  const targets = Array.from({ length: daysInMonth(period) }, (_, i) => toDate(period, i + 1)).filter(
    (d) => weekdayOf(d) === weekday && !isClosedDate(d)
  );
  if (targets.length === 0) return;
  const allOk = targets.every((d) => days.get(d)?.status === "ok");
  for (const d of targets) {
    if (allOk) days.delete(d);
    else if (days.has(d)) days.get(d).status = "ok";
    else days.set(d, { status: "ok", start_time: "", end_time: "" });
  }
  afterDaysChanged();
}

async function onClearDays() {
  const ok = await showConfirm({ title: "入れる日をすべて消しますか？", ok: "消す", danger: true });
  if (!ok) return;
  days = new Map();
  afterDaysChanged();
}

function afterDaysChanged() {
  renderCalendar();
  renderDayList();
  renderBarCount();
  onFormChanged();
}

function statusLabel(status) {
  if (status === "ok") return "入れる";
  if (status === "maybe") return "相談できる";
  return "入れない";
}

// 「先月と同じ曜日で入れる」
//   先月の希望を曜日ごとに見て、一番多かった印（○・△・空欄）を、今月の同じ曜日に付ける
//   基本の時間と週の日数も先月と同じにする（備考と日ごとの時間はそのまま）
async function onCopyLastMonth() {
  const period = els.periodSelect.value;
  const [y, m] = period.split("-").map(Number);
  const last = m === 1 ? toPeriod(y - 1, 12) : toPeriod(y, m - 1);

  await withBusy(els.copyLastButton, "", async () => {
    let sub;
    try {
      ({ submission: sub } = await api(`/api/submission?period=${last}`, { token: idToken }));
    } catch (err) {
      if (err instanceof AuthError) return handleError(err);
      return showToast(err.message, "error");
    }
    if (!sub || sub.days.length === 0) {
      showToast(`${Number(last.slice(5))}月の希望がないので、使えません`, "error");
      return;
    }
    if (days.size > 0) {
      const ok = await showConfirm({
        title: "先月と同じ曜日で入れますか？",
        message: "いま付けている○△は、先月の曜日ごとの印に置きかわります。",
        ok: "入れる",
      });
      if (!ok) return;
    }

    // 曜日ごとに、○・△・空欄が何回あったかを数える
    const lastDays = new Map(sub.days.map((d) => [d.date, d.status]));
    const tally = Array.from({ length: 7 }, () => ({ ok: 0, maybe: 0, none: 0 }));
    for (let day = 1; day <= daysInMonth(last); day++) {
      const date = toDate(last, day);
      tally[weekdayOf(date)][lastDays.get(date) ?? "none"]++;
    }
    const pick = (t) => (t.ok >= t.maybe && t.ok > t.none ? "ok" : t.maybe > t.none ? "maybe" : null);

    days = new Map();
    for (let day = 1; day <= daysInMonth(period); day++) {
      const date = toDate(period, day);
      const status = pick(tally[weekdayOf(date)]);
      if (status && !isClosedDate(date)) days.set(date, { status, start_time: "", end_time: "" });
    }
    els.defaultStart.value = sub.default_start ?? "";
    els.defaultEnd.value = sub.default_end ?? "";
    els.minDays.value = sub.min_days_per_week ?? "";
    els.maxDays.value = sub.max_days_per_week ?? "";
    renderTimeChips();
    renderStepper();
    afterDaysChanged();
    showToast("先月と同じ曜日で入れました");
  });
}

// ---------------------------------------------------------
// 時間のボタン（はじまり・おわり）
// ---------------------------------------------------------
const timeLabel = (t) => (t === "" ? "ラストまで" : t);

function renderTimeChips() {
  renderChipRow(els.startChips, els.defaultStart, START_PRESETS);
  renderChipRow(els.endChips, els.defaultEnd, END_PRESETS);
}

function renderChipRow(box, input, presets) {
  const value = input.value;
  const custom = !presets.includes(value);
  // 「ほかの時間」を選んだあとで、まだ時刻を入れていないときも、入力欄を出したままにする
  const showInput = custom || input.dataset.custom === "1";
  box.innerHTML =
    presets
      .map((t) => `<button type="button" class="chip" data-time="${t}" aria-pressed="${!showInput && value === t}">${timeLabel(t)}</button>`)
      .join("") +
    `<button type="button" class="chip" data-time="custom" aria-pressed="${showInput}">${
      custom && value ? escapeHtml(value) : "ほかの時間"
    }</button>`;
  input.hidden = !showInput;
}

function onTimeChip(e, input, presets) {
  const chip = e.target.closest("[data-time]");
  if (!chip) return;
  if (chip.dataset.time === "custom") {
    input.dataset.custom = "1";
    renderChipRow(chip.parentElement, input, presets);
    input.focus();
    try {
      input.showPicker?.(); // 時刻を選ぶ画面をすぐ出す（使えないブラウザでは何もしない）
    } catch {
      // 何もしない
    }
    return;
  }
  input.dataset.custom = "";
  input.value = chip.dataset.time;
  renderChipRow(chip.parentElement, input, presets);
  renderDayList();
  onFormChanged();
}

// ---------------------------------------------------------
// 週の日数（−／＋）。0 は「指定なし」
// ---------------------------------------------------------
function stepDays(which, delta) {
  const read = (input) => Number(input.value || 0);
  let min = read(els.minDays);
  let max = read(els.maxDays);
  if (which === "min") min = Math.min(7, Math.max(0, min + delta));
  // 「多くても」を指定なしから増やすときは、「少なくとも」と同じ日数から始める
  else max = max === 0 && delta > 0 ? Math.max(min, 1) : Math.min(7, Math.max(0, max + delta));
  // 「少なくとも」が「多くても」を超えないようにそろえる
  if (min && max && min > max) {
    if (which === "min") max = min;
    else min = max;
  }
  els.minDays.value = min || "";
  els.maxDays.value = max || "";
  renderStepper();
  onFormChanged();
}

function renderStepper() {
  els.minDaysText.textContent = els.minDays.value ? `週${els.minDays.value}日` : "指定なし";
  els.maxDaysText.textContent = els.maxDays.value ? `週${els.maxDays.value}日` : "指定なし";
}

// ---------------------------------------------------------
// 日ごとの時間（変えたい日だけ）
// ---------------------------------------------------------
function renderDayList() {
  const sorted = [...days.keys()].sort();
  els.dayListCard.hidden = sorted.length === 0;
  const changed = sorted.filter((d) => days.get(d).start_time || days.get(d).end_time).length;
  els.dayListCount.textContent = changed ? `${changed}日を変更` : "";
  els.dayList.innerHTML = "";

  for (const date of sorted) {
    const d = days.get(date);
    const li = document.createElement("li");
    li.innerHTML = `
      <div class="day-label">
        ${formatDate(date)}
        <span class="${d.status === "ok" ? "badge-ok" : "badge-maybe"}">${d.status === "ok" ? "○" : "△"}</span>
      </div>
      <div class="row">
        <input type="time" aria-label="${formatDate(date)}のはじまり" />
        <span class="sep">〜</span>
        <input type="time" aria-label="${formatDate(date)}のおわり" />
      </div>
    `;
    const [startInput, endInput] = li.querySelectorAll("input");
    startInput.value = d.start_time;
    endInput.value = d.end_time;
    startInput.title = `空欄なら ${els.defaultStart.value || "指定なし"}`;
    endInput.title = `空欄なら ${els.defaultEnd.value || "ラストまで"}`;
    startInput.addEventListener("input", () => {
      d.start_time = startInput.value;
      onFormChanged();
    });
    endInput.addEventListener("input", () => {
      d.end_time = endInput.value;
      onFormChanged();
    });
    els.dayList.append(li);
  }
}

// 下のバーの「○12日・△3日」
function renderBarCount() {
  const values = [...days.values()];
  const ok = values.filter((d) => d.status === "ok").length;
  const maybe = values.length - ok;
  els.barCount.textContent = values.length ? `○${ok}日・△${maybe}日` : "まだ選んでいません";
}

function setBarStatus(text) {
  els.barStatus.textContent = text;
}

// ---------------------------------------------------------
// 自動の下書き保存
//   まだ提出していないあいだは、入力が止まって1秒たったら下書きとして保存する
//   提出済みの内容を直しているときは保存しない（送信するまで、前に出した内容のまま）
// ---------------------------------------------------------
let autosaveTimer = null;
let autosaving = null; // 保存中の処理（送信の前に終わるのを待つため）

function onFormChanged() {
  if (editingSubmitted) {
    setBarStatus("直した内容は未送信です");
    return;
  }
  if (!current?.can_edit) return;
  setBarStatus("入力中…");
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(saveDraft, 1000);
}

async function saveDraft() {
  autosaveTimer = null;
  const period = els.periodSelect.value;
  autosaving = (async () => {
    try {
      await api("/api/submission", { method: "POST", body: { ...formBody(), draft: true }, token: idToken });
      if (els.periodSelect.value !== period) return;
      const now = new Date();
      setBarStatus(`下書きに保存済み ${pad2(now.getHours())}:${pad2(now.getMinutes())}・未提出`);
    } catch (err) {
      if (err instanceof AuthError) handleError(err);
      else if (err.status === 403 || err.status === 409) {
        // 締切を過ぎた・ほかの端末で提出した、など
        await refresh();
        showFlash(err.message, "error");
      } else setBarStatus(`下書きを保存できませんでした：${err.message}`);
    } finally {
      autosaving = null;
    }
  })();
  await autosaving;
}

// まだ保存していない入力があれば、今すぐ保存する（タブや月を切りかえる前・送信する前）
async function flushAutosave() {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    await saveDraft();
  }
  if (autosaving) await autosaving;
}

els.periodSelect.addEventListener(
  "focus",
  () => {
    flushAutosave();
  },
  true
);

// ---------------------------------------------------------
// 送信
// ---------------------------------------------------------
async function onSubmit(event) {
  event.preventDefault(); // ページが再読み込みされないようにする
  setFormMessage("");
  clearTimeout(autosaveTimer);
  autosaveTimer = null;
  if (autosaving) await autosaving; // 下書きの保存が終わってから送る（順番が入れかわらないように）

  const body = formBody();
  await withBusy(els.submitButton, "送信しています…", async () => {
    try {
      const res = await api("/api/submission", { method: "POST", body, token: idToken });
      // 送信できたら完了画面に切り替える
      current = await api(`/api/submission?period=${els.periodSelect.value}`, { token: idToken });
      editingSubmitted = false;
      renderMyRequests();
      renderDone({ just: true });
      showView("done");
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (res.notified) showToast("控えをLINEのトークに送りました");
      else if (res.receipt_limited) showToast(`保存しました（LINEの控えは月${res.receipt_limit}回までです）`);
    } catch (err) {
      if (err instanceof AuthError) {
        handleError(err);
      } else if (err.status === 403) {
        // 入力している間に締切を過ぎた場合など
        await refresh();
        showFlash(err.message, "error");
      } else {
        setFormMessage(err.message, "error");
        showToast(err.message, "error");
      }
    }
  });
}

// 入力欄の内容を、サーバーに送る形にまとめる
// （誰の分かはサーバーがLINEの本人確認で決めるので、名前は送らない）
function formBody() {
  return {
    period: els.periodSelect.value,
    default_start: els.defaultStart.value,
    default_end: els.defaultEnd.value,
    min_days_per_week: els.minDays.value ? Number(els.minDays.value) : null,
    max_days_per_week: els.maxDays.value ? Number(els.maxDays.value) : null,
    note: els.note.value.trim(),
    days: [...days.keys()].sort().map((date) => ({
      date,
      status: days.get(date).status,
      start_time: days.get(date).start_time,
      end_time: days.get(date).end_time,
    })),
  };
}

// ---------------------------------------------------------
// 変更の申請
// ---------------------------------------------------------
function startRequest() {
  hideFlash();
  els.requestMessage.value = "";
  els.requestMessageArea.textContent = "";
  showView("request");
  els.requestMessage.focus();
}

async function onSendRequest(event) {
  event.preventDefault();
  const message = els.requestMessage.value.trim();
  if (!message) {
    els.requestMessageArea.textContent = "変えたい内容を書いてください";
    els.requestMessageArea.className = "message error";
    return;
  }

  await withBusy(els.requestSend, "送っています…", async () => {
    try {
      await api("/api/change-request", {
        method: "POST",
        body: { period: els.periodSelect.value, message },
        token: idToken,
      });
      await refresh();
      showToast("申請を送りました");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      els.requestMessageArea.textContent = err.message;
      els.requestMessageArea.className = "message error";
    }
  });
}

// ---------------------------------------------------------
// メッセージ表示
// ---------------------------------------------------------
function setFormMessage(text, type = "") {
  els.formMessage.textContent = text;
  els.formMessage.className = "message" + (type ? ` ${type}` : "");
}

function showFlash(text, type = "success") {
  els.flash.textContent = text;
  els.flash.className = `message flash ${type}`;
  els.flash.hidden = false;
}

function hideFlash() {
  els.flash.hidden = true;
}
