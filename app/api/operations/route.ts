import { operationsData, period } from "@/lib/supabase/operations";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const result = await operationsData(period(new URL(request.url).searchParams.get("days")));
  const headers = {"Cache-Control":"private, no-store"};
  if (!result.allowed) return new Response(null, {status:403, headers});
  return Response.json(result.data, {status:result.data ? 200 : 503, headers});
}
