// ============================================================
// Servidor MCP (Streamable HTTP, sin estado) para tus gastos.
// Se conecta desde Claude (web/desktop/Code) y expone las mismas
// herramientas que usa el bot de Telegram.
//
// Seguridad: usa la service_role key, así que exige un secreto:
//   · Authorization: Bearer <MCP_SECRET>   (Claude Code / clientes con headers)
//   · o el secreto en la URL: /functions/v1/mcp/<MCP_SECRET>   (conectores de claude.ai)
// Deploy:  supabase functions deploy mcp --no-verify-jwt
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { makeOps } from "../_shared/core.ts";
import { makeTools } from "../_shared/tools.ts";

const SECRET = Deno.env.get("MCP_SECRET") ?? "";
const USER_ID = Deno.env.get("APP_USER_ID") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const tools = makeTools(makeOps(db, USER_ID), "MCP");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function igual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function autorizado(req: Request): boolean {
  if (!SECRET || SECRET.length < 16) return false; // sin secreto fuerte configurado, nada pasa
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (bearer && igual(bearer, SECRET)) return true;
  const path = new URL(req.url).pathname.split("/").filter(Boolean);
  return path.some((p) => igual(decodeURIComponent(p), SECRET));
}

const INSTRUCCIONES =
  "Gastos personales del usuario. El 'mes' es el MES DE COBRO: va del último día hábil del mes anterior al día previo al último hábil del actual y se nombra por el mes que financia el sueldo. " +
  "Las compras de crédito impactan en el mes en que se paga el resumen (vencimiento), y las cuotas empiezan ahí y siguen una por mes. " +
  "Antes de cargar un gasto con tarjeta, si hay duda, usá cuando_impacta. Al cargar, decile al usuario en qué mes impacta. Todo se puede deshacer con 'deshacer'.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (!autorizado(req)) return json({ error: "unauthorized" }, 401);
  if (req.method === "GET") return new Response("Método no permitido", { status: 405, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: CORS });

  let msg: any;
  try { msg = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, 400); }
  const batch = Array.isArray(msg);
  const out: unknown[] = [];
  for (const m of batch ? msg : [msg]) {
    const r = await handle(m);
    if (r) out.push(r);
  }
  if (!out.length) return new Response(null, { status: 202, headers: CORS });
  return json(batch ? out : out[0]);
});

async function handle(m: any) {
  const id = m?.id;
  if (id === undefined) return null; // notificación (initialized, cancelled…)
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const err = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  switch (m.method) {
    case "initialize":
      return ok({
        protocolVersion: ["2025-06-18", "2025-03-26", "2024-11-05"].includes(m.params?.protocolVersion) ? m.params.protocolVersion : "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "gastos", version: "1.0.0" },
        instructions: INSTRUCCIONES,
      });
    case "ping": return ok({});
    case "tools/list":
      return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema, annotations: { readOnlyHint: !t.write } })) });
    case "tools/call": {
      const t = tools.find((x) => x.name === m.params?.name);
      if (!t) return err(-32602, `Herramienta desconocida: ${m.params?.name}`);
      try {
        const res = await t.run(m.params?.arguments ?? {});
        return ok({ content: [{ type: "text", text: JSON.stringify(res, null, 2) }] });
      } catch (e) {
        return ok({ isError: true, content: [{ type: "text", text: `Error: ${(e as Error).message}` }] });
      }
    }
    default: return err(-32601, `Método no soportado: ${m.method}`);
  }
}
