import "server-only";
import { isOperator, safeOverview } from "../operations";
import { tryCreateServerSupabaseClient } from "./server";
import { tryCreateServiceSupabaseClient } from "./service";

export async function operatorAccess() {
  try {
    const db = await tryCreateServerSupabaseClient();
    if (!db) return false;
    const {data:{user}, error} = await db.auth.getUser();
    return !error && !!user && isOperator({id:user.id, isGuest:!!user.is_anonymous});
  } catch { return false; }
}

export function period(input:unknown) {
  return input === "1" ? 1 : input === "30" ? 30 : 7;
}

export async function operationsData(days:number) {
  if (!await operatorAccess()) return {allowed:false as const};
  try {
    const db = tryCreateServiceSupabaseClient();
    if (db) {
      const {data, error} = await db.rpc("service_overview", {p_days:days});
      if (!error) return {allowed:true as const, data:safeOverview(data)};
    }
  } catch { /* 조회 실패는 수집 상태 미확인으로 표시한다. */ }
  return {allowed:true as const, data:null};
}
