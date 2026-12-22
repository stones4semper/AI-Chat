export const OPERATIONS = Object.freeze({
  npm_install: ["npm", "install", "--ignore-scripts", "--no-audit", "--no-fund"],
  npm_ci: ["npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund"],
  npm_build: ["npm", "run", "build"],
  npm_test: ["npm", "test"],
  npm_lint: ["npm", "run", "lint"],
  npm_dev: ["npm", "run", "dev", "--", "--host", "127.0.0.1"],
  cargo_check: ["cargo", "check", "--offline"],
  cargo_build: ["cargo", "build", "--offline"],
  cargo_test: ["cargo", "test", "--offline"],
  python_test: ["python3", "-m", "pytest"],
  python_preview: ["python3", "-I", "-m", "http.server", "8765", "--bind", "127.0.0.1"]
});
export function validatePlan(raw) {
  if (typeof raw !== "string" || raw.length > 2 * 1024 * 1024) throw new Error("Invalid or oversized proposal");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.files) || !Array.isArray(parsed.commands)) throw new Error("Expected a structured plan with files and commands");
  if (parsed.files.length > 24 || parsed.commands.length > 12) throw new Error("Plan exceeds limits; ask the model for a smaller step");
  const seen = new Set();
  for (const f of parsed.files) {
    if (!f || typeof f.path !== "string" || typeof f.content !== "string" || f.path === "" || f.path.length > 1024 || f.path.includes("\\") || f.path.includes(":") || /[\u0000-\u001f\u007f]/u.test(f.path) || f.path.split("/").some(p => !p || p === "." || p === "..")) throw new Error("Invalid relative file path");
    if (f.content.includes("\0") || new TextEncoder().encode(f.content).length > 512 * 1024) throw new Error("File is binary or oversized");
    const key = f.path.toLowerCase();
    if (seen.has(key)) throw new Error("Duplicate file path");
    seen.add(key);
  }
  if (parsed.commands.some(c => typeof c !== "string" || !Object.hasOwn(OPERATIONS, c))) throw new Error("Unsupported command proposal");
  return {summary: typeof parsed.summary === "string" ? parsed.summary.slice(0,3000) : "Review proposed local changes",files:parsed.files.map(({path,content})=>({path,content})),commands:[...new Set(parsed.commands)]};
}
