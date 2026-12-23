// 사이트 설정 : 이 파일은 누구나 볼 수 있습니다. 관리자 비밀번호는 절대 넣지 마세요.
window.APP_CONFIG = {
  // 구글 웹 앱 주소 : 따옴표 안에 붙여 넣으세요. https://script.google.com 으로 시작하고 /exec 로 끝납니다.
  SERVER_URL: "https://script.google.com/macros/s/AKfycbybeAk5qKiJwl8yJi83McxH5O_gGmGK-wC6q0qoPXQdMM1WSXWwI3oCCcGsDMhTvqIM/exec",

  // 깃허브 페이지 주소
  SITE_URL: "https://tofustar-code.github.io/Career_Counseling/",

  // 학교 이름 : 제미나이 요청문에서 '본교'로 바꿔 가립니다.
  SCHOOL_NAMES: ["서여중학교", "서여중", "서여"],

  // 상담 주제
  TOPICS: ["흥미와 적성 찾기", "진로·직업 탐색", "고등학교 선택·진학", "학습 방법·과목 선택",
    "학교생활·관계 고민", "보호자 진로 상담", "기타"],

  // 상담 시간표 (분: 상담 길이)
  PERIODS: [
    { name: "아침톡톡", start: "08:30", minutes: 30 },
    { name: "1교시", start: "09:10", minutes: 45 },
    { name: "2교시", start: "10:05", minutes: 45 },
    { name: "3교시", start: "11:00", minutes: 45 },
    { name: "4교시", start: "12:35", minutes: 45 },
    { name: "5교시", start: "13:30", minutes: 45 },
    { name: "6교시", start: "14:25", minutes: 45 },
    { name: "7교시", start: "15:20", minutes: 45 }
  ]
};
