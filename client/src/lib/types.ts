import type { ActivityContent } from "@shared/activity";
import type { ActivityType, Difficulty, Location } from "@shared/constants";

export interface Progress {
  points: number;
  completed: number;
  levelId: "seed" | "roots" | "bloom";
  nextLevelId: string | null;
  progress: number;
  remaining: number;
}

export interface Me {
  user: { id: string; email: string; displayName: string; role: "parent" | "admin" } | null;
  family?: { id: string; pseudonym: string; avatar: string; childrenCount: number };
  settings?: { communityEnabled: boolean; storiesEnabled: boolean };
  progress?: Progress;
}

export interface Child {
  id: string;
  nickname: string;
  birthYear: number;
  birthMonth: number | null;
  age: number;
  interests: string[];
  avatar: string;
}

export type StoredContent = ActivityContent & { childLabels?: { label: string; childId: string | null; age: number }[] };

export interface Activity {
  id: string;
  source: "library" | "generated" | "custom";
  saved: boolean;
  activityType: ActivityType;
  title: string;
  ageMin: number;
  ageMax: number;
  difficulty: Difficulty;
  durationMinutes: number;
  location: Location;
  interests: string[];
  content: StoredContent;
  aiModel: string | null;
  createdAt: string;
}

export interface RunDetail {
  id: string;
  status: "in_progress" | "completed" | "cancelled";
  activityId: string | null;
  activityTitle: string;
  activityType: ActivityType;
  startedAt: string;
  completedAt: string | null;
  children: { id: string; nickname: string; avatar: string; age: number }[];
  survey: { duration: string | null; feeling: string | null; engagement: string | null; participation: string | null; note: string | null } | null;
  memory: { id: string; caption: string | null; hasPhoto: boolean; archived: boolean; storyUntil: string | null; createdAt: string } | null;
  post: { id: string; textStatus: string; photoStatus: string; hidden: boolean } | null;
  activity: Activity | null;
}

export interface RunListItem {
  id: string;
  status: RunDetail["status"];
  activityTitle: string;
  activityType: ActivityType;
  startedAt: string;
  completedAt: string | null;
  feeling: string | null;
  duration: string | null;
  memoryId: string | null;
  hasPhoto: boolean;
  caption: string | null;
  postStatus: string | null;
  children: string[];
}

export interface Memory {
  id: string;
  runId: string;
  caption: string | null;
  hasPhoto: boolean;
  archived: boolean;
  storyUntil: string | null;
  createdAt: string;
  activityTitle: string;
  activityType: ActivityType;
  feeling: string | null;
}

export interface FamilyBadge {
  id: string;
  pseudonym: string;
  avatar: string;
  levelId: string;
  levelName: string;
  emoji: string;
  badge: string;
  frame: boolean;
  following?: boolean;
}

export interface FeedPost {
  id: string;
  caption: string;
  activityType: ActivityType | null;
  ageBand: string | null;
  durationBucket: string | null;
  publishedAt: string;
  photoUrl: string | null;
  likes: number;
  liked: boolean;
  comments: number;
  family: FamilyBadge;
}

export interface ActivityImage {
  kind: "coloring" | "blocks";
  width: number;
  height: number;
  model: string;
  createdAt: string;
  url: string;
  downloadUrl: string;
}

export interface Status {
  ai: { activityGeneration: boolean; reportSummaries: boolean; provider: string | null; model: string | null };
  images: { enabled: boolean; model: string | null };
  moderation: { automatic: boolean; provider: string | null };
  storage: "local" | "oci";
}
