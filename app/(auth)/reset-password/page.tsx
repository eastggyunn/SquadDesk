import { redirect } from "next/navigation";
import { ResetPassword } from "@/components/auth/password-recovery";
import { recoveryDestination, withRedirectTo } from "@/lib/supabase/redirect";

export const metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: Promise<{ redirectTo?: string; code?: string }> }) {
  const { redirectTo, code } = await searchParams;
  const destination = recoveryDestination(redirectTo);
  // 서버 액션이 원래 쿼리 문자열을 복원하지 않도록 처음 한 번만 주소 조각으로 이동한다.
  if (code !== undefined) {
    const fragment = typeof code === "string" && /^[a-zA-Z0-9_-]{32,256}$/.test(code) ? "#code=" + code : "";
    redirect(withRedirectTo("/reset-password", destination) + fragment);
  }
  return <ResetPassword destination={destination} />;
}
