/**
 * 카카오 인가 요청에 실을 질의문을 짓는다.
 *
 * client.ts에서 이 조각만 떼어 놓은 까닭은 **시험으로 못 박기 위해서**다.
 * client.ts는 `server-only`라 node 시험이 아예 가져오지 못하고, 그러면 여기서
 * 지켜야 하는 것(「`prompt`는 부르는 쪽이 일부러 줄 때만 붙는다」)을 글자
 * 찾기로밖에 못 잰다. 글자 찾기는 이 자리에서 특히 약하다 — client.ts의
 * 주석에 `prompt=login`이라는 말이 여러 번 적혀 있어서(되돌린 이유를 남긴
 * 글이다) 「붙었나/안 붙었나」가 주석만으로 뒤집힌다.
 *
 * 같은 까닭으로 순수한 부분을 떼어 놓은 자리가 이미 있다 —
 * config/transport-check.ts가 env.ts에서 그렇게 나왔다.
 */

export type KakaoAuthorizeQueryInput = {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  nonce: string;
  /** 이미 S256으로 해시한 값. 해시는 node:crypto를 쓰는 client.ts가 한다. */
  codeChallenge: string;
  /**
   * 🔴 **기본값은 안 붙이는 것이다.** 주지 않으면 `prompt`가 아예 실리지
   * 않고, 카카오는 기억하고 있는 사람을 그대로 통과시킨다 — 통합 로그인을
   * 만든 목적 그대로다.
   *
   * 참을 주는 자리는 api/kakao/start 하나뿐이고, 그 자리도 로그아웃 표시
   * 쿠키가 있을 때만 준다(session/logout-reauth.ts). 조건 없이 붙였다가
   * 되돌린 사고가 한 번 있었고, 그 기록은 client.ts 주석에 있다.
   */
  forceReauth?: boolean;
};

export function kakaoAuthorizeQuery(input: KakaoAuthorizeQueryInput): URLSearchParams {
  const query = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: input.scope,
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  });

  // 🔴 조건 안에서만 붙는다. 이 `if`를 걷어내면 2026-08-27의 사고가 그대로
  // 되살아난다 — 로그인할 때마다 카카오가 아이디와 비밀번호를 다시 묻는다.
  //
  // 카카오가 이 값을 **실제로 듣는다**는 것은 그때 실측으로 확인된 사실이다
  // (듣지 않았다면 되돌릴 일도 없었다). 다만 듣는지 여부를 우리가 보장할 수는
  // 없어서, 콜백이 id_token의 auth_time으로 뒤늦게 확인만 해 둔다.
  if (input.forceReauth) query.set("prompt", "login");

  return query;
}
