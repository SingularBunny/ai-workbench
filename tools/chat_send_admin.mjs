// Sends one chat message to a session as the Control UI owner does: with operator.admin, which `/acp spawn` and
// other owner-only slash commands need (`openclaw gateway call chat.send` asks for operator.write only).
// Used by tools/container_check_junie.sh; run it with OpenClaw's own node so the package resolves:
//   node chat_send_admin.mjs <openclaw package dir> <session key> <message> [<idempotency key>]
// A send that races a session change (e.g. right after `/acp spawn --bind here`) gets
// SESSION_MUTATION_AUTHORIZATION_CHANGED, whose message says "retry the request": it is retried with the same key.
import path from "node:path";
import { pathToFileURL } from "node:url";

const [pkg, sessionKey, message, key = `aiwb-${Date.now()}`] = process.argv.slice(2);
const { callGatewayFromCli } = await import(pathToFileURL(path.join(pkg, "dist/plugin-sdk/gateway-runtime.js")).href);
const send = () => callGatewayFromCli("chat.send", { json: true, timeout: "60000" },
  { sessionKey, message, deliver: false, idempotencyKey: key }, { scopes: ["operator.admin"], progress: false });
for (let attempt = 1; ; attempt++) {
  try {
    console.log(JSON.stringify(await send()));
    break;
  } catch (err) {
    if (err?.details?.code !== "SESSION_MUTATION_AUTHORIZATION_CHANGED" || attempt >= 5) throw err;
    console.error(`chat.send: session changed, retry ${attempt}`);
    await new Promise((r) => setTimeout(r, 1000 * attempt));
  }
}
