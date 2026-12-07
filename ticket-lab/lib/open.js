// Opens a Herdr space in a worktree. mode: "claude" | "shell" | "none". prompt (optional) is claude's first message.
// Needs the Herdr app running (herdr-app do space.new). Returns the space result, or throws with a plain message.
export async function openSpace(run, { path, spaceName, mode = "claude", prompt }) {
  if (mode === "none") return null;
  const args = { name: spaceName, folder: path };
  if (mode === "claude") { args.argv = ["claude"]; if (prompt) args.task = prompt; }
  else if (mode !== "shell") throw new Error(`Unknown --open mode "${mode}" (claude, shell, none)`);
  const r = await run("herdr-app", ["do", "space.new", JSON.stringify(args)], { timeout: 15000 });
  let d = null;
  try { d = JSON.parse(r.stdout); } catch { /* fall through */ }
  if (r.code !== 0 || !d || d.error) throw new Error(`Herdr could not open a space (${(d && d.error) || (r.stderr || "no reply").trim().slice(0, 120)})`);
  return d;
}
