"use server";

import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseEnv, isSupabaseConfigured } from "./env";
import { recoveryDestination, withRedirectTo } from "./redirect";

const path = "/reset-password";
const cookie = "sd-password-recovery";
const verifierCookie = "sd-recovery-pkce";
const verifierLifetime = 3600;
const lifetime = 600;
const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path } as const;

type Ticket = { flow: string; user: string; refresh: string; expires: number; destination: string };
type Pending = { entries: [string, string][]; expires: number; destination: string };

function key() {
  const bytes = Buffer.from(process.env.RECOVERY_SESSION_SECRET ?? "", "base64");
  if (bytes.length !== 32) throw new Error("복구 설정을 확인해 주세요.");
  return bytes;
}

// 일반 로그인 쿠키, PKCE 가입 확인, 브라우저 세션을 읽거나 바꾸지 않는다.
function isolatedAuth(verifiers?: Map<string, string>) {
  const { url, anonKey } = getSupabaseEnv();
  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false, persistSession: !!verifiers, detectSessionInUrl: false,
      ...(verifiers && {
        flowType: "pkce" as const,
        storageKey: "sd-recovery",
        storage: {
          getItem: (k: string) => verifiers.get(k) ?? null,
          setItem: (k: string, v: string) => { verifiers.set(k, v); },
          removeItem: (k: string) => { verifiers.delete(k); },
        },
      }),
    },
    global: { fetch: (url, init) => fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(15000) }) },
  }).auth;
}

function seal(ticket: Ticket | Pending) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(ticket)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url");
}

async function readCookie(name: string) {
  try {
    const raw = Buffer.from((await cookies()).get(name)?.value ?? "", "base64url");
    const cipher = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    cipher.setAuthTag(raw.subarray(12, 28));
    const data = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]);
    const ticket: Ticket | Pending = JSON.parse(data.toString());
    if (ticket.expires > Date.now()) return ticket;
  } catch { /* 잘못된 쿠키는 인증 수단이 될 수 없다. */ }
  return null;
}

export async function requestRecovery(email: string, destination: string) {
  if (typeof email !== "string" || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "invalid";
  if (!isSupabaseConfigured()) return "unavailable";
  const jar = await cookies();
  if (jar.has("sd-recovery-wait")) return "wait";
  try {
    key();
    const site = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "");
    if (site.protocol !== "https:" && !(site.protocol === "http:" && ["localhost", "127.0.0.1"].includes(site.hostname))) return "unavailable";
    const redirectTo = new URL(withRedirectTo(path, recoveryDestination(destination)), site).href;
    const verifiers = new Map<string, string>();
    const { error } = await isolatedAuth(verifiers).resetPasswordForEmail(email.trim(), { redirectTo });
    // 미등록·계정별 발송 제한도 같은 응답으로 처리한다.
    if (error && (!error.status || error.status >= 500)) return "failed";
    // 기본 메일의 일회용 코드는 요청 브라우저의 복구 전용 PKCE 값으로만 교환한다.
    const entries = Array.from(verifiers).filter(([k]) => k.endsWith("-code-verifier"));
    jar.set(verifierCookie, seal({
      entries, expires: Date.now() + verifierLifetime * 1000, destination: recoveryDestination(destination),
    }), { ...options, maxAge: verifierLifetime });
    jar.set("sd-recovery-wait", "1", { ...options, path: "/forgot-password", maxAge: 60 });
    return "sent";
  } catch { return "unavailable"; }
}

export async function verifyRecovery(hash: string, destination: string, method: "hash" | "code" = "hash") {
  if (typeof hash !== "string" || !/^[a-zA-Z0-9_-]{32,256}$/.test(hash)) return null;
  try {
    key();
    const pending = method === "code" ? await readCookie(verifierCookie) : null;
    if (method === "code" && (!pending || !("entries" in pending) || !pending.entries.length)) return null;
    const { data, error } = pending && "entries" in pending
      ? await isolatedAuth(new Map(pending.entries)).exchangeCodeForSession(hash)
      : await isolatedAuth().verifyOtp({ type: "recovery", token_hash: hash });
    if (error || !data.session?.refresh_token || !data.user || data.user.is_anonymous) return null;
    if (method === "code" && (!("redirectType" in data) || data.redirectType !== "recovery")) return null;
    const ticket: Ticket = {
      flow: randomUUID(), user: data.user.id, refresh: data.session.refresh_token,
      expires: Date.now() + lifetime * 1000, destination: pending?.destination ?? recoveryDestination(destination),
    };
    const jar = await cookies();
    jar.set(verifierCookie, "", { ...options, maxAge: 0 });
    jar.set(cookie, seal(ticket), { ...options, maxAge: lifetime });
    return { flow: ticket.flow, expires: ticket.expires };
  } catch { return null; }
}

export async function finishRecovery(flow: string, values: FormData | null) {
  const ticket = await readCookie(cookie);
  if (!ticket || !("flow" in ticket) || ticket.flow !== flow) return { status: "expired" } as const;
  const password = values?.get("password");
  if (values && (typeof password !== "string" || password.length < 6 || password !== values.get("confirm"))) {
    return { status: "invalid" } as const;
  }
  (await cookies()).set(cookie, "", { ...options, maxAge: 0 });
  const auth = isolatedAuth();
  try {
    const { data, error } = await auth.refreshSession({ refresh_token: ticket.refresh });
    if (error || !data.session || data.user?.id !== ticket.user || data.user.is_anonymous || ticket.expires <= Date.now()) {
      return { status: "expired" } as const;
    }
    if (values === null || typeof password !== "string") return { status: "cancelled" } as const;
    const result = await auth.updateUser({ password });
    if (result.error || result.data.user?.id !== ticket.user) return { status: "rejected" } as const;
    return { status: "changed", destination: ticket.destination } as const;
  } catch { return { status: "expired" } as const; }
  finally { await auth.signOut({ scope: "local" }).catch(() => {}); }
}
