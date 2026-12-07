import "server-only";
import { createHash } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import {
  getKakaoClientId,
  getKakaoClientSecret,
  getKakaoRedirectUri,
} from "@/lib/config/env";
import { kakaoAuthorizeQuery } from "./authorize-query";

/**
 * 카카오 OIDC 엔드포인트.
 *
 * 아래 값은 https://kauth.kakao.com/.well-known/openid-configuration 을 직접
 * 조회해 확인한 것이다. 매 로그인마다 discovery를 다시 받지 않고 상수로 둔
 * 이유: 네트워크 왕복이 하나 늘고, 카카오 discovery가 잠깐 안 되면 로그인이
 * 통째로 막히는 실패 지점이 하나 더 생긴다. 공개키(JWKS)만은 상수로 둘 수
 * 없어서(카카오가 키를 교체한다) jose의 createRemoteJWKSet에 맡긴다.
 *
 * 확인된 제약:
 *  - response_types_supported: ["code"]           → Authorization Code Flow만
 *  - id_token_signing_alg: ["RS256"]
 *  - code_challenge_methods_supported: ["S256"]   → PKCE 사용
 *  - subject_types_supported: pairwise            → sub가 앱마다 다르다
 */
export const KAKAO_ISSUER = "https://kauth.kakao.com";
const KAKAO_AUTHORIZATION_ENDPOINT = `${KAKAO_ISSUER}/oauth/authorize`;
const KAKAO_TOKEN_ENDPOINT = `${KAKAO_ISSUER}/oauth/token`;
const KAKAO_JWKS_URI = `${KAKAO_ISSUER}/.well-known/jwks.json`;

/**
 * 모듈 최상위에서 한 번만 만든다. jose가 내부적으로 캐시와 재조회 쿨다운을
 * 관리하므로, 요청마다 새로 만들면 카카오에 불필요한 부하를 준다.
 */
const kakaoJwks = createRemoteJWKSet(new URL(KAKAO_JWKS_URI));

/**
 * scope에 openid가 반드시 있어야 id_token이 나온다. 이게 빠지면 카카오는
 * 평범한 OAuth 응답만 주고, 그러면 우리 설계가 성립하지 않는다.
 *
 * profile_nickname만 받는다. 이메일·전화번호 같은 개인정보는 비즈니스 앱
 * 전환과 심사가 필요할 수 있고, 어차피 실명·소속은 관리자가 승인하면서
 * 직접 입력하므로 카카오에서 받아올 이유가 없다.
 */
const KAKAO_SCOPE = "openid profile_nickname";

/**
 * `prompt`를 붙이지 않는다 — 카카오가 기억하고 있으면 그대로 통과시킨다.
 *
 * 한 번 `prompt=login`을 붙여 봤다가 되돌렸다. 로그아웃 뒤에 카카오가 아이디와
 * 비밀번호를 다시 묻는 것이 통합 로그인의 목적과 정면으로 어긋난다 — 로그인을
 * 한 번만 하려고 만든 물건이다.
 *
 * 대신 로그아웃이 지우는 것은 **우리 세션**이다(sso_sessions에서 폐기). 카카오가
 * 이 브라우저를 기억하는 것과, 이 사람이 사내 시스템에 들어와 있는 것은 다른
 * 문제다. 공용 PC에서 카카오 계정까지 끊으려면 카카오에서 로그아웃해야 하고,
 * 그건 우리가 대신해 줄 수 있는 일이 아니다.
 *
 * ── 2026-12-07: 조건을 붙여 되살렸다 ─────────────────────────────────────
 *
 * 위 문단의 판단은 그대로다 — **조건 없이 붙이면 안 된다.** 바꾼 것은 딱
 * 하나, 「로그아웃 단추를 누른 뒤 바로 다음 한 번」만 다시 묻게 한 것이다.
 * 로그아웃은 「이 브라우저에서 나를 떼어 달라」는 뜻인데 바로 다시 눌렀을 때
 * 아무것도 묻지 않고 같은 사람으로 들어가는 것이, 특히 공용 PC에서 어긋나
 * 보였다.
 *
 * 되살릴 수 있었던 근거가 바로 위 문단이다. 「아이디와 비밀번호를 다시
 * 묻는다」는 **카카오가 `prompt=login`을 실제로 듣는다**는 실측이고, 그때
 * 되돌린 까닭은 안 들어서가 아니라 **조건 없이 늘 붙여서**였다.
 *
 * 조건은 쿠키 하나다 — session/logout-reauth.ts의 `dss_logout_reauth`.
 * 로그아웃 라우트 둘이 심고, 카카오를 한 번 다녀오면 콜백이 지운다. 그래서
 * **한 번뿐**이고 그다음부터는 위 문단 그대로 아무것도 묻지 않는다. 세션이
 * 저절로 끊겼거나 브라우저만 닫은 경우에는 표시가 애초에 없다.
 *
 * 🔴 이 함수의 기본값은 지금도 **안 붙임**이다. `forceReauth`를 주는 자리는
 * api/kakao/start 하나뿐이고, 그 자리도 쿠키가 있을 때만 준다. 질의문을 짓는
 * 일 자체는 authorize-query.ts로 떼어 두었다 — 이 파일은 `server-only`라
 * 시험이 가져오지 못해서, 「기본값은 안 붙임」을 값으로 잴 수 없었다.
 */
export function buildKakaoAuthorizeUrl(params: {
  state: string;
  nonce: string;
  codeVerifier: string;
  /** 주지 않으면 `prompt`가 실리지 않는다 — 기본값이 곧 예전 동작이다. */
  forceReauth?: boolean;
}): string {
  const codeChallenge = createHash("sha256")
    .update(params.codeVerifier, "ascii")
    .digest("base64url");

  const url = new URL(KAKAO_AUTHORIZATION_ENDPOINT);
  url.search = kakaoAuthorizeQuery({
    clientId: getKakaoClientId(),
    redirectUri: getKakaoRedirectUri(),
    scope: KAKAO_SCOPE,
    state: params.state,
    nonce: params.nonce,
    codeChallenge,
    forceReauth: params.forceReauth,
  }).toString();
  return url.href;
}

export type KakaoProfile = {
  /** 카카오 회원번호. 이 앱에 한정된 값이다(pairwise). 신원의 유일한 기준. */
  subject: string;
  /** 사용자가 동의하지 않으면 없을 수 있다. */
  nickname: string | null;
  /**
   * 카카오에서 **마지막으로 실제 인증을 통과한** 시각(epoch 초). 카카오가 안
   * 주면 null이다 — discovery의 `claims_supported`에는 있지만 늘 실려 온다는
   * 보장은 없다.
   *
   * 쓰는 곳은 콜백의 로그 한 줄뿐이다. `prompt=login`을 실어 보냈을 때 카카오가
   * 정말 다시 물었는지를 사람이 확인할 수 있게 한다(session/logout-reauth.ts의
   * `describeReauthEvidence`). 🔴 **이 값으로 사람을 막지 않는다.**
   *
   * 🔴 우리 세션의 `authTime` 칸으로도 쓰지 않는다. 그 칸은 「이 포털에서
   * 인증을 통과한 시각」이고 우리가 발급하는 ID 토큰의 auth_time 클레임이
   * 되는 값이라, 카카오가 기억으로 통과시킨 옛 시각을 적으면 각 시스템이
   * max_age로 재인증을 요구할 때 엉뚱하게 거절된다.
   */
  authTime: number | null;
};

export class KakaoExchangeError extends Error {}

/**
 * 인가 코드를 토큰으로 바꾸고 id_token을 검증해 프로필을 돌려준다.
 *
 * 검증에 실패하면 반드시 던진다 — "일단 로그인시키고 나중에 확인" 같은
 * 여지를 두지 않는다.
 */
export async function exchangeKakaoCode(params: {
  code: string;
  codeVerifier: string;
  expectedNonce: string;
}): Promise<KakaoProfile> {
  let response: Response;
  try {
    response = await fetch(KAKAO_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: getKakaoClientId(),
        // 카카오는 client_secret_basic을 지원하지 않는다. 본문에 실어야 한다.
        client_secret: getKakaoClientSecret(),
        // 인가 요청 때와 문자 단위로 같아야 한다.
        redirect_uri: getKakaoRedirectUri(),
        code: params.code,
        code_verifier: params.codeVerifier,
      }),
      cache: "no-store",
    });
  } catch (cause) {
    // NAS에서 인터넷이 막혀 있으면 여기로 온다.
    throw new KakaoExchangeError("카카오 서버에 연결할 수 없습니다.", { cause });
  }

  if (!response.ok) {
    // 본문에 client_secret이 들어갈 일은 없지만, 카카오 오류 응답을 그대로
    // 사용자에게 보여주지는 않는다(내부 설정이 드러날 수 있다).
    throw new KakaoExchangeError(
      `카카오 토큰 교환이 거절되었습니다 (HTTP ${response.status}).`
    );
  }

  const body = (await response.json()) as { id_token?: unknown };
  if (typeof body.id_token !== "string") {
    throw new KakaoExchangeError(
      "카카오 응답에 id_token이 없습니다. 개발자 콘솔에서 OpenID Connect가 켜져 있는지 확인하세요."
    );
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(body.id_token, kakaoJwks, {
      issuer: KAKAO_ISSUER,
      audience: getKakaoClientId(),
      // NAS 시계가 몇 초 어긋나도 통과시킨다. 30초를 넘게 벌어지면
      // 그건 흡수할 게 아니라 시계를 고쳐야 하는 상황이다.
      clockTolerance: 30,
    }));
  } catch (cause) {
    throw new KakaoExchangeError("카카오 ID 토큰 검증에 실패했습니다.", { cause });
  }

  // nonce 검증은 jwtVerify가 해주지 않으므로 직접 한다. 이걸 빠뜨리면
  // 예전에 발급된 id_token을 재사용하는 공격이 통한다.
  if (payload.nonce !== params.expectedNonce) {
    throw new KakaoExchangeError("nonce가 일치하지 않습니다.");
  }

  if (typeof payload.sub !== "string" || payload.sub === "") {
    throw new KakaoExchangeError("카카오 ID 토큰에 sub가 없습니다.");
  }

  const nickname = typeof payload.nickname === "string" ? payload.nickname : null;
  // 없으면 없는 대로 null이다. 없다고 거절하지 않는다 — 로그 한 줄에 쓰는
  // 값 때문에 로그인이 막히면 안 된다.
  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : null;
  return { subject: payload.sub, nickname, authTime };
}
