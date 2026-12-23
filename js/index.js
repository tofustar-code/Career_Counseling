// 상담 신청 화면
(() => {
  "use strict";
  const A = window.App, { $, $$, h, cfg } = A;
  const form = $("#step2"), f = form.elements;
  let slot = null, booking = null, requestId = null;

  function go(n) {
    [1, 2, 3].forEach(i => { $(`#step${i}`).hidden = i !== n; });
    $("#done").hidden = n !== 4;
    $("#hero").hidden = n !== 1;
    $("#steps").hidden = n === 4;
    $$("#steps li").forEach((li, i) => {
      li.className = i + 1 === n ? "on" : i + 1 < n ? "past" : "";
      if (i + 1 === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
    window.scrollTo({ top: 0 });
  }

  // 1단계 : 시간
  function pick(s) {
    slot = s;
    if (!s) return;
    $("#pickedTime").textContent = `${A.fmtDate(s.slot_date)} ${A.slotRange(s)}`;
    $("#formError").textContent = "";
    go(2);
  }
  async function loadSlots() {
    try {
      const picker = A.slotPicker($("#cal"), $("#times"), await A.loadOpenSlots(), pick);
      const fast = picker.open.slice(0, 3);
      $("#fastBox").hidden = !fast.length;
      $("#fastList").replaceChildren(...fast.map(s => h("button", { type: "button", class: "fast", onclick: () => picker.choose(s) },
        h("b", {}, A.fmtDate(s.slot_date)), h("span", {}, A.slotRange(s)))));
    } catch (e) {
      console.error(e);
      $("#times").replaceChildren(h("p", { class: "empty" }, `상담 시간을 불러오지 못했어요. ${e.message}`),
        h("button", { type: "button", class: "btn ghost", onclick: loadSlots }, "다시 불러오기"));
    }
  }

  // 2단계 : 정보
  $("#topicChoices").append(...cfg.TOPICS.map(t => h("label", {}, h("input", { type: "radio", name: "topic", value: t }), h("span", {}, t))));
  const now = new Date(), schoolYear = now.getMonth() < 2 ? now.getFullYear() - 1 : now.getFullYear();
  f.entry_year.append(...[1, 0, -1, -2, -3].map(n => h("option", { value: String(schoolYear + n) }, `${schoolYear + n}년`)));
  f.entry_year.value = String(schoolYear);
  f.grade.addEventListener("change", () => { // 학년을 고르면 입학연도를 자동으로 맞춤
    const g = parseInt(f.grade.value, 10); if (g) f.entry_year.value = String(schoolYear - g + 1);
  });
  f.phone.addEventListener("input", () => {
    const d = f.phone.value.replace(/\D/g, "").slice(0, 11);
    f.phone.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, -4)}-${d.slice(-4)}`;
  });
  function syncType() {
    const type = f.applicant_type.value;
    $$("[data-for]", form).forEach(el => { el.hidden = !el.dataset.for.split(" ").includes(type); });
    $("#applicantLabel").textContent = type === "학생" ? "학생 이름" : type === "교직원" ? "이름" : "보호자 이름";
  }
  $("#typeChoices").addEventListener("change", syncType);
  syncType();
  $("#showPw").onclick = e => {
    const show = f.manage_password.type === "password";
    f.manage_password.type = show ? "text" : "password";
    e.target.textContent = show ? "숨기기" : "보기"; e.target.setAttribute("aria-pressed", String(show));
  };

  function read() {
    const v = Object.fromEntries(new FormData(form).entries());
    for (const k in v) v[k] = String(v[k]).trim();
    if (v.applicant_type === "교직원") v.grade = v.class_no = v.student_no = v.entry_year = "";
    if (["학생", "교직원"].includes(v.applicant_type)) v.student_name = "";
    return v;
  }
  function firstProblem(v) {
    if (!v.applicant_name) return ["applicant_name", "이름을 적어 주세요."];
    if (v.applicant_type.includes("보호자") && !v.student_name) return ["student_name", "학생(자녀) 이름을 적어 주세요."];
    if (v.applicant_type !== "교직원") {
      if (!v.grade) return ["grade", "학년을 골라 주세요."];
      if (!/^\d+$/.test(v.class_no)) return ["class_no", "반을 숫자로 적어 주세요."];
      if (!/^\d+$/.test(v.student_no)) return ["student_no", "번호를 숫자로 적어 주세요."];
    }
    if (v.phone.replace(/\D/g, "").length < 9) return ["phone", "전화번호를 확인해 주세요."];
    if (!v.topic) return ["topic", "나누고 싶은 이야기를 하나 골라 주세요."];
    if (v.manage_password.length < 6) return ["manage_password", "예약 비밀번호를 6자 이상 적어 주세요."];
    if (!f.consent.checked) return ["consent", "개인정보 수집·이용에 동의해 주세요."];
    return null;
  }
  form.addEventListener("submit", e => {
    e.preventDefault();
    const v = read(), bad = firstProblem(v);
    $$("[aria-invalid]", form).forEach(x => x.removeAttribute("aria-invalid"));
    $("#formError").textContent = bad ? bad[1] : "";
    if (bad) {
      const el = f[bad[0]] instanceof RadioNodeList ? f[bad[0]][0] : f[bad[0]];
      el.setAttribute("aria-invalid", "true"); el.focus(); return;
    }
    const rows = [["일시", `${A.fmtDate(slot.slot_date, true)} ${A.slotRange(slot)}`], ["신청", v.applicant_type],
      ["이름", v.student_name ? `${v.applicant_name} (학생 ${v.student_name})` : v.applicant_name],
      ["학년·반·번호", A.identity(v)], ["전화번호", v.phone], ["주제", v.topic], ["질문", v.pre_question], ["내용", v.message]];
    $("#summary").replaceChildren(...rows.filter(r => r[1]).flatMap(([k, x]) => [h("dt", {}, k), h("dd", {}, x)]));
    $("#sendError").textContent = "";
    go(3);
  });
  $("#back1").onclick = () => go(1);
  $("#back2").onclick = () => go(2);

  // 3단계 : 신청
  $("#send").onclick = async e => {
    const btn = e.target, v = read(); btn.disabled = true; btn.textContent = "신청하는 중…";
    try {
      requestId ||= crypto.randomUUID(); // 연결이 끊겨 다시 보내도 한 번만 신청됨
      await A.api("book", {
        id: requestId, slot_id: slot.id, applicant_type: v.applicant_type, entry_year: v.entry_year, grade: v.grade, class_no: v.class_no,
        student_no: v.student_no, applicant_name: v.applicant_name, student_name: v.student_name, phone: v.phone, topic: v.topic,
        message: v.message, pre_main: v.pre_main, pre_question: v.pre_question, password: v.manage_password, consent: true
      });
      requestId = null;
      booking = { ...slot, name: v.student_name || v.applicant_name, topic: v.topic, status: "requested" };
      $("#receiptBox").replaceChildren(A.receiptNode(booking));
      form.reset(); syncType(); go(4); $("#done").focus();
    } catch (err) {
      console.error(err);
      $("#sendError").textContent = err.message;
      if (err.code !== "NETWORK") requestId = null;
      if (["SLOT_FULL", "SLOT_UNAVAILABLE"].includes(err.code)) { A.toast(err.message, true); await loadSlots(); go(1); }
    } finally { btn.disabled = false; btn.textContent = "상담 신청하기"; }
  };
  $("#saveCal").onclick = () => A.saveIcs(booking, booking.topic);
  $("#saveImg").onclick = () => A.saveReceipt($("#receiptBox .receipt"), booking.slot_date);
  $("#share").onclick = () => A.shareBooking(booking);

  loadSlots();
})();
