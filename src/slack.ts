import { WebClient } from "@slack/web-api";
import type { MeetingData, ParsedConfig } from "./types";

function buildSummaryText(data: MeetingData, date: string): string {
  const summaryLines =
    data.summary.length > 0
      ? data.summary.map((s) => `• ${s}`).join("\n")
      : "주요 내용 없음";

  const assigneeCounts: Record<string, number> = {};
  for (const item of data.actionItems) {
    for (const assignee of item.assignees) {
      assigneeCounts[assignee] = (assigneeCounts[assignee] ?? 0) + 1;
    }
  }
  const statsLine =
    Object.keys(assigneeCounts).length > 0
      ? Object.entries(assigneeCounts)
          .map(([name, count]) => `${name} ${count}건`)
          .join(", ")
      : "없음";

  return [
    `:spiral_note_pad: *회의 요약* — ${date}`,
    "",
    "*주요 내용*",
    summaryLines,
    "",
    `*액션 아이템* — 총 ${data.actionItems.length}건`,
    `• ${statsLine}`,
    "",
    "각 담당자에게 DM을 전송했습니다.",
  ].join("\n");
}

function buildDMText(name: string, tasks: string[]): string {
  const taskList = tasks.map((t, i) => `${i + 1}. ${t}`).join("\n");
  return [
    `안녕하세요! :wave:`,
    `오늘 회의에서 배정된 액션 아이템입니다:`,
    "",
    taskList,
    "",
    "궁금한 점은 팀 채널에서 확인해주세요!",
  ].join("\n");
}

export async function sendSummaryToChannel(
  data: MeetingData,
  date: string,
  dryRun: boolean
): Promise<void> {
  const text = buildSummaryText(data, date);
  const channel = process.env.SLACK_SUMMARY_CHANNEL!;

  if (dryRun) {
    console.log("\n[DRY RUN] 채널 메시지:");
    console.log(`  채널: ${channel}`);
    console.log("  내용:");
    console.log(text.split("\n").map((l) => `    ${l}`).join("\n"));
    return;
  }

  const client = new WebClient(process.env.SLACK_BOT_TOKEN);
  await client.chat.postMessage({ channel, text });
  console.log(`[INFO] 채널(${channel})에 요약 전송 완료`);
}

export async function sendDMsToAssignees(
  data: MeetingData,
  config: ParsedConfig,
  dryRun: boolean
): Promise<void> {
  // 담당자별 할 일 목록 집계
  const assigneeTaskMap: Record<string, string[]> = {};
  for (const item of data.actionItems) {
    for (const assignee of item.assignees) {
      if (!assigneeTaskMap[assignee]) {
        assigneeTaskMap[assignee] = [];
      }
      assigneeTaskMap[assignee].push(item.task);
    }
  }

  const client = dryRun ? null : new WebClient(process.env.SLACK_BOT_TOKEN);

  for (const [name, tasks] of Object.entries(assigneeTaskMap)) {
    const slackUserId = config.userMapping[name];
    if (!slackUserId) {
      console.warn(
        `[WARN] 담당자 '${name}'의 Slack ID가 config.json에 없습니다. 스킵합니다.`
      );
      continue;
    }

    const text = buildDMText(name, tasks);

    if (dryRun) {
      console.log(`\n[DRY RUN] DM → ${name} (${slackUserId}):`);
      console.log(text.split("\n").map((l) => `    ${l}`).join("\n"));
      continue;
    }

    await client!.chat.postMessage({ channel: slackUserId, text });
    // Slack rate limit 방지 (1msg/sec 제한)
    await new Promise((r) => setTimeout(r, 1000));
    console.log(`[INFO] ${name}(${slackUserId})에게 DM 전송 완료`);
  }
}
