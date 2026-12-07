/**
 * 로그아웃 표시 — 「이 브라우저는 로그아웃을 눌렀고, 아직 카카오에서 다시
 * 인증하지 않았다」.
 *
 * 쓰는 곳은 하나다. 이 표시가 있을 때만 카카오 인가 요청에 `prompt=login`을
 * 싣는다(kakao/authorize-query.ts). 로그아웃 뒤 **첫 로그인 한 번**만 아이디와
 * 비밀번호를 다시 묻게 하는 것이 목적이고, 그 뒤로는 지금까지처럼 아무것도
 * 묻지 않고 통과한다.
 *
 * 왜 조건이 필요한가는 kakao/client.ts 주석에 전부 적혀 있다 — 요약하면
 * 2026-08-27에 `prompt=login`을 **조건 없이** 붙였다가 되돌렸고, 그때 사고의
 * 모양이 「로그아웃할 때마다 매번 다시 친다」였다. 이 파일이 그 「조건」이다.
 *
 * 왜 쿠키인가: 서버는 **어느 브라우저가 로그아웃을 눌렀는지**를 쿠키로만 안다.
 * 사람(users)에 적으면 다른 PC·다른 브라우저에서 누르는 로그인까지 같이
 * 물게 되고, 메모리에 들고 있으면 서버를 다시 띄우는 순간 사라진다.
 *
 * 🔴 `server-only`를 붙이지 않았다. 여기엔 비밀도 DB도 없고 쿠키 이름·수명과
 * 순수한 판정뿐인데, 붙이면 node 시험이 이 파일을 아예 가져오지 못해서
 * 쿠키 속성을 글자 찾기로밖에 못 잰다. 같은 까닭으로 떼어 놓은 자리가 이미
 * 있다 — config/transport-check.ts가 env.ts에서 그렇게 나왔다.
 */

/**
 * 쿠키 이름. `dss_` 접두사는 이 저장소가 굽는 다른 쿠키(`dss_sso`·
 * `dss_login_tx`)와 같게 맞춘 것이다.
 */
export const LOGOUT_REAUTH_COOKIE = "dss_logout_reauth";

/**
 * 담는 값. **있다/없다**만 쓰므로 사람 번호도 세션 번호도 싣지 않는다 —
 * 싣는 순간 「누가 로그아웃했는지」가 브라우저에 그대로 남는 쿠키가 된다.
 */
export const LOGOUT_REAUTH_VALUE = "1";

/**
 * 경로를 `/api/kakao` 아래로 좁힌다. 이 표시를 보는 자리가 둘뿐이고(start가
 * 보고 callback이 지운다) 둘 다 그 아래다. 좁히면 포털의 나머지 모든 요청에
 * 이 쿠키가 따라붙지 않는다 — `dss_login_tx`가 이미 같은 까닭으로 같은
 * 경로를 쓴다(session/login-tx.ts와 api/kakao/start).
 *
 * 🔴 **지울 때도 이 경로를 그대로 써야 한다.** 경로가 한 글자라도 다르면
 * 브라우저는 덮어쓰는 대신 쿠키를 **하나 더** 만들고, 원래 것은 수명이 다할
 * 때까지 남아 계속 비밀번호를 묻게 만든다. 그래서 아래 두 함수가 밑바탕
 * 하나를 함께 쓴다.
 */
const LOGOUT_REAUTH_PATH = "/api/kakao";

/**
 * 12시간.
 *
 * 이 표시는 「아직 다시 인증하지 않았다」는 뜻이라, 카카오를 한 번 다녀오면
 * 콜백이 그 자리에서 지운다(수명이 다하기를 기다리지 않는다). 그러니 이
 * 숫자가 정하는 것은 **다녀오지 않은 채로 얼마나 기다려 주는가** 하나다.
 *
 * 짧게 잡으면 공용 PC에서 구멍이 난다 — 앞사람이 로그아웃하고 자리를 뜬 뒤
 * 한참 있다 다른 사람이 앉아 누르면, 표시가 이미 죽어 아무것도 묻지 않고
 * 앞사람 계정으로 들어간다. 그 걱정이 이 조각을 만든 까닭이라 근무 하루를
 * 덮는 길이로 잡았다.
 *
 * 길게 잡아도 「영영 묻는 상태」가 되지는 않는다. 묻는 것은 로그아웃 뒤 첫
 * 로그인 한 번뿐이고 그 왕복에서 지워진다. 수명이 받치는 것은 **다녀오지
 * 못한 경우**(카카오 화면에서 그만두고 창을 닫는 등)뿐이다.
 *
 * 🔴 세션 수명(sso-session.ts의 `SSO_SESSION_MAX_AGE_SECONDS`)도 12시간이지만
 * **일부러 가져다 쓰지 않았다.** 뜻이 다른 두 숫자다(저쪽은 「로그인 상태가
 * 얼마나 가나」). 묶어 두면 저쪽을 늘리는 날 이 표시의 수명이 말없이 따라
 * 늘고, 저 값은 알림 지움 보관 기간(db/retention.ts)까지 물고 있어서 애초에
 * 건드릴 수 없는 값이다.
 */
export const LOGOUT_REAUTH_MAX_AGE_SECONDS = 12 * 60 * 60;

/**
 * 쿠키 속성. sso-session.ts의 `ssoCookieOptions()`와 같은 판단을 따른다.
 *
 * - httpOnly: 화면의 자바스크립트가 이 표시를 읽을 일도 지울 일도 없다.
 *   열어 두면 XSS 한 줄로 표시를 지워 재인증을 건너뛸 수 있다.
 * - sameSite lax: 🔴 이 쿠키는 **카카오에서 돌아온 뒤에도 읽혀야 한다** —
 *   지우는 자리가 콜백이고, 콜백은 kauth.kakao.com에서 넘어오는 **다른 사이트
 *   발 최상위 GET 이동**이다. lax가 바로 그 경우를 실어 준다. strict면 안
 *   실려서 표시가 영영 안 지워지고 계속 비밀번호를 묻는다. none은 secure를
 *   강제해 사내망 HTTP 단계에서 쿠키가 아예 저장되지 않는다. 같은 왕복을
 *   같은 방식으로 이미 건너는 쿠키가 `dss_login_tx`다.
 * - secure: issuer가 https일 때만. 🔴 부르는 쪽이 정해서 넘긴다 — 이 파일은
 *   `server-only`가 아니라서 env를 직접 읽지 않는다(위 머리말 참조).
 */
function baseOptions(secure: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: LOGOUT_REAUTH_PATH,
  };
}

/** 로그아웃 라우트 둘이 표시를 심을 때 쓴다. */
export function logoutReauthCookieOptions(secure: boolean) {
  return { ...baseOptions(secure), maxAge: LOGOUT_REAUTH_MAX_AGE_SECONDS };
}

/**
 * 다 쓴 표시를 지울 때 쓴다.
 *
 * 🔴 `maxAge` 말고는 위와 **한 글자도 달라서는 안 된다**(위 `LOGOUT_REAUTH_PATH`
 * 주석의 까닭). 그래서 둘 다 `baseOptions`에서 나온다.
 */
export function clearedLogoutReauthCookieOptions(secure: boolean) {
  return { ...baseOptions(secure), maxAge: 0 };
}

/**
 * 이 브라우저가 로그아웃 뒤 아직 다시 인증하지 않았는가.
 *
 * 심은 값과 **정확히** 같을 때만 참이다. 「비어 있지 않으면 참」으로 두면,
 * 지우려고 빈 값을 심은 쿠키가 어떤 사정으로 그대로 남았을 때 그것까지
 * 「다시 물어야 한다」로 읽힌다.
 */
export function shouldReauthenticate(rawCookieValue: string | undefined): boolean {
  return rawCookieValue === LOGOUT_REAUTH_VALUE;
}

/**
 * 「방금 인증했다」로 볼 창(초). 카카오를 다녀오는 왕복은 보통 몇 초라
 * 넉넉히 잡아도 두 상태가 섞이지 않는다 — 그냥 통과시킨 경우의 auth_time은
 * 원래 로그인 시각이라 보통 몇 시간에서 며칠 전이다.
 *
 * 🔴 **로그 문구를 고르는 데만 쓴다.** 아래 함수 주석 참조.
 */
const REAUTH_FRESH_WINDOW_SECONDS = 120;

/**
 * 카카오가 **정말로 다시 물었는가**를 서버 로그에 적을 한 줄로 만든다.
 *
 * 근거는 카카오 discovery 문서의 `claims_supported`에 `auth_time`이 있다는
 * 것이다(2026-12-07 확인). 그 값은 「마지막으로 실제 인증을 통과한 시각」이라,
 * 우리가 `prompt=login`을 실어 보낸 왕복에서 이 값이 방금이면 카카오가 다시
 * 물은 것이고, 한참 전이면 기억으로 통과시킨 것이다.
 *
 * 🔴 **이것으로 사람을 막지 않는다.** `auth_time`은 카카오가 줄 수도 안 줄
 * 수도 있는 값이고, 막는 데 쓰면 카카오가 그 값을 빼는 날 아무도 못 들어온다.
 * 켠 뒤에 「이 기능이 진짜 듣고 있나」를 사람이 서버 로그로 확인할 수 있게
 * 하는 것이 전부다.
 *
 * 시계가 어긋나 `auth_time`이 미래로 오면 경과가 음수가 되는데, 그때도
 * 「방금」 쪽으로 읽는다 — 미래 시각은 「한참 전」일 수 없다.
 */
export function describeReauthEvidence(params: {
  authTime: number | null;
  nowSeconds: number;
}): string {
  if (params.authTime === null) {
    return "카카오가 auth_time을 주지 않았다 — 다시 물었는지 알 수 없다";
  }

  const elapsed = params.nowSeconds - params.authTime;
  return elapsed <= REAUTH_FRESH_WINDOW_SECONDS
    ? `카카오가 다시 물었다 (auth_time ${elapsed}초 전)`
    : `카카오가 그냥 통과시켰다 (auth_time ${elapsed}초 전)`;
}
