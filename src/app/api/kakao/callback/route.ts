import type { NextRequest } from "next/server";
import { secureCookiesEnabled } from "@/lib/config/env";
import { appendAuditLog } from "@/lib/db/mutations/audit";
import { createPendingUserWithIdentity, touchLastLogin } from "@/lib/db/mutations/users";
import { getUserByIdentity } from "@/lib/db/queries/users";
import { clientIp, redirectTo } from "@/lib/http/redirect";
import { exchangeKakaoCode, KakaoExchangeError } from "@/lib/kakao/client";
import { LOGIN_TX_COOKIE, verifyLoginTx } from "@/lib/session/login-tx";
import {
  clearedLogoutReauthCookieOptions,
  describeReauthEvidence,
  LOGOUT_REAUTH_COOKIE,
  shouldReauthenticate,
} from "@/lib/session/logout-reauth";
import {
  createSsoSession,
  SSO_COOKIE_NAME,
  ssoCookieOptions,
} from "@/lib/session/sso-session";

/** 사용한 왕복 쿠키는 성공하든 실패하든 반드시 지운다. */
function clearLoginTx(response: ReturnType<typeof redirectTo>) {
  response.cookies.set(LOGIN_TX_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookiesEnabled(),
    path: "/api/kakao",
    maxAge: 0,
  });
  return response;
}

/**
 * 다 쓴 재인증 표시를 지운다.
 *
 * 🔴 **성공한 왕복에서만 부른다.** 위의 `clearLoginTx`와 다른 점이 바로
 * 여기다. 왕복 쿠키는 한 번 쓰면 성패와 무관하게 죽은 값이지만, 이 표시는
 * 「아직 다시 인증하지 않았다」는 뜻이라 실패한 왕복에서 지우면 거짓이 된다 —
 * 카카오 화면에서 취소를 누르고 돌아온 사람은 아무것도 다시 치지 않았는데
 * 그다음 로그인이 그냥 통과한다.
 *
 * 🔴 심을 때와 **같은 속성**으로 지워야 덮어쓴다. 경로나 secure가 어긋나면
 * 브라우저가 쿠키를 하나 더 만들고 원래 것은 그대로 남는다 — 그래서 속성을
 * 여기서 손으로 적지 않고 logout-reauth.ts에서 받아 온다.
 */
function clearLogoutReauth(response: ReturnType<typeof redirectTo>) {
  response.cookies.set(
    LOGOUT_REAUTH_COOKIE,
    "",
    clearedLogoutReauthCookieOptions(secureCookiesEnabled())
  );
  return response;
}

function fail(reason: string) {
  return clearLoginTx(redirectTo(`/signin?error=${encodeURIComponent(reason)}`));
}

/**
 * 카카오가 사용자를 돌려보내는 곳.
 *
 * 여기서 하는 일: state 대조 → 코드 교환 및 id_token 검증 → 사원 명단 대조
 * → SSO 세션 발급. 명단에 없는 사람은 거절하지 않고 **승인 대기(PENDING)로
 * 만든다** — 카카오 로그인 버튼은 누구나 누를 수 있으므로 이 행은 "권한"이
 * 아니라 "신청서"다. PENDING 상태로는 어떤 시스템에도 들어갈 수 없다.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;

  // 사용자가 카카오 동의 화면에서 취소를 눌렀을 때.
  const kakaoError = params.get("error");
  if (kakaoError) {
    return fail(kakaoError === "access_denied" ? "cancelled" : "kakao");
  }

  const code = params.get("code");
  const state = params.get("state");
  const tx = await verifyLoginTx(request.cookies.get(LOGIN_TX_COOKIE)?.value);

  // 이 왕복에 `prompt=login`을 실어 보냈는가. 표시가 아직 남아 있다는 것이
  // 곧 그 뜻이다 — 지우는 자리가 바로 아래 성공 응답 하나뿐이라서 그렇다.
  const reauthRequested = shouldReauthenticate(
    request.cookies.get(LOGOUT_REAUTH_COOKIE)?.value
  );

  if (!tx) return fail("expired");
  // 타이밍 공격 대상이 아니다(공격자가 자기 state를 맞히는 게임이 아니라,
  // 자기 값을 심는 게임이다). 단순 비교로 충분하다.
  if (!code || !state || state !== tx.state) return fail("state");

  let profile;
  try {
    profile = await exchangeKakaoCode({
      code,
      codeVerifier: tx.codeVerifier,
      expectedNonce: tx.nonce,
    });
  } catch (error) {
    // 원인은 서버 로그에만 남긴다 — 사용자에게 내부 설정 상태를 알려주지 않는다.
    console.error(
      "[kakao] 코드 교환 실패:",
      error instanceof KakaoExchangeError ? error.message : error
    );
    return fail("kakao");
  }

  // 「진짜로 다시 물었는가」를 서버 로그에만 남긴다.
  //
  // 🔴 이 값으로 사람을 막지 않는다. auth_time은 카카오가 줄 수도 안 줄 수도
  // 있는 값이라, 막는 데 쓰면 카카오가 그 값을 빼는 날 아무도 못 들어온다.
  // 이 기능을 켠 뒤에 「정말 듣고 있나」를 사람이 확인할 수단이 달리 없어서
  // 둔 줄이다(카카오 화면이 뜨는 것은 쓰는 분 눈에만 보인다).
  //
  // 표시가 없던 왕복에는 아예 적지 않는다 — 평소 로그인마다 한 줄씩 쌓이면
  // 정작 봐야 할 때 묻힌다.
  if (reauthRequested) {
    console.log(
      `[kakao] 로그아웃 뒤 재인증 — ${describeReauthEvidence({
        authTime: profile.authTime,
        nowSeconds: Math.floor(Date.now() / 1000),
      })}`
    );
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent");

  let user = await getUserByIdentity("KAKAO", profile.subject);
  let isNewUser = false;
  if (!user) {
    user = await createPendingUserWithIdentity({
      provider: "KAKAO",
      providerSubject: profile.subject,
      displayName: profile.nickname ?? "",
    });
    isNewUser = true;
    await appendAuditLog({
      actorUserId: user.id,
      actionType: "USER_CREATED",
      targetEntity: "users",
      targetRecordId: user.id,
      newValue: { status: "PENDING", via: "KAKAO" },
      sourceIp: ip,
      userAgent,
    });
  }

  if (user.status === "SUSPENDED") {
    await appendAuditLog({
      actorUserId: user.id,
      actionType: "LOGIN_FAILED",
      newValue: { reason: "SUSPENDED" },
      sourceIp: ip,
      userAgent,
    });
    return fail("suspended");
  }

  const { token } = await createSsoSession({
    userId: user.id,
    authMethod: "KAKAO",
    userAgent,
    sourceIp: ip,
  });
  await touchLastLogin(user.id);
  await appendAuditLog({
    actorUserId: user.id,
    actionType: "LOGIN_SUCCESS",
    newValue: { method: "KAKAO", isNewUser },
    sourceIp: ip,
    userAgent,
  });

  // 승인 전에는 어디로도 못 간다. returnTo가 있어도 무시한다.
  const destination =
    user.status === "ACTIVE" ? (tx.returnTo ?? "/apps") : "/pending";

  // 🔴 여기가 재인증 표시를 지우는 **유일한** 자리다. 세션을 새로 발급하는
  // 이 응답에서만 지워야 「로그아웃 뒤 딱 한 번」이 된다 — 승인 대기(PENDING)로
  // 가는 길도 카카오를 다녀온 것은 마찬가지라 함께 지운다.
  const response = clearLogoutReauth(clearLoginTx(redirectTo(destination)));
  response.cookies.set(SSO_COOKIE_NAME, token, ssoCookieOptions());
  return response;
}
