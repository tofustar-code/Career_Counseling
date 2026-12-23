// 제미나이 요청문 만들기 : 개인정보를 가린 뒤 샘플 보고서의 형식을 지정
(() => {
  "use strict";
  const { cfg } = window.App;
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const NOTE_TEMPLATE = `[진로 탐색·자기이해]
- 흥미와 관심:
- 잘하는 과목 / 어려운 과목:
- 검사 결과:

[고등학교 선택·진학 준비]
- 희망 학교·계열:
- 안내한 내용:

[가정·심리·정서]
- 보호자 의견:
- 학생의 마음 상태:`;

  // 이름, 연락처, 반·번호, 학교명 등을 가리고 몇 곳을 가렸는지 셈
  function mask(text, booking) {
    let out = String(text || ""), count = 0;
    const rep = (re, to) => { out = out.replace(re, (...m) => { count++; return typeof to === "function" ? to(...m) : to; }); };
    rep(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "(이메일)");
    rep(/\d{6}\s*-\s*[1-4]\d{6}/g, "(주민번호)");
    rep(/0\d{1,2}[\s.-]?\d{3,4}[\s.-]?\d{4}/g, "(전화번호)");
    const people = [[booking.student_name || booking.applicant_name, "학생"]];
    if (booking.student_name) people.push([booking.applicant_name, "보호자"]);
    for (const [full, to] of people) {
      const name = String(full || "").trim();
      if (name.length < 2) continue;
      rep(new RegExp([...name].map(esc).join("\\s*"), "g"), to);
      // 성을 뺀 이름도 가림
      if (/^[가-힣]{3,4}$/.test(name)) rep(new RegExp(esc(name.slice(name.length === 4 ? 2 : 1)), "g"), to);
    }
    [...cfg.SCHOOL_NAMES].sort((a, b) => b.length - a.length).forEach(s => rep(new RegExp(esc(s), "g"), "본교"));
    rep(/\d{1,2}\s*반(?:\s*\d{1,2}\s*번)?/g, "(반·번호)");
    out = out.replace(/학생\s+학생/g, "학생");
    return { text: out, count };
  }

  function buildPrompt({ booking: b, note, followUp, nth }) {
    const source = [
      `학년: ${b.grade || "미기재"}`, `상담 회차: ${nth}차`, `상담 주제: ${b.topic || "미기재"}`,
      b.pre_answers?.main && `사전 관심: ${b.pre_answers.main}`,
      b.pre_answers?.question && `사전 질문: ${b.pre_answers.question}`,
      b.message && `신청 내용: ${b.message}`,
      `\n상담 기록:\n${note || "(기록 없음)"}`,
      followUp && `\n후속 조치:\n${followUp}`
    ].filter(Boolean).join("\n");
    const { text, count } = mask(source, b);
    return {
      count,
      text: `당신은 중학교 진로진학상담교사의 문서 작성을 돕습니다. 아래 [상담 자료]만 근거로 담임교사에게 전달할 진로진학상담 보고서를 작성해 주세요.

[작성 규칙]
1. 자료에 없는 사실, 검사 결과, 성적, 학교명을 지어내지 않습니다. 정보가 없는 항목은 생략합니다.
2. 학생은 "학생"으로만 적고, 개인을 알아볼 수 있는 정보는 쓰지 않습니다.
3. 문장은 "~함.", "~임."으로 끝나는 보고서 문체로 씁니다.
4. 단정하거나 낙인찍는 표현을 피하고, 강점과 성장 가능성을 함께 씁니다.
5. 민감한 가정사나 심리 정보는 담임교사의 지도에 필요한 만큼만 완곡하게 씁니다.
6. 굵은 글씨, # 기호, 표를 쓰지 않습니다. 인사말과 설명 없이 아래 형식만 출력합니다.

[출력 형식]
1. 상담 개요
① 상담 주제와 회차
② 학생의 현재 상황과 고민
③ 상담에서 실시한 지도의 방향

2. 상담 내용
① 진로 탐색 및 자기이해 영역
• (2~4개 항목)
② 고등학교 선택 및 진학 준비 영역
• (2~3개 항목)
③ 가정 연계 및 심리·정서 영역
• (1~2개 항목)

3. 종합 피드백
① ~ ⑤ (학생의 강점, 권장 방향, 담임교사가 도울 일, 후속 상담 계획을 3~5개 항목으로)

[상담 자료]
${text}`
    };
  }
  window.Report = { NOTE_TEMPLATE, mask, buildPrompt };
})();
