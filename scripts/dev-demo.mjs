import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const demo = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "dev", "--webpack", "-p", "3100"], {
  stdio: "inherit",
  env: { ...process.env, NEXT_PUBLIC_DEMO_MODE: "1" },
});

demo.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
demo.on("exit", (code) => { process.exitCode = code ?? 1; });
