import type { JobRole } from "@/lib/supabase/schema";

/** 직군(users.job_roles) 표시 이름 — DB 값 순서 그대로. */
export const JOB_ROLE_LABELS: Record<JobRole, string> = {
  Programmer: "프로그래머",
  Artist: "아티스트",
  Animator: "애니메이터",
  Designer: "기획",
  Sound: "사운드",
  QA: "QA",
  PM: "PM",
};

export const JOB_ROLES = Object.keys(JOB_ROLE_LABELS) as JobRole[];
