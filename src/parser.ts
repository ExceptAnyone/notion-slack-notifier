import type { ActionItem, MeetingData } from "./types";

const SECTION_ACTION_ITEMS = "할 일 및 액션 아이템";
const SECTION_SUMMARY = "주요 내용";

type Section = "action_items" | "summary" | "other";

function detectSection(line: string): Section | null {
  if (line.startsWith("###") || line.startsWith("##") || line.startsWith("#")) {
    const heading = line.replace(/^#+\s*/, "");
    if (heading.includes(SECTION_ACTION_ITEMS)) return "action_items";
    if (heading.includes(SECTION_SUMMARY)) return "summary";
    return "other";
  }
  return null;
}

// "- [ ] 장정안, 주용: 할 일 내용" 파싱
// 미완료([ ])만 처리, 완료([x])는 스킵
const ACTION_ITEM_RE = /^-\s*\[\s*\]\s*(.+?):\s*(.+)$/;
const BULLET_RE = /^-\s+(.+)$/;

export function parseNotionContent(lines: string[]): MeetingData {
  const summary: string[] = [];
  const actionItems: ActionItem[] = [];

  let currentSection: Section = "other";

  for (const line of lines) {
    const sectionChange = detectSection(line);
    if (sectionChange !== null) {
      currentSection = sectionChange;
      continue;
    }

    if (currentSection === "action_items") {
      const match = line.match(ACTION_ITEM_RE);
      if (match) {
        const assigneesPart = match[1];
        const task = match[2].trim();
        const assignees = assigneesPart
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        actionItems.push({ assignees, task });
      }
      // [x] 완료 항목은 그냥 스킵
    } else if (currentSection === "summary") {
      const match = line.match(BULLET_RE);
      if (match) {
        summary.push(match[1].trim());
      }
    }
  }

  return { summary, actionItems };
}
