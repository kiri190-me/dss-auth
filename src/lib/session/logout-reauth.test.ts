import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { kakaoAuthorizeQuery } from "@/lib/kakao/authorize-query";
import {
  clearedLogoutReauthCookieOptions,
  describeReauthEvidence,
  LOGOUT_REAUTH_COOKIE,
  LOGOUT_REAUTH_MAX_AGE_SECONDS,
  LOGOUT_REAUTH_VALUE,
  logoutReauthCookieOptions,
  shouldReauthenticate,
} from "./logout-reauth";

/**
 * ============================================================================
 * 🔴 **로그아웃 뒤 한 번만 다시 묻는다** (2026-12-07)
 * ============================================================================
 * 2026-08-27에 카카오 인가 요청에 `prompt=login`을 붙였다가 되돌린 적이 있다.
 * 되돌린 까닭은 안 들어서가 아니라 **조건 없이 늘 붙여서**였다 — 로그아웃할
 * 때마다 아이디와 비밀번호를 다시 치게 됐고, 그건 통합 로그인을 만든 목적과
 * 정면으로 어긋났다(lib/kakao/client.ts 주석에 그 기록이 있다).
 *
 * 이번에 되살리면서 조건을 붙였다. 그래서 이 파일이 지키는 것은 「붙는가」가
 * 아니라 **「딱 한 번만 붙는가」**다. 어긋나는 두 방향이 둘 다 조용하다:
 *
 *  1. **조건이 사라지면** 로그인할 때마다 비밀번호를 묻는다 — 8월의 사고가
 *     그대로 되살아난다. 오류는 하나도 안 난다.
 *  2. **지우는 줄이 사라지면** 쿠키 수명(12시간)이 다할 때까지 계속 묻는다.
 *     이쪽도 오류가 없고, 증상은 「왜 자꾸 비밀번호를 묻지」 하나뿐이다.
 *
 * ── 왜 어떤 것은 불러 보고 어떤 것은 글자로 재는가 ────────────────────────
 * 라우트 넷은 불러 볼 수 없다(요청·쿠키·DB가 있어야 하고, `server-only`
 * 사슬에 걸려 node 시험이 가져오지도 못한다). 그 자리는 **배선**을 글자로
 * 못 박는다. 반대로 「무엇이 붙는가」·「언제 지워지는가」는 순수한 함수로
 * 떼어 두었으므로(kakao/authorize-query.ts·session/logout-reauth.ts)
 * **값으로** 잰다.
 *
 * 🔴 글자로 잴 때는 **주석을 먼저 걷어낸다.** 이 조각의 주석에는 `prompt=login`
 * 이라는 말이 여러 곳에 적혀 있어서(되돌린 이유를 남긴 글이다), 걷어내지
 * 않으면 「붙었나/안 붙었나」가 주석만으로 뒤집힌다.
 * ============================================================================
 */

const ROOT = process.cwd();

function read(relativePath: string): string {
  return readFileSync(path.resolve(ROOT, relativePath), "utf8").replace(/\r\n/g, "\n");
}

/** 주석을 걷어낸 본문. 재야 하는 것은 **도는 코드**다. */
function visible(relativePath: string): string {
  return read(relativePath)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const SESSION_LOGOUT = "src/app/api/session/logout/route.ts";
const OIDC_LOGOUT = "src/app/api/oidc/logout/route.ts";
const KAKAO_START = "src/app/api/kakao/start/route.ts";
const KAKAO_CALLBACK = "src/app/api/kakao/callback/route.ts";
const KAKAO_CLIENT = "src/lib/kakao/client.ts";

/* ── 1. 표시 쿠키의 성질 (값으로) ─────────────────────────────────────── */

test("🔴 표시 쿠키의 성질을 못 박는다 — 하나라도 어긋나면 조용히 안 듣는다", () => {
  const options = logoutReauthCookieOptions(false);

  assert.equal(LOGOUT_REAUTH_COOKIE, "dss_logout_reauth");
  assert.equal(LOGOUT_REAUTH_VALUE, "1");
  assert.deepEqual(options, {
    httpOnly: true,
    // 🔴 strict면 카카오에서 돌아오는 이동에 안 실려 표시가 영영 안 지워진다.
    sameSite: "lax",
    secure: false,
    // 🔴 보는 자리가 둘 다 이 아래다(start가 보고 callback이 지운다).
    path: "/api/kakao",
    maxAge: LOGOUT_REAUTH_MAX_AGE_SECONDS,
  });
});

test("secure는 부르는 쪽이 정한다 — 사내망 HTTP에서 켜면 쿠키가 저장되지 않는다", () => {
  assert.equal(logoutReauthCookieOptions(true).secure, true);
  assert.equal(logoutReauthCookieOptions(false).secure, false);
  assert.equal(clearedLogoutReauthCookieOptions(true).secure, true);
  assert.equal(clearedLogoutReauthCookieOptions(false).secure, false);
});

test("🔴 지우는 쪽은 maxAge 말고 **한 글자도** 다르지 않다 — 다르면 쿠키가 하나 더 생긴다", () => {
  const set = logoutReauthCookieOptions(true);
  const cleared = clearedLogoutReauthCookieOptions(true);

  // 경로·sameSite·secure 중 하나라도 어긋나면 브라우저는 덮어쓰지 않고
  // 둘째 쿠키를 만든다. 원래 것이 남아 수명이 다할 때까지 계속 묻는다.
  assert.deepEqual(Object.keys(set), Object.keys(cleared));
  assert.deepEqual({ ...set, maxAge: 0 }, cleared);
  assert.notEqual(set.maxAge, 0, "심는 쪽이 maxAge 0이면 표시가 애초에 안 남는다");
});

test("🔴 수명이 「영영 묻는 상태」도 「있으나 마나」도 아니다", () => {
  // 위: 다녀오지 못한 경우의 상한이 있어야 한다. 아래: 앞사람이 로그아웃하고
  // 자리를 뜬 뒤 다른 사람이 앉기까지를 덮어야 이 조각을 만든 뜻이 선다.
  assert.ok(LOGOUT_REAUTH_MAX_AGE_SECONDS <= 24 * 60 * 60, "하루를 넘긴다");
  assert.ok(LOGOUT_REAUTH_MAX_AGE_SECONDS >= 60 * 60, "한 시간도 못 간다");
  assert.equal(LOGOUT_REAUTH_MAX_AGE_SECONDS, 12 * 60 * 60);
});

test("표시 판정은 심은 값과 정확히 같을 때만 참이다", () => {
  assert.equal(shouldReauthenticate(LOGOUT_REAUTH_VALUE), true);
  // 지우려고 심은 빈 값이 어떤 사정으로 남아도 「다시 물어야 한다」가 아니다.
  assert.equal(shouldReauthenticate(""), false);
  assert.equal(shouldReauthenticate(undefined), false);
  assert.equal(shouldReauthenticate("0"), false);
  assert.equal(shouldReauthenticate("true"), false);
});

/* ── 2. 카카오로 보내는 질의문 (값으로) ───────────────────────────────── */

/** 🔴 값은 전부 가짜다. */
const QUERY_INPUT = {
  clientId: "FAKE-CLIENT-ID",
  redirectUri: "http://127.0.0.1:3100/api/kakao/callback",
  scope: "openid profile_nickname",
  state: "FAKE-STATE",
  nonce: "FAKE-NONCE",
  codeChallenge: "FAKE-CHALLENGE",
};

const EXPECTED_KEYS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "scope",
  "state",
  "nonce",
  "code_challenge",
  "code_challenge_method",
];

test("🔴 기본값은 `prompt` **없음**이다 — 8월의 사고가 되풀이되지 않는 자리", () => {
  const query = kakaoAuthorizeQuery(QUERY_INPUT);

  // 🔵 표본이 비어서 공짜로 통과하지 않게, 무엇을 재는지부터 세운다.
  assert.deepEqual([...query.keys()], EXPECTED_KEYS);
  assert.equal(query.get("prompt"), null);
  assert.equal(query.has("prompt"), false);
});

test("🔴 일부러 줄 때만 `prompt=login`이 붙는다 — 나머지 칸은 그대로다", () => {
  const plain = kakaoAuthorizeQuery(QUERY_INPUT);
  const forced = kakaoAuthorizeQuery({ ...QUERY_INPUT, forceReauth: true });

  assert.equal(forced.get("prompt"), "login");
  assert.deepEqual([...forced.keys()], [...EXPECTED_KEYS, "prompt"]);

  // 재인증을 요구하면서 PKCE나 state가 같이 흔들리면 로그인 자체가 깨진다.
  assert.equal(EXPECTED_KEYS.length, 8, "표본이 비면 아래 for가 공짜로 통과한다");
  for (const key of EXPECTED_KEYS) {
    assert.equal(forced.get(key), plain.get(key), key);
  }
});

test("거짓을 주는 것은 안 주는 것과 같다", () => {
  assert.equal(kakaoAuthorizeQuery({ ...QUERY_INPUT, forceReauth: false }).has("prompt"), false);
  assert.equal(
    kakaoAuthorizeQuery({ ...QUERY_INPUT, forceReauth: undefined }).has("prompt"),
    false
  );
});

/* ── 3. 🔴 한 번 쓰면 지워진다 (왕복을 통째로 흉내 낸다) ─────────────── */

/**
 * 아주 작은 쿠키 상자.
 *
 * 브라우저가 하는 일 가운데 이 조각에 필요한 둘만 흉내 낸다 — **이름과 경로가
 * 같으면 덮어쓰고, `maxAge: 0`이면 지운다.** 경로를 열쇠에 넣은 것이 요점이다:
 * 심을 때와 지울 때의 경로가 어긋나면 지우는 시늉만 하고 원래 쿠키가 그대로
 * 남는데, 이 상자가 바로 그 모습을 재현한다.
 */
function cookieJar() {
  const jar = new Map<string, string>();
  const keyOf = (name: string, cookiePath: string) => `${cookiePath}|${name}`;
  return {
    set(name: string, value: string, options: { path: string; maxAge: number }) {
      if (options.maxAge === 0) jar.delete(keyOf(name, options.path));
      else jar.set(keyOf(name, options.path), value);
    },
    /** 그 경로로 가는 요청에 실려 가는 값. 없으면 undefined. */
    sentTo(name: string, requestPath: string): string | undefined {
      for (const [key, value] of jar) {
        const [cookiePath, cookieName] = key.split("|");
        if (cookieName === name && requestPath.startsWith(cookiePath)) return value;
      }
      return undefined;
    },
    size: () => jar.size,
  };
}

/** 로그인 시작 — 쿠키를 보고 질의문을 짓는 데까지가 라우트가 하는 판단이다. */
function startLogin(jar: ReturnType<typeof cookieJar>): URLSearchParams {
  return kakaoAuthorizeQuery({
    ...QUERY_INPUT,
    forceReauth: shouldReauthenticate(
      jar.sentTo(LOGOUT_REAUTH_COOKIE, "/api/kakao/start")
    ),
  });
}

test("🔴 로그아웃 → 로그인 **한 번만** 묻는다 — 두 번째는 그냥 들어간다", () => {
  const jar = cookieJar();

  // 1) 로그아웃 단추. 표시를 심는다.
  jar.set(LOGOUT_REAUTH_COOKIE, LOGOUT_REAUTH_VALUE, logoutReauthCookieOptions(false));
  assert.equal(jar.size(), 1, "표시가 아예 안 심겼다 — 아래가 공짜로 통과한다");

  // 2) 「카카오로 로그인」. 다시 물어 달라고 보낸다.
  assert.equal(startLogin(jar).get("prompt"), "login");

  // 3) 카카오를 다녀왔다. 콜백이 표시를 지운다.
  jar.set(LOGOUT_REAUTH_COOKIE, "", clearedLogoutReauthCookieOptions(false));
  assert.equal(jar.size(), 0, "🔴 지우는 시늉만 하고 쿠키가 남았다 — 경로가 어긋났다");

  // 4) 다음부터는 지금까지처럼 그냥 통과한다. **이것이 이 조각의 요지다.**
  assert.equal(startLogin(jar).has("prompt"), false);
});

test("🔴 로그아웃을 안 눌렀으면 아무것도 안 바뀐다 — 브라우저만 닫은 경우", () => {
  // 🔵 위 시험의 짝이다. 이 줄이 없으면 위 시험은 「늘 묻는다」로도 통과한다.
  const jar = cookieJar();
  assert.equal(jar.sentTo(LOGOUT_REAUTH_COOKIE, "/api/kakao/start"), undefined);
  assert.equal(startLogin(jar).has("prompt"), false);
});

test("🔴 카카오 화면에서 그만두고 돌아오면 표시가 남는다 — 다음에도 묻는다", () => {
  const jar = cookieJar();
  jar.set(LOGOUT_REAUTH_COOKIE, LOGOUT_REAUTH_VALUE, logoutReauthCookieOptions(false));

  // 실패 갈래(fail)는 표시를 지우지 않는다. 지웠다면 아직 아무것도 다시 치지
  // 않은 사람이 그다음 로그인에서 그냥 통과한다.
  assert.equal(startLogin(jar).get("prompt"), "login");
  assert.equal(startLogin(jar).get("prompt"), "login");
});

test("표시는 /api/kakao 아래로만 실려 간다 — 포털의 다른 요청에는 안 붙는다", () => {
  const jar = cookieJar();
  jar.set(LOGOUT_REAUTH_COOKIE, LOGOUT_REAUTH_VALUE, logoutReauthCookieOptions(false));

  assert.equal(jar.sentTo(LOGOUT_REAUTH_COOKIE, "/api/kakao/callback"), "1");
  assert.equal(jar.sentTo(LOGOUT_REAUTH_COOKIE, "/apps"), undefined);
  assert.equal(jar.sentTo(LOGOUT_REAUTH_COOKIE, "/api/oidc/authorize"), undefined);
});

/* ── 4. 🔴 로그아웃 통로 둘 — 하던 일을 하나도 안 밀어냈다 ──────────── */

test("🔴 로그아웃 둘 다 하던 일이 그대로다 — 표시 심기는 **더하기**다", () => {
  const routes = [SESSION_LOGOUT, OIDC_LOGOUT];
  assert.equal(routes.length, 2, "표본이 비면 아래 for가 공짜로 통과한다");

  for (const route of routes) {
    const source = visible(route);
    assert.ok(source.includes("export async function"), `${route}를 못 읽었다`);

    // 세션 폐기 · 감사 기록 · 지움 정리 · 백채널 통보 · 세션 쿠키 삭제.
    assert.ok(source.includes("await revokeSsoSession(session.sessionId);"), route);
    assert.ok(source.includes('actionType: "LOGOUT",'), route);
    assert.ok(source.includes("await clearDismissals(session.userId);"), route);
    assert.ok(source.includes("await notifyBackchannelLogout({"), route);
    assert.ok(source.includes('response.cookies.set(SSO_COOKIE_NAME, "", {'), route);
  }
});

test("🔴 로그아웃 둘 다 표시를 심는다 — 사이트에서 시작한 로그아웃도 같다", () => {
  const routes = [SESSION_LOGOUT, OIDC_LOGOUT];
  assert.equal(routes.length, 2, "표본이 비면 아래 for가 공짜로 통과한다");

  for (const route of routes) {
    const source = visible(route);
    assert.ok(source.includes("LOGOUT_REAUTH_COOKIE,"), `${route}가 표시를 안 심는다`);
    assert.ok(source.includes("LOGOUT_REAUTH_VALUE,"), route);
    assert.ok(
      source.includes("logoutReauthCookieOptions(secureCookiesEnabled())"),
      `${route}가 쿠키 속성을 손으로 적고 있다`
    );
    // 🔴 심는 자리는 지우는 자리가 아니다.
    assert.equal(
      source.includes("clearedLogoutReauthCookieOptions"),
      false,
      `${route}가 심자마자 지운다`
    );
  }
});

test("🔴 표시 심기가 하던 일 **뒤**에 오고, 실패해도 로그아웃은 끝난다", () => {
  const routes = [SESSION_LOGOUT, OIDC_LOGOUT];
  assert.equal(routes.length, 2, "표본이 비면 아래 for가 공짜로 통과한다");

  for (const route of routes) {
    const source = visible(route);
    const backchannelAt = source.indexOf("await notifyBackchannelLogout({");
    const ssoClearAt = source.indexOf('response.cookies.set(SSO_COOKIE_NAME, "", {');
    const markAt = source.indexOf("logoutReauthCookieOptions(");
    assert.ok(backchannelAt > 0 && ssoClearAt > 0 && markAt > 0, `${route}를 못 읽었다`);

    // 되돌아오지 못할 일(세션 폐기·통보)과 세션 쿠키 삭제가 먼저다.
    assert.ok(markAt > backchannelAt, `${route}: 표시가 백채널 통보를 밀어냈다`);
    assert.ok(markAt > ssoClearAt, `${route}: 표시가 세션 쿠키 삭제보다 앞에 있다`);

    // 🔴 쿠키 하나 때문에 로그아웃이 깨지면 안 된다. 라우트 안에서 던지면
    //    응답 자체가 사라지고, 세션은 폐기됐는데 쿠키는 남는 끝이 된다.
    const tail = source.slice(ssoClearAt);
    const tryAt = tail.indexOf("try {");
    const inTryMarkAt = tail.indexOf("logoutReauthCookieOptions(");
    const catchAt = tail.indexOf("} catch (error) {");
    assert.ok(tryAt >= 0 && tryAt < inTryMarkAt, `${route}: 표시 심기가 try 밖에 있다`);
    assert.ok(catchAt > inTryMarkAt, `${route}: 실패를 받아 주는 자리가 없다`);
    assert.ok(tail.slice(catchAt).includes("console.error("), `${route}: 조용히 넘어간다`);

    // 응답은 끝까지 간다.
    assert.ok(tail.trimEnd().endsWith("return response;\n}"), `${route}: 응답을 안 돌려준다`);
  }
});

test("🔴 표시는 세션이 없어도 심는다 — 이미 만료된 채로 눌러도 로그아웃이다", () => {
  const routes = [SESSION_LOGOUT, OIDC_LOGOUT];
  assert.equal(routes.length, 2, "표본이 비면 아래 for가 공짜로 통과한다");

  for (const route of routes) {
    const source = visible(route);
    // `if (session) { ... }` 블록은 응답을 만들기 전에 끝난다. 표시 심기가 그
    // 뒤에 있다는 것이 곧 「세션 유무를 안 따진다」이다.
    const responseAt = source.indexOf("const response = redirectTo(");
    const markAt = source.indexOf("logoutReauthCookieOptions(");
    assert.ok(responseAt > 0, `${route}에서 응답 만드는 자리를 못 찾았다`);
    assert.ok(markAt > responseAt, `${route}: 표시가 if (session) 안으로 들어갔다`);
  }
});

/* ── 5. 🔴 보낼 때 vs 돌아왔을 때 — 지우는 자리는 하나다 ─────────────── */

test("🔴 보내는 쪽은 표시를 읽기만 한다 — 여기서 지우면 취소한 사람이 샌다", () => {
  const source = visible(KAKAO_START);

  assert.ok(
    source.includes("shouldReauthenticate(\n    request.cookies.get(LOGOUT_REAUTH_COOKIE)?.value\n  )"),
    "표시를 읽어 판정하지 않는다"
  );
  assert.ok(
    source.includes("buildKakaoAuthorizeUrl({ state, nonce, codeVerifier, forceReauth })"),
    "판정을 카카오 주소 짓는 데 안 넘긴다"
  );
  // 🔴 지우는 자리가 아니다.
  assert.equal(
    source.includes("clearedLogoutReauthCookieOptions"),
    false,
    "🔴 보낼 때 지운다 — 카카오에서 그만두고 돌아온 사람은 다음에도 안 묻는다"
  );
});

test("🔴 돌아왔을 때 지운다 — 세션을 발급하는 그 응답 하나에서만", () => {
  const source = visible(KAKAO_CALLBACK);

  assert.ok(
    source.includes("const response = clearLogoutReauth(clearLoginTx(redirectTo(destination)));"),
    "성공 응답에서 표시를 안 지운다"
  );
  assert.ok(
    source.includes("response.cookies.set(SSO_COOKIE_NAME, token, ssoCookieOptions());"),
    "세션 발급이 사라졌다"
  );
  // 정의 한 번 + 부름 한 번. 늘어나면 실패 갈래에서도 지우고 있다는 뜻이다.
  const uses = source.match(/clearLogoutReauth\(/g) ?? [];
  assert.equal(uses.length, 2, `clearLogoutReauth를 ${uses.length}곳에서 쓴다`);
});

test("🔴 실패 갈래는 표시를 지우지 않는다 — 취소하고 돌아온 사람은 다음에도 묻는다", () => {
  const source = visible(KAKAO_CALLBACK);
  const failAt = source.indexOf("function fail(reason: string) {");
  assert.ok(failAt > 0, "fail을 못 찾았다 — 표본이 비었다");

  const body = source.slice(failAt, source.indexOf("\n}", failAt));
  assert.ok(body.includes("clearLoginTx("), "왕복 쿠키 정리가 사라졌다");
  assert.equal(
    body.includes("clearLogoutReauth"),
    false,
    "🔴 실패한 왕복에서 표시를 지운다 — 아무것도 안 쳤는데 다음에 그냥 통과한다"
  );
});

test("🔴 지울 때 쿠키 속성을 손으로 베껴 적지 않는다 — 어긋나면 쿠키가 하나 더 생긴다", () => {
  const source = visible(KAKAO_CALLBACK);
  assert.ok(
    source.includes("clearedLogoutReauthCookieOptions(secureCookiesEnabled())"),
    "속성을 공용 자리에서 받아 오지 않는다"
  );
  // 경로를 손으로 적은 자리는 왕복 쿠키 하나뿐이어야 한다.
  const paths = source.match(/path: "\/api\/kakao",/g) ?? [];
  assert.equal(paths.length, 1, `경로를 ${paths.length}곳에서 손으로 적는다`);
});

/* ── 6. 🔴 조건 없이 붙는 길을 만들지 않았다 ─────────────────────────── */

test("🔴 client.ts의 코드에는 `prompt`라는 글자가 없다 — 붙이는 자리는 한 곳뿐", () => {
  const source = visible(KAKAO_CLIENT);

  // 🔵 주석을 걷어낸 글자다. 이 파일의 **주석**에는 prompt=login이 여러 번
  //    적혀 있다(되돌린 이유를 남긴 글). 걷어내지 않으면 이 시험이 영영 깨진다.
  assert.ok(source.includes("export function buildKakaoAuthorizeUrl"), "표본이 비었다");
  assert.equal(
    source.includes("prompt"),
    false,
    "🔴 client.ts가 직접 prompt를 붙인다 — 조건이 어디 있는지 알 수 없게 된다"
  );
  assert.ok(source.includes("kakaoAuthorizeQuery({"), "질의문을 공용 자리에서 안 짓는다");
  assert.ok(source.includes("forceReauth: params.forceReauth,"), "판정을 그대로 안 넘긴다");
});

test("🔴 2026-08-27에 되돌린 까닭이 아직 적혀 있다 — 다음 사람이 물을 때의 답이다", () => {
  const source = read(KAKAO_CLIENT);
  assert.ok(
    source.includes("한 번 `prompt=login`을 붙여 봤다가 되돌렸다"),
    "🔴 되돌린 이유 주석이 사라졌다 — 왜 조건 없이 붙이면 안 되는지가 없어진다"
  );
  // 이번에 조건을 붙여 되살린 사실도 같은 자리에 남아 있어야 한다.
  assert.ok(source.includes("2026-12-07"), "이번 결정이 안 적혀 있다");
  assert.ok(source.includes("dss_logout_reauth"), "조건이 무엇인지 안 적혀 있다");
});

/* ── 7. 🔵 진짜로 다시 물었는가 — 로그로만 남긴다 ────────────────────── */

test("auth_time이 방금이면 「다시 물었다」, 한참 전이면 「그냥 통과시켰다」", () => {
  const now = 1_765_000_000;

  const fresh = describeReauthEvidence({ authTime: now - 3, nowSeconds: now });
  const stale = describeReauthEvidence({ authTime: now - 7200, nowSeconds: now });

  assert.match(fresh, /다시 물었다/);
  assert.match(stale, /그냥 통과시켰다/);
  // 🔵 둘이 실제로 갈린다는 것까지 센다 — 문구만 고치면 같은 말이 될 수 있다.
  assert.notEqual(fresh, stale);
  // 사람이 로그를 보고 판단할 수 있게 경과 초를 그대로 적는다.
  assert.match(stale, /7200초 전/);
});

test("시계가 어긋나 미래로 와도 「방금」 쪽으로 읽는다", () => {
  const now = 1_765_000_000;
  assert.match(describeReauthEvidence({ authTime: now + 20, nowSeconds: now }), /다시 물었다/);
});

test("카카오가 auth_time을 안 주면 모른다고 적는다 — 단정하지 않는다", () => {
  const unknown = describeReauthEvidence({ authTime: null, nowSeconds: 1_765_000_000 });
  assert.match(unknown, /알 수 없다/);
  assert.equal(/다시 물었다|그냥 통과시켰다/.test(unknown), false);
});

test("🔴 auth_time으로 사람을 막지 않는다 — 로그 한 줄이 전부다", () => {
  const source = visible(KAKAO_CALLBACK);
  const start = source.indexOf("if (reauthRequested) {");
  assert.ok(start > 0, "재인증 로그 자리를 못 찾았다 — 표본이 비었다");

  const block = source.slice(start, source.indexOf("const ip = clientIp(request);", start));
  assert.ok(block.includes("console.log("), "로그로 남기지 않는다");
  assert.ok(block.includes("describeReauthEvidence({"), "무엇을 재는지가 없다");
  for (const forbidden of ["fail(", "return", "throw"]) {
    assert.equal(
      block.includes(forbidden),
      false,
      `🔴 auth_time으로 ${forbidden}를 한다 — 카카오가 그 값을 빼는 날 아무도 못 들어온다`
    );
  }
});

test("카카오가 auth_time을 안 줘도 로그인은 그대로 된다", () => {
  const source = visible(KAKAO_CLIENT);
  assert.ok(
    source.includes(
      'const authTime = typeof payload.auth_time === "number" ? payload.auth_time : null;'
    ),
    "auth_time을 읽지 않는다"
  );
  assert.ok(source.includes("return { subject: payload.sub, nickname, authTime };"), "안 넘긴다");
  // 🔴 없다고 던지는 자리가 생기면 로그 한 줄 때문에 로그인이 막힌다.
  assert.equal(
    /auth_time[\s\S]{0,200}KakaoExchangeError/.test(source),
    false,
    "🔴 auth_time이 없다고 거절한다"
  );
});

test("🔴 우리 세션의 authTime은 카카오 값으로 덮지 않는다 — ID 토큰 클레임이 되는 칸이다", () => {
  const source = visible(KAKAO_CALLBACK);
  const start = source.indexOf("const { token } = await createSsoSession({");
  assert.ok(start > 0, "세션 발급 자리를 못 찾았다 — 표본이 비었다");

  const block = source.slice(start, source.indexOf("});", start));
  assert.equal(
    block.includes("authTime"),
    false,
    "🔴 카카오가 기억으로 통과시킨 옛 시각이 우리 auth_time이 된다"
  );
});
