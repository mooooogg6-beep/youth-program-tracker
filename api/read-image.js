// Reads attendance sheets / name lists from photos using the Anthropic API.
// Enabled only when ANTHROPIC_API_KEY is set in the Vercel project settings.
const SUPABASE_URL = "https://uoczpqexdsaasapjcgbn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_7d0gNx6T6Ygb8nJWXCWSsQ_b4DQrgdm";

function parseJSON(text) {
  try { return JSON.parse(text); } catch (e) {}
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return JSON.parse(fence[1]); } catch (e) {} }
  const a = text.search(/[\[{]/), b = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
  if (a >= 0 && b > a) return JSON.parse(text.slice(a, b + 1));
  throw new Error("no json");
}

module.exports = async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (req.method === "GET") return res.status(200).json({ enabled: !!key });
  if (req.method !== "POST") return res.status(405).json({ code: "method_not_allowed" });
  if (!key) return res.status(501).json({ code: "not_configured" });

  // Only signed-in supervisors may use it.
  const auth = req.headers.authorization || "";
  const check = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_ANON_KEY, authorization: auth } });
  if (!check.ok) return res.status(401).json({ code: "unauthorized" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const prompt = String(body.prompt || "").slice(0, 20000);
  const images = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
  if (!prompt || !images.length) return res.status(400).json({ code: "invalid_request" });

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      messages: [{ role: "user", content: [
        ...images.map((data) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
        { type: "text", text: prompt + "\n\nReply with the JSON only." }
      ] }]
    })
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 429) return res.status(429).json({ code: "rate_limited" });
  if (!r.ok) return res.status(502).json({ code: "upstream_error", message: j.error && j.error.message });
  const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
  if (!text.trim()) return res.status(422).json({ code: "empty_completion" });
  try { return res.status(200).json({ result: parseJSON(text) }); }
  catch (e) { return res.status(422).json({ code: "invalid_json" }); }
};
