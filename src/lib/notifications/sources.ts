import type { ClientTile } from "@/lib/db/queries/clients";

/**
 * ============================================================================
 * 어느 시스템에 물어볼 것인가
 * ============================================================================
 * 두 가지를 곱해서 정한다:
 *
 *  1. **이 사람이 들어갈 수 있는 시스템** — listAccessibleClients 가 이미 정한다.
 *     🔴 여기서 권한을 다시 판정하지 않는다. 앱 런처 타일·서비스 메뉴바와 **같은
 *     판정** 하나여야 한다(queries/clients.ts 의 그 주석, service-menu.ts 의
 *     같은 규칙). 판정이 두 벌이 되면 「타일에는 없는데 알림은 오는」 시스템이
 *     생기고, 그건 곧 접근 권한이 없는 시스템에 그 사람의 존재를 알리는 일이다.
 *
 *  2. **알림 통로를 가진 시스템** — 아래 NOTIFICATION_SOURCE_PATHS 에 열쇠가
 *     적힌 시스템들이다. 거기 없는 시스템에는 알림 통로가 없다(물어 봐야 404 다).
 *     🔴 **여기에 그 이름들을 또 적지 않는다.** 같은 목록이 두 벌이 되면 한쪽은
 *     조용히 낡고, 이 줄이 실제로 두 번 낡았다 — 다섯째·여섯째가 붙는 동안
 *     「넷」에 멈춰 있었다. 틀려도 아무것도 깨지지 않아 아무도 못 본다.
 *     **목록은 그 상수가 말하고, 빠뜨림은 그 시험이 잡는다**(sources.test.ts 의
 *     「통로를 가진 시스템은 …이고, 저마다 두 경로를 다 갖는다」 — 그 시험은
 *     상수와 어긋나는 순간 깨진다).
 *
 * ── 🔴 2번을 왜 표(schema)가 아니라 여기 상수로 두는가 ──────────────────────
 * `backchannel_logout_uri` 가 이미 같은 일을 칸 하나로 하고 있고, 그쪽이 결국
 * 맞는 모양이다 — 주소는 DB 에 있어야 하고(docs/주소.md), 새 시스템이 붙을 때
 * 포털 코드를 고치지 않아야 한다.
 *
 * 그런데 칸을 하나 더 두는 것은 **마이그레이션**이고, 이 저장소의 규칙상
 * 스키마 변경은 먼저 보고하고 승인을 받아야 한다(CLAUDE.md DB 규칙). 이번
 * 조각은 통로를 여는 것이 목적이라 그 승인 대기에 묶이지 않도록 상수로 둔다.
 * **시스템이 둘째로 붙는 날이 칸을 만드는 날이다** — 그때까지는 고칠 곳이
 * 이 파일 하나뿐이고, 한 줄짜리 표를 DB 에 만드는 값보다 싸다.
 *
 * 🔴 **2026-09-22, 그 둘째 시스템이 붙었다**(휴가/외근 관리, `dss-leave`). 그런데도
 * 칸으로 옮기지 않았다 — 사용자 결정이다. 까닭: 두 줄짜리 표를 위해 포털에
 * 마이그레이션을 하나 더 쌓는 값이 아직 고칠 곳 하나보다 비싸다. 위 문장은
 * 지운 것이 아니라 **미룬 것이다.** 셋째가 붙는 날, 또는 리버스 프록시로
 * 하위 경로 배치를 하는 날(아래 ⚠️) 다시 꺼낸다.
 *
 * 🔴 **2026-09-23, 그 셋째가 붙었다**(개선요청, `dss-improvements`). 이번에도
 * 칸으로 옮기지 않았다 — 역시 사용자 결정이다. 까닭: 이 조각에는 통로 둘과
 * 포털 첫 화면(타일의 빨간 점)이 이미 들어 있고, 칸을 만드는 것은 포털에
 * 마이그레이션을 하나 더 쌓는 **별개의 일**이다. 세 줄이 된 지금도 고칠 곳은
 * 여전히 이 파일 하나뿐이다. 그래서 또 미뤘다.
 *
 * 🔴 **2026-10-13, 그 넷째가 붙었다**(사내 게시판, `dss-board`). 그리고 이번에는
 * **상수로 두기로 정했다** — 위 문단들이 걸어 둔 「칸을 만드는 날」은 더 이상
 * 약속이 아니다. 세 번을 미루고 넷째에서도 같은 까닭으로 미뤘다면 그것은 미룬
 * 것이 아니라 **고른 것**이고, 그렇게 적는 편이 정직하다(2026-09-23 문단이 스스로
 * 그렇게 요청해 두었다).
 *
 * 저울의 양쪽은 지우지 않는다. 칸(DB)으로 옮기면 **새 시스템이 붙을 때 포털 코드를
 * 고치지 않아도 되고** 주소가 있어야 할 곳(docs/주소.md)에 모인다 — 그쪽이 결국
 * 맞는 모양이라는 위 문단의 말은 지금도 참이다. 반대편에는 포털에 마이그레이션을
 * 하나 더 쌓는 값이 있다. 🔴 **운영에서 일곱 사이트의 로그인을 떠받치는 서버**다.
 * 네 줄이 된 지금도 고칠 곳은 여전히 이 파일 하나이고, 그 네 줄은 **똑같은 두
 * 경로**를 적고 있다 — 표로 옮겨 봐야 같은 값이 네 벌 든 표다.
 *
 * ── 🔵 다섯째를 붙이는 사람에게: 이 결정을 다시 꺼낼 조건 ──────────────────
 * **개수로 꺼내지 마라.** 다섯이 되어도 위 저울은 그대로다. 아래 셋 중 **하나가
 * 사실이 되는 날** 꺼내라 — 그날은 상수가 틀린 답이 된다.
 *  · 시스템마다 **경로가 달라질 때.** 지금은 넷이 같은 두 경로를 쓴다. 한 곳이라도
 *    다른 경로를 내주면 이 상수는 진짜 「표」가 되고, 표는 DB 가 할 일이다.
 *  · 리버스 프록시로 **하위 경로 배치**를 하는 날(아래 ⚠️). origin 계산 자체가
 *    틀려지므로 경로만으로는 주소를 만들 수 없다.
 *  · 시스템을 붙이는 데 **포털을 다시 배포할 수 없을 때.** 또는 포털 코드를 만질
 *    수 없는 사람이 등록을 맡게 될 때 — 그날부터 이 한 줄은 배포 하나만큼 비싸다.
 *
 * ── 주소는 여기 적지 않는다 ────────────────────────────────────────────────
 * 🔴 상수에 담는 것은 **경로**뿐이고, 호스트와 포트는 DB(`clients.launcher_url`)
 * 에서 온다. 그 값은 listAccessibleClients 가 `{lan}` 을 이 기계의 주소로 이미
 * 펼쳐 준 뒤다. 주소를 코드에 적으면 docs/주소.md 가 없애려던 바로 그 모양
 * ——「IP 가 바뀌면 고칠 곳이 시스템 수만큼」——으로 돌아간다.
 *
 * ⚠️ 남는 구멍을 정직하게 적어 둔다: 런처 주소의 **origin 만** 쓰므로, 리버스
 * 프록시가 어떤 시스템을 하위 경로(`https://dss.example.com/as/…`)로 서비스하면
 * 이 계산이 틀린 주소를 만든다. 지금은 시스템마다 포트가 따로라 해당이 없다.
 * 그 배치를 하는 날이 위의 「칸을 만드는 날」이다.
 * ============================================================================
 */

/** 한 시스템이 내주는 두 통로의 경로. A/S 가 실제로 열어 둔 주소다. */
export type NotificationSourcePaths = {
  /** 「이 사람의 지금 알림」(GET). */
  notifications: string;
  /** 알림 설정(GET · PUT). */
  settings: string;
};

/**
 * 알림 통로를 가진 시스템. 열쇠는 `clients.client_id` 다.
 *
 * 여기에 없는 시스템에는 **묻지 않는다.** 물어 봐야 404 가 돌아오고, 그 404 는
 * 「죽었다」와 구별되지 않아 종이 이유 없이 빨개진다.
 */
export const NOTIFICATION_SOURCE_PATHS: Readonly<Record<string, NotificationSourcePaths>> = {
  "rf-service-system": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
  /** 휴가/외근 관리 — 「지금 내 차례인 휴가 결재」. 2026-09-22 붙었다. */
  "dss-leave": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
  /**
   * 개선요청 — 「아직 확인하지 않은 개선요청」. 2026-09-23 붙었다(셋째).
   *
   * 🔴 관리자에게만 보이는 알림이지만 **그 판정은 저쪽이 한다.** 포털은 역할을
   * 보지 않고(service.ts 의 그 주석), 관리자가 아닌 사람에게는 개선요청 쪽이
   * 빈 목록을 돌려준다.
   */
  "dss-improvements": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
  /**
   * 사내 게시판 — 「아직 안 읽은 필독·공지」. 2026-10-13 붙었다(넷째).
   *
   * 🔴 필독·공지를 **쓴 사람 자신에게는 가지 않지만 그 판정은 저쪽이 한다.** 포털은
   * 누가 썼는지 보지 않고, 게시판 쪽이 자기가 쓴 필독·공지를 목록에서 뺀다
   * (그쪽 notifications/queries.ts 의 조건 3번). 글을 열면 사라지는 것도 저쪽
   * 규칙이다.
   */
  "dss-board": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
  /**
   * 재고 관리 — 「반출 확인 대기」와 「내 신청이 반려됨」. 2026-10-13 붙었다(다섯째).
   *
   * 🔴 **개수로 이 결정을 다시 꺼내지 않는다**(위 「다섯째를 붙이는 사람에게」). 다섯이
   * 된 지금도 세 조건은 하나도 사실이 아니다 — 다섯이 **같은 두 경로**를 쓰고, 하위
   * 경로 배치는 아직 없으며, 포털은 그대로 다시 배포할 수 있다. 그래서 상수에 한 줄을
   * 더한다.
   *
   * 🔴 「확인 대기」는 재고 담당(ADMIN)에게만, 「반려」는 그 신청을 낸 본인에게만 가지만
   * **그 판정은 저쪽이 한다.** 포털은 역할도 누가 신청했는지도 보지 않는다. 반려 알림이
   * 7일 뒤 사라지는 것도 저쪽 규칙이다(그쪽 notifications/bell-items.ts).
   */
  "dss-inventory": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
  /**
   * RF 이슈관리 — 2026-10-22 붙었다(여섯째). 🔴 열쇠는 `dss-rf-trouble` 이다.
   * 저장소 이름(`dss-trouble`)과 다르다 — 이 열쇠는 `clients.client_id` 이고,
   * 그 값이 곧 토큰의 aud 가 된다.
   *
   * 🔴 **지금 이 시스템에는 제 알림이 없다.** 알림 통로는 200 과 빈 목록으로
   * 답한다. 그래도 등록하는 까닭은 통로가 **이미 열려 있기** 때문이다 — 제
   * 알림이 생기는 날 이 상수를 다시 고치지 않아도 그날부터 종에 뜬다. 빈
   * 목록은 고장이 아니다(아래 gather.ts 의 그 주석).
   *
   * 🔴 **설정 통로는 이 조각에서 함께 열었다**(저쪽 tools/portal.js 의
   * NOTIFICATION_SETTINGS_PATH). 그 집은 알림 통로만 열어 두고 있었는데, 등록만
   * 하면 포털이 두드리는 설정 주소가 404 가 되고 404 는 「죽었다」와 구별되지
   * 않아 [알림 설정] 화면에 경고가 뜬다. 멀쩡한 시스템이 고장으로 보인다.
   * 저쪽이 내주는 것은 **역할도 종류도 빈 표**이고(끌 알림이 없으니 사실이다),
   * 저장은 403 으로 거절한다 — 다른 넷과 같은 모양이다.
   *
   * 🔴 **개수로 「표로 옮기자」를 다시 꺼내지 않는다**(위 「다섯째를 붙이는
   * 사람에게」). 여섯이 된 지금도 세 조건은 하나도 사실이 아니다 — 여섯이 같은
   * 두 경로를 쓰고, 하위 경로 배치는 아직 없으며, 포털은 그대로 다시 배포할 수
   * 있다.
   */
  "dss-rf-trouble": {
    notifications: "/api/integration/notifications",
    settings: "/api/integration/notification-settings",
  },
};

/** 물어볼 곳 하나. */
export type NotificationSource = {
  /** `clients.client_id`. 🔴 토큰의 aud 가 되는 값이다. */
  clientId: string;
  /** 사람에게 보이는 이름. 종이 「어느 시스템의 알림인가」를 적을 때 쓴다. */
  name: string;
  notificationsUrl: string;
  settingsUrl: string;
};

/** 통로는 있는데 물어볼 수 없는 시스템. 조용히 빠지지 않도록 까닭과 함께 돌려준다. */
export type SkippedSource = {
  clientId: string;
  reason: "no_launcher_url" | "bad_launcher_url";
};

/**
 * 권한대로 걸러진 시스템 목록을 「물어볼 곳」으로 옮긴다.
 *
 * 입력 타입을 ClientTile 로 못 박아 둔 이유는 service-menu.ts 와 같다 — 저쪽
 * 조회가 바뀌면 여기서 컴파일이 깨진다. 그리고 이 함수는 clients 표를 보지
 * 않으므로 **받지 않은 시스템을 만들어 낼 방법 자체가 없다.**
 *
 * 차례는 받은 그대로다. listAccessibleClients 가 sort_order 로 줄을 세웠으니
 * 그것이 곧 종에 보일 차례가 된다.
 */
export function toNotificationSources(tiles: readonly ClientTile[]): {
  sources: NotificationSource[];
  skipped: SkippedSource[];
} {
  const sources: NotificationSource[] = [];
  const skipped: SkippedSource[] = [];

  for (const tile of tiles) {
    const paths = NOTIFICATION_SOURCE_PATHS[tile.clientId];
    if (!paths) continue; // 알림이 없는 시스템. 빠지는 것이 정상이라 적지 않는다.

    if (!tile.launcherUrl) {
      skipped.push({ clientId: tile.clientId, reason: "no_launcher_url" });
      continue;
    }

    let origin: string;
    try {
      origin = new URL(tile.launcherUrl).origin;
    } catch {
      skipped.push({ clientId: tile.clientId, reason: "bad_launcher_url" });
      continue;
    }

    sources.push({
      clientId: tile.clientId,
      name: tile.name,
      notificationsUrl: `${origin}${paths.notifications}`,
      settingsUrl: `${origin}${paths.settings}`,
    });
  }

  return { sources, skipped };
}
