// Dibuat oleh `npm run build` dari scripts/cek-alir; jangan disunting langsung.
// Mengukur apakah jawaban router mengalir atau datang sekaligus. Jalankan: node cek-alir.mjs

// packages/core/src/storage.ts
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);

// packages/core/src/credentials.ts
var KEY_ENV = "GRIPHUB_API_KEY";
function cleanKey(raw) {
  const key = raw.trim();
  return key.length >= 8 && key.length <= 512 && /^[\x21-\x7e]+$/.test(key) ? key : null;
}
function takeKeyFromEnv(env = process.env, name = KEY_ENV) {
  const raw = env[name];
  delete env[name];
  return raw === void 0 ? null : cleanKey(raw);
}

// scripts/tanya.ts
var out = process.stdout;
function ask(question, hidden) {
  return new Promise((done) => {
    const input = process.stdin;
    out.write(question);
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.resume();
    let line = "";
    const finish = (value) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      out.write("\n");
      done(value);
    };
    const onData = (chunk) => {
      for (const c of chunk.replace(/\x1b\[[0-9;]*[~A-Za-z]/g, "")) {
        if (c === "\r" || c === "\n") return finish(line);
        if (c === "" || c === "") return finish(null);
        if (c === "" || c === "\b") {
          if (line && !hidden) out.write("\b \b");
          line = line.slice(0, -1);
        } else if (c >= " ") {
          line += c;
          if (!hidden) out.write(c);
        }
      }
    };
    input.on("data", onData);
  });
}

// packages/core/src/errors.ts
var RouterFailure = class extends Error {
  info;
  constructor(info) {
    super(info.message);
    this.name = "RouterFailure";
    this.info = info;
  }
};
var RECOVERY = {
  rate_limit: "wait",
  model_capacity: "switch_model",
  credits_exhausted: "stop",
  invalid_key: "stop",
  forbidden: "stop",
  context_too_long: "stop",
  content_policy: "stop",
  bad_request: "stop",
  not_found: "stop",
  server: "retry",
  network: "retry",
  aborted: "stop"
};
var text = (v) => typeof v === "string" && v.trim() ? v.trim() : void 0;
function redactKeys(s) {
  return s.replace(/\bBearer\s+\S+/gi, "Bearer ***").replace(/\b(sk|gh[pousr]|key|grip(?:hub)?)[-_][A-Za-z0-9_-]{8,}/gi, "$1-***");
}
function parseErrorBody(body) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    const plain = body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return plain ? { message: plain.slice(0, 300) } : {};
  }
  const e = json?.error;
  const message = text(e) ?? text(e?.message) ?? text(json?.message);
  const code = text(json?.code) ?? text(e?.code);
  const type = text(e?.type) ?? text(json?.type);
  return { ...message && { message }, ...code && { code }, ...type && { type } };
}
var header = (h, name) => {
  if (!h) return void 0;
  const v = typeof h.get === "function" ? h.get(name) : h[name];
  return v ?? void 0;
};
function parseRateHeaders(h, now = Date.now()) {
  const num2 = (name) => {
    const v = header(h, name);
    const n = v === void 0 || v.trim() === "" ? Number.NaN : Number(v);
    return Number.isFinite(n) && n >= 0 ? n : void 0;
  };
  const limit = num2("x-ratelimit-limit");
  const remaining = num2("x-ratelimit-remaining");
  const reset = num2("retry-after") ?? num2("x-ratelimit-reset");
  const out2 = { ...limit !== void 0 && { limit }, ...remaining !== void 0 && { remaining } };
  if (reset !== void 0) {
    const ms = reset > 1e12 ? reset - now : reset > 1e9 ? reset * 1e3 - now : reset * 1e3;
    out2.resetMs = Math.min(6e4, Math.max(0, ms));
  }
  return out2;
}
var CAPACITY = /out of quota|out_of_quota|no (?:available )?capacity|capacity|overloaded|model .*(?:unavailable|exhausted)/i;
var CREDITS = /insufficient (?:credit|balance|fund)|not enough credit|(?:credits?|spend(?:ing)?|budget|key) (?:credit )?(?:limit |balance |quota )?(?:exhausted|exceeded|depleted|reached)|out of credits?|no credits|saldo/i;
var DENIED = /not (?:allowed|permitted|enabled|authori[sz]ed|available)|no access|(?:access|permission) denied|forbidden|suspend|restricted|disabled/i;
var CONTEXT = [
  /context[ _](?:length|window|too)|maximum context|prompt is too long|too many tokens/i,
  /input is too long for (?:the )?(?:requested|selected) model|too large for the model'?s configured input limit/i,
  /(?:input tokens(?:\s*\([\d,]+\))?|which) exceeds? the model'?s? context limit|\bmodel context limit(?:\s+[\d,]+\s+tokens?)?\s+exceeded\b/i,
  /exceeded this model context window limit|exceeds the context window|exceeds (?:the )?(?:model'?s )?maximum context length/i,
  /input token count.*exceeds the maximum|number of input tokens exceeds maximum length|tokens in request more than max tokens allowed/i,
  /maximum prompt length is \d+|reduce the length of the messages|requested input length \d+ exceeds maximum input length/i,
  /exceeds (?:the )?maximum allowed input length of [\d,]+ tokens?|input(?: \(\d+ tokens\))? is longer than the model'?s context length/i,
  /exceeds the available context size|greater than the context length|`inputs` tokens \+ `max_new_tokens` must be <= \d+/i,
  /exceeded model token limit|context length is only \d+ tokens|input length.*exceeds.*context length|prompt (?:too long|exceeds max length|超长)/i,
  /too large for model with \d+ maximum context length|prompt has [\d,]+ tokens?, but the configured context size is [\d,]+ tokens?|range of input length should be/i,
  // Ditemukan sendiri: OpenAI Responses dan Anthropic Messages.
  /input tokens exceeds? the configured limit|exceeds? context limit/i
];
var NOT_CONTEXT = /^(?:throttling error|service unavailable):|rate[ _]limit|too many requests|too many tokens(?: per (?:minute|hour|day)|, please wait)|max[_ ]tokens must be less than/i;
var TOKEN_QUOTA = /\b(?:hourly|daily|weekly|monthly|per[ _-](?:min(?:ute)?|hour|day|week|month)|TP[MHD]|quota)\b|\bresets?\b|\b(?:this|your|api) (?:api )?(?:key|account|organi[sz]ation|project|plan)\b/i;
var TOKEN_LIMIT = /token limit exceeded/i;
var isContext = (text2, status) => !NOT_CONTEXT.test(text2) && (CONTEXT.some((p) => p.test(text2)) || TOKEN_LIMIT.test(text2) && status !== 403 && status !== 429 && !TOKEN_QUOTA.test(text2));
var POLICY = /content[ _]policy|safety system/i;
function classifyError(status, body, headers, now) {
  const { message, code, type } = parseErrorBody(body);
  const all = [message, code, type].filter(Boolean).join(" ");
  let kind;
  if (status === 401) kind = "invalid_key";
  else if (status === 402 || CREDITS.test(all)) kind = "credits_exhausted";
  else if (isContext(all, status) || status === 413) kind = "context_too_long";
  else if (POLICY.test(all)) kind = "content_policy";
  else if (status === 429 || status === 503 || status === 529) kind = CAPACITY.test(all) ? "model_capacity" : status === 429 ? "rate_limit" : "server";
  else if (status === 403) kind = DENIED.test(all) ? "forbidden" : "invalid_key";
  else if (status === 404) kind = "not_found";
  else if (status === 408 || status >= 500) kind = "server";
  else kind = "bad_request";
  const other = kind === "forbidden" && /model/i.test(all) && !/suspend/i.test(all);
  const info = { kind, recovery: other ? "switch_model" : RECOVERY[kind], status, message: redactKeys(message ?? `HTTP ${status}`) };
  if (code) info.code = code;
  if (kind === "credits_exhausted" && /\b(?:key|daily|spend(?:ing)?|budget)\b[^.]*\b(?:limit|quota)/i.test(all)) info.code = "key_limit";
  if (kind === "rate_limit") info.waitMs = parseRateHeaders(headers, now).resetMs ?? 1e4;
  return info;
}
function classifyThrown(e) {
  if (e instanceof RouterFailure) return e.info;
  const name = e?.name;
  const kind = name === "AbortError" ? "aborted" : "network";
  const cause = e?.cause?.code;
  const message = redactKeys(String(e?.message ?? e));
  return { kind, recovery: RECOVERY[kind], message: cause ? `${message} (${cause})` : message, ...name === "TimeoutError" && { code: "timeout" } };
}

// packages/core/src/pricing.ts
var RUPIAH_PER_CREDIT = 300;
var EMPTY_BOOK = { rates: {}, learnedFloors: {}, discount: 0, ratesAt: null };
var fold = (s) => s.trim().toLowerCase().replace(/[.\-_]/g, "");
function lookup(table, model) {
  if (Object.hasOwn(table, model)) return table[model];
  for (const want of [fold(model), fold(model.replace(/-alt$/i, ""))]) {
    const hits = Object.keys(table).filter((k) => fold(k) === want);
    if (hits.length === 1) return table[hits[0]];
    if (hits.length > 1) return void 0;
  }
  return void 0;
}
function creditsPerUnit(rate, now = Date.now()) {
  if (rate.list !== void 0 && rate.promoEndsAt) {
    const end = Date.parse(rate.promoEndsAt);
    if (Number.isFinite(end) && now >= end) return rate.list;
  }
  return rate.credits;
}
function floorOf(book, model) {
  return lookup(book.rates, model)?.floor ?? lookup(book.learnedFloors, model);
}
var totalTokens = (u) => u.input + u.output + u.cacheRead + u.cacheWrite;
function estimate(book, model, u, opts = {}) {
  const floor = floorOf(book, model);
  if (opts.ok === false) return { credits: 0, floored: false, floorKnown: floor !== void 0 };
  const rate = lookup(book.rates, model);
  if (!rate) return null;
  const unit = creditsPerUnit(rate, opts.now);
  const keep = 1 - book.discount;
  if (rate.perImage) return { credits: unit * (opts.images ?? 1) * keep, floored: false, floorKnown: true };
  const byTokens = unit * totalTokens(u) / 1e6;
  const floored = floor !== void 0 && floor > byTokens;
  return { credits: (floored ? floor : byTokens) * keep, floored, floorKnown: floor !== void 0 };
}
function formatCredits(n, lang = "id") {
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 1 ? 2 : abs >= 0.01 ? 3 : 4;
  return new Intl.NumberFormat(lang, { maximumFractionDigits: digits }).format(n);
}

// packages/core/src/account.ts
var num = (v, fallback = 0) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
var numOrNull = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
var str = (v) => typeof v === "string" && v ? v : void 0;
var list = (v) => Array.isArray(v) ? v : [];
function parseRates(body) {
  const out2 = {};
  for (const r of list(body?.pricing?.rates)) {
    const id = str(r?.target);
    const credits = numOrNull(r?.creditsPerMillion);
    if (!id || credits === null || credits < 0) continue;
    const rate = { credits };
    const floor = numOrNull(r.floorCredits);
    if (floor !== null && floor >= 0) rate.floor = floor;
    const normal = numOrNull(r.listCreditsPerMillion);
    if (normal !== null && normal !== credits) rate.list = normal;
    if (str(r.promoName)) rate.promo = r.promoName;
    if (str(r.promoEndsAt)) rate.promoEndsAt = r.promoEndsAt;
    if (r.unit === "image" || r.targetType === "image") rate.perImage = true;
    if (str(r.displayName)) rate.name = r.displayName;
    if (str(r.stockStatus)) rate.stock = r.stockStatus;
    out2[id] = rate;
  }
  return out2;
}
function parseBatches(v) {
  return list(v).filter((b) => b?.status === void 0 || b.status === "active").map((b) => {
    const left = numOrNull(b?.remaining);
    return { remaining: left ?? num(b?.credits), ...left === null && { initial: true }, expiresAt: str(b?.expiresAt) ?? null };
  }).sort((a, b) => (a.expiresAt ?? "9").localeCompare(b.expiresAt ?? "9"));
}
function parseUserUsage(body, now) {
  const a = body?.account;
  if (!isObject(a) || numOrNull(a.creditsBalance) === null) throw new RouterFailure({ kind: "server", recovery: "retry", message: "unexpected /api/user-usage response" });
  const quota = isObject(body.quota) ? body.quota : {};
  const tier = str(body.loyalty?.tier?.label);
  const discount = Math.min(1, Math.max(0, num(body.loyalty?.discountRate ?? body.loyalty?.tier?.discountRate)));
  const account = {
    balance: num(quota.remaining, num(a.creditsBalance)),
    granted: num(quota.limit, num(a.creditsGranted)),
    used: num(quota.used, num(a.creditsUsed)),
    suspended: !!a.policySuspension,
    batches: parseBatches(a.creditBatches),
    ...tier && { tier },
    discount,
    source: "user-usage",
    fetchedAt: now
  };
  const modelUp = {};
  if (isObject(body.modelStatus)) {
    for (const [k, v] of Object.entries(body.modelStatus)) if (typeof v === "boolean") modelUp[k] = v;
  }
  const spent = list(body.usageByModel).reduce((s, m) => s + num(m?.creditsUsed), 0);
  return { account, rates: parseRates(body), modelUp, totals: { requests: num(body.usage?.requests), credits: spent } };
}

// packages/core/src/client.ts
var ROUTER_ORIGIN = "https://griphubrouter.web.id";
var LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
function normalizeBaseUrl(raw) {
  if (!raw?.trim()) return void 0;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("GRIPHUB_BASE_URL must be an absolute HTTP(S) URL");
  }
  const local = LOOPBACK.includes(url.hostname.toLowerCase());
  if (!(url.protocol === "https:" || url.protocol === "http:" && local) || url.username || url.password || url.search || url.hash) {
    throw new Error("GRIPHUB_BASE_URL must use HTTPS (HTTP is allowed only for localhost) and contain no credentials, query, or fragment");
  }
  let path = url.pathname.replace(/\/+$/, "");
  if (!/(?:^|\/)v1$/i.test(path)) path += "/v1";
  return `${url.origin}${path}`;
}
var MAX_BODY = 8 * 1024 * 1024;
async function readCapped(res, cap) {
  if (!res.body) return "";
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.byteLength;
    if (size > cap) throw new Error(`response larger than ${cap} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}
var RouterClient = class {
  opts;
  inflight = /* @__PURE__ */ new Map();
  holdUntil = 0;
  constructor(opts) {
    this.opts = opts;
  }
  baseUrl() {
    return normalizeBaseUrl(this.opts.baseUrl?.()) ?? ROUTER_ORIGIN;
  }
  /** Alamat khusus sedang dipakai, bukan GripHub Router. */
  isCustom() {
    return normalizeBaseUrl(this.opts.baseUrl?.()) !== void 0;
  }
  endpoint(path, auth = true) {
    const suffix = path.startsWith("/") ? path : `/${path}`;
    const configured = normalizeBaseUrl(this.opts.baseUrl?.());
    if (configured && !auth) return `${ROUTER_ORIGIN}${suffix}`;
    if (configured) {
      const trimmed = /^\/v1(?=[/?]|$)/.test(suffix) ? suffix.slice(3) : suffix;
      return `${configured}${trimmed || "/"}`;
    }
    return `${ROUTER_ORIGIN}${suffix}`;
  }
  now() {
    return this.opts.now?.() ?? Date.now();
  }
  key() {
    return this.opts.key();
  }
  /** GET JSON. Pemanggil bersamaan untuk alamat yang sama berbagi satu permintaan. */
  get(path, auth = true) {
    const running = this.inflight.get(path);
    if (running) return running;
    const p = this.fetchJson(path, auth).finally(() => this.inflight.delete(path));
    this.inflight.set(path, p);
    return p;
  }
  /**
   * POST tanpa isi, sekali saja dan tidak pernah diulang: satu-satunya pemakainya mengganti kunci. Jawabannya diberikan
   * mentah, karena bentuknya belum tentu dikenal dan isinya tidak boleh hilang.
   */
  async post(path) {
    const key = this.opts.key();
    if (!key) throw new RouterFailure({ kind: "invalid_key", recovery: "stop", message: "no key" });
    try {
      const res = await (this.opts.fetch ?? fetch)(this.endpoint(path), {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json", "user-agent": "griphub-code", authorization: `Bearer ${key}` },
        body: "{}",
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 3e4),
        redirect: "manual"
      });
      return { ok: res.ok, status: res.status, body: await readCapped(res, MAX_BODY) };
    } catch (e) {
      throw new RouterFailure(classifyThrown(e));
    }
  }
  async fetchJson(path, auth) {
    const key = this.opts.key();
    if (auth && !key) throw new RouterFailure({ kind: "invalid_key", recovery: "stop", message: "no key" });
    const left = this.holdUntil - this.now();
    if (left > 0) throw new RouterFailure({ kind: "rate_limit", recovery: "wait", waitMs: left, message: "rate limited" });
    let res;
    let body;
    try {
      res = await (this.opts.fetch ?? fetch)(this.endpoint(path, auth), {
        headers: { accept: "application/json", "user-agent": "griphub-code", ...auth && { authorization: `Bearer ${key}` } },
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 3e4),
        // Pengalihan tidak diikuti: header kunci tidak boleh terbawa ke alamat lain.
        redirect: "manual"
      });
      body = await readCapped(res, MAX_BODY);
    } catch (e) {
      throw new RouterFailure(classifyThrown(e));
    }
    if (!res.ok) {
      const info = classifyError(res.status, body, res.headers, this.now());
      if (info.kind === "rate_limit") this.holdUntil = this.now() + (info.waitMs ?? 6e4);
      throw new RouterFailure(info);
    }
    try {
      return JSON.parse(body);
    } catch {
      throw new RouterFailure({ kind: "server", recovery: "retry", status: res.status, message: "response is not JSON" });
    }
  }
};

// packages/core/src/models.ts
function endpointFor(id, kind) {
  if (kind === "image") return "images";
  const bare = id.trim().toLowerCase().replace(/^.*\//, "");
  if (bare.startsWith("claude")) return "messages";
  if (bare.startsWith("gpt") || /^o\d/.test(bare)) return "responses";
  return "chat";
}
var posInt = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : void 0;
var bool = (v) => typeof v === "boolean" ? v : void 0;
var least = (...v) => {
  const known = v.filter((n) => n !== void 0);
  return known.length ? Math.min(...known) : void 0;
};
var without = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== void 0));
var CAPS = {
  vision: ["vision", "image", "images", "image_input", "vision_input"],
  pdf: ["pdf", "file", "files", "pdf_input", "file_input"],
  reasoning: ["reasoning", "thinking", "extended_thinking"],
  tools: ["tool_calling", "tool_call", "tool_calls", "tool_use", "tools", "function_calling", "function_call", "functions"],
  search: ["search", "web_search", "web"]
};
function extras(m) {
  const c = isObject(m?.capabilities) ? m.capabilities : {};
  const caps = Array.isArray(m?.capabilities) ? m.capabilities.map((x) => String(x).trim().toLowerCase().replace(/[\s-]+/g, "_")) : null;
  const has = (names) => caps?.some((x) => names.includes(x)) ?? false;
  const listed = Object.values(CAPS).some(has);
  const said = (names) => has(names) ? true : listed ? false : void 0;
  const top = isObject(m?.top_provider) ? m.top_provider : {};
  const kiro = isObject(m?.kiro) ? m.kiro : {};
  const inputs = Array.isArray(m?.architecture?.input_modalities) ? m.architecture.input_modalities.map((x) => String(x).toLowerCase()) : [];
  const kiroEfforts = Array.isArray(kiro.effort_levels) ? kiro.effort_levels.map((x) => String(x).toLowerCase()) : null;
  return {
    c,
    top,
    vision: bool(c.vision) ?? bool(m?.supports_vision) ?? (has(CAPS.vision) ? true : inputs.length ? inputs.includes("image") : said(CAPS.vision)),
    pdf: bool(c.pdf) ?? (has(CAPS.pdf) ? true : inputs.length ? inputs.includes("file") || inputs.includes("pdf") : said(CAPS.pdf)),
    // Daftar effort yang kosong tetap pernyataan: model itu tidak menawarkan tingkat berpikir.
    reasoning: typeof c.reasoning === "boolean" ? c.reasoning : bool(m?.supports_reasoning) ?? (kiroEfforts ? kiroEfforts.length > 0 : said(CAPS.reasoning)),
    tools: bool(c.tools) ?? said(CAPS.tools),
    search: bool(c.search) ?? said(CAPS.search),
    canDisableThinking: bool(c.thinkingCanDisable) ?? (kiroEfforts?.length ? kiroEfforts.includes("none") : void 0)
  };
}
function parseModels(body) {
  const items = Array.isArray(body?.data) ? body.data : [];
  const out2 = [];
  for (const m of items) {
    const id = typeof m?.id === "string" ? m.id.trim() : "";
    if (!id) continue;
    const kind = typeof m.kind === "string" ? m.kind.toLowerCase() : void 0;
    if (kind === "video" || kind === "embedding" || kind === "audio") continue;
    const x = extras(m);
    out2.push(
      without({
        id,
        name: typeof m.display_name === "string" && m.display_name || typeof m.name === "string" && m.name || id,
        endpoint: endpointFor(id, kind),
        vision: x.vision,
        pdf: x.pdf,
        tools: x.tools,
        search: x.search,
        reasoning: x.reasoning === true,
        reasoningUnknown: x.reasoning === void 0 ? true : void 0,
        thinkingFormat: typeof x.c.thinkingFormat === "string" ? x.c.thinkingFormat : void 0,
        canDisableThinking: x.canDisableThinking,
        contextWindow: least(
          posInt(m.context_window),
          posInt(x.c.contextWindow),
          posInt(m.context_length),
          posInt(m.max_context_length),
          posInt(x.top.context_length),
          posInt(m.max_input_tokens),
          posInt(m.max_prompt_tokens)
        ),
        maxOutput: posInt(m.max_output_tokens) ?? posInt(m.max_completion_tokens) ?? posInt(x.top.max_completion_tokens) ?? posInt(x.c.maxOutput)
      })
    );
  }
  return out2.sort((a, b) => a.id.localeCompare(b.id));
}
var DAY = 24 * 36e5;

// scripts/cek-alir/alir.ts
var MODEL = "gpt-5.6-luna";
var MAX_OUTPUT = 1500;
var PROMPT = "Pikirkan dulu langkahnya, lalu jelaskan dalam sekitar 200 kata cara memeriksa pemakaian memori di server Linux.";
var PATH = { messages: "/v1/messages", responses: "/v1/responses", chat: "/v1/chat/completions" };
var PETUNJUK = `Kamu agent coding di server Linux. Jawab dalam bahasa Indonesia.
${Array.from({ length: 120 }, (_, i) => `- Aturan ${i + 1}: kerjakan yang diminta saja, baca berkasnya sebelum mengubahnya, dan laporkan hasilnya apa adanya.`).join("\n")}`;
var teks = (description) => ({ type: "string", description });
var ALAT = [
  { name: "bash", description: "Menjalankan perintah shell dan mengembalikan keluarannya.", parameters: { type: "object", properties: { command: teks("Perintah"), timeout: { type: "number" } }, required: ["command"] } },
  { name: "read", description: "Membaca berkas.", parameters: { type: "object", properties: { path: teks("Letak berkas"), offset: { type: "number" }, limit: { type: "number" } }, required: ["path"] } },
  { name: "write", description: "Menulis berkas baru dengan isi lengkap.", parameters: { type: "object", properties: { path: teks("Letak berkas"), content: teks("Isi lengkap") }, required: ["path", "content"] } },
  { name: "edit", description: "Mengganti satu bagian berkas.", parameters: { type: "object", properties: { path: teks("Letak berkas"), old: teks("Teks lama"), new: teks("Teks baru") }, required: ["path", "old", "new"] } },
  { name: "grep", description: "Mencari teks di berkas.", parameters: { type: "object", properties: { pattern: teks("Pola"), path: teks("Folder") }, required: ["pattern"] } }
];
var KELUARAN = "               total        used        free      shared  buff/cache   available\nMem:           3.8Gi       1.2Gi       420Mi        12Mi       2.2Gi       2.3Gi\nSwap:          2.0Gi          0B       2.0Gi";
var TULIS = "Pakai alat write untuk membuat /tmp/contoh.py: skrip Python sekitar 60 baris yang menampilkan pemakaian memori tiap proses. Langsung tulis, jangan bertanya.";
var RANGKUM = "Periksa memori server ini, lalu jelaskan hasilnya dalam sekitar 200 kata.";
function isi(u) {
  const agent = u.cara !== "polos";
  const minta = u.cara === "menulis" ? TULIS : agent ? RANGKUM : PROMPT;
  const riwayat = u.cara === "agent";
  if (u.api === "messages")
    return {
      model: u.model,
      max_tokens: MAX_OUTPUT,
      stream: true,
      ...agent && { system: PETUNJUK, tools: ALAT.map(({ parameters, ...t }) => ({ ...t, input_schema: parameters })) },
      messages: [
        { role: "user", content: minta },
        ...riwayat ? [{ role: "assistant", content: [{ type: "tool_use", id: "toolu_1", name: "bash", input: { command: "free -h" } }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: KELUARAN }] }] : []
      ]
    };
  if (u.api === "responses")
    return {
      model: u.model,
      max_output_tokens: MAX_OUTPUT,
      stream: true,
      store: false,
      reasoning: { effort: "medium", summary: "auto" },
      include: ["reasoning.encrypted_content"],
      ...agent && { prompt_cache_key: "cek-alir", tools: ALAT.map((t) => ({ type: "function", ...t, strict: false })) },
      input: [
        ...agent ? [{ role: "developer", content: PETUNJUK }] : [],
        { role: "user", content: [{ type: "input_text", text: minta }] },
        ...riwayat ? [{ type: "function_call", id: "fc_1", call_id: "call_1", name: "bash", arguments: '{"command":"free -h"}' }, { type: "function_call_output", call_id: "call_1", output: KELUARAN }] : []
      ]
    };
  return {
    model: u.model,
    max_tokens: MAX_OUTPUT,
    stream: true,
    stream_options: { include_usage: true },
    reasoning_effort: "medium",
    ...agent && { tools: ALAT.map((t) => ({ type: "function", function: t })) },
    messages: [
      ...agent ? [{ role: "system", content: PETUNJUK }] : [],
      { role: "user", content: minta },
      ...riwayat ? [{ role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: "bash", arguments: '{"command":"free -h"}' } }] }, { role: "tool", tool_call_id: "call_1", content: KELUARAN }] : []
    ]
  };
}
function potongan(j) {
  const n = (x) => typeof x === "string" ? x.length : 0;
  if (j.type === "response.output_text.delta") return { teks: n(j.delta), pikir: 0, alat: 0 };
  if (/^response\.reasoning.*\.delta$/.test(j.type ?? "")) return { teks: 0, pikir: n(j.delta), alat: 0 };
  if (j.type === "response.function_call_arguments.delta") return { teks: 0, pikir: 0, alat: n(j.delta) };
  if (j.type === "content_block_delta") return { teks: n(j.delta?.text), pikir: n(j.delta?.thinking), alat: n(j.delta?.partial_json) };
  const d = j.choices?.[0]?.delta;
  return { teks: n(d?.content), pikir: n(d?.reasoning_content ?? d?.reasoning), alat: n(d?.tool_calls?.[0]?.function?.arguments) };
}
var Letak = class {
  buka = /* @__PURE__ */ new Map();
  cocok = 0;
  salah = 0;
  hilang = 0;
  catat(j) {
    if (j.type === "response.output_item.added") this.buka.set(j.output_index, String(j.item?.type));
    else if (j.type === "response.output_item.done") this.buka.delete(j.output_index);
    const jenis = j.type === "response.output_text.delta" ? "message" : j.type === "response.function_call_arguments.delta" ? "function_call" : /^response\.reasoning.*\.delta$/.test(j.type ?? "") ? "reasoning" : null;
    if (!jenis) return;
    if (this.buka.get(j.output_index) === jenis) this.cocok++;
    else if (j.output_index === void 0) this.hilang++;
    else this.salah++;
  }
};
var Waktu = class {
  pertama = 0;
  terakhir = 0;
  jeda = 0;
  kali = 0;
  /** Berapa kali ada yang tiba di waktu yang berbeda. */
  saat = 0;
  huruf = 0;
  catat(ms, huruf) {
    if (!huruf) return;
    if (this.kali) this.jeda = Math.max(this.jeda, ms - this.terakhir);
    else this.pertama = ms;
    if (!this.kali || ms - this.terakhir > 5) this.saat++;
    this.terakhir = ms;
    this.kali++;
    this.huruf += huruf;
  }
  /** Tersebar dalam banyak saat yang berbeda berarti mengalir, walaupun modelnya cepat. */
  get mengalir() {
    return this.saat >= 5 && this.terakhir - this.pertama >= 300 && this.jeda < (this.terakhir - this.pertama) * 0.8;
  }
};
async function alir(o, io) {
  const now = io.now ?? (() => performance.now());
  const n = (v) => formatCredits(v, "id");
  const d = (ms) => `${(ms / 1e3).toLocaleString("id", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dtk`;
  const client = new RouterClient({ key: () => o.key, fetch: io.fetch });
  let models;
  let book;
  try {
    const [usage, daftar] = await Promise.all([client.get("/api/user-usage"), client.get("/v1/models")]);
    const { account, rates } = parseUserUsage(usage, Date.now());
    models = parseModels(daftar);
    book = { ...EMPTY_BOOK, rates, discount: account.discount, ratesAt: Date.now() };
  } catch (e) {
    const info = classifyThrown(e);
    io.print(info.kind === "invalid_key" ? "Kunci ditolak router. Periksa kuncinya, lalu jalankan lagi." : `Router tidak bisa dibaca: ${info.message}`);
    return 1;
  }
  const biaya = (id) => estimate(book, id, { input: 4e3, output: MAX_OUTPUT, cacheRead: 0, cacheWrite: 0 })?.credits ?? Number.POSITIVE_INFINITY;
  const utama = models.find((m) => m.id === (o.model ?? MODEL) && m.endpoint !== "images" && lookup(book.rates, m.id));
  if (!utama) {
    io.print(`Model ${o.model ?? MODEL} tidak ada atau belum punya tarif.`);
    return 1;
  }
  const api = utama.endpoint;
  const pemikir = models.filter((m) => m.endpoint === "chat" && m.reasoning && m.id !== utama.id && Number.isFinite(biaya(m.id))).sort((a, b) => biaya(a.id) - biaya(b.id))[0];
  const uji = [
    { nama: "Pertanyaan biasa", model: utama.id, api, cara: "polos" },
    { nama: "Seperti griphub, menjawab setelah memakai alat", model: utama.id, api, cara: "agent" },
    { nama: "Seperti griphub, menulis berkas", model: utama.id, api, cara: "menulis" },
    ...pemikir ? [{ nama: "Model lain yang berpikir", model: pemikir.id, api: "chat", cara: "agent" }] : []
  ];
  const total = uji.reduce((a, u) => a + biaya(u.model), 0);
  io.print(`${uji.length} permintaan ke: ${[...new Set(uji.map((u) => u.model))].join(", ")}`);
  io.print(`Biaya paling banyak sekitar ${n(total)} kredit (Rp ${n(Math.ceil(total * RUPIAH_PER_CREDIT))}).`);
  if (!await io.confirm("Lanjut? Ketik y lalu Enter: ")) {
    io.print("Dibatalkan. Tidak ada kredit yang terpakai.");
    return 0;
  }
  io.print("");
  io.print("=== Hasil cek alir GripHub Code ===");
  let berhasil = 0;
  for (const [i, u] of uji.entries()) {
    io.print(`${i + 1}. ${u.nama} (${u.model}, ${u.api})`);
    try {
      await satu(u);
      berhasil++;
    } catch (e) {
      io.print(`   Gagal: ${classifyThrown(e).kind}`);
    }
  }
  io.print(`Node ${o.node}`);
  io.print("===================================");
  return berhasil ? 0 : 1;
  async function satu(u) {
    const mulai = now();
    const res = await io.fetch(`${ROUTER_ORIGIN}${PATH[u.api]}`, {
      method: "POST",
      redirect: "error",
      headers: { "content-type": "application/json", accept: "text/event-stream", "user-agent": "griphub-code", authorization: `Bearer ${o.key}`, "accept-encoding": "identity", ...u.api === "messages" && { "anthropic-version": "2023-06-01" } },
      body: JSON.stringify(isi(u)),
      signal: AbortSignal.timeout(18e4)
    });
    const kepala = now() - mulai;
    if (!res.ok || !res.body) {
      const g = classifyError(res.status, (await res.text()).slice(0, 4e3), res.headers);
      io.print(`   Ditolak: ${g.kind} ${res.status}`);
      return;
    }
    const h = (k) => res.headers.get(k)?.replace(/[^\w ./;=+-]/g, "").slice(0, 40) || "-";
    const teks2 = new Waktu();
    const pikir = new Waktu();
    const alat = new Waktu();
    const letak = new Letak();
    const jaringan = new Waktu();
    const jenis = /* @__PURE__ */ new Map();
    const baca = new TextDecoder();
    let sisa = "";
    for await (const c of res.body) {
      const ms = now() - mulai;
      jaringan.catat(ms, c.length);
      sisa += baca.decode(c, { stream: true });
      const baris = sisa.split(/\r?\n/);
      sisa = baris.pop();
      for (const b of baris) {
        if (!b.startsWith("data:")) continue;
        let j;
        try {
          j = JSON.parse(b.slice(5));
        } catch {
          continue;
        }
        const nama = typeof j.type === "string" ? j.type.replace(/[^\w.]/g, "").slice(0, 60) : "chunk";
        jenis.set(nama, (jenis.get(nama) ?? 0) + 1);
        const p = potongan(j);
        teks2.catat(ms, p.teks);
        pikir.catat(ms, p.pikir);
        alat.catat(ms, p.alat);
        letak.catat(j);
      }
    }
    const selesai = now() - mulai;
    const cerita = (w) => w.kali ? `${w.kali} potongan, ${w.huruf} huruf, dari ${d(w.pertama)} sampai ${d(w.terakhir)}, jeda terlama ${d(w.jeda)}` : "tidak ada";
    io.print(`   Hasil: ${[teks2, alat].some((w) => w.mengalir) ? "MENGALIR" : teks2.kali || alat.kali ? "DATANG SEKALIGUS" : "TANPA ISI"}`);
    io.print(`   Kepala ${d(kepala)}, selesai ${d(selesai)}; jenis ${h("content-type")}; kompresi ${h("content-encoding")}; server ${h("server")}; perantara ${h("via")}`);
    io.print(`   Jaringan: ${jaringan.kali} potongan, dari ${d(jaringan.pertama)} sampai ${d(jaringan.terakhir)}`);
    io.print(`   Teks: ${cerita(teks2)}`);
    io.print(`   Pikiran: ${cerita(pikir)}`);
    io.print(`   Isi alat: ${cerita(alat)}`);
    if (u.api === "responses") io.print(`   Letak: ${letak.cocok} cocok, ${letak.salah} salah, ${letak.hilang} hilang`);
    io.print(`   Kejadian: ${[...jenis].map(([k, v]) => `${k.replace(/^response\./, "")} ${v}`).join(", ") || "tidak ada"}`);
  }
}

// scripts/cek-alir/main.ts
var HELP = `Mengukur apakah jawaban router mengalir atau datang sekaligus.

  node cek-alir.mjs                 empat permintaan kecil
  node cek-alir.mjs --model <id>    memakai model lain

Kunci diketik di kolom tersembunyi, atau diambil dari GRIPHUB_API_KEY. Tidak pernah ditulis ke disk.`;
async function start() {
  const [a, model, ...lebih] = process.argv.slice(2);
  if (a !== void 0 && (a !== "--model" || !model || lebih.length)) {
    console.log(HELP);
    return a === "--help" ? 0 : 2;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.log("Jalankan langsung di terminal, karena skrip ini perlu bertanya sebelum memakai kredit.");
    return 2;
  }
  let key = takeKeyFromEnv();
  if (key) console.log("Memakai kunci dari GRIPHUB_API_KEY.");
  else {
    const typed = await ask("Tempel API key GripHub lalu Enter (tidak akan terlihat): ", true);
    if (typed === null) return 130;
    key = cleanKey(typed);
    if (!key) {
      console.log("Itu tidak tampak seperti API key. Jalankan lagi dan tempel kuncinya saja.");
      return 2;
    }
  }
  return alir(
    { key, node: process.versions.node, ...model && { model } },
    { print: (l) => console.log(l), confirm: async (q) => /^(?:y|ya|yes)$/i.test((await ask(q, false) ?? "").trim()), fetch: (...x) => fetch(...x) }
  );
}
if (Number(process.versions.node.split(".")[0]) < 18) {
  console.log(`Perlu Node.js 18 atau lebih baru; yang terpasang ${process.versions.node}.`);
  process.exitCode = 2;
} else {
  start().then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      console.log(`Terhenti karena galat: ${e.name}`);
      process.exitCode = 1;
    }
  );
}
