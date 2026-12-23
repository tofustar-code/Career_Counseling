// 모든 화면이 함께 쓰는 기능
(() => {
  "use strict";
  const cfg = window.APP_CONFIG;
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const pad = n => String(n).padStart(2, "0");

  // 화면 요소 만들기 : 글자는 항상 텍스트로만 넣어 입력값이 코드로 실행되지 않음
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value" || k === "checked" || k === "disabled") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    el.append(...children.flat(Infinity).filter(c => c != null && c !== false));
    return el;
  }

  // ---------- 날짜와 시간 ----------
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = s => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const hm = t => String(t || "").slice(0, 5);
  const todayKey = () => ymd(new Date());
  const fmtDate = (s, long) => s ? new Intl.DateTimeFormat("ko-KR", {
    year: long ? "numeric" : undefined, month: "long", day: "numeric", weekday: "short"
  }).format(parseYmd(s)) : "날짜 미정";
  const fmtStamp = s => new Date(s).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const slotRange = s => `${hm(s.start_time)}~${hm(s.end_time)}`;
  const slotStart = s => { const d = parseYmd(s.slot_date); const [H, M] = hm(s.start_time).split(":").map(Number); d.setHours(H, M); return d; };
  const isBookable = s => s.is_open && s.booked_count < s.capacity && slotStart(s) > new Date();
  const periodName = t => cfg.PERIODS.find(p => p.start === hm(t))?.name || "";

  const STATUS = { requested: "신청 접수", confirmed: "일정 확정", completed: "상담 완료", cancelled: "신청 취소" };
  const statusBadge = s => h("span", { class: `badge ${s}` }, STATUS[s] || s);
  const identity = b => [b.grade, b.class_no && `${b.class_no}반`, b.student_no && `${b.student_no}번`].filter(Boolean).join(" ");

  // ---------- 서버 연결 (구글 Apps Script) ----------
  const MSG = {
    NO_SERVER: "아직 준비 중이에요. config.js에 구글 웹 앱 주소를 넣어 주세요.",
    SETUP_REQUIRED: "아직 준비 중이에요. 스크립트 속성에 관리자 비밀번호를 12자 이상으로 등록해 주세요.",
    NETWORK: "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.",
    UNKNOWN_RESULT: "처리됐는지 확인하지 못했어요. 새로고침해서 확인해 주세요.",
    BUSY: "접속이 몰리고 있어요. 잠시 후 다시 시도해 주세요.",
    SERVER_ERROR: "잠시 문제가 생겼어요. 조금 뒤에 다시 시도해 주세요.",
    INVALID_INPUT: "입력한 내용을 다시 확인해 주세요.",
    SLOT_FULL: "방금 마감된 시간이에요. 다른 시간을 골라 주세요.",
    SLOT_UNAVAILABLE: "더 이상 신청할 수 없는 시간이에요. 다른 시간을 골라 주세요.",
    SAME_SLOT: "지금 예약한 시간과 같아요.",
    TOO_MANY_BOOKINGS: "이 전화번호로 신청한 상담이 이미 5건이에요. ‘내 예약’에서 확인해 주세요.",
    BOOKING_CLOSED: "이미 끝났거나 취소된 예약이에요."
  };
  // 여러 번 보내도 결과가 같은 요청 : 연결이 끊기면 자동으로 다시 보냄
  const RETRY = new Set(["slots", "book", "homeroom/open", "homeroom/messages", "homeroom/send", "admin/all", "admin/message"]);
  const admin = {
    get token() { return sessionStorage.getItem("counseling-admin") || ""; },
    set token(v) { if (v) sessionStorage.setItem("counseling-admin", v); else sessionStorage.removeItem("counseling-admin"); }
  };
  // 처리하는 동안 화면을 잠가 두 번 눌리거나 쓰던 글이 사라지지 않게 함
  let busy = 0, lastFocus = null;
  function setBusy(on) {
    if (on ? busy++ : --busy) return;
    if (on) lastFocus = document.activeElement;
    document.documentElement.classList.toggle("busy", on);
    $$("header,main,dialog").forEach(el => { el.inert = on; });
    if (!on && lastFocus?.isConnected && document.activeElement === document.body) lastFocus.focus({ preventScroll: true });
  }
  async function api(action, body = {}, { quiet } = {}) {
    const error = code => Object.assign(new Error(MSG[code] || MSG.SERVER_ERROR), { code });
    if (!cfg.SERVER_URL) throw error("NO_SERVER");
    const payload = JSON.stringify({ action, body, ...(action.startsWith("admin/") ? { admin: admin.token } : {}) });
    if (!quiet) setBusy(true);
    try {
      for (let left = RETRY.has(action) ? 2 : 0; ; left--) {
        let data;
        try {
          const res = await fetch(cfg.SERVER_URL, {
            method: "POST", body: payload, headers: { "Content-Type": "text/plain;charset=utf-8" },
            credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(60000)
          });
          data = await res.json();
        } catch {
          if (left > 0) { await new Promise(r => setTimeout(r, 700 + Math.random() * 1000)); continue; }
          throw error(RETRY.has(action) ? "NETWORK" : "UNKNOWN_RESULT");
        }
        if (data.error) throw error(data.error);
        return data;
      }
    } finally { if (!quiet) setBusy(false); }
  }
  // 신청 가능한 앞으로의 시간 (120일)
  const loadOpenSlots = async () => (await api("slots", {}, { quiet: true })).slots;

  // ---------- 달력 ----------
  // info(날짜) → { disabled, cls, label, body }
  function calendar(box, { month, selected, info, onSelect, onMonth, minMonth }) {
    const y = month.getFullYear(), m = month.getMonth();
    const move = n => onMonth(new Date(y, m + n, 1));
    const grid = h("div", { class: "cal-grid" });
    [..."일월화수목금토"].forEach((w, i) => grid.append(h("div", { class: `cal-week${i === 0 ? " sun" : ""}` }, w)));
    for (let i = 0; i < new Date(y, m, 1).getDay(); i++) grid.append(h("span"));
    const last = new Date(y, m + 1, 0).getDate();
    for (let n = 1; n <= last; n++) {
      const key = ymd(new Date(y, m, n)), x = info(key) || {};
      grid.append(h("button", {
        type: "button", disabled: !!x.disabled,
        class: `cal-day ${x.cls || ""}${key === selected ? " selected" : ""}${key === todayKey() ? " today" : ""}`,
        "aria-label": `${fmtDate(key)} ${x.label || ""}`, "aria-pressed": String(key === selected),
        onclick: () => onSelect(key)
      }, h("span", { class: "cal-num" }, String(n)), x.body));
    }
    box.replaceChildren(
      h("div", { class: "cal-head" },
        h("button", { type: "button", class: "icon-btn", "aria-label": "이전 달", disabled: !!minMonth && month <= minMonth, onclick: () => move(-1) }, "‹"),
        h("strong", { "aria-live": "polite" }, `${y}년 ${m + 1}월`),
        h("button", { type: "button", class: "icon-btn", "aria-label": "다음 달", onclick: () => move(1) }, "›")),
      grid);
  }

  // 신청 화면과 일정 변경 화면이 함께 쓰는 날짜·시간 선택
  function slotPicker(calBox, timeBox, slots, onPick) {
    const open = slots.filter(isBookable);
    const thisMonth = new Date(); thisMonth.setDate(1); thisMonth.setHours(0, 0, 0, 0);
    let month = open.length ? parseYmd(open[0].slot_date) : new Date(thisMonth), date = null, picked = null;
    month.setDate(1);
    function draw() {
      calendar(calBox, {
        month, selected: date, minMonth: thisMonth,
        info: key => {
          const n = open.filter(s => s.slot_date === key).length;
          return { disabled: !n, cls: n ? "open" : "", label: n ? `신청 가능 ${n}개 시간` : "신청 불가", body: n ? h("small", {}, `${n}개`) : null };
        },
        onSelect: k => { date = k; picked = null; onPick(null); draw(); },
        onMonth: v => { month = v; draw(); }
      });
      if (!open.length) {
        timeBox.replaceChildren(h("p", { class: "empty" }, "지금은 신청할 수 있는 시간이 없어요. 새 시간이 열리면 다시 확인해 주세요."));
      } else if (!date) {
        timeBox.replaceChildren(h("p", { class: "empty" }, "달력에서 초록색 날짜를 눌러 주세요."));
      } else {
        timeBox.replaceChildren(h("h3", {}, fmtDate(date)), h("div", { class: "time-grid" },
          open.filter(s => s.slot_date === date).map(s => h("button", {
            type: "button", class: `time-btn${picked?.id === s.id ? " selected" : ""}`, "aria-pressed": String(picked?.id === s.id),
            onclick: () => { picked = s; draw(); onPick(s); }
          }, h("b", {}, slotRange(s)), h("small", {}, periodName(s.start_time))))));
      }
    }
    draw();
    return { open, choose(s) { picked = s; date = s.slot_date; month = parseYmd(date); month.setDate(1); draw(); onPick(s); } };
  }

  // ---------- 알림말, 복사, 파일 저장 ----------
  let toastTimer;
  function toast(text, bad) {
    let el = $("#toast");
    if (!el) document.body.append(el = h("div", { id: "toast", role: "status", "aria-live": "polite", popover: "manual" }));
    // 상담 창(dialog)보다 위에 보이도록 최상위 층에 띄움
    if (el.showPopover) { if (el.matches(":popover-open")) el.hidePopover(); el.showPopover(); }
    el.textContent = text;
    el.className = `show${bad ? " bad" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = ""; if (el.hidePopover) el.hidePopover(); }, 4200);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch {
      const t = h("textarea", { class: "offscreen", value: text });
      document.body.append(t); t.select();
      const ok = document.execCommand("copy"); t.remove(); return ok;
    }
  }
  function saveBlob(blob, name) {
    const url = URL.createObjectURL(blob), a = h("a", { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  const loaded = {};
  function loadScript(src) {
    return loaded[src] ||= new Promise((ok, no) => {
      document.head.append(h("script", { src, onload: ok, onerror: () => { delete loaded[src]; no(new Error("기능을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.")); } }));
    });
  }

  // 휴대전화 캘린더에 저장 (이름은 넣지 않음)
  function saveIcs(slot, topic) {
    const f = t => `${slot.slot_date.replaceAll("-", "")}T${hm(t).replace(":", "")}00`;
    const text = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//career-counseling//KO", "BEGIN:VEVENT",
      `UID:${slot.slot_date}-${hm(slot.start_time).replace(":", "")}@career-counseling`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`,
      `DTSTART;TZID=Asia/Seoul:${f(slot.start_time)}`, `DTEND;TZID=Asia/Seoul:${f(slot.end_time)}`,
      "SUMMARY:두부쌤 진로상담", `DESCRIPTION:${topic || ""}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:두부쌤 진로상담", "TRIGGER:-P1D", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR"].join("\r\n");
    saveBlob(new Blob([text], { type: "text/calendar;charset=utf-8" }), `진로상담_${slot.slot_date}.ics`);
  }

  // 예약증 (비밀번호는 표시하지 않음)
  function receiptNode(b) {
    return h("div", { class: "receipt" },
      h("p", { class: "receipt-brand" }, "두부쌤 진로상담방"), h("h3", {}, "상담 예약증"),
      h("dl", {},
        h("dt", {}, "학생"), h("dd", {}, b.name),
        h("dt", {}, "일시"), h("dd", {}, `${fmtDate(b.slot_date, true)} ${slotRange(b)}`),
        h("dt", {}, "주제"), h("dd", {}, b.topic || "미기재"),
        h("dt", {}, "상태"), h("dd", {}, STATUS[b.status])));
  }
  async function saveReceipt(node, date) {
    try {
      await loadScript("https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js");
      const canvas = await window.html2canvas(node, { scale: 3, backgroundColor: "#ffffff", logging: false });
      canvas.toBlob(b => { saveBlob(b, `상담예약증_${date}.png`); toast("예약증 이미지를 저장했어요."); });
    } catch { toast("이미지를 저장하지 못했어요. 화면을 캡처해 주세요.", true); }
  }
  async function shareBooking(b) {
    const text = `[두부쌤 진로상담 예약]\n학생: ${b.name}\n일시: ${fmtDate(b.slot_date, true)} ${slotRange(b)}\n주제: ${b.topic || "미기재"}\n\n예약 확인·변경: ${cfg.SITE_URL}check.html`;
    if (navigator.share) {
      try { await navigator.share({ title: "진로상담 예약", text }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    toast(await copyText(text) ? "예약 내용을 복사했어요. 카카오톡에 붙여 넣으세요." : "복사하지 못했어요.", false);
  }

  // ---------- 진로진학보고서 : 샘플 양식 ----------
  const REPORT_NOTICE = [
    "선생님, 안녕하세요.\n진로진학상담 피드백 결과를 전달드립니다.",
    "상담 결과를 학생들의 성장과 발전을 돕는 자료로 활용해 주시는 점에 깊이 감사드립니다. 상담 결과를 활용하실 때 다음의 두 가지 사항을 신중하게 고려해 주시기를 부탁드립니다.",
    "• 정보 관리의 신중성: 상담 과정에서 얻게 된 학생들의 사적인 정보(개인의 취약점, 가정 배경 등)는 철저히 비밀이 유지될 수 있도록 관리해 주십시오. 이는 학생과의 신뢰 관계 유지와 개인 정보 보호를 위해 매우 중요한 부분입니다.",
    "• 피드백 전달의 조심성: 학생과의 개별 상담 시, 상담 결과의 내용(특히 개선이 필요한 부분이나 민감한 내용)을 지나치게 직설적이거나 적나라한 표현으로 전달하는 것은 지양해 주십시오. 학생이 긍정적인 방향으로 성장할 수 있도록 공감적이고 격려하는 어조로 피드백을 구성하여 전달해 주시면 감사하겠습니다.",
    "학생들이 상담을 통해 희망과 동기를 얻고 건강하게 성장할 수 있도록, 선생님의 따뜻한 지도와 격려 부탁드립니다. 감사합니다."
  ];
  // 제미나이 결과에 섞이는 마크다운 기호 정리
  const cleanReport = text => String(text || "").replace(/\r/g, "").split("\n")
    .map(l => l.replace(/^\s*#{1,6}\s*/, "").replace(/\*\*|__|`/g, "").replace(/^\s*[*\-‧·]\s+/, "• ").trim())
    .filter(l => !/^(-{3,}|={3,})$/.test(l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();

  const cell = "border:1px solid #333;padding:6px 14px;";
  function reportNode({ student, date, body }) {
    const row = (k, v) => h("tr", {}, h("th", { style: `${cell}background:#faf3dc;font-weight:bold` }, k), h("td", { style: `${cell}min-width:180px` }, v));
    return h("article", { class: "report" },
      h("h2", {}, "담임 선생님께 드리는 진로진학상담 피드백"),
      h("table", { style: "border-collapse:collapse" }, h("tbody", {}, row("상담학생", student), row("상 담 일", date))),
      cleanReport(body).split("\n").filter(Boolean).map(l =>
        /^\d+\.\s/.test(l) ? h("h3", {}, l)
          : h("p", { class: /^•/.test(l) ? "r-bullet" : /^[①-⑳]/.test(l) ? "r-item" : "" }, l)),
      h("div", { class: "report-notice" }, REPORT_NOTICE.map(t => h("p", { class: /^•/.test(t) ? "r-bullet" : "" }, t))));
  }
  function printReport(data) {
    $("#printArea")?.remove();
    document.body.append(h("div", { id: "printArea" }, reportNode(data)));
    document.body.classList.add("printing");
    window.addEventListener("afterprint", () => { document.body.classList.remove("printing"); $("#printArea")?.remove(); }, { once: true });
    window.print();
  }
  // 한글·워드에 표와 제목을 유지한 채 붙여 넣기
  async function copyReport(data) {
    const node = reportNode(data);
    try {
      await navigator.clipboard.write([new ClipboardItem({
        "text/html": new Blob([node.outerHTML], { type: "text/html" }),
        "text/plain": new Blob([[...node.querySelectorAll("h2,h3,p,tr")].map(e => e.textContent).join("\n")], { type: "text/plain" })
      })]);
      return true;
    } catch { return copyText([...node.querySelectorAll("h2,h3,p,tr")].map(e => e.textContent).join("\n")); }
  }

  // 이전 버전이 브라우저에 남긴 이름·연락처 지우기
  try { Object.keys(localStorage).filter(k => k.startsWith("dubu_receipt_")).forEach(k => localStorage.removeItem(k)); } catch { /* 저장소 차단 */ }

  // 큰 글씨
  const big = "counseling-big-text";
  try { if (localStorage.getItem(big) === "1") document.documentElement.classList.add("big"); } catch { /* 저장소 차단 */ }
  document.addEventListener("DOMContentLoaded", () => {
    const b = $("#bigText"); if (!b) return;
    const sync = () => b.setAttribute("aria-pressed", String(document.documentElement.classList.contains("big")));
    b.onclick = () => {
      const on = document.documentElement.classList.toggle("big"); sync();
      try { localStorage.setItem(big, on ? "1" : "0"); } catch { /* 저장소 차단 */ }
    };
    sync();
  });

  window.App = { cfg, $, $$, h, pad, ymd, parseYmd, addDays, hm, todayKey, fmtDate, fmtStamp, slotRange, slotStart, isBookable, periodName,
    STATUS, statusBadge, identity, api, admin, loadOpenSlots, calendar, slotPicker, toast, copyText, saveBlob,
    loadScript, saveIcs, receiptNode, saveReceipt, shareBooking, cleanReport, reportNode, printReport, copyReport };
})();
