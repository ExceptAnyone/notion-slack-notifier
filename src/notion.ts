import { Client } from "@notionhq/client";
import type {
  BlockObjectResponse,
  PartialBlockObjectResponse,
} from "@notionhq/client/build/src/api-endpoints";

function extractPlainText(
  richText: Array<{ plain_text: string }>
): string {
  return richText.map((t) => t.plain_text).join("");
}

function blockToLine(block: BlockObjectResponse): string | null {
  switch (block.type) {
    case "heading_3": {
      const text = extractPlainText(block.heading_3.rich_text);
      return text ? `### ${text}` : null;
    }
    case "heading_2": {
      const text = extractPlainText(block.heading_2.rich_text);
      return text ? `## ${text}` : null;
    }
    case "heading_1": {
      const text = extractPlainText(block.heading_1.rich_text);
      return text ? `# ${text}` : null;
    }
    case "to_do": {
      const text = extractPlainText(block.to_do.rich_text);
      const checked = block.to_do.checked ? "x" : " ";
      return text ? `- [${checked}] ${text}` : null;
    }
    case "bulleted_list_item": {
      const text = extractPlainText(block.bulleted_list_item.rich_text);
      return text ? `- ${text}` : null;
    }
    case "paragraph": {
      const text = extractPlainText(block.paragraph.rich_text);
      return text || null;
    }
    default:
      return null;
  }
}

export async function getPageText(pageId: string): Promise<string[]> {
  const notion = new Client({ auth: process.env.NOTION_TOKEN });

  const lines: string[] = [];

  async function fetchBlocks(blockId: string): Promise<void> {
    let cursor: string | undefined;

    do {
      const response = await notion.blocks.children.list({
        block_id: blockId,
        start_cursor: cursor,
        page_size: 100,
      });

      for (const block of response.results) {
        if (!("type" in block)) continue;

        const line = blockToLine(block as BlockObjectResponse);
        if (line !== null) {
          lines.push(line);
        }

        if (
          (block as BlockObjectResponse).has_children &&
          (block as BlockObjectResponse).type !== "child_page"
        ) {
          await fetchBlocks(block.id);
        }
      }

      cursor = response.next_cursor ?? undefined;
    } while (cursor);
  }

  try {
    await fetchBlocks(pageId);
  } catch (err: unknown) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      err.code === "object_not_found"
    ) {
      console.error(
        `[ERROR] Notion 페이지를 찾을 수 없습니다: ${pageId}`
      );
      console.error(
        "  - 페이지 ID가 올바른지 확인하세요."
      );
      console.error(
        "  - Notion Integration이 해당 페이지에 공유되어 있는지 확인하세요."
      );
    } else if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      err.code === "unauthorized"
    ) {
      console.error("[ERROR] Notion API 인증 실패: NOTION_TOKEN을 확인하세요.");
    } else {
      console.error("[ERROR] Notion 페이지 조회 실패:", err);
    }
    process.exit(1);
  }

  return lines;
}
