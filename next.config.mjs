import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants.js";

const githubVariables = [
  "GITHUB_APP_ID", "GITHUB_APP_SLUG", "GITHUB_APP_CLIENT_ID",
  "GITHUB_APP_CLIENT_SECRET", "GITHUB_APP_PRIVATE_KEY", "GITHUB_WEBHOOK_SECRET",
];

function isPublicSupabaseKey(key) {
  if (key.startsWith("sb_publishable_")) return key.length > "sb_publishable_".length;
  const parts = key.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString()).role === "anon";
  } catch {
    return false;
  }
}

function isHttpOrigin(value, deployed) {
  try {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash &&
      (url.protocol === "https:" || (!deployed && url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)));
  } catch {
    return false;
  }
}

/** @returns {import('next').NextConfig} */
export default function nextConfig(phase) {
  const demo = process.env.NEXT_PUBLIC_DEMO_MODE === "1";
  if (demo && (phase !== PHASE_DEVELOPMENT_SERVER || process.env.VERCEL === "1")) {
    throw new Error("데모 모드는 npm run dev:demo에서만 사용할 수 있습니다.");
  }

  // next typegen도 빌드 단계로 설정을 읽지만 라우트 타입 생성에는 서버 키가 필요 없다.
  const localTypegen = process.argv[2] === "typegen" && process.env.VERCEL !== "1";
  if (!demo && !localTypegen && [PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD].includes(phase)) {
    const value = (name) => process.env[name]?.trim() ?? "";
    const invalid = new Set();
    const deployed = process.env.VERCEL === "1";
    for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SITE_URL"]) {
      if (!isHttpOrigin(value(name), deployed)) invalid.add(name);
    }
    if (!isPublicSupabaseKey(value("NEXT_PUBLIC_SUPABASE_ANON_KEY"))) {
      invalid.add("NEXT_PUBLIC_SUPABASE_ANON_KEY");
    }
    const requireVariables = (names) => {
      for (const name of names) {
        if (!value(name)) invalid.add(name);
      }
    };
    if (githubVariables.some(value)) requireVariables([...githubVariables, "SUPABASE_SERVICE_ROLE_KEY"]);
    const mailVariables = ["RESEND_API_KEY", "NOTIFICATION_EMAIL_FROM"];
    const mailEnabled = mailVariables.some(value);
    if (mailEnabled) requireVariables(mailVariables);
    if (mailEnabled || value("CRON_SECRET") || process.env.VERCEL_ENV === "production") {
      requireVariables(["CRON_SECRET", "SUPABASE_SERVICE_ROLE_KEY"]);
    }
    if (invalid.size) {
      throw new Error(`환경 변수 설정을 확인하세요 (${[...invalid].join(", ")}). .env.local.example 참고.`);
    }
  }

  return {
    distDir: demo ? ".next-demo" : ".next",
    devIndicators: false, // 개발 배지가 프로필·복구함 버튼과 모바일 하단 메뉴를 가리지 않게 한다.
    // 데모 메뉴를 오갈 때 준비해 둔 페이지가 기본 버퍼에서 바로 밀려나지 않게 한다.
    ...(demo && {
      onDemandEntries: { pagesBufferLength: 12, maxInactiveAge: 10 * 60_000 },
    }),
    agentRules: false,
    experimental: { agentUpgrade: false },
  };
}
