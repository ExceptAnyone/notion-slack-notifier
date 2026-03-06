# 플랜: Notion AI 회의 분석 → Slack 자동 알림 시스템

## 요약

Notion AI가 회의 내용을 분석해 아래 형식으로 페이지에 작성하면,
해당 페이지를 읽어 Slack으로 두 가지 알림을 보내는 Node.js 스크립트를 구축한다.

**Notion AI 출력 형식 (확인됨)**:
- `### 할 일 및 액션 아이템` → `- [ ] 담당자1, 담당자2: 할 일 내용`
- `### 주요 내용` → `- 내용` 불릿 리스트

**LLM 파싱 불필요** - 형식이 일관적이므로 정규식으로 직접 파싱한다.

---

## 수락 조건 (Acceptance Criteria)

- [ ] `npm run notify -- --page-id <NOTION_PAGE_ID>` 한 번 실행으로 Slack 알림 전송 완료
- [ ] `### 주요 내용` 섹션이 지정한 Slack 채널(예: #회의요약)에 전송됨
- [ ] `### 할 일 및 액션 아이템` 섹션에서 담당자별로 필터링된 할 일이 각 담당자에게 DM으로 전송됨
- [ ] `담당자1, 담당자2: 할 일` 형식에서 복수 담당자 모두에게 해당 항목 전송됨
- [ ] `config.json`에 이름이 없는 담당자는 콘솔 경고 출력 후 스킵
- [ ] `--dry-run` 플래그로 Slack 전송 없이 파싱 결과만 콘솔 출력 가능
- [ ] `.env` 파일로 API 키 관리 (코드에 하드코딩 없음)
- [ ] 전체 실행 시간 p99 < 10초

---

## 아키텍처

```
[Notion 페이지]
      |
      | Notion API (blocks 조회)
      v
[텍스트 추출]
      |
      | 정규식 파싱 (LLM 불필요)
      v
[구조화 데이터]
  summary: string[]           ← "주요 내용" 불릿들
  actionItems: {
    assignees: string[],      ← "장정안", "주용" 등
    task: string
  }[]
      |
      | Slack Web API
      v
[Slack]
  - #회의요약 채널 (주요 내용 전체)
  - @각담당자 DM (본인 액션 아이템만)
```

---

## 기술 스택

| 구성 요소 | 선택 | 이유 |
|-----------|------|------|
| 런타임 | Node.js + TypeScript | 생태계, 타입 안전성 |
| Notion 읽기 | `@notionhq/client` | 공식 SDK |
| 파싱 | 정규식 (내장) | Notion AI 형식이 일관적 → LLM 불필요 |
| Slack 전송 | `@slack/web-api` | 공식 SDK, DM + 채널 모두 지원 |
| 설정 | `.env` + `config.json` | API 키와 사용자 매핑 분리 |

---

## 프로젝트 구조

```
notion-slack-notifier/
├── src/
│   ├── index.ts          # 진입점, CLI 인자 파싱
│   ├── notion.ts         # Notion 블록 조회 및 텍스트 추출
│   ├── parser.ts         # 정규식 파싱 (할 일, 주요 내용)
│   ├── slack.ts          # Slack 채널 메시지 + DM 전송
│   └── types.ts          # 공유 타입 정의
├── config.json           # 이름 → Slack User ID 매핑
├── .env
├── .env.example
├── package.json
└── tsconfig.json
```

---

## 구현 단계

### 1단계: 프로젝트 초기화

```bash
mkdir notion-slack-notifier && cd notion-slack-notifier
npm init -y
npm install @notionhq/client @slack/web-api dotenv
npm install -D typescript @types/node tsx
npx tsc --init
```

`package.json` scripts:
```json
{
  "scripts": {
    "notify": "tsx src/index.ts",
    "build": "tsc"
  }
}
```

### 2단계: 환경변수 및 설정

`.env`:
```
NOTION_TOKEN=secret_xxx
SLACK_BOT_TOKEN=xoxb-xxx
SLACK_SUMMARY_CHANNEL=C0XXXXXXXX
```

`config.json` (이름 → Slack User ID 매핑):
```json
{
  "userMapping": {
    "장정안": "U0XXXXXXXXX",
    "주용": "U1XXXXXXXXX"
  }
}
```

### 3단계: Notion 텍스트 추출 (`src/notion.ts`)

Notion 블록 트리를 재귀적으로 순회하여 plain_text를 줄 단위로 수집한다.

```typescript
// 핵심 로직
async function getPageText(pageId: string): Promise<string[]>

// 처리 대상 블록 타입
// - heading_3: "### 할 일 및 액션 아이템", "### 주요 내용"
// - to_do: "- [ ] 장정안: 예비군 처리"
// - bulleted_list_item: "- AI 노트 기능을 체험하는 시간..."
```

검증: 페이지 접근 불가 시 명확한 에러 메시지 출력 후 종료.

### 4단계: 정규식 파싱 (`src/parser.ts`)

**타입 정의** (`src/types.ts`):
```typescript
interface ActionItem {
  assignees: string[];  // ["장정안", "주용"]
  task: string;         // "토요일 디자인 플랫폼 관련 작업"
}

interface MeetingData {
  summary: string[];    // 주요 내용 불릿들
  actionItems: ActionItem[];
}
```

**파싱 로직**:
```typescript
// 섹션 분리: "### 할 일 및 액션 아이템", "### 주요 내용"
// 액션 아이템 정규식: /^-\s*\[[ x]\]\s*(.+?):\s*(.+)$/
//   group1 → "장정안, 주용" → split(",").map(trim)
//   group2 → "토요일 디자인 플랫폼 관련 작업"
// 주요 내용 정규식: /^-\s+(.+)$/
```

### 5단계: Slack 전송 (`src/slack.ts`)

**채널 메시지** (주요 내용 + 액션 아이템 통계):
```
:spiral_note_pad: *회의 요약* — 2026-03-06

*주요 내용*
• AI 노트 기능을 체험하는 시간을 가졌음
• 당일 처리해야 할 예비군 업무가 있음
...

*액션 아이템* — 총 5건
• 장정안 4건, 주용 1건

각 담당자에게 DM을 전송했습니다.
```

**담당자 DM**:
```
안녕하세요! :wave:
오늘 회의에서 배정된 액션 아이템입니다:

1. 예비군 처리
2. 디자인 플랫폼 팀 회의 진행
3. 새로운 깃허브 레포지토리 생성
4. 깃허브 레포지토리 구조 정리
5. 토요일 디자인 플랫폼 관련 작업 (주용과 함께)
```

- `chat.postMessage` 사용 (채널: channel ID, DM: user ID)
- 모든 DM은 `Promise.all`로 병렬 전송

### 6단계: CLI 진입점 (`src/index.ts`)

```bash
# 실제 전송
npm run notify -- --page-id <NOTION_PAGE_ID>

# 파싱 결과만 확인 (Slack 전송 없음)
npm run notify -- --page-id <NOTION_PAGE_ID> --dry-run
```

---

## 파싱 엣지 케이스

| 케이스 | 처리 방식 |
|--------|-----------|
| `장정안, 주용: 할 일` (복수 담당자) | 쉼표로 split → 모두에게 전송 |
| `장정안: ` (할 일 없음) | 스킵 |
| config에 없는 이름 | 콘솔 경고: `[WARN] 담당자 '홍길동'의 Slack ID가 config.json에 없습니다.` |
| 섹션이 없는 페이지 | 경고 출력 후 해당 알림만 스킵 |
| 완료된 항목 `[x]` | 파싱에서 제외 (미완료 `[ ]`만 처리) |

---

## 위험 요소 및 대응

| 위험 | 대응 |
|------|------|
| Notion 페이지에 Integration 공유 안 됨 | 403 에러 시 명확한 안내 메시지 출력 |
| Slack Bot에 DM 권한 없음 | `im:write` scope 필요 → README에 명시 |
| Slack rate limit | DM 전송 사이 100ms 딜레이 |
| Notion AI가 섹션 제목을 다르게 쓸 경우 | 섹션 제목을 `config.json`에서 설정 가능하게 (선택적 확장) |

---

## 검증 단계

1. `--dry-run` 으로 파싱 결과 콘솔 확인
2. 실제 Notion 페이지로 전체 플로우 실행
3. Slack DM 수신 확인 (담당자 계정)
4. config에 없는 이름 포함 시 경고 메시지 확인
5. `[x]` 완료 항목이 제외되는지 확인

---

## 필요한 사전 준비 (사용자 액션)

1. **Notion Integration 생성**
   - https://www.notion.so/my-integrations → 새 Integration → 토큰 복사
   - 해당 회의 페이지 → 우측 상단 `...` → Connections → Integration 추가

2. **Slack App 생성**
   - https://api.slack.com/apps → Create New App
   - Bot Token Scopes 추가: `chat:write`, `im:write`, `users:read`
   - Install to Workspace → Bot User OAuth Token 복사
   - 요약 보낼 채널에 앱 초대: `/invite @앱이름`

3. **Slack User ID 수집**
   - Slack에서 담당자 프로필 클릭 → `...` → "멤버 ID 복사" → `config.json`에 입력

---

## 선택적 확장 (v2)

- **자동 트리거**: cron으로 Notion 페이지 `last_edited_time` 감지 → 변경 시 자동 실행
- **Slack Slash Command**: `/meeting-notify <notion-url>` 로 팀원이 직접 실행
- **섹션 이름 설정화**: `config.json`에서 파싱할 섹션 제목 커스터마이즈 가능
