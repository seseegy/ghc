// Dibuat oleh `npm run build` dari scripts/cek-biaya; jangan disunting langsung.
// Mencocokkan perkiraan biaya GripHub Code dengan log router. Jalankan: node cek-biaya.mjs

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
var MAX_RETRIES = 3;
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
    const plain2 = body.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return plain2 ? { message: plain2.slice(0, 300) } : {};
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
  const out3 = { ...limit !== void 0 && { limit }, ...remaining !== void 0 && { remaining } };
  if (reset !== void 0) {
    const ms = reset > 1e12 ? reset - now : reset > 1e9 ? reset * 1e3 - now : reset * 1e3;
    out3.resetMs = Math.min(6e4, Math.max(0, ms));
  }
  return out3;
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
function retryDelay(e, attempt, random = Math.random) {
  if (attempt > MAX_RETRIES) return null;
  if (e.recovery === "wait") return (e.waitMs ?? 1e4) + Math.round(random() * 500);
  if (e.recovery === "retry") return Math.round(1e3 * 2 ** (attempt - 1) * (0.75 + random() * 0.5));
  return null;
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
function breakEvenTokens(book, model, now) {
  const rate = lookup(book.rates, model);
  const floor = floorOf(book, model);
  if (!rate || rate.perImage || floor === void 0) return null;
  const unit = creditsPerUnit(rate, now);
  return unit > 0 ? floor / unit * 1e6 : null;
}
var count = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
function usageOf(api, raw) {
  if (api === "messages") {
    return {
      input: count(raw?.input_tokens),
      output: count(raw?.output_tokens),
      cacheRead: count(raw?.cache_read_input_tokens),
      cacheWrite: count(raw?.cache_creation_input_tokens)
    };
  }
  const [input, output, details] = api === "responses" ? [count(raw?.input_tokens), count(raw?.output_tokens), raw?.input_tokens_details] : [count(raw?.prompt_tokens), count(raw?.completion_tokens), raw?.prompt_tokens_details];
  const cacheRead = Math.min(input, count(details?.cached_tokens));
  return { input: input - cacheRead, output, cacheRead, cacheWrite: 0 };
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
  const out3 = {};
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
    out3[id] = rate;
  }
  return out3;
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
function parseRequests(body) {
  return list(body?.items).filter((x) => typeof x?.id === "number" && str(x.model)).map((x) => {
    const at = Date.parse(x.timestamp);
    return {
      id: x.id,
      model: x.model,
      endpoint: str(x.endpoint) ?? "",
      ok: x.status === "success",
      at: Number.isFinite(at) ? at : 0,
      inputTokens: num(x.inputTokens),
      cacheTokens: num(x.cacheTokens) + num(x.cacheCreationTokens),
      outputTokens: num(x.outputTokens),
      credits: numOrNull(x.creditsCharged),
      floor: numOrNull(x.floor?.minimum)
    };
  });
}

// packages/core/src/forecast.ts
var plain = (input, output) => ({ input, output, cacheRead: 0, cacheWrite: 0 });
var Forecast = class {
  extra = /* @__PURE__ */ new Map();
  /** [sent] adalah hitungan lokal untuk isi yang dikirim; [usage] adalah hitungan router untuk permintaan yang sama. */
  observe(model, sent, usage) {
    const extra = Math.max(0, totalTokens(usage) - usage.output - sent);
    this.extra.set(model, Math.max(extra, this.extra.get(model) ?? 0));
  }
  /** Tambahan token terbesar yang pernah terlihat, atau undefined bila model ini belum pernah dipakai. */
  extraTokens(model) {
    return this.extra.get(model);
  }
  /** Perkiraan terbaik; bisa terlewati. Null bila tarifnya belum diketahui. */
  credits(book, model, sent, output, now) {
    return estimate(book, model, plain(sent + (this.extra.get(model) ?? 0), output), { ...now !== void 0 && { now } })?.credits ?? null;
  }
};
function requestCeiling(book, m, now) {
  if (m.contextWindow === void 0 || m.maxOutput === void 0) return Number.POSITIVE_INFINITY;
  const e = estimate(book, m.id, plain(m.contextWindow, m.maxOutput), { ...now !== void 0 && { now } });
  return e?.floorKnown ? e.credits : Number.POSITIVE_INFINITY;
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
  const out3 = [];
  for (const m of items) {
    const id = typeof m?.id === "string" ? m.id.trim() : "";
    if (!id) continue;
    const kind = typeof m.kind === "string" ? m.kind.toLowerCase() : void 0;
    if (kind === "video" || kind === "embedding" || kind === "audio") continue;
    const x = extras(m);
    out3.push(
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
  return out3.sort((a, b) => a.id.localeCompare(b.id));
}
function healthState(v) {
  if (v === "up" || v === "degraded" || v === "down" || v === "quiet") return v;
  return v === "idle" ? "quiet" : "unknown";
}
function parseHealth(body, window) {
  if (body?.window !== window || !Array.isArray(body.models)) throw new Error("unexpected /api/portal/model-status response");
  const n = (v) => typeof v === "number" && Number.isFinite(v) ? v : void 0;
  const out3 = {};
  for (const m of body.models) {
    if (typeof m?.model !== "string") continue;
    out3[m.model] = without({
      state: healthState(m.state),
      successRate: n(m.recentSuccessRate) ?? n(m.successRate),
      ttftMs: n(m.ttftP50Ms),
      tokensPerSecond: n(m.tokensPerSecond)
    });
  }
  return out3;
}
var DAY = 24 * 36e5;

// scripts/cek-biaya/check.ts
var MAX_OUTPUT = 48;
var SMALL = 30;
var LARGEST = 6e4;
var SLACK = 1.2;
var SURPRISE = 1.5;
var FULL_RUN = 50;
var EPSILON = 2e-6;
var PATH = { messages: "/v1/messages", responses: "/v1/responses", chat: "/v1/chat/completions" };
var WORDS = "the cat sat on a mat and then it ran to the old red barn by the lake while we had tea".split(" ");
function filler(tokens, salt) {
  const out3 = [];
  for (let i = 0, x = salt + 1; i < tokens; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out3.push(WORDS[x % WORDS.length]);
  }
  return out3.join(" ");
}
function bodyFor(p, prompt) {
  const model = p.model.id;
  if (p.api === "messages") return { model, max_tokens: MAX_OUTPUT, stream: false, messages: [{ role: "user", content: [{ type: "text", text: prompt, ...p.big && { cache_control: { type: "ephemeral" } } }] }] };
  if (p.api === "responses") return { model, max_output_tokens: MAX_OUTPUT, stream: false, store: false, input: prompt, ...p.model.reasoning && { reasoning: { effort: p.model.canDisableThinking === false ? "low" : "none" } } };
  return { model, max_tokens: MAX_OUTPUT, stream: false, messages: [{ role: "user", content: prompt }] };
}
var sentBy = (p) => p.tokens + 10;
function cheapest(models, book, api, down) {
  const cost = (m) => estimate(book, m.id, { input: SMALL, output: MAX_OUTPUT, cacheRead: 0, cacheWrite: 0 });
  return models.filter((m) => m.endpoint === api && cost(m)?.floorKnown && !down(m.id)).sort((a, b) => cost(a).credits - cost(b).credits || lookup(book.rates, a.id).credits - lookup(book.rates, b.id).credits || a.id.localeCompare(b.id))[0];
}
function planFor(models, book, count2) {
  const small = (model) => ({ model, api: model.endpoint, tokens: SMALL, big: false });
  const big = (model) => {
    const even = breakEvenTokens(book, model.id);
    const room = (model.contextWindow ?? 128e3) * 0.6;
    return even !== null && even * 1.25 <= Math.min(LARGEST, room) ? { ...small(model), tokens: Math.ceil(even * 1.25) + 300, big: true } : small(model);
  };
  const [main, ...others] = models;
  const plans = [...models.map(small), ...models.map(big), ...models.map(big)];
  for (let i = 0; plans.length < count2; i++) plans.push(small(i % 3 === 2 && others.length ? others[Math.floor(i / 3) % others.length] : main));
  return plans.slice(0, count2);
}
function planRest(models, book, forecast, count2) {
  const sizes = [0, 0.05, 0.15, 0.3, 0.45];
  return Array.from({ length: count2 }, (_, i) => {
    const model = models[i % models.length];
    const even = Math.min(LARGEST, breakEvenTokens(book, model.id) ?? 0);
    const big = i === models.length && even > 0;
    const tokens = big ? Math.ceil(even * 1.25) + 300 : Math.max(SMALL, Math.floor(even * sizes[Math.floor(i / models.length) % sizes.length]));
    const fits = big || (forecast.extraTokens(model.id) ?? 0) + tokens * 1.5 < even;
    return { model, api: model.endpoint, tokens: fits ? tokens : SMALL, big };
  });
}
function previousRun(rows, plans) {
  const known = new Set(plans.map((p) => fold2(p.model.id)));
  const seen = rows.filter((r) => r.ok && r.credits !== null && known.has(fold2(r.model))).sort((a, b) => a.id - b.id);
  for (let start2 = seen.length - plans.length; start2 >= 0; start2--) {
    const run = seen.slice(start2, start2 + plans.length);
    if (run.every((r, i) => fold2(r.model) === fold2(plans[i].model.id) && (i === 0 || r.at - run[i - 1].at < 13e4))) return run.map((row, i) => ({ plan: plans[i], row }));
  }
  return [];
}
var rowUsage = (r) => ({ input: r.inputTokens, output: r.outputTokens, cacheRead: 0, cacheWrite: 0 });
var fold2 = (s) => s.toLowerCase().replace(/[.\-_]/g, "");
var inputOf = (u) => totalTokens(u) - u.output;
function pair(done, rows) {
  const free = new Set(rows.filter((r) => r.ok && r.credits !== null));
  for (const d of done) if (d.row) {
    for (const r of free) if (r.id === d.row.id) free.delete(r);
  }
  const pick = (d, exact) => {
    const hits = [...free].filter((r) => fold2(r.model) === fold2(d.plan.model.id) && Math.abs(r.at - d.at) < 12e4 && (!exact || r.outputTokens === d.usage.output && r.inputTokens === inputOf(d.usage)));
    hits.sort((a, b) => Math.abs(a.at - d.at) - Math.abs(b.at - d.at));
    if (!hits[0]) return;
    d.row = hits[0];
    free.delete(hits[0]);
  };
  for (const exact of [true, false]) for (const d of done) if (!d.row) pick(d, exact);
}
async function check(o, io) {
  const now = io.now ?? Date.now;
  const n = (v) => formatCredits(v, "id");
  const client = new RouterClient({ key: () => o.key, fetch: io.fetch, now });
  let usage;
  let models;
  let down = () => false;
  let log;
  try {
    const [u, m, h, l] = await Promise.all([
      client.get("/api/user-usage"),
      client.get("/v1/models"),
      client.get("/api/portal/model-status?window=24h").catch(() => null),
      client.get("/api/user-usage/requests?limit=200")
    ]);
    usage = u;
    models = parseModels(m);
    if (h) {
      const health = parseHealth(h, "24h");
      down = (id) => lookup(health, id)?.state === "down";
    }
    log = parseRequests(l);
  } catch (e) {
    const info = classifyThrown(e);
    io.print(info.kind === "invalid_key" ? "Kunci ditolak router. Periksa kuncinya, lalu jalankan lagi." : `Router tidak bisa dibaca: ${info.message}`);
    return 1;
  }
  const baseline = log.reduce((max, r) => Math.max(max, r.id), 0);
  const { account, rates } = parseUserUsage(usage, now());
  const book = { ...EMPTY_BOOK, rates, discount: account.discount, ratesAt: now() };
  const chosen = o.model ? models.filter((m) => m.id === o.model && m.endpoint !== "images" && lookup(rates, m.id)) : ["responses", "messages", "chat"].flatMap((api) => cheapest(models, book, api, down) ?? []);
  if (!chosen.length) {
    io.print(o.model ? `Model ${o.model} tidak ada atau belum punya tarif.` : "Router tidak mengirim tarif model, jadi tidak ada yang bisa dicocokkan.");
    return 1;
  }
  const forecast = new Forecast();
  const guess = (p) => forecast.credits(book, p.model.id, sentBy(p), 20, now()) ?? Number.POSITIVE_INFINITY;
  const smallest = (model) => ({ model, api: model.endpoint, tokens: SMALL, big: false });
  const byCost = (a, b) => guess(smallest(a)) - guess(smallest(b));
  chosen.sort(byCost);
  const have = Math.min(o.have ?? 0, o.count - 1);
  const before = have ? previousRun(log, planFor(chosen, book, FULL_RUN).slice(0, have)) : [];
  for (const { plan, row } of before) forecast.observe(plan.model.id, sentBy(plan), rowUsage(row));
  let pool = chosen;
  let plans;
  if (have) {
    chosen.sort(byCost);
    pool = chosen.filter((m, i) => i === 0 || forecast.extraTokens(m.id) !== void 0 && guess(smallest(m)) <= guess(smallest(chosen[0])) * SURPRISE);
    plans = planRest(pool, book, forecast, o.count - have);
  } else plans = planFor(chosen, book, o.count);
  const planned = new Map(plans.map((p) => [p, guess(p)]));
  const likely = [...planned.values()].reduce((a, b) => a + b, 0);
  const budget = likely * SLACK;
  const cap = budget + Math.max(...pool.map((m) => requestCeiling(book, m, now())));
  io.print(`${plans.length} permintaan kecil ke: ${pool.map((m) => m.id).join(", ")}`);
  io.print(`Perkiraan biaya: ${n(likely)} kredit (sekitar Rp ${n(Math.ceil(likely * RUPIAH_PER_CREDIT))}). Skrip berhenti kalau pemakaian nyata mendekati ${n(budget)} kredit.`);
  if (Number.isFinite(cap)) io.print(`Paling buruk ${n(cap)} kredit, hanya kalau router menghitung satu permintaan sepenuh batas konteks model.`);
  else io.print("Router tidak menyebut batas konteks model, jadi biaya satu permintaan tidak bisa dibatasi.");
  if (account.suspended) {
    io.print("Akun sedang ditangguhkan, jadi pemeriksaan tidak bisa dijalankan.");
    return 1;
  }
  if (account.balance < likely) {
    io.print(`Saldomu kurang dari ${n(likely)} kredit. Coba jumlah yang lebih kecil, misalnya: --jumlah ${Math.max(1, Math.floor(plans.length * account.balance / likely / 2))}`);
    return 1;
  }
  io.print("Tekan Ctrl+C kapan saja untuk berhenti; hasil yang sudah ada tetap ditampilkan.");
  if (!await io.confirm("Lanjut? Ketik y lalu Enter: ")) {
    io.print("Dibatalkan. Tidak ada kredit yang terpakai.");
    return 0;
  }
  const done = [];
  const failures = /* @__PURE__ */ new Map();
  const streak = /* @__PURE__ */ new Map();
  let spent = 0;
  let stop = "";
  const queue = [...plans];
  const settle = async () => {
    const rows = parseRequests(await client.get(`/api/user-usage/requests?limit=200&afterId=${baseline}`));
    pair(done, rows);
  };
  for (let i = 0; queue.length && !stop; i++) {
    if (io.stopped()) {
      stop = "dihentikan olehmu";
      break;
    }
    let plan = queue.shift();
    const usable = pool.filter((m) => (streak.get(m.id) ?? 0) < 2).sort(byCost);
    if (!usable.length) {
      stop = "semua model gagal";
      break;
    }
    const cheap = smallest(usable[0]);
    if (!usable.includes(plan.model) || guess(plan) > (planned.get(plan) ?? guess(plan)) * SURPRISE && guess(cheap) < guess(plan)) plan = cheap;
    if (spent + guess(plan) > budget + EPSILON) plan = cheap;
    if (spent + guess(plan) > budget + EPSILON) {
      stop = "batas biaya tercapai";
      break;
    }
    io.progress(`  ${done.length + 1}/${plans.length}  ${plan.model.id}  terpakai ~${n(spent)} kredit`);
    const prompt = `${plan.big ? filler(plan.tokens, 7) : filler(plan.tokens, i)}

Reply with the single word OK.`;
    let failed = null;
    for (let attempt = 1; ; attempt++) {
      failed = null;
      try {
        const res = await io.fetch(`${ROUTER_ORIGIN}${PATH[plan.api]}`, {
          method: "POST",
          redirect: "error",
          headers: { "content-type": "application/json", accept: "application/json", "user-agent": "griphub-code", authorization: `Bearer ${o.key}`, ...plan.api === "messages" && { "anthropic-version": "2023-06-01" } },
          body: JSON.stringify(bodyFor(plan, prompt)),
          signal: AbortSignal.timeout(12e4)
        });
        const text2 = await res.text();
        if (!res.ok) throw new RouterFailure(classifyError(res.status, text2, res.headers, now()));
        const u = usageOf(plan.api, JSON.parse(text2).usage);
        if (totalTokens(u) === 0) throw new Error("jawaban tanpa jumlah token");
        const e = estimate(book, plan.model.id, u, { now: now() });
        done.push({ plan, usage: u, at: now(), credits: e.credits, floored: e.floored });
        spent += e.credits;
        forecast.observe(plan.model.id, sentBy(plan), u);
        streak.set(plan.model.id, 0);
        break;
      } catch (e) {
        failed = classifyThrown(e);
      }
      const wait = failed.kind === "network" ? null : retryDelay(failed, attempt);
      if (wait === null || io.stopped()) break;
      await io.sleep(wait);
    }
    if (failed) {
      const label = `${plan.model.id}: ${failed.kind}${failed.status ? ` ${failed.status}` : ""}`;
      failures.set(label, (failures.get(label) ?? 0) + 1);
      streak.set(plan.model.id, (streak.get(plan.model.id) ?? 0) + 1);
      if (failed.kind === "credits_exhausted") stop = "saldo habis";
      else if (failed.kind === "invalid_key") stop = "kunci ditolak";
      else if (failed.kind === "network") stop = "koneksi terputus, tagihan permintaan terakhir belum pasti";
      else queue.push(smallest(usable[0]));
      if ([...failures.values()].reduce((a, b) => a + b, 0) >= 10) stop ||= "terlalu banyak yang gagal";
    }
  }
  let logProblem = "";
  if (done.length) {
    io.progress("  Menunggu log router...");
    for (const wait of [1e3, 3e3, 6e3, 1e4, 2e4]) {
      await io.sleep(wait);
      try {
        await settle();
        logProblem = "";
      } catch (e) {
        logProblem = classifyThrown(e).message;
      }
      if (done.every((d) => d.row)) break;
    }
  }
  io.progress("");
  report(done, { asked: plans.length, have, before, stop, failures, logProblem, node: o.node, discount: book.discount > 0 }, io);
  const ok = done.length > 0 && done.every((d) => d.row && Math.abs(d.row.credits - d.credits) <= EPSILON);
  return ok ? 0 : 1;
}
function report(done, r, io) {
  const n = (v) => formatCredits(v, "id");
  const exact = (v) => v.toLocaleString("id", { maximumFractionDigits: 6 });
  const found = done.filter((d) => d.row);
  const same = found.filter((d) => Math.abs(d.row.credits - d.credits) <= EPSILON);
  const tokens = found.filter((d) => d.row.inputTokens === inputOf(d.usage) && d.row.outputTokens === d.usage.output);
  const byModel = [...new Set(done.map((d) => d.plan.model.id))].map((id) => `${id} ${same.filter((d) => d.plan.model.id === id).length}/${done.filter((d) => d.plan.model.id === id).length}`);
  io.print("");
  io.print("=== Hasil cek biaya GripHub Code ===");
  io.print(`Biaya cocok: ${same.length} dari ${done.length} permintaan`);
  if (r.have) io.print(`Bersama uji sebelumnya: ${r.have} + ${same.length} = ${r.have + same.length} cocok`);
  if (done.length < r.asked || r.stop) io.print(`Selesai ${done.length} dari ${r.asked}${r.stop ? ` (${r.stop})` : ""}`);
  if (!done.length) {
    for (const [what, count2] of r.failures) io.print(`Gagal: ${what} (${count2}x)`);
    io.print("====================================");
    return;
  }
  io.print(`Token cocok: ${tokens.length} dari ${done.length}`);
  io.print(`Per model: ${byModel.join(", ")}`);
  io.print(`Kena minimum ${done.filter((d) => d.floored).length}, dihitung dari token ${done.filter((d) => !d.floored).length}, memakai cache ${done.filter((d) => d.usage.cacheRead > 0).length}${r.discount ? ", dengan diskon tier" : ""}`);
  io.print(`Kredit: perkiraan ${n(done.reduce((s, d) => s + d.credits, 0))}, menurut log ${n(found.reduce((s, d) => s + d.row.credits, 0))}`);
  if (found.length < done.length) io.print(`Belum ada di log: ${done.length - found.length}${r.logProblem ? ` (${r.logProblem})` : ""}`);
  const detail = (what, items) => {
    for (const id of new Set(items.map((x) => x.plan.model.id))) {
      const mine = items.filter((x) => x.plan.model.id === id);
      const extra = mine.map((x) => x.input - sentBy(x.plan)).sort((a, b) => a - b);
      const small = mine.filter((x) => x.plan.tokens === SMALL).map((x) => x.input).sort((a, b) => a - b);
      io.print(`${what} ${id}: ${mine.length} permintaan, ${n(mine.reduce((s, x) => s + x.credits, 0))} kredit; selisih token dihitung dan dikirim ${n(extra[0])} sampai ${n(extra.at(-1))}${small.length ? `; permintaan ~${SMALL + 10} token dihitung ${n(small[0])} sampai ${n(small.at(-1))}` : ""}`);
    }
  };
  detail("Token", done.map((d) => ({ plan: d.plan, input: inputOf(d.usage), credits: d.credits })));
  if (r.have && r.before.length) detail("Token uji sebelumnya", r.before.map((b) => ({ plan: b.plan, input: b.row.inputTokens, credits: b.row.credits })));
  else if (r.have) io.print("Uji sebelumnya tidak ditemukan di log");
  const wrong = found.filter((d) => !same.includes(d) || !tokens.includes(d));
  for (const d of wrong.slice(0, 8)) {
    const row = d.row;
    io.print(`Beda: ${d.plan.model.id} kredit ${exact(d.credits)} / log ${exact(row.credits)}; token ${inputOf(d.usage)}+${d.usage.output} / log ${row.inputTokens}+${row.outputTokens}, cache ${d.usage.cacheRead}+${d.usage.cacheWrite} / log ${row.cacheTokens}; minimum log ${row.floor === null ? "-" : exact(row.floor)}`);
  }
  if (wrong.length > 8) io.print(`...dan ${wrong.length - 8} lagi yang beda`);
  for (const [what, count2] of r.failures) io.print(`Gagal: ${what} (${count2}x)`);
  io.print(`Node ${r.node}`);
  io.print("====================================");
}

// scripts/cek-biaya/main.ts
var out2 = process.stdout;
var stopping = false;
var HELP = `Mencocokkan perkiraan biaya GripHub Code dengan log router.

  node cek-biaya.mjs                 50 permintaan ke model termurah
  node cek-biaya.mjs --jumlah 10     lebih sedikit
  node cek-biaya.mjs --lanjut 24     24 sudah cocok, kirim sisanya saja
  node cek-biaya.mjs --model <id>    hanya satu model

Kunci diketik di kolom tersembunyi, atau diambil dari GRIPHUB_API_KEY. Tidak pernah ditulis ke disk.`;
async function start() {
  const args = process.argv.slice(2);
  let count2 = 50;
  let have = 0;
  let model;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--jumlah" && /^\d+$/.test(args[i + 1] ?? "")) count2 = Math.min(200, Math.max(1, Number(args[++i])));
    else if (args[i] === "--lanjut" && /^\d+$/.test(args[i + 1] ?? "")) have = Number(args[++i]);
    else if (args[i] === "--model" && args[i + 1]) model = args[++i];
    else {
      console.log(HELP);
      return args[i] === "--help" ? 0 : 2;
    }
  }
  if (have >= count2) {
    console.log(`Sudah ${have} dari ${count2}, tidak ada yang perlu dikirim.`);
    return 0;
  }
  if (!process.stdin.isTTY || !out2.isTTY) {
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
  process.on("SIGINT", () => {
    if (stopping) process.exit(130);
    stopping = true;
    out2.write("\nBerhenti setelah permintaan ini selesai. Tekan Ctrl+C sekali lagi untuk keluar tanpa hasil.\n");
  });
  return check(
    { key, count: count2, have, model, node: process.versions.node },
    {
      print: (line) => out2.write(`${line}
`),
      progress: (line) => out2.write(`\r\x1B[K${line.slice(0, Math.max(20, (out2.columns || 80) - 1))}`),
      confirm: async (q) => /^(?:y|ya|yes)$/i.test((await ask(q, false) ?? "").trim()),
      fetch: (...a) => fetch(...a),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      stopped: () => stopping
    }
  );
}
if (Number(process.versions.node.split(".")[0]) < 18) {
  console.log(`Perlu Node.js 18 atau lebih baru; yang terpasang ${process.versions.node}. GripHub Code sendiri nanti perlu 22.19.`);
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
