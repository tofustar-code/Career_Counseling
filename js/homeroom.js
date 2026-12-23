// 담임교사 소통 화면
(() => {
  "use strict";
  const A = window.App, { $, h } = A;

  // 새 링크는 #t= 를 써서 서버 기록에 남지 않음. 이전 링크(?t=)도 열리며 주소를 새 형식으로 바꿈
  const old = new URLSearchParams(location.search).get("t");
  const token = old || new URLSearchParams(location.hash.slice(1)).get("t");
  if (old) history.replaceState(null, "", `${location.pathname}#t=${old}`);

  const QUICK = {
    "확인했습니다": "안내해 주신 내용 확인했습니다. 감사합니다.",
    "학생에게 안내함": "상담 일정을 학생에게 안내했습니다.",
    "시간 조정 필요": "해당 시간에 학교 일정이 있어 상담 시간 조정이 필요합니다.\n가능한 시간: ",
    "참고 사항 전달": "상담에 참고하시면 좋을 내용을 전달드립니다.\n- 학교생활: \n- 학습: \n- 진로 관심: ",
    "상담 후 변화": "상담 이후 학생의 모습을 전달드립니다.\n"
  };

  async function load() {
    let x;
    try { if (!token) throw { code: "LINK_INVALID" }; x = await A.api("homeroom/open", { t: token }, { quiet: true }); }
    catch (e) {
      $("#state").textContent = e.code === "LINK_INVALID"
        ? "링크가 만료됐거나 올바르지 않습니다. 상담 선생님께 새 링크를 요청해 주세요." : "연결하지 못했습니다. 잠시 후 새로고침해 주세요.";
      return;
    }
    $("#state").hidden = true;
    $("#info").hidden = $("#talk").hidden = false;
    $("#info").replaceChildren(
      h("div", { class: "row" }, h("h1", {}, `${x.student_name} 학생 상담`), A.statusBadge(x.status)),
      h("dl", { class: "summary" }, h("dt", {}, "받는 분"), h("dd", {}, x.teacher_label),
        h("dt", {}, "학년·반·번호"), h("dd", {}, A.identity(x) || "미기재"),
        h("dt", {}, "상담 일시"), h("dd", {}, `${A.fmtDate(x.slot_date, true)} ${A.slotRange(x)}`),
        h("dt", {}, "상담 주제"), h("dd", {}, x.topic || "미기재")),
      h("p", { class: "hint" }, `이 링크는 ${A.fmtDate(A.ymd(new Date(x.expires_at)), true)}까지 열립니다.`));
    if (x.report_body) {
      const r = { student: `${A.identity(x)} ${x.student_name}`.trim(), date: A.fmtDate(x.slot_date, true), body: x.report_body };
      $("#report").hidden = false;
      $("#reportBody").replaceChildren(A.reportNode(r));
      $("#print").onclick = () => A.printReport(r);
    }
    drawMessages(x.messages);
  }

  async function refresh() {
    try { drawMessages((await A.api("homeroom/messages", { t: token }, { quiet: true })).messages); } catch (e) { console.error(e); }
  }
  let shown = null;
  function drawMessages(data) {
    const key = JSON.stringify(data); if (key === shown) return; shown = key;
    $("#messages").replaceChildren(...(data.length ? data.map(m => h("div", { class: `msg ${m.sender_role === "homeroom" ? "mine" : ""}` },
      h("small", {}, `${m.sender_role === "homeroom" ? "담임" : "상담교사"} ${A.fmtStamp(m.created_at)}`), h("p", {}, m.message)))
      : [h("p", { class: "empty" }, "아직 주고받은 메시지가 없습니다.")]));
    $("#messages").scrollTop = $("#messages").scrollHeight;
  }

  $("#quick").append(...Object.entries(QUICK).map(([k, v]) => h("button", {
    type: "button", class: "chip", onclick: () => {
      const t = $("#text");
      if (t.value.trim() && !Object.values(QUICK).includes(t.value) && !confirm("작성 중인 내용을 바꿀까요?")) return;
      t.value = v; t.focus();
    }
  }, k)));
  let sending = null; // 연결이 끊겨 다시 보내도 같은 메시지가 두 번 남지 않음
  $("#send").onclick = async () => {
    const message = $("#text").value.trim(); if (!message) { $("#text").focus(); return; }
    if (sending?.message !== message) sending = { id: crypto.randomUUID(), message };
    try {
      const data = await A.api("homeroom/send", { t: token, ...sending });
      sending = null; $("#text").value = ""; A.toast("상담 선생님께 보냈습니다."); drawMessages(data.messages);
    } catch (e) {
      A.toast(e.code === "TOO_MANY_MESSAGES" ? "메시지를 너무 많이 보냈습니다. 잠시 후 다시 시도해 주세요."
        : e.code === "LINK_INVALID" ? "링크가 만료됐습니다. 상담 선생님께 새 링크를 요청해 주세요." : "보내지 못했습니다. 잠시 후 다시 시도해 주세요.", true);
    }
  };
  load();
  window.addEventListener("hashchange", () => location.reload()); // 같은 탭에 다른 링크를 붙여 넣은 경우
  setInterval(() => { if (!document.hidden && !$("#talk").hidden) refresh(); }, 60000);
})();
