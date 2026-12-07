import type { NextRequest } from "next/server";
import { buildKakaoAuthorizeUrl } from "@/lib/kakao/client";
import { secureCookiesEnabled } from "@/lib/config/env";
import { randomCodeVerifier, randomToken } from "@/lib/crypto/random";
import { redirectTo } from "@/lib/http/redirect";
import {
  LOGIN_TX_COOKIE,
  LOGIN_TX_MAX_AGE_SECONDS,
  sanitizeReturnTo,
  signLoginTx,
} from "@/lib/session/login-tx";
import {
  LOGOUT_REAUTH_COOKIE,
  shouldReauthenticate,
} from "@/lib/session/logout-reauth";

/**
 * 카카오 로그인 시작.
 *
 * state / nonce / code_verifier 세 값을 만들어 서명 쿠키에 담아두고 카카오로
 * 보낸다. 각각이 막는 것이 다르다:
 *   state         — 로그인 CSRF (남이 내 브라우저를 자기 계정으로 로그인시키는 것)
 *   nonce         — id_token 재사용 (예전에 받은 토큰을 다시 들이미는 것)
 *   code_verifier — 인가 코드 탈취 (코드를 가로채도 verifier 없이는 못 씀)
 */
export async function GET(request: NextRequest) {
  const state = randomToken(32);
  const nonce = randomToken(32);
  const codeVerifier = randomCodeVerifier();
  const returnTo = sanitizeReturnTo(request.nextUrl.searchParams.get("returnTo"));

  const tx = await signLoginTx({ state, nonce, codeVerifier, returnTo });

  // 로그아웃 뒤 첫 로그인인가. 표시가 있을 때만 카카오에 「다시 물어 달라」고
  // 한다(`prompt=login`). 조건 없이 붙였다가 되돌린 적이 있고, 그 기록과
  // 이번에 조건을 붙여 되살린 까닭은 lib/kakao/client.ts 주석에 있다.
  const forceReauth = shouldReauthenticate(
    request.cookies.get(LOGOUT_REAUTH_COOKIE)?.value
  );

  const response = redirectTo(
    buildKakaoAuthorizeUrl({ state, nonce, codeVerifier, forceReauth }),
    302
  );

  // 🔴 표시는 **여기서 지우지 않는다.** 지우면 카카오 화면에서 그만두고 돌아온
  // 사람은 아직 아무것도 다시 치지 않았는데 표시가 사라져서, 다시 눌러도 그냥
  // 통과한다. 로그아웃을 눌렀던 사실이 한 번의 변심으로 없던 일이 되는 셈이다.
  //
  // 지우는 자리는 **실제로 다녀온** 콜백 하나다(api/kakao/callback). 거기까지
  // 못 돌아오는 경우(카카오 화면에서 창을 닫는 등)는 쿠키 수명이 받친다 —
  // session/logout-reauth.ts의 `LOGOUT_REAUTH_MAX_AGE_SECONDS`.
  response.cookies.set(LOGIN_TX_COOKIE, tx, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookiesEnabled(),
    // 콜백 라우트에서만 필요한 값이라 경로를 좁힌다.
    path: "/api/kakao",
    maxAge: LOGIN_TX_MAX_AGE_SECONDS,
  });
  return response;
}
