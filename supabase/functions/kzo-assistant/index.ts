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
  "Content-Type": "application/json; charset=utf-8",
});
const rateWindow = new Map<string, { count: number; resetAt: number }>();
function json(data: unknown, status: number, headers: Record<string,string>) {
  return new Response(JSON.stringify(data), { status, headers });
}
function appKeys(): string[] {
  const keys: string[] = [];
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  if (legacy) keys.push(legacy);
  try {
    const parsed = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    if (parsed.default) keys.push(parsed.default);
  } catch (_) {}
  return keys;
}
async function loadCourses() {
  const url = Deno.env.get("SUPABASE_URL");
  const keys = appKeys();
  if (!url || !keys.length) return [];
  const legacy = Deno.env.get("SUPABASE_ANON_KEY");
  const headers: Record<string,string> = { apikey: keys[0] };
  if (legacy) headers.Authorization = "Bearer " + legacy;
  try {
    const r = await fetch(url + "/rest/v1/courses?select=title,title_ht,title_en,description,price,slug,level,hours&published=eq.true&order=sort_order.asc&limit=80", { headers });
    return r.ok ? await r.json() : [];
  } catch (_) { return []; }
}
function basicAnswer(message: string, lang: string, courses: any[]) {
  const q = message.toLowerCase(), ht = lang === "ht", en = lang === "en";
  const title = (c: any) => ht ? (c.title_ht || c.title) : en ? (c.title_en || c.title) : c.title;
  if (/(bonjou|bonjour|hello|hi|salut|hey)/i.test(q))
    return ht ? "Bonjou! Mwen se KZO Assistant. Mwen ka ede w jwenn kou, konprann enskripsyon, peman ak sètifika." : en ? "Hello! I'm KZO Assistant. I can help you find courses and understand enrollment, payments, and certificates." : "Bonjour ! Je suis KZO Assistant. Je peux vous aider à trouver des cours et comprendre l'inscription, les paiements et les certificats.";
  if (/(pri|prix|tarif|cost|price|combien)/i.test(q)) {
    const paid = courses.filter((c: any) => Number(c.price) > 0).length;
    const free = courses.filter((c: any) => Number(c.price) === 0).length;
    return ht ? "Gen " + paid + " kou peye ak " + free + " kou gratis. Chwazi yon kou sou paj Kou yo pou wè pri egzak la." : en ? "There are " + paid + " paid courses and " + free + " free courses. Open a course to see its exact price." : "Il y a " + paid + " cours payants et " + free + " cours gratuits. Ouvrez un cours pour voir son prix exact.";
  }
  if (/(paye|paiement|payment|moncash|natcash|wise|carte|western)/i.test(q))
    return ht ? "KZO Academy aksepte MonCash, NatCash, Wise, Western Union ak kat. Ale sou paj peman an, swiv enstriksyon yo epi voye prèv la. Admin lan verifye peman an." : en ? "KZO Academy supports MonCash, NatCash, Wise, Western Union, and cards. Follow the payment page instructions and submit proof for admin verification." : "KZO Academy accepte MonCash, NatCash, Wise, Western Union et les cartes. Suivez les instructions sur la page de paiement et envoyez votre preuve pour vérification.";
  if (/(certificat|certificate|sètifika)/i.test(q))
    return ht ? "Ou ka jwenn sètifika a lè ou fini tout leson ak aktivite obligatwa yo. Suiv pwogrè ou nan espas elèv la." : en ? "You can receive a certificate after completing all required lessons and activities. Track your progress in your student area." : "Vous pouvez obtenir un certificat après avoir terminé toutes les leçons et activités obligatoires. Suivez votre progression dans votre espace étudiant.";
  if (/(kou|cours|course|formation|formasyon|catalogue|catalog)/i.test(q)) {
    const list = courses.slice(0, 8).map((c: any) => "• " + title(c) + " (" + (Number(c.price) > 0 ? "$" + Number(c.price).toFixed(2) : (ht ? "Gratis" : en ? "Free" : "Gratuit")) + ")").join("\n");
    return (ht ? "Men kèk kou ki disponib:\n" : en ? "Here are some available courses:\n" : "Voici quelques cours disponibles :\n") + (list || (ht ? "Pa gen kou pibliye pou kounye a." : "No published courses are available right now.")) + "\n\n" + (ht ? "Vizite paj Kou yo pou plis detay." : en ? "Visit the Courses page for details." : "Consultez la page Cours pour les détails.");
  }
  const found = courses.find((c: any) => [c.title,c.title_ht,c.title_en,c.slug].filter(Boolean).some((v: string) => q.includes(v.toLowerCase()) || v.toLowerCase().split(/\s+/).some(w => w.length > 3 && q.includes(w))));
  if (found) return title(found) + "\n" + (found.description || "") + "\n" + (ht ? "Pri: " : en ? "Price: " : "Prix : ") + (Number(found.price) > 0 ? "$" + Number(found.price).toFixed(2) : (ht ? "Gratis" : "Gratuit"));
  return ht ? "Mwen ka ede w sou kou, pri, peman, enskripsyon ak sètifika. Ki sa ou ta renmen konnen?" : en ? "I can help with courses, prices, payments, enrollment, and certificates. What would you like to know?" : "Je peux vous aider sur les cours, les tarifs, les paiements, l'inscription et les certificats. Que souhaitez-vous savoir ?";
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, headers);
  if (origin && !allowedOrigins.has(origin)) return json({ error: "Origin not allowed" }, 403, headers);
  if (!appKeys().includes(req.headers.get("apikey") || "")) return json({ error: "Invalid application key" }, 401, headers);
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "visitor";
  const now = Date.now(), current = rateWindow.get(ip);
  if (current && current.resetAt > now && current.count >= 24) return json({ error: "Too many messages. Try again in one minute." }, 429, headers);
  if (!current || current.resetAt <= now) rateWindow.set(ip, { count: 1, resetAt: now + 60_000 });
  else current.count += 1;
  let body: any;
  try { body = await req.json(); } catch (_) { return json({ error: "Invalid request" }, 400, headers); }
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const language = ["fr","ht","en"].includes(body?.language) ? body.language : "fr";
  if (message.length < 2 || message.length > 1200) return json({ error: "Message must contain 2 to 1200 characters." }, 400, headers);
  const courses = await loadCourses();
  const fallback = basicAnswer(message, language, courses);
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) return json({ answer: fallback, mode: "online-basic" }, 200, headers);
  const languageName = language === "ht" ? "Haitian Creole" : language === "en" ? "English" : "French";
  const systemPrompt = "You are KZO Academy's helpful online support assistant. Reply in " + languageName + ", clearly and concisely. Help visitors with courses, enrollment, learning progress, certificates and payment steps. Use only the facts and published course catalog supplied below. Never invent course availability, prices, contact details, payment confirmation or account data. If a detail is missing, say you cannot verify it and direct the visitor to the official contact page. Never request passwords, OTP codes, card numbers or secret keys. Never claim to perform account actions or approve payments. Course catalog: " + JSON.stringify(courses);
  try {
    const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": "Bearer " + apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "system", content: systemPrompt }, { role: "user", content: message }], max_tokens: 450, temperature: 0.35 }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!upstream.ok) {
      console.error("OpenAI provider returned status", upstream.status);
      return json({ answer: fallback, mode: "online-basic" }, 200, headers);
    }
    const data = await upstream.json();
    const answer = data?.choices?.[0]?.message?.content;
    return json({ answer: typeof answer === "string" && answer.trim() ? answer.trim() : fallback, mode: "ai" }, 200, headers);
  } catch (error) {
    console.error("KZO assistant error", error instanceof Error ? error.message : "unknown");
    return json({ answer: fallback, mode: "online-basic" }, 200, headers);
  }
});
