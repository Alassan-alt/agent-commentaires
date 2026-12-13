
// Test de fumée : démarre le serveur en local, envoie de faux webhooks signés et vérifie le résultat.
// Lancer avec : npm test   (aucun compte ni réseau externe nécessaire)
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { loadConfig, ErreurConfig } from "../src/config.js";
import { definirNiveauLog } from "../src/logger.js";
import { creerApplication } from "../src/server.js";
import { lireDecision } from "../src/gemini.js";
import { signer } from "../src/webhook.js";
import { signatureTikTokValide, signerTikTok } from "../src/tiktok.js";
import { readFileSync } from "node:fs";

definirNiveauLog("warn");
const SECRET = "secret-de-test";
const dossier = mkdtempSync(path.join(os.tmpdir(), "agent-test-"));
let reussis = 0;
const ok = (nom: string) => {
  reussis++;
  console.log("  ✔ " + nom);
};
const attendre = async (cond: () => boolean, nom: string, ms = 5000) => {
  const debut = Date.now();
  while (!cond()) {
    if (Date.now() - debut > ms) throw new Error("Délai dépassé : " + nom);
    await new Promise((r) => setTimeout(r, 25));
  }
};

const baseEnv = {
  META_APP_SECRET: SECRET,
  META_VERIFY_TOKEN: "mon-jeton",
  REVIEW_USER: "admin",
  REVIEW_PASSWORD: "motdepasse-test",
  GEMINI_INTERVALLE_MS: "0",
  GEMINI_RETRY_BASE_MS: "10",
};
const basic = "Basic " + Buffer.from("admin:motdepasse-test").toString("base64");

function webhookFb(commentId: string, message: string, depuis = { id: "777", name: "Awa Koné" }, extra: Record<string, unknown> = {}) {
  return {
    object: "page",
    entry: [{ id: "111", time: 1, changes: [{ field: "feed", value: { from: depuis, item: "comment", comment_id: commentId, post_id: "111_post1", parent_id: "111_post1", verb: "add", message, created_time: 1, ...extra } }] }],
  };
}
function webhookIg(commentId: string, text: string, from = { id: "888", username: "moussa" }, extra: Record<string, unknown> = {}) {
  return { object: "instagram", entry: [{ id: "222", time: 1, changes: [{ field: "comments", value: { from, id: commentId, text, media: { id: "m1", media_product_type: "FEED" }, ...extra } }] }] };
}
const NUM_ENTREPRISE = "2250100000000";
function webhookWa(id: string, texte: string, de = "2250700000001", horodatage = Math.floor(Date.now() / 1000), extra: Record<string, unknown> = {}, phoneId = "555") {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: "waba1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { display_phone_number: NUM_ENTREPRISE, phone_number_id: phoneId }, contacts: [{ profile: { name: "Kouassi Yao" }, wa_id: de }], messages: [{ from: de, id, timestamp: String(horodatage), type: "text", text: { body: texte }, ...extra }] } }] }],
  };
}
async function envoyer(base: string, payload: unknown, signature?: string) {
  const corps = JSON.stringify(payload);
  return fetch(base + "/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", ...(signature !== undefined ? { "x-hub-signature-256": signature } : { "x-hub-signature-256": signer(corps, SECRET) }) },
    body: corps,
  });
}
function demarrer(env: Record<string, string>) {
  const cfg = loadConfig({ ...baseEnv, ...env });
  const a = creerApplication(cfg);
  const srv = a.app.listen(0);
  const base = "http://127.0.0.1:" + (srv.address() as AddressInfo).port;
  return { ...a, srv, base, cfg };
}
function serveurMock(handler: (req: http.IncomingMessage, corps: string, res: http.ServerResponse) => void) {
  const appels: { url: string; headers: http.IncomingHttpHeaders; corps: string }[] = [];
  const srv = http.createServer((req, res) => {
    let corps = "";
    req.on("data", (d) => (corps += d));
    req.on("end", () => {
      appels.push({ url: req.url ?? "", headers: req.headers, corps });
      handler(req, corps, res);
    });
  });
  srv.listen(0);
  return { srv, appels, url: "http://127.0.0.1:" + (srv.address() as AddressInfo).port };
}

async function main() {
  // ---------- 1. Configuration ----------
  console.log("1. Configuration");
  assert.throws(() => loadConfig({}), ErreurConfig);
  assert.throws(() => loadConfig({ ...baseEnv, MODE: "bizarre", DRY_RUN: "true" }), /MODE/);
  assert.throws(() => loadConfig({ ...baseEnv, DRY_RUN: "true", REVIEW_PASSWORD: "court" }), /REVIEW_PASSWORD/);
  ok("les erreurs de configuration sont détectées (messages en français)");

  // ---------- 2. Décisions Gemini ----------
  console.log("2. Lecture des réponses de l'IA");
  assert.deepEqual(lireDecision('{"action":"repondre","reponse":"Merci !","raison":"ok"}', 500).action, "repondre");
  assert.equal(lireDecision('{"action":"ignorer","reponse":"","raison":"spam"}', 500).action, "ignorer");
  assert.equal(lireDecision("```json\n" + '{"action":"repondre","reponse":"Bonjour"}' + "\n```", 500).reponse, "Bonjour");
  assert.equal(lireDecision('{"action":"repondre","reponse":"' + "mot ".repeat(200) + '"}', 100).reponse.length <= 101, true);
  assert.throws(() => lireDecision("pas du json", 500));
  ok("JSON valide, bloc markdown, troncature, rejet du texte libre");

  // ---------- 3. Mode TEST (DRY_RUN) + validation ----------
  console.log("3. Serveur en mode validation (DRY_RUN)");
  const t = demarrer({ DRY_RUN: "true", MODE: "validation", DATA_FILE: path.join(dossier, "a.json"), FB_PAGE_ID: "111", IG_ACCOUNT_ID: "222", IG_USERNAME: "@mamarque" });
  try {
    let r = await fetch(t.base + "/sante");
    assert.equal(r.status, 200);

    r = await fetch(t.base + "/webhook?hub.mode=subscribe&hub.verify_token=mon-jeton&hub.challenge=123456");
    assert.equal(r.status, 200);
    assert.equal(await r.text(), "123456");
    r = await fetch(t.base + "/webhook?hub.mode=subscribe&hub.verify_token=mauvais&hub.challenge=123456");
    assert.equal(r.status, 403);
    ok("GET /webhook : vérification avec le jeton (200 + challenge, 403 sinon)");

    r = await envoyer(t.base, webhookFb("c0", "test"), "sha256=" + "0".repeat(64));
    assert.equal(r.status, 401);
    r = await envoyer(t.base, webhookFb("c0", "test"), "pas-une-signature");
    assert.equal(r.status, 401);
    r = await fetch(t.base + "/webhook", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 401);
    assert.equal(t.store.tous().length, 0);
    ok("POST /webhook : signature absente ou fausse refusée (401)");

    r = await envoyer(t.base, webhookFb("fb_1", "Quel est le prix de ce produit ?"));
    assert.equal(r.status, 200);
    await attendre(() => t.store.get("facebook:fb_1")?.reponseProposee.includes("[TEST]") === true, "réponse FB");
    r = await envoyer(t.base, webhookIg("ig_1", "Magnifique photo 😍"));
    assert.equal(r.status, 200);
    await attendre(() => t.store.get("instagram:ig_1")?.reponseProposee.includes("[TEST]") === true, "réponse IG");
    assert.equal(t.store.get("facebook:fb_1")?.statut, "en_attente");
    ok("commentaires Facebook (feed) et Instagram (comments) signés -> file d'attente avec réponse proposée");

    // Anti-boucle : commentaire écrit par la Page / par le compte IG
    await envoyer(t.base, webhookFb("fb_self", "Merci à tous !", { id: "111", name: "Ma Page" }));
    await envoyer(t.base, webhookIg("ig_self", "Merci !", { id: "222", username: "mamarque" }));
    await envoyer(t.base, webhookIg("ig_self2", "Merci !", { id: "999", username: "MaMarque" }));
    // Réponse imbriquée, autre événement (like), autre Page
    await envoyer(t.base, webhookFb("fb_nested", "Réponse à un commentaire", undefined, { parent_id: "111_comment9" }));
    await envoyer(t.base, webhookFb("fb_like", "x", undefined, { item: "like" }));
    await envoyer(t.base, { object: "page", entry: [{ id: "424242", changes: [{ field: "feed", value: { from: { id: "5" }, item: "comment", comment_id: "autre", post_id: "p", verb: "add", message: "salut" } }] }] });
    // Spam -> écarté par l'IA (simulée)
    await envoyer(t.base, webhookFb("fb_spam", "Gagnez de l'argent http://arnaque.example"));
    await attendre(() => t.store.get("facebook:fb_spam")?.statut === "ignore_ia", "spam ignoré");
    // Doublon
    await envoyer(t.base, webhookFb("fb_1", "Quel est le prix de ce produit ?"));
    await new Promise((r) => setTimeout(r, 200));
    const ids = t.store.tous().map((e) => e.id).sort();
    assert.deepEqual(ids, ["facebook:fb_1", "facebook:fb_spam", "instagram:ig_1"]);
    ok("anti-boucle (Page/compte IG), réponses imbriquées, likes, autre Page, doublons : ignorés ; spam : écarté");

    // Page de validation
    r = await fetch(t.base + "/review");
    assert.equal(r.status, 401);
    r = await fetch(t.base + "/review", { headers: { authorization: "Basic " + Buffer.from("admin:faux").toString("base64") } });
    assert.equal(r.status, 401);
    r = await fetch(t.base + "/review", { headers: { authorization: basic } });
    assert.equal(r.status, 200);
    let html = await r.text();
    assert.match(html, /Commentaires à valider/);
    assert.match(html, /Quel est le prix de ce produit \?/);
    assert.match(html, /\[TEST\] Merci pour votre commentaire/);
    assert.match(html, />Publier</);
    assert.match(html, />Ignorer</);
    assert.match(html, /En attente \(2\)/);
    ok("page /review : mot de passe exigé ; en français ; liste 2 commentaires avec textarea, Publier, Ignorer");

    // XSS
    await envoyer(t.base, webhookFb("fb_xss", "<script>alert(1)<\/script>"));
    await attendre(() => (t.store.get("facebook:fb_xss")?.reponseProposee ?? "") !== "", "xss reponse");
    html = await (await fetch(t.base + "/review", { headers: { authorization: basic } })).text();
    assert.equal(html.includes("<script>alert(1)<\/script>"), false);
    assert.match(html, /&lt;script&gt;/);
    ok("le texte des commentaires est échappé (pas d'injection HTML)");

    // Publier sans jeton CSRF -> refusé
    r = await fetch(t.base + "/review/facebook%3Afb_1/publier", { method: "POST", headers: { authorization: basic, "content-type": "application/x-www-form-urlencoded" }, body: "reponse=Salut" });
    assert.equal(r.status, 403);
    assert.equal(t.store.get("facebook:fb_1")?.statut, "en_attente");
    ok("publication sans jeton anti-CSRF refusée (403)");

    // Publier avec réponse modifiée
    const csrf = (html.match(/action="\/review\/facebook%3Afb_1\/publier">\s*<input type="hidden" name="csrf" value="([0-9a-f]+)"/) ?? [])[1];
    assert.ok(csrf, "jeton csrf introuvable dans la page");
    r = await fetch(t.base + "/review/facebook%3Afb_1/publier", {
      method: "POST", redirect: "manual",
      headers: { authorization: basic, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf, reponse: "Le prix est en message privé, merci !" }),
    });
    assert.equal(r.status, 303);
    assert.equal(t.store.get("facebook:fb_1")?.statut, "publie");
    assert.equal(t.store.get("facebook:fb_1")?.reponseFinale, "Le prix est en message privé, merci !");
    ok("bouton Publier : réponse modifiée enregistrée et publiée (simulation DRY_RUN)");

    // Ignorer
    const csrf2 = (html.match(/action="\/review\/instagram%3Aig_1\/publier">\s*<input type="hidden" name="csrf" value="([0-9a-f]+)"/) ?? [])[1] ?? "";
    r = await fetch(t.base + "/review/instagram%3Aig_1/ignorer", {
      method: "POST", redirect: "manual",
      headers: { authorization: basic, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrf: csrf2 }),
    });
    assert.equal(r.status, 303);
    assert.equal(t.store.get("instagram:ig_1")?.statut, "ignore");
    html = await (await fetch(t.base + "/review", { headers: { authorization: basic } })).text();
    assert.match(html, /Ignoré par vous/);
    assert.match(html, /Publié/);
    ok("bouton Ignorer + historique affiché");

    // Persistance
    await t.store.vider();
    const t2 = demarrer({ DRY_RUN: "true", DATA_FILE: path.join(dossier, "a.json") });
    assert.equal(t2.store.get("facebook:fb_1")?.statut, "publie");
    t2.srv.close();
    ok("les données sont conservées dans le fichier JSON après redémarrage");
  } finally {
    t.srv.close();
  }

  // ---------- 4. Vrais chemins HTTP vers Gemini et Graph (serveurs simulés locaux), MODE=auto ----------
  console.log("4. Appels Gemini et Graph API (serveurs simulés), MODE=auto");
  let n429 = 0;
  const gemini = serveurMock((_req, corps, res) => {
    const c = JSON.parse(corps) as { contents: { parts: { text: string }[] }[] };
    const texte = c.contents[0]?.parts[0]?.text ?? "";
    if (texte.includes("limite429") && n429++ === 0) {
      res.writeHead(429).end("{}");
      return;
    }
    const sortie = texte.includes("insulte")
      ? { action: "ignorer", reponse: "", raison: "insulte" }
      : { action: "repondre", reponse: "Merci beaucoup pour votre message !", raison: "remerciement" };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(sortie) }] }, finishReason: "STOP" }] }));
  });
  const graph = serveurMock((_req, _c, res) => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "reponse_123" }));
  });
  const a = demarrer({
    MODE: "auto", GEMINI_API_KEY: "cle-gemini-test", GEMINI_MODEL: "gemini-test", GEMINI_BASE_URL: gemini.url,
    GRAPH_BASE_URL: graph.url, GRAPH_API_VERSION: "v99.0", FB_PAGE_ID: "111", FB_PAGE_ACCESS_TOKEN: "jeton-page-test", IG_ACCOUNT_ID: "222",
    DATA_FILE: path.join(dossier, "b.json"),
  });
  try {
    await envoyer(a.base, webhookFb("fbA", "Merci pour votre service"));
    await attendre(() => a.store.get("facebook:fbA")?.statut === "publie", "publication auto FB");
    await envoyer(a.base, webhookIg("igA", "Super !"));
    await attendre(() => a.store.get("instagram:igA")?.statut === "publie", "publication auto IG");
    await envoyer(a.base, webhookFb("fbB", "insulte grave"));
    await attendre(() => a.store.get("facebook:fbB")?.statut === "ignore_ia", "insulte ignorée");
    await envoyer(a.base, webhookFb("fbC", "limite429 merci"));
    await attendre(() => a.store.get("facebook:fbC")?.statut === "publie", "reprise après 429");

    const g = gemini.appels[0]!;
    assert.match(g.url, /^\/v1beta\/models\/gemini-test:generateContent$/);
    assert.equal(g.headers["x-goog-api-key"], "cle-gemini-test");
    const gc = JSON.parse(g.corps);
    assert.ok(gc.systemInstruction.parts[0].text.includes("français"));
    assert.equal(gc.generationConfig.responseMimeType, "application/json");
    ok("Gemini : URL generateContent, clé en en-tête, instruction système, JSON demandé ; réessai après un 429");

    const fb = graph.appels.find((x) => x.corps.includes("Merci+beaucoup") && x.url.includes("fbA"))!;
    assert.equal(fb.url, "/v99.0/fbA/comments");
    const params = new URLSearchParams(fb.corps);
    assert.equal(params.get("access_token"), "jeton-page-test");
    assert.equal(params.get("message"), "Merci beaucoup pour votre message !");
    const ig = graph.appels.find((x) => x.url.includes("igA"))!;
    assert.equal(ig.url, "/v99.0/igA/replies");
    assert.equal(graph.appels.length, 3);
    ok("Graph : Facebook POST /{id}/comments, Instagram POST /{id}/replies, version configurable, jeton Page ; rien publié pour l'insulte");
  } finally {
    a.srv.close();
  }

  // Mode validation + erreur Graph : la réponse reste en attente avec l'erreur affichée
  const graphKo = serveurMock((_r, _c, res) => {
    res.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid OAuth access token", code: 190 } }));
  });
  const v = demarrer({
    MODE: "validation", GEMINI_API_KEY: "k", GEMINI_BASE_URL: gemini.url, GRAPH_BASE_URL: graphKo.url,
    FB_PAGE_ID: "111", FB_PAGE_ACCESS_TOKEN: "jeton", DATA_FILE: path.join(dossier, "c.json"),
  });
  try {
    await envoyer(v.base, webhookFb("fbE", "Bonjour"));
    await attendre(() => (v.store.get("facebook:fbE")?.reponseProposee ?? "") !== "", "proposition");
    assert.equal(graphKo.appels.length, 0);
    const res = await v.agent.publier("facebook:fbE", "Réponse");
    assert.equal(res.ok, false);
    const el = v.store.get("facebook:fbE")!;
    assert.equal(el.statut, "en_attente");
    assert.match(el.erreur ?? "", /jeton expiré/);
    ok("validation : rien n'est publié avant le clic ; une erreur Meta (jeton 190) est affichée en français et la réponse reste en attente");
  } finally {
    v.srv.close();
  }


  // ---------- 5. WhatsApp et TikTok (mode test DRY_RUN) ----------
  console.log("5. WhatsApp et TikTok en mode DRY_RUN, validation");
  const w = demarrer({ DRY_RUN: "true", MODE: "validation", DATA_FILE: path.join(dossier, "w.json"), TIKTOK_CLIENT_SECRET: "tt-secret", TIKTOK_JETONS_FICHIER: path.join(dossier, "tt-dry.json"), WHATSAPP_PHONE_NUMBER_ID: "555" });
  try {
    let r = await envoyer(w.base, webhookWa("wamid.1", "Bonjour, vous êtes ouverts le dimanche ?"));
    assert.equal(r.status, 200);
    await attendre(() => (w.store.get("whatsapp:wamid.1")?.reponseProposee ?? "").includes("[TEST]"), "réponse WhatsApp");
    const el = w.store.get("whatsapp:wamid.1")!;
    assert.equal(el.statut, "en_attente");
    assert.equal(el.destinataire, "2250700000001");
    assert.equal(el.auteurNom, "Kouassi Yao");
    assert.ok(el.fenetreJusqua && Date.parse(el.fenetreJusqua) > Date.now() + 23 * 3600_000);
    ok("WhatsApp : message signé (champ messages) -> file d'attente, numéro du client et fenêtre de 24 h enregistrés");

    // à ignorer : statuts (accusés), notre propre numéro, image, autre numéro d'entreprise, doublon
    const statuts = { object: "whatsapp_business_account", entry: [{ id: "waba1", changes: [{ field: "messages", value: { metadata: { display_phone_number: NUM_ENTREPRISE, phone_number_id: "555" }, statuses: [{ id: "wamid.s", status: "delivered", recipient_id: "2250700000001" }] } }] }] };
    await envoyer(w.base, statuts);
    await envoyer(w.base, webhookWa("wamid.self", "écho", NUM_ENTREPRISE));
    await envoyer(w.base, webhookWa("wamid.img", "x", "2250700000002", undefined, { type: "image", text: undefined, image: { id: "1" } }));
    await envoyer(w.base, webhookWa("wamid.autre", "salut", "2250700000003", undefined, {}, "999"));
    await envoyer(w.base, webhookWa("wamid.1", "Bonjour, vous êtes ouverts le dimanche ?"));
    await new Promise((x) => setTimeout(x, 200));
    assert.deepEqual(w.store.tous().filter((e) => e.plateforme === "whatsapp").map((e) => e.id), ["whatsapp:wamid.1"]);
    ok("WhatsApp : statuts, notre propre numéro, messages non texte, autre numéro d'entreprise, doublons : ignorés");

    // fenêtre de 24 h fermée
    await envoyer(w.base, webhookWa("wamid.vieux", "Ancien message", "2250700000004", Math.floor(Date.now() / 1000) - 3 * 86400));
    await attendre(() => (w.store.get("whatsapp:wamid.vieux")?.reponseProposee ?? "") !== "", "ancien message");
    const refus = await w.agent.publier("whatsapp:wamid.vieux", "Bonjour");
    assert.equal(refus.ok, false);
    assert.match(refus.ok ? "" : refus.erreur, /24 h/);
    ok("WhatsApp : réponse refusée en français quand la fenêtre de 24 h est fermée");

    // TikTok (sondage simulé)
    assert.equal(await w.tiktok!.sonder(w.agent), 2);
    await attendre(() => w.store.get("tiktok:tt_test_2")?.statut === "ignore_ia" && (w.store.get("tiktok:tt_test_1")?.reponseProposee ?? "") !== "", "tiktok dry");
    assert.equal(await w.tiktok!.sonder(w.agent), 2);
    await new Promise((x) => setTimeout(x, 100));
    assert.equal(w.store.tous().filter((e) => e.plateforme === "tiktok").length, 2);
    ok("TikTok : un tour de sondage met 1 commentaire en attente et écarte le spam ; un 2e tour ne crée pas de doublon");

    // webhook TikTok signé
    const evt = JSON.stringify({ client_key: "k", event: "comment.update", create_time: 1, user_openid: "u", content: JSON.stringify({ comment_id: "tt_test_1", video_id: "video_test_1", comment_type: "comment", comment_action: "insert", text: "x" }) });
    r = await fetch(w.base + "/webhook/tiktok", { method: "POST", headers: { "tiktok-signature": "t=1,s=00" }, body: evt });
    assert.equal(r.status, 401);
    r = await fetch(w.base + "/webhook/tiktok", { method: "POST", headers: { "tiktok-signature": signerTikTok(evt, "tt-secret") }, body: evt });
    assert.equal(r.status, 200);
    assert.equal(signatureTikTokValide(evt, signerTikTok(evt, "tt-secret", 1000), "tt-secret", 300, 5000), false);
    ok("TikTok : webhook comment.update, signature Tiktok-Signature vérifiée (401 si fausse ou trop ancienne)");

    // Page de validation : badges
    const html = await (await fetch(w.base + "/review", { headers: { authorization: basic } })).text();
    assert.match(html, /class="badge whatsapp">WhatsApp</);
    assert.match(html, /class="badge tiktok">TikTok</);
    assert.match(html, /Message privé de 2250700000001/);
    assert.match(html, /fenêtre de 24 h fermée/);
    ok("page /review : badges WhatsApp et TikTok, fenêtre de 24 h affichée");

    // Publier (simulation)
    assert.equal((await w.agent.publier("whatsapp:wamid.1", "Oui, nous sommes ouverts.")).ok, true);
    assert.equal((await w.agent.publier("tiktok:tt_test_1", "Merci !")).ok, true);
    ok("publication simulée WhatsApp et TikTok (DRY_RUN)");
  } finally {
    w.srv.close();
  }

  // Activation indépendante de chaque plateforme
  console.log("6. Activation par plateforme");
  const d = demarrer({ DRY_RUN: "true", ACTIVER_WHATSAPP: "false", ACTIVER_FACEBOOK: "false", ACTIVER_TIKTOK: "false", DATA_FILE: path.join(dossier, "d.json") });
  try {
    assert.equal(d.tiktok, undefined);
    await envoyer(d.base, webhookWa("wamid.x", "salut"));
    await envoyer(d.base, webhookFb("fb_x", "salut"));
    await envoyer(d.base, webhookIg("ig_x", "salut"));
    await attendre(() => d.store.tous().length >= 1, "instagram actif");
    await new Promise((x) => setTimeout(x, 150));
    assert.deepEqual(d.store.tous().map((e) => e.id), ["instagram:ig_x"]);
    ok("seules les plateformes activées traitent les événements (WhatsApp/Facebook/TikTok désactivés -> ignorés)");
  } finally {
    d.srv.close();
  }
  const reel = { META_APP_SECRET: "s", META_VERIFY_TOKEN: "v", GEMINI_API_KEY: "k", REVIEW_PASSWORD: "motdepasse-test" };
  assert.throws(() => loadConfig({ ...reel, ACTIVER_TIKTOK: "true" }), /TIKTOK_BUSINESS_ID/);
  assert.throws(() => loadConfig({ ...reel, ACTIVER_WHATSAPP: "true" }), /WHATSAPP_PHONE_NUMBER_ID/);
  assert.throws(() => loadConfig({ ...reel, ACTIVER_FACEBOOK: "true" }), /FB_PAGE_ID/);
  assert.throws(() => loadConfig({ ...reel, ACTIVER_FACEBOOK: "false" }), /Aucune plateforme activée/);
  const wa = loadConfig({ ...reel, ACTIVER_WHATSAPP: "true", WHATSAPP_PHONE_NUMBER_ID: "1", WHATSAPP_ACCESS_TOKEN: "t" });
  assert.deepEqual(wa.plateformes, { facebook: false, instagram: false, tiktok: false, whatsapp: true });
  const tt = loadConfig({ REVIEW_PASSWORD: "motdepasse-test", GEMINI_API_KEY: "k", ACTIVER_TIKTOK: "true", TIKTOK_BUSINESS_ID: "b", TIKTOK_ACCESS_TOKEN: "a" });
  assert.deepEqual(tt.plateformes, { facebook: false, instagram: false, tiktok: true, whatsapp: false });
  ok("configuration : seules les variables des plateformes activées sont exigées (TikTok seul : pas besoin de secret Meta)");

  // ---------- 7. WhatsApp et TikTok : appels HTTP réels vers des serveurs simulés ----------
  console.log("7. WhatsApp (Graph API) et TikTok (API for Business) avec serveurs simulés, MODE=auto");
  const geminiW = serveurMock((_req, _c, res) => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ action: "repondre", reponse: "Bien sûr, nous sommes ouverts de 8h à 18h.", raison: "ok" }) }] } }] }));
  });
  const graphW = serveurMock((_r, _c, res) => {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ messaging_product: "whatsapp", messages: [{ id: "wamid.sortant" }] }));
  });
  let jetonValide = "token-neuf";
  const tiktokApi = serveurMock((req, corps, res) => {
    const u = new URL(req.url ?? "", "http://x");
    const envoyerJson = (code: number, obj: unknown) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(obj));
    if (u.pathname === "/tt_user/oauth2/refresh_token/") {
      const b = JSON.parse(corps);
      assert.equal(b.grant_type, "refresh_token");
      assert.equal(b.refresh_token, "refresh-1");
      return envoyerJson(200, { code: 0, message: "OK", data: { access_token: jetonValide, refresh_token: "refresh-2" } });
    }
    if (req.headers["access-token"] !== jetonValide) return envoyerJson(401, { code: 40105, message: "Access token is invalid or expired" });
    const maintenant = Math.floor(Date.now() / 1000);
    if (u.pathname === "/business/video/list/") return envoyerJson(200, { code: 0, message: "OK", data: { videos: [{ item_id: "v1" }] } });
    if (u.pathname === "/business/comment/list/") {
      const ids = u.searchParams.get("comment_ids");
      const tous = [
        { comment_id: "c1", video_id: "v1", text: "C'est combien ce modèle ?", create_time: String(maintenant - 60), owner: false, display_name: "Fatou", unique_identifier: "uf" },
        { comment_id: "c2", video_id: "v1", text: "Merci à tous pour vos retours !", create_time: String(maintenant - 60), owner: true, display_name: "Ma Marque" },
        { comment_id: "c3", video_id: "v1", text: "Commentaire très ancien", create_time: String(maintenant - 3 * 86400), owner: false },
        { comment_id: "c4", video_id: "v1", text: "Réponse d'un fan", create_time: String(maintenant - 60), owner: false, parent_comment_id: "c1" },
        { comment_id: "c5", video_id: "v1", text: "Livrez-vous à Bouaké ?", create_time: String(maintenant - 30), owner: false, display_name: "Ibrahim" },
      ];
      const choisis = ids ? tous.filter((c) => (JSON.parse(ids) as string[]).includes(c.comment_id)) : tous.filter((c) => c.comment_id !== "c5");
      return envoyerJson(200, { code: 0, message: "OK", data: { comments: choisis, has_more: false, cursor: 0 } });
    }
    if (u.pathname === "/business/comment/reply/create/") return envoyerJson(200, { code: 0, message: "OK", data: { comment_id: "rep_" + (JSON.parse(corps) as { comment_id: string }).comment_id } });
    return envoyerJson(404, { code: 404, message: "inconnu" });
  });
  const fichierJetons = path.join(dossier, "tt-jetons.json");
  const m = demarrer({
    MODE: "auto", GEMINI_API_KEY: "k", GEMINI_BASE_URL: geminiW.url, GRAPH_BASE_URL: graphW.url, GRAPH_API_VERSION: "v99.0",
    ACTIVER_WHATSAPP: "true", WHATSAPP_PHONE_NUMBER_ID: "555", WHATSAPP_ACCESS_TOKEN: "jeton-wa-test",
    ACTIVER_TIKTOK: "true", TIKTOK_BUSINESS_ID: "biz1", TIKTOK_ACCESS_TOKEN: "token-expire", TIKTOK_REFRESH_TOKEN: "refresh-1",
    TIKTOK_CLIENT_ID: "cid", TIKTOK_CLIENT_SECRET: "tt-secret", TIKTOK_BASE_URL: tiktokApi.url, TIKTOK_JETONS_FICHIER: fichierJetons,
    DATA_FILE: path.join(dossier, "m.json"),
  });
  try {
    // WhatsApp : deux messages du même client, le second doit embarquer l'historique
    await envoyer(m.base, webhookWa("wamid.A", "Bonjour, vous êtes ouverts ?"));
    await attendre(() => m.store.get("whatsapp:wamid.A")?.statut === "publie", "WhatsApp auto 1");
    await envoyer(m.base, webhookWa("wamid.B", "Et jusqu'à quelle heure ?"));
    await attendre(() => m.store.get("whatsapp:wamid.B")?.statut === "publie", "WhatsApp auto 2");
    const envoi = graphW.appels[0]!;
    assert.equal(envoi.url, "/v99.0/555/messages");
    assert.equal(envoi.headers["authorization"], "Bearer jeton-wa-test");
    const cw = JSON.parse(envoi.corps);
    assert.equal(cw.messaging_product, "whatsapp");
    assert.equal(cw.to, "2250700000001");
    assert.equal(cw.type, "text");
    assert.equal(cw.text.body, "Bien sûr, nous sommes ouverts de 8h à 18h.");
    assert.equal(cw.context.message_id, "wamid.A");
    const second = JSON.parse(geminiW.appels[1]!.corps).contents[0].parts[0].text as string;
    assert.match(second, /Historique récent/);
    assert.match(second, /Client : Bonjour, vous êtes ouverts \?/);
    assert.match(second, /Nous : Bien sûr/);
    assert.match(second, /message PRIVÉ/);
    ok("WhatsApp : POST /{phone-number-id}/messages (Bearer, to, text.body, context), historique des messages passé à Gemini");

    // TikTok : jeton expiré -> renouvellement automatique, puis lecture et réponse
    const n = await m.tiktok!.sonder(m.agent);
    assert.equal(n, 1); // c2 (nous), c3 (ancien), c4 (réponse) écartés
    await attendre(() => m.store.get("tiktok:c1")?.statut === "publie", "TikTok auto");
    assert.deepEqual(m.store.tous().filter((e) => e.plateforme === "tiktok").map((e) => e.id), ["tiktok:c1"]);
    const reponse = tiktokApi.appels.find((a) => a.url.startsWith("/business/comment/reply/create/"))!;
    assert.equal(reponse.headers["access-token"], "token-neuf");
    assert.deepEqual(JSON.parse(reponse.corps), { business_id: "biz1", video_id: "v1", comment_id: "c1", text: "Bien sûr, nous sommes ouverts de 8h à 18h." });
    const liste = tiktokApi.appels.find((a) => a.url.startsWith("/business/comment/list/"))!;
    assert.match(liste.url, /business_id=biz1/);
    assert.match(liste.url, /video_id=v1/);
    const saved = JSON.parse(readFileSync(fichierJetons, "utf8"));
    assert.equal(saved.refresh, "refresh-2");
    assert.equal(saved.access, "token-neuf");
    ok("TikTok : jeton expiré renouvelé tout seul et conservé ; lecture /business/comment/list/ ; réponse /business/comment/reply/create/ ; propres commentaires, anciens et réponses imbriquées ignorés");

    // Webhook TikTok -> relecture ciblée du commentaire (comment_ids)
    const evt = JSON.stringify({ client_key: "k", event: "comment.update", create_time: 1, user_openid: "u", content: JSON.stringify({ comment_id: "c5", video_id: "v1", comment_type: "comment", comment_action: "insert", text: "Livrez-vous à Bouaké ?" }) });
    const r5 = await fetch(m.base + "/webhook/tiktok", { method: "POST", headers: { "tiktok-signature": signerTikTok(evt, "tt-secret") }, body: evt });
    assert.equal(r5.status, 200);
    await attendre(() => m.store.get("tiktok:c5")?.statut === "publie", "TikTok webhook auto");
    assert.ok(tiktokApi.appels.some((a) => a.url.includes("comment_ids=")));
    ok("TikTok : webhook comment.update -> le commentaire est relu par son identifiant puis traité");
  } finally {
    m.srv.close();
  }
  geminiW.srv.close(); graphW.srv.close(); tiktokApi.srv.close();

  gemini.srv.close(); graph.srv.close(); graphKo.srv.close();
  console.log("\n✅ Tous les tests sont passés (" + reussis + " groupes de vérifications).");
}

main()
  .then(() => {
    rmSync(dossier, { recursive: true, force: true });
    process.exit(0);
  })
  .catch((err) => {
    console.error("\n❌ Échec du test :", err);
    rmSync(dossier, { recursive: true, force: true });
    process.exit(1);
  });
