// 관리자(상담교사) 화면
(() => {
  "use strict";
  const A = window.App, { $, $$, h, cfg } = A;
  const D = { rev: 0, bookings: [], slots: [], notifs: [] };
  let tab = "home", filter = "requested", day = A.todayKey(), month = new Date(), timer = null;
  let openId = null, dirty = false;
  month.setDate(1); month.setHours(0, 0, 0, 0);
  const picked = new Set();
  const nameOf = b => b.student_name || b.applicant_name || "이름 미기재";
  const fail = (text, error) => { console.error(error); A.toast(["BUSY", "UNKNOWN_RESULT"].includes(error?.code) ? error.message : text, true); };

  // ---------- 자료 불러오기 ----------
  function apply(x) {
    if (x.rev < D.rev) return; // 늦게 도착한 이전 자료는 버림
    const by = (rows, k) => new Map(rows.map(r => [r[k], r]));
    const slotBy = by(x.slots, "id"), noteBy = by(x.notes, "booking_id"), reportBy = by(x.reports, "booking_id"), linkBy = by(x.links, "id");
    const msgBy = new Map(), linksBy = new Map();
    x.links.forEach(l => linksBy.set(l.booking_id, [...(linksBy.get(l.booking_id) || []), l]));
    x.messages.forEach(m => { const id = linkBy.get(m.share_link_id)?.booking_id; msgBy.set(id, [...(msgBy.get(id) || []), m]); });
    const now = new Date(), recent = A.ymd(A.addDays(now, -30)), noSlot = { slot_date: "2000-01-01", start_time: "00:00", end_time: "00:00" };
    D.rev = x.rev; D.notifs = x.notifs;
    D.slots = x.slots.sort((a, b) => (a.slot_date + a.start_time).localeCompare(b.slot_date + b.start_time));
    D.bookings = x.bookings.map(b => {
      const slot = slotBy.get(b.slot_id) || noSlot, note = noteBy.get(b.id) || {}, report = reportBy.get(b.id) || {};
      const messages = (msgBy.get(b.id) || []).sort((p, q) => p.created_at.localeCompare(q.created_at));
      const bl = (linksBy.get(b.id) || []).sort((p, q) => q.created_at.localeCompare(p.created_at));
      const active = ["requested", "confirmed"].includes(b.status), past = A.slotStart(slot) < now;
      return {
        ...b, slot, note, report, messages, links: bl, link: bl.find(l => !l.revoked_at && new Date(l.expires_at) > now),
        at: slot.slot_date + slot.start_time,
        needNote: (active && past) || (b.status === "completed" && !note.note),
        needReport: b.status === "completed" && !!note.note && !report.body && slot.slot_date >= recent,
        waiting: messages.at(-1)?.sender_role === "homeroom"
      };
    }).sort((a, b) => a.at.localeCompare(b.at));
    $("#loadError").textContent = "";
    render();
  }
  // 바뀐 것이 있을 때만 전체 자료를 받아 옴
  async function load(quiet) {
    try {
      const x = await A.api("admin/all", quiet ? { rev: D.rev } : {}, { quiet });
      if (!x.unchanged) apply(x);
      $("#loadError").textContent = "";
    } catch (e) {
      console.error(e);
      if (e.code !== "AUTH_REQUIRED") { $("#loadError").textContent = `자료를 불러오지 못했습니다. ${e.message}`; return; }
      if (quiet && (dirty || dlg.open)) return; // 쓰던 글을 지키고, 저장할 때 다시 로그인하도록 함
      screen(false); $("#loginError").textContent = "로그인 시간이 끝났습니다. 다시 로그인해 주세요.";
    }
  }
  // 관리자 작업 : 끝나면 최신 자료로 화면을 바꾸고 결과를 돌려줌. 실패하면 null
  async function act(action, body, failText) {
    for (;;) {
      try { const x = await A.api(action, body); apply(x); return x; }
      catch (e) {
        if (e.code === "AUTH_REQUIRED") { if (await relogin()) continue; return null; }
        fail(e.code === "SLOT_HAS_BOOKINGS" ? "신청이나 취소 내역이 연결된 시간은 삭제할 수 없습니다. ‘마감’을 눌러 주세요."
          : e.code === "BOOKING_CLOSED" ? "신청자가 방금 취소한 상담입니다. 새로고침해 주세요." : failText, e);
        return null;
      }
    }
  }
  // 로그인 시간이 끝나도 쓰던 글을 잃지 않도록 그 자리에서 다시 로그인
  function relogin() {
    return new Promise(done => {
      let ok = false;
      const pw = h("input", { type: "password", autocomplete: "current-password", required: true }), err = h("p", { class: "error", role: "alert" });
      const box = h("dialog", { class: "small-dlg", "aria-label": "다시 로그인" }, h("form", {
        class: "dlg-body", onsubmit: async e => {
          e.preventDefault(); err.textContent = "";
          try { A.admin.token = (await A.api("admin/login", { password: pw.value })).admin; ok = true; box.close(); }
          catch (x) { err.textContent = loginMessage(x); }
        }
      }, h("h2", {}, "다시 로그인해 주세요"), h("p", { class: "hint" }, "로그인 시간이 끝났습니다. 작성하던 내용은 그대로 있습니다."),
        h("label", { class: "field" }, "관리자 비밀번호", pw), err,
        h("div", { class: "actions" }, h("button", { type: "button", class: "btn ghost", onclick: () => box.close() }, "닫기"), h("button", { class: "btn primary" }, "로그인"))));
      box.addEventListener("close", () => { box.remove(); done(ok); });
      document.body.append(box); box.showModal();
    });
  }

  // ---------- 화면 그리기 ----------
  // 열려 있는 상담 창은 다시 그리지 않아 작성 중인 글이 지워지지 않음
  function render() {
    $$("#tabs button").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
    ["home", "list", "students", "talk", "slots"].forEach(t => { $(`#tab-${t}`).hidden = t !== tab; });
    const waiting = D.bookings.filter(b => b.waiting).length;
    $("#talkCount").hidden = !waiting; $("#talkCount").textContent = waiting;
    const late = people().filter(PEOPLE.late[1]).length;
    $("#studentCount").hidden = !late; $("#studentCount").textContent = late;
    renderBell();
    ({ home: renderHome, list: renderList, students: renderStudents, talk: renderTalk, slots: renderSlots })[tab]();
  }
  const FILTERS = {
    requested: ["새 신청", b => b.status === "requested"], confirmed: ["확정", b => b.status === "confirmed"],
    today: ["오늘 상담", b => b.slot.slot_date === A.todayKey() && b.status !== "cancelled"],
    needNote: ["기록 필요", b => b.needNote], needReport: ["보고서 필요", b => b.needReport],
    waiting: ["담임 답변 대기", b => b.waiting], completed: ["완료", b => b.status === "completed"],
    cancelled: ["취소", b => b.status === "cancelled"], all: ["전체", () => true]
  };
  const show = f => { filter = f; tab = "list"; picked.clear(); render(); };

  function marks(b) {
    return h("span", { class: "marks" }, b.waiting && h("span", { class: "badge alert" }, "담임 답변 대기"),
      b.needNote && h("span", { class: "badge alert" }, "기록 필요"), b.needReport && h("span", { class: "badge" }, "보고서 필요"), A.statusBadge(b.status));
  }
  // 상담 시간이 지났는데 학생이 오지 않은 경우 : 한 번에 취소로 옮김
  const noShow = b => ["requested", "confirmed"].includes(b.status) && A.slotStart(b.slot) < new Date() && h("button", {
    type: "button", class: "btn danger small", "aria-label": `${nameOf(b)} 미방문 처리`, onclick: () => {
      if (mayLeave() && confirm(`${nameOf(b)} ${A.fmtDate(b.slot.slot_date)} ${A.slotRange(b.slot)}\n학생이 방문하지 않아 취소로 옮길까요?`)) changeStatus(b, "cancelled", "미방문으로 취소했습니다.");
    }
  }, "미방문");
  const line = (b, extra) => h("div", { class: "item" }, extra,
    h("button", { type: "button", class: "main", onclick: () => openDetail(b.id) },
      h("b", {}, nameOf(b)), ` ${A.identity(b)}`,
      h("small", {}, `${A.fmtDate(b.slot.slot_date)} ${A.slotRange(b.slot)} · ${b.topic || "주제 미기재"}`)), marks(b), noShow(b));
  const empty = t => h("p", { class: "empty" }, t);

  function renderHome() {
    $("#tasks").replaceChildren(...["requested", "today", "needNote", "needReport", "waiting"].map(k => {
      const n = D.bookings.filter(FILTERS[k][1]).length;
      return h("button", { type: "button", class: `task${n ? " has" : ""}`, onclick: () => show(k) }, h("span", {}, FILTERS[k][0]), h("b", {}, String(n)));
    }));
    const live = D.bookings.filter(b => b.status !== "cancelled");
    A.calendar($("#adminCal"), {
      month, selected: day, onSelect: k => { day = k; renderHome(); }, onMonth: m => { month = m; renderHome(); },
      info: key => {
        const xs = live.filter(b => b.slot.slot_date === key);
        return { label: `상담 ${xs.length}건`, body: [...xs.slice(0, 3).map(b => h("span", { class: `ev ${b.status}` }, `${A.hm(b.slot.start_time)} ${nameOf(b)}`)), xs.length > 3 && h("small", {}, `외 ${xs.length - 3}건`)].filter(Boolean) };
      }
    });
    const xs = live.filter(b => b.slot.slot_date === day);
    $("#dayBox").replaceChildren(h("h2", {}, day === A.todayKey() ? `오늘 ${A.fmtDate(day)}` : A.fmtDate(day)),
      ...(xs.length ? xs.map(b => line(b)) : [empty("예정된 상담이 없습니다.")]));
    const mk = A.ymd(month).slice(0, 7), ms = live.filter(b => b.slot.slot_date.startsWith(mk)), topics = {};
    ms.forEach(b => { topics[b.topic] = (topics[b.topic] || 0) + 1; });
    const top = Object.entries(topics).sort((a, b) => b[1] - a[1])[0];
    $("#stats").textContent = `${month.getMonth() + 1}월 상담 ${ms.length}건, 완료 ${ms.filter(b => b.status === "completed").length}건${top ? `, 가장 많은 주제는 ‘${top[0]}’ ${top[1]}건` : ""}`;
  }

  function currentList() {
    const q = $("#q").value.trim().toLowerCase();
    const xs = D.bookings.filter(b => (q || FILTERS[filter][1](b)) && (!q || [b.student_name, b.applicant_name, A.identity(b), b.topic, b.phone, b.slot.slot_date].join(" ").toLowerCase().includes(q)));
    return ["completed", "cancelled", "all"].includes(filter) || q ? xs.reverse() : xs;
  }
  function renderList() {
    $("#filters").replaceChildren(...Object.entries(FILTERS).map(([k, [label, fn]]) => h("button", {
      type: "button", class: "chip", "aria-pressed": String(k === filter), onclick: () => { $("#q").value = ""; show(k); }
    }, `${label} ${D.bookings.filter(fn).length}`)));
    const selecting = filter === "requested" && !$("#q").value.trim(), xs = currentList();
    $("#bulk").hidden = !(xs.length && (selecting || filter === "cancelled"));
    $("#bulkConfirm").hidden = !selecting; $("#purge").hidden = filter !== "cancelled";
    $("#list").replaceChildren(...(xs.length ? xs.map(b => line(b, selecting && h("input", {
      type: "checkbox", "aria-label": `${nameOf(b)} 선택`, checked: picked.has(b.id), onchange: e => { e.target.checked ? picked.add(b.id) : picked.delete(b.id); }
    }))) : [empty("해당하는 상담이 없습니다.")]));
  }
  $("#q").addEventListener("input", renderList);

  function renderTalk() {
    const xs = D.bookings.filter(b => b.links.length).sort((a, b) => (b.waiting - a.waiting)
      || (b.messages.at(-1)?.created_at || b.links[0].created_at).localeCompare(a.messages.at(-1)?.created_at || a.links[0].created_at));
    $("#talkList").replaceChildren(...(xs.length ? xs.map(b => {
      const m = b.messages.at(-1), seen = b.links.map(l => l.last_used_at).filter(Boolean).sort().at(-1);
      return h("div", { class: "item" }, h("button", { type: "button", class: "main", onclick: () => openDetail(b.id, "dTalk") },
        h("b", {}, `${b.links[0].teacher_label} · ${nameOf(b)}`),
        h("small", {}, m ? `${m.sender_role === "homeroom" ? "담임" : "나"}: ${m.message.replace(/\s+/g, " ").slice(0, 70)}` : "아직 메시지가 없습니다."),
        h("small", {}, seen ? `담임 마지막 열람 ${A.fmtStamp(seen)}` : "담임이 아직 열어 보지 않음")),
        h("span", { class: "marks" }, b.report.shared_at && h("span", { class: "badge completed" }, "보고서 전달"),
          b.waiting ? h("span", { class: "badge alert" }, "답변 대기") : !b.link && h("span", { class: "badge cancelled" }, "링크 만료")));
    }) : [empty("아직 담임 선생님께 보낸 링크가 없습니다. 상담을 열어 ‘담임 소통’에서 만들 수 있습니다.")]));
  }

  // 같은 이름과 입학연도(없으면 전화번호 뒷자리)를 한 학생으로 묶음
  const personKey = b => `${nameOf(b).replace(/\s/g, "")}|${b.entry_year || String(b.phone || "").slice(-4)}`;
  const historyOf = b => D.bookings.filter(x => x.status !== "cancelled" && personKey(x) === personKey(b));
  // ---------- 학생 관리 ----------
  function people() {
    const groups = new Map(), now = new Date();
    D.bookings.forEach(b => { const k = personKey(b); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b); });
    return [...groups].map(([key, list]) => {
      const last = list.at(-1), active = list.filter(b => ["requested", "confirmed"].includes(b.status));
      return {
        key, list, last, name: nameOf(last), who: A.identity(last) || last.applicant_type || "",
        next: active.filter(b => A.slotStart(b.slot) >= now), late: active.filter(b => A.slotStart(b.slot) < now),
        done: list.filter(b => b.status === "completed").length, cancelled: list.filter(b => b.status === "cancelled").length
      };
    }).sort((a, b) => (!a.last.grade - !b.last.grade) || a.who.localeCompare(b.who, "ko", { numeric: true }) || a.name.localeCompare(b.name, "ko"));
  }
  const PEOPLE = {
    all: ["전체", () => true], late: ["방문 확인 필요", p => p.late.length > 0], next: ["상담 예정", p => p.next.length > 0],
    done: ["상담 완료", p => p.done > 0], cancelled: ["취소 있음", p => p.cancelled > 0]
  };
  let who = "all";
  const opened = new Set(); // 화면을 다시 그려도 펼쳐 둔 학생은 그대로 둠
  function renderStudents() {
    const q = $("#sq").value.replace(/[\s-]/g, "").toLowerCase(), sel = $("#sGrade"), all = people();
    const grades = [...new Set(all.map(p => p.last.grade).filter(Boolean))].sort(), was = sel.value;
    sel.replaceChildren(h("option", { value: "" }, "모든 학년"), ...grades.map(g => h("option", { value: g }, g)));
    sel.value = grades.includes(was) ? was : "";
    const base = all.filter(p => (!sel.value || p.last.grade === sel.value)
      && (!q || [p.name, p.who, ...p.list.map(b => b.phone)].join("|").replace(/[\s-]/g, "").toLowerCase().includes(q)));
    $("#studentFilters").replaceChildren(...Object.entries(PEOPLE).map(([k, [label, fn]]) => h("button", {
      type: "button", class: "chip", "aria-pressed": String(k === who), onclick: () => { who = k; renderStudents(); }
    }, `${label} ${base.filter(fn).length}`)));
    const xs = base.filter(PEOPLE[who][1]);
    $("#studentList").replaceChildren(...(xs.length ? xs.slice(0, 100).map(p => {
      const phone = p.last.phone || "", next = p.next[0];
      const node = h("details", { class: "person" },
        h("summary", {}, h("b", {}, p.name), ` ${p.who} `, p.late.length > 0 && h("span", { class: "badge alert" }, "방문 확인 필요"),
          h("small", {}, [next && `다음 상담 ${A.fmtDate(next.slot.slot_date)} ${A.hm(next.slot.start_time)}`, `완료 ${p.done}회`, p.cancelled && `취소 ${p.cancelled}회`].filter(Boolean).join(" · "))),
        phone && h("p", {}, "전화번호 ", h("a", { href: `tel:${phone.replace(/[^\d+]/g, "")}` }, phone)),
        [...p.list].reverse().map(b => h("div", { class: "box" },
          h("div", { class: "row" }, h("b", {}, `${A.fmtDate(b.slot.slot_date, true)} ${A.hm(b.slot.start_time)} · ${b.topic || "주제 미기재"}`), marks(b)),
          b.note.note && h("p", { class: "quote" }, b.note.note), b.note.follow_up && h("p", {}, `후속 조치: ${b.note.follow_up}`),
          h("div", { class: "toolbar end" }, noShow(b), h("button", { type: "button", class: "btn ghost small", onclick: () => openDetail(b.id) }, "열기")))));
      node.open = opened.has(p.key);
      node.addEventListener("toggle", () => { node.open ? opened.add(p.key) : opened.delete(p.key); });
      return node;
    }) : [empty("해당하는 학생이 없습니다.")]), ...(xs.length > 100 ? [empty(`${xs.length}명 중 100명을 표시했습니다. 이름이나 학년으로 찾아보세요.`)] : []));
  }
  $("#sq").addEventListener("input", renderStudents);
  $("#sGrade").addEventListener("change", renderStudents);
  // ---------- 알림 ----------
  function renderBell() {
    const n = D.notifs.filter(x => !x.read_at).length;
    $("#bellCount").hidden = !n; $("#bellCount").textContent = n;
    document.title = `${n ? `(${n}) ` : ""}상담 관리 | 두부쌤 진로상담방`;
    $("#bellPop").replaceChildren(n && h("button", { type: "button", onclick: () => readNotifs(D.notifs.filter(x => !x.read_at)) }, "모두 읽음으로 표시") || "",
      ...(D.notifs.length ? D.notifs.map(x => h("button", {
        type: "button", class: x.read_at ? "" : "unread", onclick: () => {
          $("#bellPop").hidden = true; readNotifs([x]); openDetail(x.booking_id, x.event_type === "homeroom_message" ? "dTalk" : null);
        }
      }, x.message, h("small", {}, A.fmtStamp(x.created_at)))) : [empty("알림이 없습니다.")]));
  }
  async function readNotifs(xs) {
    const list = xs.filter(n => !n.read_at); if (!list.length) return;
    list.forEach(n => { n.read_at = new Date().toISOString(); });
    renderBell();
    try { await A.api("admin/read", { ids: list.map(n => n.id) }, { quiet: true }); } catch (e) { console.error(e); }
  }
  $("#bell").onclick = () => { const p = $("#bellPop"); p.hidden = !p.hidden; $("#bell").setAttribute("aria-expanded", String(!p.hidden)); };
  document.addEventListener("click", e => { if (!e.target.closest("#bell,#bellPop")) $("#bellPop").hidden = true; });

  // ---------- 상담 한 건 ----------
  const dlg = $("#detail");
  const mayLeave = () => !dirty || confirm("저장하지 않은 내용이 있습니다. 저장하지 않고 닫을까요?");
  function closeDetail() { if (!mayLeave()) return; dirty = false; openId = null; dlg.close(); }
  dlg.addEventListener("cancel", e => { e.preventDefault(); closeDetail(); });
  window.addEventListener("beforeunload", e => { if (dirty) e.preventDefault(); });

  function openDetail(id, scrollTo) {
    const b = D.bookings.find(x => x.id === id);
    if (!b) { A.toast("삭제된 상담입니다.", true); return; }
    openId = id; dirty = false; drawDetail(b);
    if (!dlg.open) dlg.showModal();
    if (scrollTo) $(`#${scrollTo}`, dlg)?.scrollIntoView(); else dlg.scrollTop = 0;
    const unread = D.notifs.filter(n => n.booking_id === id && !n.read_at);
    if (unread.length) readNotifs(unread);
  }
  // 저장한 뒤 최신 자료로 상담 창을 다시 그림
  function redraw(section) {
    const top = dlg.scrollTop, b = D.bookings.find(x => x.id === openId); dirty = false;
    if (b) { drawDetail(b); dlg.scrollTop = top; if (section) $(`#${section}`, dlg)?.scrollIntoView(); }
  }
  async function changeStatus(b, status, text) {
    const x = await act("admin/status", { ids: [b.id], status }, "상태를 바꾸지 못했습니다.");
    if (x) { A.toast(x.changed ? text : "그사이 상태가 바뀐 상담입니다. 내용을 확인해 주세요.", !x.changed); redraw(); }
  }

  function drawDetail(b) {
    const past = A.slotStart(b.slot) < new Date();
    const steps = [["신청", true], ["확정", ["confirmed", "completed"].includes(b.status)], ["상담·기록", b.status === "completed" && !!b.note.note], ["보고서", !!b.report.body], ["담임 전달", !!b.report.shared_at]];
    // 상담 기록
    const note = h("textarea", { rows: 9, maxlength: 6000, value: b.note.note || "", placeholder: "상담에서 나눈 이야기를 적어 주세요.", oninput: () => { dirty = true; } });
    const follow = h("textarea", { rows: 3, maxlength: 1500, value: b.note.follow_up || "", placeholder: "다음 상담 계획, 담임 협조 사항 등", oninput: () => { dirty = true; } });
    // 상담 기록과 보고서를 함께 저장. 바꾸지 않은 항목은 보내지 않음
    async function save({ done, share, report } = {}) {
      const body = { id: b.id, done: !!done }, text = A.cleanReport(reportText.value);
      if (report && !text && !b.report.body) { A.toast("보고서 내용을 먼저 넣어 주세요.", true); return; }
      if (!report || note.value.trim() !== (b.note.note || "") || follow.value.trim() !== (b.note.follow_up || "")) Object.assign(body, { note: note.value, follow_up: follow.value });
      if (report || text !== (b.report.body || "")) Object.assign(body, { report: text, share });
      if (!await act("admin/save", body, "저장하지 못했습니다. 창을 닫지 말고 다시 시도해 주세요.")) return;
      A.toast(share ? "담임 화면에 보고서를 전달했습니다." : share === false ? "담임 화면에서 보고서를 숨겼습니다." : report ? "보고서를 저장했습니다."
        : done ? "상담을 완료로 저장했습니다." : "상담 기록을 저장했습니다.");
      redraw(done ? "dReport" : null);
    }

    // 보고서
    const nth = Math.max(1, historyOf(b).findIndex(x => x.id === b.id) + 1);
    const promptText = h("textarea", { rows: 9, "aria-label": "제미나이 요청문" });
    const maskInfo = h("p", { class: "hint" });
    const checked = h("input", { type: "checkbox", onchange: () => { copyBtn.disabled = !checked.checked; } });
    const copyBtn = h("button", {
      type: "button", class: "btn primary", disabled: true, onclick: async () => {
        if (!await A.copyText(promptText.value)) { A.toast("복사하지 못했습니다. 요청문을 직접 선택해 복사해 주세요.", true); return; }
        A.toast("요청문을 복사했습니다. 제미나이에 붙여 넣으세요.");
        window.open("https://gemini.google.com/app", "_blank", "noopener");
      }
    }, "복사하고 제미나이 열기");
    const promptBox = h("div", { class: "prompt", hidden: true },
      maskInfo, promptText,
      h("label", { class: "check", style: "margin:10px 0" }, checked, h("span", {}, "다른 사람 이름이나 학생을 알아볼 수 있는 내용이 없는지 확인했습니다.")), copyBtn);
    const makePrompt = () => {
      if (!note.value.trim()) { A.toast("상담 기록을 먼저 적어 주세요.", true); note.focus(); return; }
      const p = window.Report.buildPrompt({ booking: b, note: note.value, followUp: follow.value, nth });
      promptText.value = p.text; checked.checked = false; copyBtn.disabled = true;
      maskInfo.textContent = `이름, 연락처, 반·번호, 학교명 ${p.count}곳을 가렸습니다. 친구나 가족의 이름은 자동으로 찾지 못하니 직접 고쳐 주세요.`;
      promptBox.hidden = false;
    };
    const preview = h("div", { class: "preview" });
    const reportData = () => ({ student: `${A.identity(b)} ${nameOf(b)}`.trim(), date: A.fmtDate(b.slot.slot_date, true), body: reportText.value });
    const drawPreview = () => preview.replaceChildren(reportText.value.trim() ? A.reportNode(reportData()) : empty("보고서를 붙여 넣으면 완성된 모습이 여기에 나타납니다."));
    const reportText = h("textarea", { rows: 10, maxlength: 20000, value: b.report.body || "", placeholder: "제미나이가 작성한 보고서를 여기에 붙여 넣으세요.", oninput: () => { dirty = true; drawPreview(); } });
    drawPreview();
    function shareReport() {
      if (!b.link) { A.toast("아래 ‘담임 소통’에서 링크를 먼저 만들어 주세요.", true); $("#dTalk", dlg).scrollIntoView(); return; }
      if (confirm(`${b.link.teacher_label}께 이 보고서를 전달할까요?`)) save({ report: true, share: true });
    }

    // 담임 소통
    const label = h("input", { maxlength: 40, value: b.links[0]?.teacher_label || (b.grade && b.class_no ? `${b.grade} ${b.class_no}반 담임선생님` : ""), placeholder: "예: 1학년 2반 담임선생님" });
    const linkText = h("textarea", { rows: 7, readonly: true });
    const linkBox = h("div", { hidden: true }, h("label", { class: "field" }, "메신저로 보낼 안내문", linkText),
      h("button", { type: "button", class: "btn ghost small", onclick: async () => A.toast(await A.copyText(linkText.value) ? "안내문을 복사했습니다." : "복사하지 못했습니다.") }, "안내문 복사"));
    const sync = () => Object.assign(b, D.bookings.find(x => x.id === b.id));
    async function issue() {
      if (!label.value.trim()) { A.toast("담임 선생님 호칭을 적어 주세요.", true); label.focus(); return; }
      const x = await act("admin/link", { id: b.id, label: label.value.trim() }, "링크를 만들지 못했습니다."); if (!x) return;
      const url = new URL(`homeroom.html#t=${x.token}`, location.href).href;
      linkText.value = `안녕하세요. 진로상담실입니다.\n${A.identity(b)} ${nameOf(b)} 학생의 상담 일정을 안내드립니다.\n\n일시: ${A.fmtDate(b.slot.slot_date, true)} ${A.slotRange(b.slot)}\n주제: ${b.topic || "미기재"}\n\n참고할 내용이나 의견은 아래 링크에 남겨 주세요. 선생님만 볼 수 있는 링크이니 다른 분께 전달하지 말아 주세요.\n${url}`;
      linkBox.hidden = false;
      A.toast(await A.copyText(linkText.value) ? "안내문과 링크를 복사했습니다. 메신저에 붙여 넣으세요." : "링크를 만들었습니다. 안내문을 복사해 주세요.");
      sync(); drawLinks();
    }
    const linkState = h("div");
    function drawLinks() {
      const l = b.link;
      linkState.replaceChildren(l ? h("div", { class: "slot-line" },
        h("span", {}, h("b", {}, l.teacher_label), ` · ${A.fmtDate(A.ymd(new Date(l.expires_at)))}까지 · ${l.last_used_at ? `마지막 열람 ${A.fmtStamp(l.last_used_at)}` : "아직 열어 보지 않음"}`),
        h("span", {}, h("button", { type: "button", class: "btn ghost small", onclick: () => patchLink(l, false, "링크를 30일 연장했습니다.") }, "30일 연장"), " ",
          h("button", { type: "button", class: "btn danger small", onclick: () => confirm("이 링크를 바로 막을까요? 담임 선생님이 더 이상 열 수 없습니다.") && patchLink(l, true, "링크를 막았습니다.") }, "링크 막기")))
        : h("p", { class: "hint" }, b.links.length ? "사용할 수 있는 링크가 없습니다. 다시 만들면 이전 대화가 이어집니다." : "링크를 만들면 담임 선생님이 가입 없이 의견을 남길 수 있습니다."));
    }
    async function patchLink(l, revoke, text) {
      if (await act("admin/link/edit", { id: l.id, revoke }, "링크를 바꾸지 못했습니다.")) { A.toast(text); sync(); drawLinks(); }
    }
    drawLinks();
    const msgBox = h("div", { class: "messages" });
    const drawMsgs = () => msgBox.replaceChildren(...(b.messages.length ? b.messages.map(m => h("div", { class: `msg ${m.sender_role === "counselor" ? "mine" : ""}` },
      h("small", {}, `${m.sender_role === "homeroom" ? "담임" : "나"} ${A.fmtStamp(m.created_at)}`), h("p", {}, m.message))) : [empty("아직 주고받은 메시지가 없습니다.")]));
    drawMsgs();
    const msgText = h("textarea", { rows: 3, maxlength: 4000, placeholder: "담임 선생님께 보낼 메시지" });
    const TPL = {
      "상담 전 의견 요청": "학생과 진로상담을 할 예정입니다. 상담에 참고할 학교생활이나 학습 관련 의견이 있으면 알려 주세요.",
      "일정 안내 부탁": `상담 일정이 ${A.fmtDate(b.slot.slot_date)} ${A.slotRange(b.slot)}(으)로 확정됐습니다. 학생이 참여할 수 있도록 안내 부탁드립니다.`,
      "일정 변경": `상담 일정이 ${A.fmtDate(b.slot.slot_date)} ${A.slotRange(b.slot)}(으)로 바뀌었습니다. 학생에게 전달 부탁드립니다.`,
      "보고서 전달": "진로진학보고서를 이 화면에 올렸습니다. 학생 지도에 참고해 주세요.",
      "상담 후 협조": "상담을 마쳤습니다. 학생이 진로 탐색을 이어 갈 수 있도록 관심과 격려 부탁드립니다. 달라진 점이 있으면 알려 주세요."
    };
    let sending = null; // 연결이 끊겨 다시 보내도 같은 메시지가 두 번 남지 않음
    async function sendMsg() {
      const message = msgText.value.trim(); if (!message) { msgText.focus(); return; }
      if (!b.link) { A.toast("사용할 수 있는 링크가 없습니다. 링크를 먼저 만들어 주세요.", true); return; }
      const copied = await A.copyText("안녕하세요. 진로상담실입니다. 상담 소통 화면에 새 메시지를 남겼습니다. 전에 드린 링크에서 확인 부탁드립니다.");
      if (sending?.message !== message) sending = { id: crypto.randomUUID(), message };
      if (!await act("admin/message", { link_id: b.link.id, ...sending }, "메시지를 보내지 못했습니다.")) return;
      sending = null; msgText.value = ""; sync(); drawMsgs(); msgBox.scrollTop = msgBox.scrollHeight;
      A.toast(copied ? "메시지를 남겼습니다. 메신저로 알릴 문구도 복사했습니다." : "메시지를 남겼습니다. 담임 선생님께 메신저로 알려 주세요.");
    }

    const quiet = (label2, text) => text && [h("h3", {}, label2), h("p", { class: "quote" }, text)];
    dlg.replaceChildren(
      h("div", { class: "dlg-head" },
        h("div", { class: "row" }, h("h2", { id: "dTitle" }, `${nameOf(b)} ${A.identity(b)}`), h("span", {}, A.statusBadge(b.status), " ", h("button", { type: "button", class: "btn ghost small", onclick: closeDetail }, "닫기"))),
        h("ol", { class: "progress" }, steps.map(([t, ok]) => h("li", { class: ok ? "ok" : "" }, t)))),
      h("div", { class: "dlg-body" },
        h("section", {}, h("h2", {}, `${A.fmtDate(b.slot.slot_date, true)} ${A.slotRange(b.slot)}`),
          h("dl", { class: "summary" }, h("dt", {}, "신청"), h("dd", {}, `${b.applicant_type}${b.student_name ? ` (${b.applicant_name})` : ""}`),
            h("dt", {}, "전화번호"), h("dd", {}, h("a", { href: `tel:${String(b.phone || "").replace(/[^\d+]/g, "")}` }, b.phone || "미기재")),
            h("dt", {}, "주제"), h("dd", {}, b.topic || "미기재"), h("dt", {}, "상담 횟수"), h("dd", {}, `${nth}번째`)),
          quiet("사전 관심", b.pre_answers?.main), quiet("꼭 하고 싶은 질문", b.pre_answers?.question), quiet("신청 내용", b.message),
          ["requested", "confirmed"].includes(b.status) && h("div", { class: "toolbar" },
            b.status === "requested" && h("button", { type: "button", class: "btn primary small", onclick: () => { if (mayLeave()) changeStatus(b, "confirmed", "일정을 확정했습니다."); } }, "일정 확정"),
            noShow(b) || h("button", { type: "button", class: "btn danger small", onclick: () => { if (mayLeave() && confirm("이 신청을 취소할까요? 비는 시간은 다시 신청할 수 있게 됩니다.")) changeStatus(b, "cancelled", "신청을 취소했습니다."); } }, "신청 취소"))),
        b.status !== "cancelled" && h("section", { id: "dNote" }, h("div", { class: "row" }, h("h2", {}, "상담 기록"),
          h("button", { type: "button", class: "btn ghost small", onclick: () => { note.value = note.value.trim() ? `${note.value.trim()}\n\n${window.Report.NOTE_TEMPLATE}` : window.Report.NOTE_TEMPLATE; dirty = true; note.focus(); } }, "기록 틀 넣기")),
          h("label", { class: "field" }, "상담 내용", note), h("label", { class: "field" }, "후속 조치", follow),
          h("p", { class: "hint" }, "상담 기록은 담임 화면에 표시되지 않습니다."),
          h("div", { class: "toolbar" }, h("button", { type: "button", class: "btn ghost", onclick: () => save() }, "기록 저장"),
            b.status !== "completed" && h("button", { type: "button", class: `btn ${past ? "primary" : "ghost"}`, onclick: () => save({ done: true }) }, "저장하고 상담 완료"))),
        b.status !== "cancelled" && h("section", { id: "dReport" }, h("h2", {}, "진로진학보고서"),
          h("div", { class: "box" }, h("h3", {}, "1. 제미나이에 요청하기"),
            h("button", { type: "button", class: "btn ghost", onclick: makePrompt }, "이름을 가린 요청문 만들기"), promptBox),
          h("div", { class: "box" }, h("h3", {}, "2. 결과 붙여 넣고 고치기"), h("label", { class: "field" }, "보고서 내용", reportText),
            h("button", { type: "button", class: "btn ghost", onclick: () => save({ report: true }) }, "보고서 저장")),
          h("div", { class: "box" }, h("h3", {}, "3. 확인하고 전달하기"), preview,
            h("div", { class: "toolbar", style: "margin-top:12px" },
              b.report.shared_at ? h("button", { type: "button", class: "btn danger", onclick: () => save({ report: true, share: false }) }, "담임 화면에서 숨기기")
                : h("button", { type: "button", class: "btn primary", onclick: shareReport }, "담임에게 전달"),
              h("button", { type: "button", class: "btn ghost", onclick: () => reportText.value.trim() && A.printReport(reportData()) }, "인쇄 / PDF 저장"),
              h("button", { type: "button", class: "btn ghost", onclick: async () => reportText.value.trim() && A.toast(await A.copyReport(reportData()) ? "복사했습니다. 한글이나 워드에 붙여 넣으세요." : "복사하지 못했습니다.") }, "한글·워드용 복사")),
            b.report.shared_at && h("p", { class: "hint" }, `${A.fmtStamp(b.report.shared_at)}에 전달했습니다. 보고서를 고쳐 저장하면 담임 화면에도 반영됩니다.`))),
        h("section", { id: "dTalk" }, h("h2", {}, "담임 소통"), linkState,
          h("div", { class: "box" }, h("label", { class: "field" }, "담임 선생님 호칭", label),
            h("button", { type: "button", class: "btn ghost", onclick: issue }, "링크 만들고 안내문 복사"), linkBox),
          h("h3", { style: "margin-top:20px" }, "메시지"), msgBox,
          h("div", { class: "chips", style: "margin-bottom:8px" }, Object.entries(TPL).map(([k, v]) => h("button", { type: "button", class: "chip", onclick: () => { msgText.value = v; msgText.focus(); } }, k))),
          h("label", { class: "field" }, "새 메시지", msgText), h("button", { type: "button", class: "btn primary", onclick: sendMsg }, "메시지 남기기"))));
  }

  // ---------- 목록 도구 ----------
  $("#bulkConfirm").onclick = async () => {
    const xs = D.bookings.filter(b => picked.has(b.id) && b.status === "requested");
    if (!xs.length) { A.toast("확정할 신청을 선택해 주세요."); return; }
    const x = await act("admin/status", { ids: xs.map(b => b.id), status: "confirmed" }, "확정하지 못했습니다."); if (!x) return;
    picked.clear(); A.toast(`${x.changed}건을 확정했습니다.`);
  };
  $("#purge").onclick = async () => {
    const n = D.bookings.filter(b => b.status === "cancelled").length;
    if (!confirm(`취소된 신청 ${n}건과 여기에 연결된 기록·담임 메시지를 완전히 삭제할까요?\n삭제하면 되돌릴 수 없습니다.`)) return;
    const x = await act("admin/purge", {}, "삭제하지 못했습니다.");
    if (x) A.toast(`${x.removed}건을 삭제했습니다.`);
  };
  const XLSX_URL = "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js";
  $("#xlsx").onclick = async () => {
    const xs = currentList(); if (!xs.length) { A.toast("저장할 상담이 없습니다."); return; }
    if (!confirm(`화면에 보이는 ${xs.length}건을 엑셀로 저장합니다. 이름, 전화번호, 상담 기록이 포함되니 안전한 곳에 보관해 주세요.`)) return;
    try {
      await A.loadScript(XLSX_URL);
      const ws = XLSX.utils.json_to_sheet(xs.map(b => ({
        상담일: b.slot.slot_date, 시간: A.slotRange(b.slot), 상태: A.STATUS[b.status], 신청구분: b.applicant_type, 학생: nameOf(b), 신청자: b.applicant_name,
        학년: b.grade || "", 반: b.class_no || "", 번호: b.student_no || "", 입학연도: b.entry_year || "", 전화번호: b.phone || "", 주제: b.topic || "",
        사전관심: b.pre_answers?.main || "", 질문: b.pre_answers?.question || "", 신청내용: b.message || "", 상담기록: b.note.note || "", 후속조치: b.note.follow_up || "",
        보고서: b.report.shared_at ? "전달함" : b.report.body ? "작성함" : ""
      })));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "상담 목록");
      XLSX.writeFile(wb, `진로상담목록_${A.todayKey()}.xlsx`);
    } catch (e) { fail(e.message, e); }
  };
  $("#printList").onclick = () => {
    const xs = currentList(); if (!xs.length) return;
    $("#printArea")?.remove();
    document.body.append(h("div", { id: "printArea" }, h("h2", {}, `진로상담 목록 (${xs.length}건)`), h("table", { class: "list" },
      h("thead", {}, h("tr", {}, ["일시", "학생", "주제", "상태", "상담 기록", "후속 조치"].map(t => h("th", {}, t)))),
      h("tbody", {}, xs.map(b => h("tr", {}, [`${b.slot.slot_date} ${A.hm(b.slot.start_time)}`, `${nameOf(b)} ${A.identity(b)}`, b.topic || "", A.STATUS[b.status], b.note.note || "", b.note.follow_up || ""].map(t => h("td", {}, t))))))));
    document.body.classList.add("printing");
    window.addEventListener("afterprint", () => { document.body.classList.remove("printing"); $("#printArea")?.remove(); }, { once: true });
    window.print();
  };

  // ---------- 상담 시간 ----------
  const sf = $("#slotForm");
  $("#slotMonth").value = A.todayKey().slice(0, 7);
  sf.elements.from.value = sf.elements.to.value = A.todayKey();
  $("#dayChoices").append(...["월", "화", "수", "목", "금"].map((d, i) => h("label", {}, h("input", { type: "checkbox", name: "dow", value: String(i + 1), checked: true }), h("span", {}, d))));
  $("#periodChoices").append(...cfg.PERIODS.map((p, i) => h("label", {}, h("input", { type: "checkbox", name: "period", value: String(i) }), h("span", {}, `${p.name} ${p.start}`))));
  const plus = (t, n) => { const [H, M] = t.split(":").map(Number), m = H * 60 + M + n; if (m >= 1440) throw new Error("상담이 자정을 넘을 수 없습니다."); return `${A.pad(Math.floor(m / 60))}:${A.pad(m % 60)}`; };
  function plannedSlots() {
    const v = new FormData(sf), rows = [], days = v.getAll("dow").map(Number);
    const times = v.getAll("period").map(i => cfg.PERIODS[i]).map(p => [p.start, plus(p.start, p.minutes)]);
    if (v.get("customStart")) times.push([v.get("customStart"), plus(v.get("customStart"), Number(v.get("customMinutes")) || 45)]);
    const from = v.get("from"), to = v.get("to");
    if (!from || !to) return rows;
    for (let d = A.parseYmd(from), i = 0; A.ymd(d) <= to && i < 200; d = A.addDays(d, 1), i++)
      if (days.includes(d.getDay())) times.forEach(([s, e]) => rows.push({ slot_date: A.ymd(d), start_time: s, end_time: e, capacity: Number(v.get("capacity")), is_open: true }));
    return rows;
  }
  const previewSlots = () => { try { const n = plannedSlots().length; $("#slotPreview").textContent = n ? `상담 시간 ${n}개를 등록합니다. 이미 있는 시간은 건너뜁니다.` : "날짜, 요일, 시간을 골라 주세요."; } catch (e) { $("#slotPreview").textContent = e.message; } };
  sf.addEventListener("input", previewSlots); previewSlots();
  async function addSlots(rows) {
    const unique = [...new Map(rows.map(r => [`${r.slot_date}|${A.hm(r.start_time)}`, r])).values()];
    const x = await act("admin/slots/add", { slots: unique }, "상담 시간을 등록하지 못했습니다."); if (!x) return;
    A.toast(`${x.added}개를 등록했습니다.${unique.length > x.added ? ` 이미 있던 ${unique.length - x.added}개는 그대로 두었습니다.` : ""}`);
    $("#slotMonth").value = unique[0].slot_date.slice(0, 7); renderSlots();
  }
  sf.addEventListener("submit", async e => {
    e.preventDefault();
    try {
      const rows = plannedSlots();
      if (!rows.length) { A.toast("등록할 날짜, 요일, 시간을 골라 주세요.", true); return; }
      if (rows.length > 50 && !confirm(`상담 시간 ${rows.length}개를 한 번에 등록할까요?`)) return;
      await addSlots(rows);
    } catch (err) { fail(err.message, err); }
  });
  function renderSlots() {
    const xs = D.slots.filter(s => s.slot_date.startsWith($("#slotMonth").value)), days = new Map();
    xs.forEach(s => days.set(s.slot_date, [...(days.get(s.slot_date) || []), s]));
    const setOpen = (list, is_open) => act("admin/slots/open", { ids: list.map(s => s.id), is_open }, "바꾸지 못했습니다.");
    $("#slotList").replaceChildren(...(xs.length ? [...days].map(([k, list]) => h("div", { class: "slot-day" },
      h("div", { class: "row" }, h("h3", {}, A.fmtDate(k)), list.some(s => s.is_open)
        ? h("button", { type: "button", class: "btn ghost small", onclick: () => setOpen(list.filter(s => s.is_open), false) }, "이날 모두 마감")
        : h("button", { type: "button", class: "btn ghost small", onclick: () => setOpen(list, true) }, "이날 모두 열기")),
      list.map(s => h("div", { class: "slot-line" }, h("span", { class: s.is_open ? "" : "closed" }, `${A.slotRange(s)} ${A.periodName(s.start_time)} · 예약 ${s.booked_count}/${s.capacity}`),
        h("span", {}, h("button", { type: "button", class: "btn ghost small", onclick: () => setOpen([s], !s.is_open) }, s.is_open ? "마감" : "열기"), " ",
          h("button", { type: "button", class: "btn danger small", onclick: () => removeSlot(s) }, "삭제")))))) : [empty("이 달에 등록한 상담 시간이 없습니다.")]));
  }
  async function removeSlot(s) {
    if (!confirm(`${A.fmtDate(s.slot_date)} ${A.slotRange(s)} 시간을 삭제할까요?`)) return;
    await act("admin/slots/remove", { id: s.id }, "삭제하지 못했습니다.");
  }
  $("#slotMonth").addEventListener("change", renderSlots);
  $("#tmpl").onclick = async () => {
    try {
      await A.loadScript(XLSX_URL);
      const ws = XLSX.utils.json_to_sheet(cfg.PERIODS.map(p => ({ 날짜: A.todayKey(), 시작시간: p.start, 종료시간: plus(p.start, p.minutes), 정원: 1 })));
      const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "상담시간"); XLSX.writeFile(wb, "상담시간_등록양식.xlsx");
    } catch (e) { fail(e.message, e); }
  };
  $("#slotFile").addEventListener("change", async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      await A.loadScript(XLSX_URL);
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "", raw: true });
      const date = v => { if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); return `${d.y}-${A.pad(d.m)}-${A.pad(d.d)}`; } const m = String(v).trim().match(/^(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})\.?$/); return m && `${m[1]}-${A.pad(m[2])}-${A.pad(m[3])}`; };
      const time = v => { if (typeof v === "number") { const n = Math.round((v % 1) * 1440); return `${A.pad(Math.floor(n / 60))}:${A.pad(n % 60)}`; } const m = String(v).trim().match(/^(\d{1,2}):(\d{2})/); return m && `${A.pad(m[1])}:${m[2]}`; };
      const rows = data.map((r, i) => {
        const x = { slot_date: date(r["날짜"]), start_time: time(r["시작시간"]), end_time: time(r["종료시간"]), capacity: Number(r["정원"] || 1), is_open: true };
        if (!x.slot_date || !x.start_time || !x.end_time || x.end_time <= x.start_time || !(x.capacity >= 1)) throw new Error(`${i + 2}번째 줄의 날짜, 시간, 정원을 확인해 주세요.`);
        return x;
      });
      if (!rows.length) throw new Error("등록할 내용이 없습니다.");
      if (confirm(`상담 시간 ${rows.length}개를 등록할까요?`)) await addSlots(rows);
    } catch (err) { fail(err.message, err); } finally { e.target.value = ""; }
  });

  // ---------- 로그인 ----------
  $$("#tabs button").forEach(b => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
  function screen(on) {
    $("#login").hidden = on; $("#app").hidden = $("#bell").hidden = $("#logout").hidden = !on;
    clearInterval(timer);
    if (on) timer = setInterval(() => { if (!document.hidden) load(true); }, 60000);
    else { A.admin.token = ""; D.rev = 0; }
  }
  const loginMessage = e => e.code === "WRONG_PASSWORD" ? "비밀번호가 맞지 않습니다."
    : e.code === "TOO_MANY_ATTEMPTS" ? "비밀번호가 여러 번 맞지 않아 잠겼습니다. 15분 뒤에 다시 시도해 주세요." : e.message;
  $("#login").addEventListener("submit", async e => {
    e.preventDefault();
    const pw = e.target.elements.password; $("#loginError").textContent = "";
    try {
      const x = await A.api("admin/login", { password: pw.value });
      pw.value = ""; A.admin.token = x.admin; screen(true); apply(x);
    } catch (err) { console.error(err); $("#loginError").textContent = loginMessage(err); }
  });
  $("#logout").onclick = async () => {
    if (!mayLeave()) return; dirty = false;
    try { await A.api("admin/logout"); } catch (e) { console.error(e); }
    A.admin.token = ""; location.reload();
  };
  if (A.admin.token) { screen(true); load(); } else screen(false);
})();
