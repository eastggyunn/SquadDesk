import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { GuestLoginButton } from "@/components/auth/guest-login-button";
import { withRedirectTo } from "@/lib/supabase/redirect";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string; authError?: string }>;
}) {
  const { redirectTo, authError } = await searchParams;
  const signupHref = withRedirectTo("/signup", redirectTo);

  return (
    <div>
      <h1 className="text-lg font-medium text-zinc-50">로그인</h1>
      <p className="mt-1 text-sm text-zinc-500">SquadDesk 팀 계정으로 로그인하세요.</p>
      {authError === "callback" && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          이메일 인증 링크가 만료되었거나 유효하지 않습니다. 가입을 시작한 브라우저에서 최신 확인 메일을 열어주세요.
        </p>
      )}

      <div className="mt-6">
        <LoginForm redirectTo={redirectTo} />
      </div>

      <div className="my-6 flex items-center gap-3 text-xs text-zinc-600">
        <span className="h-px flex-1 bg-zinc-800" />
        또는
        <span className="h-px flex-1 bg-zinc-800" />
      </div>

      <GuestLoginButton />

      <p className="mt-6 text-center text-sm text-zinc-500">
        계정이 없으신가요?{" "}
        <Link href={signupHref} className="font-medium text-cyan-400 hover:text-cyan-300">
          회원가입
        </Link>
      </p>
    </div>
  );
}
