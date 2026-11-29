// =========================================================
// シフト希望の提出画面の動き
//
// この画面は、状況によって4つの表示を切り替える
//   form    : 入力画面（まだ出していない／修正中）
//   done    : 提出済み（完了）画面
//   closed  : 締切を過ぎていて、まだ出していない人向けの画面
//   request : 締切後の「変更の申請」を書く画面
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
  calendar: $("calendar"),
  closedHint: $("closed-hint"),
  dayListCard: $("day-list-card"),
  dayList: $("day-list"),
  minDays: $("min-days"),
  maxDays: $("max-days"),
  note: $("note"),
  submitButton: $("submit-button"),
  draftButton: $("draft-button"),
  cancelEditButton: $("cancel-edit-button"),
  formMessage: $("form-message"),
  // 完了画面
  doneView: $("done-view"),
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
  myShiftList: $("my-shift-list"),
  allShiftCard: $("all-shift-card"),
  allShiftTable: $("all-shift-table"),
};

// 画面の状態
let idToken = ""; // LINEが発行した「本人の証明書」。サーバーに送って本人確認してもらう
let periodList = []; // サーバーから受け取った月ごとの締切情報
let current = null; // 今選んでいる月の { submission, change_requests, period_info, can_edit }
// 入力中の日： "2026-12-03" → { status: "ok" | "maybe", start_time, end_time }
let days = new Map();

// ---------------------------------------------------------
// 起動
// ---------------------------------------------------------
init();

async function init() {
  fillDaysSelect(els.minDays, "以上");
  fillDaysSelect(els.maxDays, "まで");

  els.bootReload.addEventListener("click", () => location.reload());
  els.linkButton.addEventListener("click", onLink);
  els.periodSelect.addEventListener("change", onPeriodChanged);
  els.tabSubmit.addEventListener("click", () => switchTab("submit"));
  els.tabShift.addEventListener("click", () => switchTab("shift"));
  els.defaultStart.addEventListener("input", renderDayList);
  els.defaultEnd.addEventListener("input", renderDayList);
  els.formView.addEventListener("submit", onSubmit);
  els.draftButton.addEventListener("click", onSaveDraft);
  els.cancelEditButton.addEventListener("click", () => showView("done"));
  els.editButton.addEventListener("click", startEditing);
  els.requestButtonDone.addEventListener("click", startRequest);
  els.requestButtonClosed.addEventListener("click", startRequest);
  els.requestView.addEventListener("submit", onSendRequest);
  els.requestCancel.addEventListener("click", decideView);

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
  els.linkHint.textContent = `LINE「${me.line_name || "あなた"}」さんとして登録します。最初の1回だけです。`;
  els.linkCode.focus();
}

async function onLink() {
  const code = els.linkCode.value.trim();
  if (!code) {
    els.linkMessage.textContent = "招待コードを入れてください";
    return;
  }
  if (!els.linkConsent.checked) {
    els.linkMessage.textContent = "個人情報の取り扱いへの同意にチェックを入れてください";
    return;
  }

  els.linkButton.disabled = true;
  els.linkMessage.textContent = "";
  try {
    await api("/api/me/link", { method: "POST", body: { code, consent: true }, token: idToken });
    await loadMe();
  } catch (err) {
    els.linkMessage.textContent = err.message;
  } finally {
    els.linkButton.disabled = false;
  }
}

// ---------------------------------------------------------
// 選択肢を作る
// ---------------------------------------------------------
function fillDaysSelect(select, suffix) {
  select.innerHTML = '<option value="">指定なし</option>';
  for (let n = 1; n <= 7; n++) {
    const opt = document.createElement("option");
    opt.value = n;
    opt.textContent = `週${n}日${suffix}`;
    select.append(opt);
  }
}

// ---------------------------------------------------------
// 月が変わったら、その月の状況を読み込む
// ---------------------------------------------------------
async function onPeriodChanged() {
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
  setTab(name);
  // タブを切りかえたら、そのタブで最初に出す月にする（シフトを見る＝今月）
  if (defaultPeriod[name]) els.periodSelect.value = defaultPeriod[name];
  await onPeriodChanged();
}

// ---------------------------------------------------------
// 公開されたシフトを見る
// ---------------------------------------------------------
async function loadShift() {
  showView(null);
  els.shiftView.hidden = true;
  els.loading.hidden = false;
  try {
    const data = await api(`/api/schedule?period=${els.periodSelect.value}`, { token: idToken });
    renderShift(data);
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
    els.myShiftList.innerHTML = `<li class="empty">${formatPeriod(period)}のシフトはまだ公開されていません。</li>`;
    els.allShiftCard.hidden = true;
    return;
  }
  // 見出しに「（12月）」と、いつ公開（更新）されたか
  els.shiftUpdated.textContent = `${formatUpdated(data.published_at)} 更新`;
  els.allShiftCard.hidden = false;

  // ---- あなたのシフト ----
  const mine = data.assignments.filter((a) => a.staff_id === data.me);
  els.myShiftList.innerHTML = mine.length
    ? mine
        .map(
          (a) =>
            `<li><span>${formatDate(a.date)}</span><span></span><span>${escapeHtml(
              formatRange(a.start_time, a.end_time || "ラスト") || "時間未定"
            )}</span></li>`
        )
        .join("")
    : '<li class="empty">この月のシフトはありません。</li>';

  // ---- みんなのシフト（名前 × 日付の表。横にスクロール） ----
  //   どの日の列も同じ幅。マスの真ん中に始まりの時間。終わりの時間がある日だけ、下にうっすら小さく書く
  //   今日の日付は色を変えて、開いたときに今日の列までスクロールする
  const dates = Array.from({ length: daysInMonth(period) }, (_, i) => toDate(period, i + 1));
  const byKey = new Map(data.assignments.map((a) => [`${a.staff_id}|${a.date}`, a]));
  const today = todayDate();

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
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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

// サーバーから最新の状況を読み込んで、表示を決め直す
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
  if (sub?.submitted_at) {
    // 提出済み
    renderDone();
    showView("done");
  } else if (current.can_edit) {
    // まだ提出していない（下書きがあれば、その続きから）
    loadIntoForm(sub, { draft: Boolean(sub) });
    showView("form");
    if (sub) {
      showFlash(
        `保存した下書き（${formatUpdated(sub.updated_at)}）を表示しています。まだ提出されていないので、最後に「この内容で送信する」を押してください。`,
        "info"
      );
    }
  } else {
    els.closedText.textContent = `${formatPeriod(els.periodSelect.value)}分の提出期限（${current.period_info.deadline}）を過ぎているため、ここからは提出できません。入れる日がある場合は、変更の申請で作成担当に伝えてください。`;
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
  els.myRequests.hidden =
    !(name === "done" || name === "closed") || !current?.change_requests?.length;
}

function renderDeadlineInfo() {
  const info = periodList.find((p) => p.period === els.periodSelect.value);
  if (!info) {
    els.deadlineInfo.textContent = "";
    return;
  }
  els.deadlineInfo.textContent = info.open
    ? `提出期限：${info.deadline}まで`
    : `提出期限：${info.deadline}（締切済み）`;
  els.deadlineInfo.classList.toggle("closed", !info.open);
}

// ---------------------------------------------------------
// 完了画面
// ---------------------------------------------------------
function renderDone() {
  const sub = current.submission;
  els.doneTitle.textContent = "提出済みです";
  els.doneUpdated.textContent = `最終更新：${formatUpdated(sub.updated_at)}`;

  const rows = [
    ["対象の月", formatPeriod(sub.period)],
    ["基本の時間", formatRange(sub.default_start, sub.default_end) || "指定なし"],
    ["週の日数", weeklyText(sub)],
    ["備考", sub.note || "なし"],
  ];
  els.summary.innerHTML = rows
    .map(([k, v]) => `<dt>${k}</dt><dd>${escapeHtml(v)}</dd>`)
    .join("");

  if (sub.days.length === 0) {
    els.summaryDays.innerHTML = '<li class="empty">入れる日はありません</li>';
  } else {
    els.summaryDays.innerHTML = sub.days
      .map((d) => {
        const mark =
          d.status === "ok"
            ? '<span class="badge-ok">○</span>'
            : '<span class="badge-maybe">△</span>';
        const time = formatRange(d.start_time, d.end_time);
        return `<li><span>${formatDate(d.date)}</span>${mark}<span class="hint" style="margin:0">${escapeHtml(time)}</span></li>`;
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
          <span class="${r.status === "done" ? "status-done" : "status-open"}">${
            r.status === "done" ? "対応済み" : "未対応"
          }</span>
          <span class="hint" style="margin:0">${escapeHtml(formatUpdated(r.created_at))}</span>
        </div>
        <div class="request-body">${escapeHtml(r.message)}</div>
      </li>`
    )
    .join("");
}

// 「内容を修正する」を押したとき
function startEditing() {
  hideFlash();
  loadIntoForm(current.submission);
  showView("form");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------------------------------------------------------
// 入力画面
// ---------------------------------------------------------

// 入力欄に内容を入れる（sub が null なら空の状態にする）
// sub: 入れる内容（null なら空）
// draft: sub が「下書き」か（下書きなら、提出前と同じ扱いにする）
function loadIntoForm(sub, { draft = false } = {}) {
  setFormMessage("");
  days = new Map();
  els.defaultStart.value = sub ? sub.default_start ?? "" : "17:00";
  els.defaultEnd.value = sub?.default_end ?? "";
  els.minDays.value = sub?.min_days_per_week ?? "";
  els.maxDays.value = sub?.max_days_per_week ?? "";
  els.note.value = sub?.note ?? "";
  for (const d of sub?.days ?? []) {
    if (isClosedDate(d.date)) continue; // あとから定休日になった日の希望は外す
    days.set(d.date, {
      status: d.status,
      start_time: d.start_time ?? "",
      end_time: d.end_time ?? "",
    });
  }
  // 提出済みの内容を修正しているときだけ「修正をやめる」を出す
  const editingSubmitted = Boolean(sub) && !draft;
  els.cancelEditButton.hidden = !editingSubmitted;
  els.submitButton.textContent = editingSubmitted ? "修正して送信する" : "この内容で送信する";
  // 下書きの保存は、まだ提出していないときだけ（提出済みのものは下書きに戻せない）
  els.draftButton.hidden = editingSubmitted;
  renderCalendar();
  renderDayList();
}

// お店の定休日か（作成担当が設定した日。サーバーから closed_dates で受け取る）
function isClosedDate(date) {
  return (current?.closed_dates ?? []).includes(date);
}

function renderCalendar() {
  const period = els.periodSelect.value;
  els.calendar.innerHTML = "";
  els.closedHint.hidden = (current?.closed_dates ?? []).length === 0;

  // 曜日の見出し
  WEEKDAYS.forEach((w, i) => {
    const head = document.createElement("div");
    head.className = "head" + (i === 0 ? " sun" : i === 6 ? " sat" : "");
    head.textContent = w;
    els.calendar.append(head);
  });

  // 1日の曜日まで空白を入れる
  for (let i = 0; i < firstWeekday(period); i++) {
    els.calendar.append(document.createElement("div"));
  }

  // 日付のマス
  for (let day = 1; day <= daysInMonth(period); day++) {
    const date = toDate(period, day);
    const wd = weekdayOf(date);
    const status = days.get(date)?.status;

    const cell = document.createElement("button");
    cell.type = "button";
    if (isClosedDate(date)) {
      // 定休日は選べない
      cell.className = "day closed" + (wd === 0 ? " sun" : wd === 6 ? " sat" : "");
      cell.disabled = true;
      cell.innerHTML = `<span class="num">${day}</span><span class="mark">休</span>`;
      cell.setAttribute("aria-label", `${formatDate(date)} 定休日`);
      els.calendar.append(cell);
      continue;
    }
    cell.className =
      "day" + (wd === 0 ? " sun" : wd === 6 ? " sat" : "") + (status ? ` ${status}` : "");
    cell.innerHTML = `<span class="num">${day}</span><span class="mark">${
      status === "ok" ? "○" : status === "maybe" ? "△" : ""
    }</span>`;
    cell.setAttribute("aria-label", `${formatDate(date)} ${statusLabel(status)}`);
    cell.addEventListener("click", () => toggleDay(date));
    els.calendar.append(cell);
  }
}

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
  renderCalendar();
  renderDayList();
}

function statusLabel(status) {
  if (status === "ok") return "入れる";
  if (status === "maybe") return "相談可";
  return "入れない";
}

// 選んだ日ごとの時間
function renderDayList() {
  const sorted = [...days.keys()].sort();
  els.dayListCard.hidden = sorted.length === 0;
  els.dayList.innerHTML = "";

  for (const date of sorted) {
    const d = days.get(date);
    const li = document.createElement("li");
    li.innerHTML = `
      <div class="day-label">
        ${formatDate(date)}
        <span class="${d.status === "ok" ? "badge-ok" : "badge-maybe"}">${
          d.status === "ok" ? "○" : "△"
        }</span>
      </div>
      <div class="row">
        <input type="time" aria-label="開始" />
        <span class="sep">〜</span>
        <input type="time" aria-label="終了" />
      </div>
    `;
    const [startInput, endInput] = li.querySelectorAll("input");
    startInput.value = d.start_time;
    endInput.value = d.end_time;
    startInput.title = `空欄なら ${els.defaultStart.value || "指定なし"}`;
    endInput.title = `空欄なら ${els.defaultEnd.value || "ラストまで"}`;
    startInput.addEventListener("input", () => (d.start_time = startInput.value));
    endInput.addEventListener("input", () => (d.end_time = endInput.value));
    els.dayList.append(li);
  }
}

// 送信
async function onSubmit(event) {
  event.preventDefault(); // ページが再読み込みされないようにする
  setFormMessage("");

  const body = formBody();

  els.submitButton.disabled = true;
  try {
    const res = await api("/api/submission", { method: "POST", body, token: idToken });
    // 送信できたら完了画面に切り替える
    await refresh();
    els.doneTitle.textContent = "提出しました！";
    if (res.notified) showFlash("提出した内容の控えを、LINEのトークにも送りました。");
    else if (res.receipt_limited) {
      showFlash(`内容は保存しました。LINEへの控えは1か月${res.receipt_limit}回までなので、今回は送っていません。`);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    if (err instanceof AuthError) {
      handleError(err);
    } else if (err.status === 403) {
      // 入力している間に締切を過ぎた場合など
      await refresh();
      showFlash(err.message, "error");
    } else {
      setFormMessage(err.message, "error");
    }
  } finally {
    els.submitButton.disabled = false;
  }
}

// 「下書きを保存」：入れた内容をサーバーに保存する（提出したことにはならない）
async function onSaveDraft() {
  setFormMessage("");
  els.draftButton.disabled = true;
  try {
    await api("/api/submission", { method: "POST", body: { ...formBody(), draft: true }, token: idToken });
    const now = new Date();
    setFormMessage(
      `下書きを保存しました（${pad2(now.getHours())}:${pad2(now.getMinutes())}）。まだ提出されていません。続きはあとからでもできます。`,
      "success"
    );
  } catch (err) {
    if (err instanceof AuthError) handleError(err);
    else if (err.status === 403) {
      await refresh();
      showFlash(err.message, "error");
    } else setFormMessage(err.message, "error");
  } finally {
    els.draftButton.disabled = false;
  }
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
    els.requestMessageArea.textContent = "変更したい内容を書いてください";
    els.requestMessageArea.className = "message error";
    return;
  }

  els.requestSend.disabled = true;
  try {
    await api("/api/change-request", {
      method: "POST",
      body: { period: els.periodSelect.value, message },
      token: idToken,
    });
    await refresh();
    showFlash("申請を送りました。作成担当が確認します。");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    els.requestMessageArea.textContent = err.message;
    els.requestMessageArea.className = "message error";
  } finally {
    els.requestSend.disabled = false;
  }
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
