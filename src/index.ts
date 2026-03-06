import "dotenv/config";
import { readFileSync } from "fs";
import { join } from "path";
import { getPageText } from "./notion";
import { parseNotionContent } from "./parser";
import { sendSummaryToChannel, sendDMsToAssignees } from "./slack";
import type { ParsedConfig } from "./types";

function parseArgs(argv: string[]): { pageId: string | null; dryRun: boolean } {
  const args = argv.slice(2);
  let pageId: string | null = null;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--page-id" && args[i + 1]) {
      pageId = args[i + 1];
      i++;
    } else if (args[i] === "--dry-run") {
      dryRun = true;
    }
  }

  return { pageId, dryRun };
}

function checkEnv(): void {
  const required = ["NOTION_TOKEN", "SLACK_BOT_TOKEN", "SLACK_SUMMARY_CHANNEL"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(
      `[ERROR] 필수 환경변수가 설정되지 않았습니다: ${missing.join(", ")}`
    );
    console.error("  .env 파일을 확인하거나 .env.example을 참고하세요.");
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const { pageId, dryRun } = parseArgs(process.argv);

  if (!pageId) {
    console.error("[ERROR] --page-id 인자가 필요합니다.");
    console.error("  사용법: npm run notify -- --page-id <NOTION_PAGE_ID>");
    console.error("  미리보기: npm run notify -- --page-id <ID> --dry-run");
    process.exit(1);
  }

  checkEnv();

  const configPath = join(process.cwd(), "config.json");
  const config: ParsedConfig = JSON.parse(readFileSync(configPath, "utf-8"));

  console.log(`[INFO] Notion 페이지 조회 중... (${pageId})`);
  const lines = await getPageText(pageId);

  if (lines.length === 0) {
    console.warn("[WARN] Notion 페이지가 비어 있습니다.");
    process.exit(0);
  }

  console.log("[INFO] 파싱 중...");
  const data = parseNotionContent(lines);

  console.log(
    `[INFO] 파싱 완료 — 주요 내용: ${data.summary.length}건, 액션 아이템: ${data.actionItems.length}건`
  );

  if (dryRun) {
    console.log("\n[DRY RUN 모드] Slack 전송 없이 결과만 출력합니다.\n");
  }

  const date = new Date().toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });

  await sendSummaryToChannel(data, date, dryRun);
  await sendDMsToAssignees(data, config, dryRun);

  if (!dryRun) {
    console.log("\n[INFO] 모든 Slack 알림 전송 완료!");
  } else {
    console.log("\n[DRY RUN] 완료. 실제 전송하려면 --dry-run 옵션을 제거하세요.");
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
