
import express from "express";
import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { Agent } from "./agent.js";
import type { Config } from "./config.js";
import { journal } from "./logger.js";
import { routeurValidation } from "./review.js";
import { Store } from "./store.js";
import { TikTokClient, signatureTikTokValide } from "./tiktok.js";
import { extraireCommentaires, signatureValide } from "./webhook.js";

export interface Application {
  app: Express;
  agent: Agent;
  store: Store;
  tiktok?: TikTokClient;
}

export function creerApplication(cfg: Config): Application {
  const store = new Store(cfg.dataFile);
  const tiktok = cfg.plateformes.tiktok ? new TikTokClient(cfg) : undefined;
  const agent = new Agent(cfg, store, tiktok);
  const app = express();
  app.disable("x-powered-by");
  if (cfg.trustProxy > 0) app.set("trust proxy", cfg.trustProxy);

  app.get("/sante", (_req, res) => {
    res.json({ ok: true, mode: cfg.mode, test: cfg.dryRun, plateformes: cfg.plateformes });
  });

  // --- Webhook Meta : vérification (GET) ---
  app.get("/webhook", (req, res) => {
    const mode = req.query["hub.mode"];
    const jeton = req.query["hub.verify_token"];
    const defi = req.query["hub.challenge"];
    if (mode === "subscribe" && typeof jeton === "string" && jeton === cfg.verifyToken && typeof defi === "string") {
      journal.info("Webhook vérifié par Meta ✔");
      res.status(200).type("text/plain").send(defi);
      return;
    }
    journal.warn("Vérification du webhook refusée (jeton incorrect ?).");
    res.sendStatus(403);
  });

  // --- Webhook Meta : réception des événements (POST) ---
  const limiteur = rateLimit({ windowMs: 60_000, limit: cfg.limiteWebhookParMinute, standardHeaders: true, legacyHeaders: false });
  app.post("/webhook", limiteur, express.raw({ type: "*/*", limit: "1mb" }), (req, res) => {
    const corps = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!signatureValide(corps, req.header("x-hub-signature-256"), cfg.appSecret)) {
      journal.warn("Événement rejeté : signature X-Hub-Signature-256 invalide.");
      res.sendStatus(401);
      return;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(corps.toString("utf8"));
    } catch {
      res.sendStatus(400);
      return;
    }
    // Répondre vite à Meta (200), puis traiter en arrière-plan.
    res.sendStatus(200);
    try {
      const commentaires = extraireCommentaires(payload, cfg);
      journal.info("Webhook Meta reçu : " + commentaires.length + " commentaire(s)/message(s) à traiter.");
      for (const c of commentaires) {
        agent.soumettre(c).catch((err) => journal.error("Erreur inattendue", String(err)));
      }
    } catch (err) {
      journal.error("Erreur lors de la lecture du webhook", String(err));
    }
  });

  // --- Webhook TikTok (facultatif) : événement comment.update, signé avec le secret de l'app TikTok ---
  if (tiktok && cfg.tiktokClientSecret) {
    app.post("/webhook/tiktok", limiteur, express.raw({ type: "*/*", limit: "1mb" }), (req, res) => {
      const corps = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
      if (!signatureTikTokValide(corps, req.header("tiktok-signature"), cfg.tiktokClientSecret)) {
        journal.warn("Événement TikTok rejeté : signature Tiktok-Signature invalide.");
        res.sendStatus(401);
        return;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(corps);
      } catch {
        res.sendStatus(400);
        return;
      }
      res.sendStatus(200);
      tiktok
        .traiterWebhook(payload, agent)
        .then((n) => journal.info("Webhook TikTok reçu : " + n + " commentaire(s) à traiter."))
        .catch((err) => journal.error("Erreur lors du traitement du webhook TikTok", err instanceof Error ? err.message : String(err)));
    });
  }

  // --- Page de validation (protégée par mot de passe) ---
  app.use("/review", routeurValidation(cfg, agent));
  app.get("/", (_req, res) => res.redirect("/review"));

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    journal.error("Erreur serveur", err instanceof Error ? err.stack ?? err.message : String(err));
    res.status(500).type("text/plain; charset=utf-8").send("Erreur interne du serveur.");
  });

  return { app, agent, store, tiktok };
}
