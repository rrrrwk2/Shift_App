// =========================================================
// 表を貼り付けて、シフトをまとめて取りこむ（シフト作成画面で使う）
//
// 店長が作った最新版などを、1マスずつ入力しなくていいようにする。
//   ・Excel やスプレッドシートの表をコピーして貼り付ける（タブ区切り）か、カンマ区切りの文字
//   ・1行目：日付（1, 2, 3 … / 12/1 / 1(月) などでもよい）、1列目：名前
//   ・マス：「17」「出17」「17:30」「19.5」（19:30）「10-15」「17〜22」「17-L」「○」（時間なし）。空欄・「休」「×」は休み
// 読み取った内容を確認してから、その月の下書きを丸ごと置きかえる。
// 名簿にない名前は「ヘルプ」として新しく登録する。
// =========================================================

const importEls = {
  dialog: document.getElementById("import-dialog"),
  text: document.getElementById("import-text"),
  read: document.getElementById("import-read"),
  preview: document.getElementById("import-preview"),
  apply: document.getElementById("import-apply"),
  cancel: document.getElementById("import-cancel"),
  message: document.getElementById("import-message"),
};

let importPlan = null; // 読み取った結果（置きかえるときに使う）

// 「その他…」のメニューの「表を貼り付けて取りこむ」から開く（shift.js）
function openImportDialog() {
  if (!state) return;
  importEls.text.value = "";
  importEls.preview.innerHTML = "";
  importEls.message.textContent = "";
  importEls.apply.disabled = true;
  importPlan = null;
  importEls.dialog.showModal();
}
importEls.cancel.addEventListener("click", () => importEls.dialog.close());
importEls.read.addEventListener("click", onReadImport);
importEls.text.addEventListener("input", () => {
  // 貼り付け直したら、もう一度「読み取る」を押してもらう
  importEls.apply.disabled = true;
  importPlan = null;
});
importEls.apply.addEventListener("click", onApplyImport);

// 名前を比べるときの形（空白と「さん」をのぞく。全角・半角と、よくある旧字（髙→高 など）もそろえる）
const KANJI_FOLD = { 髙: "高", 﨑: "崎", 濱: "浜", 濵: "浜", 邊: "辺", 邉: "辺", 齋: "斎", 齊: "斉", 眞: "真", 澤: "沢", 嶋: "島", 廣: "広", 櫻: "桜", 國: "国" };
function nameKey(name) {
  return String(name)
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/さん$/, "")
    .replace(/[髙﨑濱濵邊邉齋齊眞澤嶋廣櫻國]/g, (c) => KANJI_FOLD[c]);
}

// 表の名前から、名簿の人をさがす。見つからなければ null
//   名前が同じ人がいればその人。いなければ、名簿が名字だけ（「平野」）で表がフルネーム（「平野 太一」）のときのように、
//   片方がもう片方の頭と同じで、当てはまる人が1人だけならその人とみなす
function findStaff(key, staff) {
  const same = staff.find((p) => nameKey(p.name) === key);
  if (same) return same;
  const hits = staff.filter((p) => {
    const k = nameKey(p.name);
    return k.length >= 2 && key.length >= 2 && (key.startsWith(k) || k.startsWith(key));
  });
  return hits.length === 1 ? hits[0] : null;
}

// 見出しのマスから日にちを読む（「1」「1日」「12/1」「12月1日」「1(月)」など）。読めなければ null
function dayFromHeader(text, lastDay) {
  const m = text
    .normalize("NFKC")
    .trim()
    .match(/^(?:\d{4}[\/年-])?(?:\d{1,2}[\/月-])?(\d{1,2})日?\s*(?:\(.*\))?$/);
  if (!m) return null;
  const day = Number(m[1]);
  return day >= 1 && day <= lastDay ? day : null;
}

// 時刻を "17:00" の形にする。読めなければ null
function toTime(hour, minute = "00") {
  const h = Number(hour);
  const m = Number(minute);
  if (!(h >= 0 && h <= 23 && m >= 0 && m <= 59)) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// マスの中身を読む
//   空欄 → null（休み）、読めたら { start, end }、読めなければ "error"
function parseCell(raw) {
  let v = String(raw).normalize("NFKC").trim();
  if (v === "" || /^(休み?|公休?|希休?|有給?|[×✕xX\-ー/・])$/.test(v)) return null; // 空欄・「休」「×」などは休み
  if (/^[○◯〇出]$/.test(v)) return { start: null, end: null }; // 時間なしで入る
  v = v
    .replace(/\s+/g, "")
    .replace(/[〜~ー−–—]/g, "-")
    .replace(/時半/g, ":30")
    .replace(/[時分]/g, ":")
    .replace(/:(?=-|$)/g, "")
    .replace(/^出(?=\d)/, "") // 「出17」は17時から
    .replace(/(\d{1,2})\.(\d+)/g, (_, h, f) => `${h}:${String(Math.round(Number(`0.${f}`) * 60)).padStart(2, "0")}`) // 「19.5」は19:30
    .replace(/ラスト|ラ$/g, "L")
    .replace(/(\d)L$/i, "$1-L")
    .replace(/(\d{1,2}:\d{2}):\d{2}/g, "$1"); // Excel の「17:00:00」は秒を取る
  const m = v.match(/^(\d{1,2})(?::(\d{2}))?(?:-(?:(\d{1,2})(?::(\d{2}))?|L)?)?$/i);
  if (!m) return "error";
  const start = toTime(m[1], m[2]);
  const end = m[3] ? toTime(m[3], m[4]) : null;
  if (!start || (m[3] && !end)) return "error";
  return { start, end };
}

// 貼り付けた文字を読んで、取りこむ内容を作る
function parseImport(text) {
  const { period, staff, rules } = state;
  const lastDay = daysInMonth(period);
  const closed = new Set(
    Array.from({ length: lastDay }, (_, i) => toDate(period, i + 1)).filter((d) => isClosedDay(d, rules))
  );
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim() !== "");
  if (lines.length === 0) return { errors: ["表が貼り付けられていません"] };
  const sep = lines.some((l) => l.includes("\t")) ? "\t" : ",";
  const rows = lines.map((l) => l.split(sep));

  // 日付の見出しの行をさがす（上から5行まで）。
  // 日にちとして読めるマスが3つ以上あって、ほぼ 1, 2, 3 … と1ずつ増えていく行を見出しとみなす
  // （「17」「18」が並ぶシフトの行を、見出しとまちがえないように）。その行より上（表のタイトルなど）は読まない
  const headerIndex = rows.slice(0, 5).findIndex((cells) => {
    const days = cells.map((c) => dayFromHeader(c, lastDay)).filter((d) => d !== null);
    const filled = cells.filter((c) => c.trim() !== "").length;
    const steps = days.slice(1).map((d, i) => d - days[i]);
    return (
      days.length >= 3 &&
      days.length >= filled / 2 &&
      steps.every((x) => x > 0) &&
      steps.filter((x) => x === 1).length >= (steps.length * 2) / 3
    );
  });
  const hasHeader = headerIndex >= 0;
  const dataRows = rows.slice(headerIndex + 1);
  const width = Math.max(...rows.map((r) => r.length));

  // 名前の列をきめる。ふつうは1列目。見出しがあるときは、日付より左の列のうち
  // 「名前」「氏名」と書いてある列、なければ数字ではない文字がいちばん多い列（左に「No.」の列がある表など）
  let nameCol = 0;
  if (hasHeader) {
    const header = rows[headerIndex];
    const firstDayCol = header.findIndex((c) => dayFromHeader(c, lastDay) !== null);
    const labeled = header.slice(0, firstDayCol).findIndex((c) => /^(名前|氏名)$/.test(c.normalize("NFKC").trim()));
    if (labeled >= 0) {
      nameCol = labeled;
    } else if (firstDayCol > 1) {
      const textCount = (col) => dataRows.filter((r) => /[^\d\s.]/.test((r[col] ?? "").normalize("NFKC").trim())).length;
      for (let col = 1; col < firstDayCol; col++) if (textCount(col) > textCount(nameCol)) nameCol = col;
    }
  }
  // 列 → 日にち（見出しがなければ、名前の次の列から順に1日, 2日, …）
  const columnDay = hasHeader
    ? rows[headerIndex].map((c, i) => (i > nameCol ? dayFromHeader(c, lastDay) : null))
    : Array.from({ length: width }, (_, i) => (i >= 1 && i <= lastDay ? i : null));

  const usedBy = new Map(); // 名簿の人 → その人として読んだ表の名前（2行が同じ人にならないように）
  const skipNames = new Set(["名前", "氏名", "人数", "合計", "計", "ヘルプ", "日数", "曜日", "曜"].map(nameKey));
  const isWeekdayRow = (cells) => {
    const filled = cells
      .filter((_, i) => i !== nameCol)
      .map((c) => c.normalize("NFKC").trim())
      .filter((c) => c !== "");
    return filled.length > 0 && filled.every((c) => /^\(?[月火水木金土日祝]\)?$/.test(c));
  };
  const errors = [];
  const entries = [];
  const seen = new Set();
  let shiftCount = 0;

  for (const cells of dataRows) {
    const rawName = (cells[nameCol] ?? "").normalize("NFKC").trim().replace(/さん$/, "");
    const key = nameKey(rawName);
    // 名前のない行・「人数」などの行・曜日だけの行は読まない
    if (key === "" || skipNames.has(key) || isWeekdayRow(cells)) continue;
    if (seen.has(key)) {
      errors.push(`「${rawName}」が2回出てきます`);
      continue;
    }
    seen.add(key);

    const shifts = [];
    cells.forEach((cell, i) => {
      const day = columnDay[i];
      if (!day) return; // 日付ではない列（名前・「日数」など）
      const value = parseCell(cell);
      if (value === null) return;
      if (value === "error") {
        errors.push(`${rawName} さんの${day}日「${cell.trim()}」が読み取れません`);
        return;
      }
      const date = toDate(period, day);
      if (closed.has(date)) {
        errors.push(`${rawName} さんの${day}日は定休日です`);
        return;
      }
      shifts.push({ date, start_time: value.start, end_time: value.end });
    });
    shiftCount += shifts.length;

    const person = findStaff(key, staff);
    if (!person && shifts.length === 0) continue; // 名簿にない名前で、1日も入っていない行は読まない
    if (person) {
      if (usedBy.has(person.id)) {
        errors.push(`「${usedBy.get(person.id)}」と「${rawName}」が、名簿の同じ人（${person.name}）になります。表の名前を名簿に合わせてください`);
        continue;
      }
      usedBy.set(person.id, rawName);
    }
    entries.push(
      person
        ? { staff_id: person.id, name: person.name, from: rawName, help: Boolean(person.is_help), shifts }
        : { new_help_name: rawName, name: rawName, shifts }
    );
  }

  if (entries.length === 0 && errors.length === 0) errors.push("名前の行が見つかりません（1列目に名前を入れてください）");
  // 名簿にいるのに表にない人（置きかえると、その人のこの月のシフトはなくなる）
  const listed = new Set(entries.filter((e) => e.staff_id).map((e) => e.staff_id));
  const missing = staff.filter((p) => !listed.has(p.id));
  return { entries, errors, missing, shiftCount, hasHeader };
}

function onReadImport() {
  importEls.message.textContent = "";
  const plan = parseImport(importEls.text.value);
  importPlan = plan.errors.length === 0 ? plan : null;
  importEls.apply.disabled = !importPlan;

  const li = (text, cls = "") => `<li class="${cls}">${escapeHtml(text)}</li>`;
  let html = "";
  if (plan.errors.length) {
    html += `<p class="message error">読み取れないところがあります。直してから、もう一度「読み取る」を押してください。</p><ul class="import-list">${plan.errors
      .slice(0, 30)
      .map((e) => li(e, "import-error"))
      .join("")}${plan.errors.length > 30 ? li(`ほか ${plan.errors.length - 30}件`) : ""}</ul>`;
  }
  if (plan.entries?.length) {
    const added = plan.entries.filter((e) => e.new_help_name);
    html += `<p><strong>${plan.entries.length}人・${plan.shiftCount}件</strong>のシフトを読み取りました${
      plan.hasHeader ? "" : "（1行目に日付がないので、2列目から1日, 2日…として読みました）"
    }。</p>`;
    html += `<ul class="import-list">${plan.entries
      .map((e) =>
        li(
          `${e.name}${e.from && nameKey(e.from) !== nameKey(e.name) ? `（表では「${e.from}」）` : ""}${
            e.new_help_name ? "（名簿にないので、ヘルプとして追加）" : e.help ? "（ヘルプ）" : ""
          }：${e.shifts.length}日`,
          e.new_help_name ? "import-new" : ""
        )
      )
      .join("")}</ul>`;
    if (added.length) {
      html += `<p class="hint">名前の書き方が名簿と少しでも違うと「追加」になります。同じ人なら、表の名前を名簿に合わせてください。</p>`;
    }
    if (plan.missing.length) {
      html += `<p class="hint">表にない人（置きかえると、この月のシフトはなくなります）：${escapeHtml(
        plan.missing.map((p) => p.name).join("、")
      )}</p>`;
    }
  }
  importEls.preview.innerHTML = html;
}

async function onApplyImport() {
  if (!importPlan) return;
  const { period } = state;
  const ok = await showConfirm({
    title: "下書きを置きかえますか？",
    message: `${formatPeriod(period)}の下書きを、読み取った表の内容に置きかえます。今の下書きは消えます。`,
    ok: "置きかえる",
    danger: true,
  });
  if (!ok) return;
  importEls.apply.disabled = true;
  importEls.apply.classList.add("busy");
  try {
    const res = await adminApi("/api/admin/schedule/import", {
      method: "POST",
      body: {
        period,
        entries: importPlan.entries.map((e) =>
          e.staff_id ? { staff_id: e.staff_id, shifts: e.shifts } : { new_help_name: e.new_help_name, shifts: e.shifts }
        ),
      },
    });
    importEls.dialog.close();
    await load();
    setMessage(
      `表を取りこみました（${res.people}人・${res.shifts}件${res.added_help ? `、ヘルプを${res.added_help}人追加` : ""}）。内容を確かめてから「公開する」を押してください。`,
      "success"
    );
  } catch (err) {
    if (err instanceof AuthError || err.status === 403) {
      importEls.dialog.close();
      handleAuthError(err);
    } else {
      importEls.message.textContent = err.message;
      importEls.apply.disabled = false;
    }
  } finally {
    importEls.apply.classList.remove("busy");
  }
}
