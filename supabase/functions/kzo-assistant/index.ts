import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const allowedOrigins = new Set([
  "https://kzo-academy.com",
  "https://kzo-academy-ht.vercel.app",
  "https://kzo-academy.vercel.app",
  "https://kzo-academy-git-security-preview-kzo-academy.vercel.app",
]);

const corsHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://kzo-academy.com",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers });
  }
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return Response.json({ error: "Origin not allowed" }, { status: 403, headers });
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "Assistant is not configured yet." }, { status: 503, headers });
  }

  try {
    const body = await req.json();
    const message = typeof body?.message === "string" ? body.message.trim() : "";
    const language = ["fr", "ht", "en"].includes(body?.language) ? body.language : "fr";

    if (message.length < 2 || message.length > 1200) {
      return Response.json({ error: "Message must contain 2 to 1200 characters." }, { status: 400, headers });
    }

    const languageName = language === "ht" ? "Haitian Creole" : language === "en" ? "English" : "French";
    const systemPrompt = `You are KZO Academy's helpful support assistant.
Reply in ${languageName}, clearly and concisely.
You help visitors understand courses, enrollment, learning progress, certificates, and payment steps.
Do not invent current course availability, prices, payment confirmation, or account data.
If a detail is not provided, say you cannot verify it and direct the visitor to the official contact page.
Never request passwords, one-time codes, full card numbers, or secret keys.
Do not claim to perform account actions or approve payments.
Keep answers practical and safe.`;

    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: message },
        ],
        max_tokens: 350,
        temperature: 0.4,
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!upstream.ok) {
      console.error("AI provider returned status", upstream.status);
      return Response.json({ error: "Assistant temporarily unavailable." }, { status: 502, headers });
    }
    const data = await upstream.json();
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      return Response.json({ error: "No response received." }, { status: 502, headers });
    }
    return Response.json({ answer: answer.trim() }, { headers });
  } catch (error) {
    console.error("KZO assistant error:", error instanceof Error ? error.message : "unknown");
    return Response.json({ error: "Assistant temporarily unavailable." }, { status: 500, headers });
  }
});
