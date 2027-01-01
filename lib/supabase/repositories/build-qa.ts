import type { QaBuild, QaCandidate, QaItem, Verdict } from "@/lib/build-qa";
import { latest } from "@/lib/build-qa";
import { getBrowserSupabaseClient } from "../client";

export type QaSource = {
  earlier(): Promise<Pick<QaBuild,"id"|"name"|"version_label">[]>;
  read(id: string): Promise<QaItem[]>;
  preview(previous: string[]): Promise<QaCandidate[]>;
  confirm(previous: string[], expected: QaCandidate[]): Promise<void>;
  review(item: QaItem, verdict: Verdict, reason: string): Promise<void>;
};

export function buildQaSource(projectId:string, buildId:string): QaSource {
  const client = getBrowserSupabaseClient();
  const args = { p_project: projectId, p_build: buildId };
  return {
    async earlier() {
      const {data,error} = await client.rpc("previous_qa_builds",args);
      if (error) throw error;
      return data;
    },
    async read(id) {
      const {data, error} = await client.rpc("read_build_qa", {...args, p_build: id});
      if (error) throw error;
      return data;
    },
    async preview(previous) {
      const {data, error} = await client.rpc("preview_build_qa", {...args, p_previous: previous});
      if (error) throw error;
      return data;
    },
    async confirm(previous, expected) {
      const {error} = await client.rpc("confirm_build_qa", {...args, p_previous: previous, p_expected: expected});
      if (error) throw error;
    },
    async review(item, verdict, reason) {
      const {error} = await client.rpc("review_build_qa", {
        ...args, p_item: item.id, p_revision: latest(item)?.revision ?? 0, p_verdict: verdict, p_reason: reason,
      });
      if (error) throw error;
    },
  };
}
