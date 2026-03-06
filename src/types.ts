export interface ActionItem {
  assignees: string[];
  task: string;
}

export interface MeetingData {
  summary: string[];
  actionItems: ActionItem[];
}

export interface ParsedConfig {
  userMapping: Record<string, string>;
}
