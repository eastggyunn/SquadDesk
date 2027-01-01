"use client";

export function WorkspaceError({ expired }: { expired: boolean }) {
  return (
    <main className="mx-auto max-w-lg px-6 py-24 text-center">
      <h1 role="alert" className="mb-4 text-lg font-semibold">
        {expired ? "로그인이 만료됐습니다." : "프로젝트 정보를 불러오지 못했습니다."}
      </h1>
      <button className="rounded-lg border border-zinc-700 px-4 py-2 text-sm"
        onClick={() => expired ? window.location.replace("/login") : window.location.reload()}>
        {expired ? "다시 로그인" : "다시 시도"}
      </button>
    </main>
  );
}
