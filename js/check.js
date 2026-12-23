// 내 예약 확인·변경·취소 화면
(() => {
  "use strict";
  const A = window.App, { $, h } = A;
  const form = $("#lookup");
  let secret = "", name = "";

  async function lookup() {
    const err = $("#lookupError"); err.textContent = "";
    $("#results").replaceChildren();
    let data;
    try { data = (await A.api("lookup", { name, password: secret })).bookings; }
    catch (e) {
      console.error(e);
      err.textContent = e.code === "TOO_MANY_ATTEMPTS" ? "비밀번호가 여러 번 맞지 않았어요. 10분 뒤에 다시 시도해 주세요." : e.message;
      return;
    }
    if (!data.length) { err.textContent = "일치하는 예약이 없어요. 이름과 비밀번호를 확인해 주세요."; return; }
    $("#results").replaceChildren(...data.map(card));
  }

  function card(b) {
    const r = { ...b, name: b.student_name || b.applicant_name };
    const active = ["requested", "confirmed"].includes(b.status);
    const msg = { requested: "선생님이 일정을 확인하고 있어요.", confirmed: "일정이 확정됐어요. 시간에 맞춰 와 주세요.", completed: "상담을 마쳤어요.", cancelled: "취소된 예약이에요." }[b.status];
    const receipt = A.receiptNode(r), change = h("div", { class: "change", hidden: true });
    return h("article", { class: "card" },
      h("div", { class: "row" }, h("h2", {}, `${A.fmtDate(b.slot_date)} ${A.slotRange(b)}`), A.statusBadge(b.status)),
      h("p", {}, msg), receipt,
      active && h("div", { class: "actions wrap-actions" },
        h("button", { type: "button", class: "btn primary", onclick: () => openChange(b, change) }, "시간 바꾸기"),
        h("button", { type: "button", class: "btn ghost", onclick: () => A.saveIcs(b, b.topic) }, "캘린더에 저장"),
        h("button", { type: "button", class: "btn ghost", onclick: () => A.saveReceipt(receipt, b.slot_date) }, "예약증 이미지"),
        h("button", { type: "button", class: "btn ghost", onclick: () => A.shareBooking(r) }, "공유"),
        h("button", { type: "button", class: "btn danger", onclick: () => cancel(b) }, "예약 취소")),
      change);
  }

  async function manage(b, action, slotId) {
    try { await A.api(action, { id: b.booking_id, password: secret, slot_id: slotId }); return true; }
    catch (e) { console.error(e); A.toast(e.message, true); return false; }
  }
  async function cancel(b) {
    if (!confirm(`${A.fmtDate(b.slot_date)} ${A.slotRange(b)} 예약을 취소할까요?`)) return;
    if (await manage(b, "booking/cancel")) { A.toast("예약을 취소했어요."); await lookup(); }
  }
  async function openChange(b, box) {
    if (!box.hidden) { box.hidden = true; return; }
    const cal = h("div"), times = h("div"); let picked = null;
    const ok = h("button", {
      type: "button", class: "btn primary", disabled: true, onclick: async () => {
        ok.disabled = true;
        if (await manage(b, "booking/move", picked.id)) { A.toast("시간을 바꿨어요. 선생님이 다시 확정하면 완료돼요."); await lookup(); }
        else { box.hidden = true; await openChange(b, box); }
      }
    }, "시간을 골라 주세요");
    try {
      const slots = await A.loadOpenSlots();
      box.hidden = false;
      box.replaceChildren(h("h3", {}, "새 시간 고르기"), h("div", { class: "picker" }, cal, times), h("div", { class: "actions" }, ok));
      A.slotPicker(cal, times, slots, s => {
        picked = s; ok.disabled = !s; ok.textContent = s ? `${A.fmtDate(s.slot_date)} ${A.hm(s.start_time)}으로 바꾸기` : "시간을 골라 주세요";
      });
    } catch (e) { console.error(e); A.toast("상담 시간을 불러오지 못했어요.", true); }
  }

  form.addEventListener("submit", async e => {
    e.preventDefault();
    name = form.elements.name.value.trim(); secret = form.elements.secret.value.trim();
    const btn = $("button.primary", form); btn.disabled = true;
    try { await lookup(); } finally { btn.disabled = false; }
  });
})();
