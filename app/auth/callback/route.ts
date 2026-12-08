import { NextResponse } from "next/server";
import { tryCreateServerSupabaseClient } from "@/lib/supabase/server";
import { sanitizeRedirectPath } from "@/lib/supabase/redirect";

/**
 * 이메일 인증 링크(회원가입 시 emailRedirectTo)가 도착하는 곳.
 * PKCE code를 세션 쿠키로 교환한 뒤 원래 가려던 경로(기본값 "/")로 보낸다.
 */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const target = sanitizeRedirectPath(searchParams.get("redirectTo"));

  if (code && !searchParams.has("error") && !searchParams.has("error_code")) {
    const supabase = await tryCreateServerSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error && data.session && data.user?.email_confirmed_at) {
        return NextResponse.redirect(new URL(target, origin));
      }
      if (data.session) await supabase.auth.signOut({ scope: "local" });
    }
  }

  const login = new URL("/login", origin);
  login.searchParams.set("authError", "callback");
  if (target !== "/") login.searchParams.set("redirectTo", target);
  return NextResponse.redirect(login);
}
