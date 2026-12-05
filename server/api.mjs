import { availableProviders, social } from "./social.mjs";
import { publisher } from "./public-site.mjs";
const categories = [
  "Restauration",
  "Transport",
  "Hébergement",
  "Fournitures",
  "Télécommunications",
  "Bureau",
  "Autres",
];
const enc = new TextEncoder();
const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const hash = async (s) =>
  hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
async function digest(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: enc.encode(salt),
        hash: "SHA-256",
        iterations: 100000,
      },
      key,
      256,
    ),
  );
}
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function equal(a, b) {
  if (typeof a !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < b.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function stripe(env, path, body) {
  if (!env.STRIPE_SECRET_KEY)
    fail(503, "Le paiement sera disponible après activation par l’éditeur.");
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + env.STRIPE_SECRET_KEY,
      "Stripe-Version": "2024-06-20",
    },
    body: body ? new URLSearchParams(body) : undefined,
  });
  if (!r.ok)
    fail(502, "Le service de paiement est momentanément indisponible.");
  return r.json();
}
export async function api(req, env) {
  const url = new URL(req.url),
    path = url.pathname,
    db = env.DB;
  const q = (sql, ...params) => db.prepare(sql).bind(...params);
  const json = (data, status = 200, headers = {}) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...headers,
      },
    });
  const now = Math.floor(Date.now() / 1000);
  const cookie = (s, t) =>
    "epi_session=" +
    s +
    "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
    t +
    (url.protocol === "https:" ? "; Secure" : "");
  try {
    const oidc = path.match(/^\/api\/auth\/(google|apple)\/(start|callback)$/);
    if (oidc) return await social(req, env, oidc[1], oidc[2], async (provider, subject) => {
      // The colon reserves a namespace outside all valid password logins.
      const login = provider + ":" + await hash(subject);
      const sid = random();
      await db.batch([
        q("INSERT INTO users(id,login,name,salt,digest) VALUES(?,?,?,?,?) ON CONFLICT(login) DO NOTHING",
          crypto.randomUUID(), login, "Mon carnet", "", ""),
        q("DELETE FROM sessions WHERE expires<?", now),
        q("INSERT INTO sessions(token,user,expires) SELECT ?,id,? FROM users WHERE login=?",
          await hash(sid), now + 2592000, login),
      ]);
      return cookie(sid, 2592000);
    });
    if (path === "/api/stripe/webhook" && req.method === "POST") {
      const secret = env.STRIPE_WEBHOOK_SECRET;
      if (!secret) fail(503, "Configuration manquante.");
      const raw = await req.text(),
        parts = (req.headers.get("stripe-signature") || "").split(","),
        t = parts.find((x) => x.startsWith("t="))?.slice(2);
      if (!t || Math.abs(now - Number(t)) > 300 || !/^\d+$/.test(t))
        fail(400, "Signature invalide.");
      const key = await crypto.subtle.importKey(
        "raw",
        enc.encode(secret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const sig = hex(
        await crypto.subtle.sign("HMAC", key, enc.encode(t + "." + raw)),
      );
      if (!parts.some((p) => p.startsWith("v1=") && equal(p.slice(3), sig)))
        fail(400, "Signature invalide.");
      const event = JSON.parse(raw);
      if (
        [
          "customer.subscription.updated",
          "customer.subscription.created",
          "customer.subscription.deleted",
        ].includes(event.type)
      ) {
        const sub = await stripe(
          env,
          "subscriptions/" + encodeURIComponent(event.data.object.id),
        );
        const u = sub.metadata?.epifrais,
          price = sub.items?.data?.[0]?.price;
        if (
          u &&
          price?.unit_amount === 500 &&
          price.currency === "eur" &&
          price.recurring?.interval === "year"
        ) {
          const active = ["active", "trialing"].includes(sub.status);
          await q(
            "UPDATE users SET customer=?,subscription=?,paid_until=? WHERE id=? AND (subscription IS NULL OR subscription=? OR paid_until<=?)",
            sub.customer,
            sub.id,
            active ? sub.current_period_end : 0,
            u,
            sub.id,
            now,
          ).run();
        }
      }
      return json({ ok: true });
    }
    if (
      req.method !== "GET" &&
      (req.headers.get("origin") !== url.origin ||
        !req.headers.get("content-type")?.includes("application/json"))
    )
      fail(403, "Requête refusée.");
    const token = (req.headers.get("cookie") || "").match(
      /(?:^|;\s*)epi_session=([a-f0-9]{64})/,
    )?.[1];
    const session = token ? await hash(token) : "";
    const user = session
      ? await q(
          "SELECT users.* FROM users JOIN sessions ON sessions.user=users.id WHERE token=? AND expires>?",
          session,
          now,
        ).first()
      : null;
    const data = async () => {
      if (Number(req.headers.get("content-length")) > 13e6)
        fail(413, "Fichiers trop volumineux.");
      const text = await req.text();
      if (text.length > 13e6) fail(413, "Fichiers trop volumineux.");
      try {
        return JSON.parse(text);
      } catch {
        fail(400, "Données invalides.");
      }
    };
    if (path === "/api/public-ad" && req.method === "GET") {
      const client = publisher(env);
      const slot = env.ADSENSE_SLOT;
      if (user?.paid_until > now || !client || !/^\d{10}$/.test(slot || "") || env.ADSENSE_READY !== "yes")
        return json({placement:null});
      return json({placement:{client,slot}});
    }
    const display = (u) => ({
      name: u.name,
      login: u.login.split(":")[0],
      provider: u.login.includes(":") ? u.login.split(":")[0] : null,
      premium: u.paid_until > now,
    });
    if (path === "/api/me" && req.method === "GET") {
      const sponsor =
        env.SPONSOR_NAME && /^https:\/\//.test(env.SPONSOR_URL || "")
          ? { name: env.SPONSOR_NAME, url: env.SPONSOR_URL }
          : null;
      return json({
        user: user ? display(user) : null,
        providers: availableProviders(env),
        payments: !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET),
        sponsor: user?.paid_until > now ? null : sponsor,
      });
    }
    if (
      ["/api/login", "/api/register"].includes(path) &&
      req.method === "POST"
    ) {
      const body = await data(),
        login = String(body.login || "")
          .trim()
          .toLowerCase(),
        pass = body.password;
      if (
        !/^[a-z0-9._-]{3,48}$/.test(login) ||
        typeof pass !== "string" ||
        pass.length < 10 ||
        pass.length > 128
      )
        fail(
          400,
          "Identifiant de 3 à 48 caractères et mot de passe de 10 à 128 caractères requis.",
        );
      const ip = req.headers.get("cf-connecting-ip") || "local",
        limit = await hash(ip + ":" + login);
      const a = await q(
        "INSERT INTO attempts(id,n,until) VALUES(?,1,?) ON CONFLICT(id) DO UPDATE SET n=CASE WHEN until<=? THEN 1 ELSE n+1 END,until=CASE WHEN until<=? THEN excluded.until ELSE until END RETURNING n",
        limit,
        now + 600,
        now,
        now,
      ).first();
      if (a.n > 20)
        fail(429, "Trop de tentatives. Réessayez dans dix minutes.");
      let u = await q("SELECT * FROM users WHERE login=?", login).first();
      if (path.endsWith("register")) {
        const name = String(body.name || "")
          .trim()
          .slice(0, 80);
        if (!name) fail(400, "Indiquez le nom du compte.");
        if (u) fail(409, "Cet identifiant est déjà pris.");
        const salt = random(),
          id = crypto.randomUUID();
        const added = await q(
          "INSERT OR IGNORE INTO users(id,login,name,salt,digest) VALUES(?,?,?,?,?)",
          id,
          login,
          name,
          salt,
          await digest(pass, salt),
        ).run();
        if (!added.meta.changes) fail(409, "Cet identifiant est déjà pris.");
        u = { id, login, name, paid_until: 0 };
      } else if (
        !equal(
          await digest(pass, u?.salt || "epifrais-dummy-password-salt"),
          u?.digest || "0".repeat(64),
        ) ||
        !u
      )
        fail(401, "Identifiant ou mot de passe incorrect.");
      const sid = random();
      await db.batch([
        q("DELETE FROM attempts WHERE until<? OR id=?", now, limit),
        q("DELETE FROM sessions WHERE expires<?", now),
        q(
          "INSERT INTO sessions VALUES(?,?,?)",
          await hash(sid),
          u.id,
          now + 2592000,
        ),
      ]);
      return json(display(u), 200, { "Set-Cookie": cookie(sid, 2592000) });
    }
    if (!user) fail(401, "Connectez-vous pour accéder à votre carnet.");
    if (path === "/api/logout" && req.method === "POST") {
      await q("DELETE FROM sessions WHERE token=?", session).run();
      return json({}, 200, { "Set-Cookie": cookie("", 0) });
    }
    if (path === "/api/account" && req.method === "PATCH") {
      const b = await data(),
        name = String(b.name || "")
          .trim()
          .slice(0, 80);
      if (!name) fail(400, "Nom requis.");
      await q("UPDATE users SET name=? WHERE id=?", name, user.id).run();
      return json({ ...display(user), name });
    }
    if (path === "/api/account" && req.method === "DELETE") {
      const b = await data();
      if (user.login.includes(":")) {
        const recent = await q("SELECT token FROM sessions WHERE token=? AND expires>?", session, now + 2592000 - 300).first();
        if (!recent) fail(403, "Reconnectez-vous avec votre fournisseur, puis confirmez la suppression dans Mon compte.");
      } else if (typeof b.password !== "string" || !equal(await digest(b.password, user.salt), user.digest)) {
        fail(403, "Mot de passe incorrect.");
      }
      if (user.subscription && user.paid_until > now)
        await stripe(env, "subscriptions/" + user.subscription, {
          cancel_at_period_end: "true",
        });
      await q("DELETE FROM users WHERE id=?", user.id).run();
      return json({}, 200, { "Set-Cookie": cookie("", 0) });
    }
    if (path === "/api/expenses" && req.method === "GET") {
      return json(
        (
          await q(
            "SELECT id,merchant,day,category,gross,vat,memo FROM expenses WHERE user=? ORDER BY day DESC,id DESC",
            user.id,
          ).all()
        ).results,
      );
    }
    const m = path.match(/^\/api\/expenses\/([0-9a-f-]{36})$/);
    if (m) {
      if (req.method === "GET") {
        const pics = await q(
          "SELECT image FROM receipts JOIN expenses ON expenses.id=receipts.expense WHERE expenses.user=? AND expenses.id=? ORDER BY position",
          user.id,
          m[1],
        ).all();
        if (!pics.results.length) fail(404, "Note introuvable.");
        return json(pics.results.map((x) => x.image));
      }
      if (req.method === "PUT") {
        const b = await data();
        if (
          typeof b.merchant !== "string" ||
          !b.merchant.trim() ||
          b.merchant.length > 100 ||
          !/^\d{4}-\d{2}-\d{2}$/.test(b.day) ||
          !Number.isFinite(Date.parse(b.day)) ||
          new Date(b.day).toISOString().slice(0, 10) !== b.day ||
          !categories.includes(b.category) ||
          ![b.gross, b.vat].every(Number.isSafeInteger) ||
          b.gross <= 0 ||
          b.gross > 999999999 ||
          b.vat < 0 ||
          b.vat > b.gross ||
          typeof b.memo !== "string" ||
          b.memo.length > 500 ||
          !Array.isArray(b.images) ||
          !b.images.length ||
          b.images.length > 8 ||
          b.images.some(
            (v) =>
              typeof v !== "string" ||
              v.length > 1500000 ||
              !/^data:image\/jpeg;base64,\/9j\//.test(v),
          )
        )
          fail(400, "Vérifiez les données et les justificatifs.");
        const owner = await q(
          "SELECT user FROM expenses WHERE id=?",
          m[1],
        ).first();
        if (owner && owner.user !== user.id) fail(404, "Note introuvable.");
        const sql = owner
          ? "UPDATE expenses SET merchant=?,day=?,category=?,gross=?,vat=?,memo=? WHERE id=? AND user=?"
          : "INSERT INTO expenses(merchant,day,category,gross,vat,memo,id,user) VALUES(?,?,?,?,?,?,?,?)";
        await db.batch([
          q(
            sql,
            b.merchant.trim(),
            b.day,
            b.category,
            b.gross,
            b.vat,
            b.memo,
            m[1],
            user.id,
          ),
          q("DELETE FROM receipts WHERE expense=?", m[1]),
          ...b.images.map((v, i) =>
            q("INSERT INTO receipts VALUES(?,?,?)", m[1], i, v),
          ),
        ]);
        return json({ ok: true });
      }
    }
    if (path === "/api/checkout" && req.method === "POST") {
      if (!env.STRIPE_WEBHOOK_SECRET || user.paid_until > now)
        fail(409, "Offre indisponible.");
      const site = url.origin;
      const body = {
        mode: "subscription",
        "line_items[0][price_data][currency]": "eur",
        "line_items[0][price_data][unit_amount]": "500",
        "line_items[0][price_data][recurring][interval]": "year",
        "line_items[0][price_data][product_data][name]":
          "ÉpiFrais sans publicité",
        "line_items[0][quantity]": "1",
        "subscription_data[metadata][epifrais]": user.id,
        success_url: site + "/?retour=paiement",
        cancel_url: site + "/?retour=compte",
      };
      if (user.customer) body.customer = user.customer;
      return json({ url: (await stripe(env, "checkout/sessions", body)).url });
    }
    if (path === "/api/portal" && req.method === "POST" && user.customer)
      return json({
        url: (
          await stripe(env, "billing_portal/sessions", {
            customer: user.customer,
            return_url: url.origin + "/?retour=compte",
          })
        ).url,
      });
    fail(404, "Introuvable.");
  } catch (e) {
    if (!e.status) console.error("ÉpiFrais API", e.name);
    return json(
      { error: e.status ? e.message : "Service indisponible. Réessayez." },
      e.status || 500,
    );
  }
}
