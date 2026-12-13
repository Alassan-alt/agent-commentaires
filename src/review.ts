
// Page web de validation (en français) : liste des commentaires en attente.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response, Router } from "express";
import express from "express";
import { rateLimit } from "express-rate-limit";
import type { Agent } from "./agent.js";
import type { Config } from "./config.js";
import { journal } from "./logger.js";
import { NOMS_PLATEFORMES, type Element } from "./types.js";

export function echapper(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function egalConstant(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function authentification(cfg: Config) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const entete = req.headers.authorization ?? "";
    if (entete.startsWith("Basic ")) {
      const decode = Buffer.from(entete.slice(6), "base64").toString("utf8");
      const i = decode.indexOf(":");
      const user = i >= 0 ? decode.slice(0, i) : decode;
      const mdp = i >= 0 ? decode.slice(i + 1) : "";
      const okUser = egalConstant(user, cfg.reviewUser);
      const okMdp = egalConstant(mdp, cfg.reviewPassword);
      if (okUser && okMdp) return next();
      journal.warn("Tentative de connexion refusée à la page de validation (IP " + req.ip + ").");
    }
    res.set("WWW-Authenticate", 'Basic realm="Agent commentaires", charset="UTF-8"');
    res.status(401).type("text/plain; charset=utf-8").send("Authentification requise.");
  };
}

function jetonCsrf(cfg: Config, id: string): string {
  const cle = createHash("sha256").update("csrf|" + cfg.reviewPassword + "|" + cfg.appSecret).digest();
  return createHmac("sha256", cle).update(id).digest("hex");
}

const LIBELLE_PLATEFORME = NOMS_PLATEFORMES;
const LIBELLE_STATUT = { en_attente: "En attente", publie: "Publié", ignore: "Ignoré par vous", ignore_ia: "Écarté par l'IA (spam/insulte)" } as const;

function formatDate(iso: string, fuseau: string): string {
  try {
    return new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: fuseau }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function carteEnAttente(cfg: Config, e: Element): string {
  const csrf = jetonCsrf(cfg, e.id);
  const id = encodeURIComponent(e.id);
  const erreur = e.erreur ? '<p class="erreur">⚠ ' + echapper(e.erreur) + "</p>" : "";
  const fenetre = e.plateforme === "whatsapp" && e.fenetreJusqua
    ? '<p class="meta">Message privé de ' + echapper(e.destinataire ?? "") + " · réponse libre possible jusqu'au " + formatDate(e.fenetreJusqua, cfg.fuseau) +
      (Date.now() > Date.parse(e.fenetreJusqua) ? ' <strong class="erreur">(fenêtre de 24 h fermée : impossible de répondre)</strong>' : "") + "</p>"
    : "";
  const raison = e.raisonIA ? '<p class="meta">Note de l\'IA : ' + echapper(e.raisonIA) + "</p>" : "";
  return (
    '<article class="carte"><div class="entete"><span class="badge ' + e.plateforme + '">' + LIBELLE_PLATEFORME[e.plateforme] + "</span> " +
    "<strong>" + echapper(e.auteurNom ?? "Inconnu") + "</strong> <span class=\"meta\">" + formatDate(e.creeLe, cfg.fuseau) + "</span></div>" +
    '<blockquote>' + echapper(e.texte) + "</blockquote>" + fenetre + erreur + raison +
    '<form method="post" action="/review/' + id + '/publier">' +
    '<input type="hidden" name="csrf" value="' + csrf + '">' +
    '<label>Réponse proposée (modifiable) :<textarea name="reponse" rows="3" maxlength="2000">' + echapper(e.reponseProposee) + "</textarea></label>" +
    '<div class="boutons"><button type="submit" class="publier">Publier</button> ' +
    '<button type="submit" class="ignorer" formaction="/review/' + id + '/ignorer" formnovalidate>Ignorer</button></div></form></article>'
  );
}

function ligneHistorique(cfg: Config, e: Element): string {
  const rep = e.statut === "publie" && e.reponseFinale ? "<br><em>Réponse : " + echapper(e.reponseFinale) + "</em>" : e.raisonIA && e.statut === "ignore_ia" ? "<br><em>" + echapper(e.raisonIA) + "</em>" : "";
  return (
    "<li><span class=\"badge " + e.plateforme + '">' + LIBELLE_PLATEFORME[e.plateforme] + "</span> <strong>" + echapper(e.auteurNom ?? "Inconnu") + "</strong> " +
    '<span class="meta">(' + LIBELLE_STATUT[e.statut] + ", " + formatDate(e.modifieLe, cfg.fuseau) + ")</span><br>" + echapper(e.texte) + rep + "</li>"
  );
}

export function pageHtml(cfg: Config, elements: Element[], message?: string): string {
  const attente = elements.filter((e) => e.statut === "en_attente").sort((a, b) => a.creeLe.localeCompare(b.creeLe));
  const historique = elements.filter((e) => e.statut !== "en_attente").sort((a, b) => b.modifieLe.localeCompare(a.modifieLe)).slice(0, 40);
  const bandeau = cfg.dryRun ? '<p class="test">MODE TEST (DRY_RUN) : aucun appel à Gemini ni à Meta.</p>' : "";
  const modeTexte = cfg.mode === "auto" ? "Automatique (les réponses sont publiées sans validation)" : "Validation (rien n'est publié sans votre clic)";
  return (
    '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>Agent commentaires - Validation</title><style>" +
    "body{font-family:system-ui,sans-serif;max-width:780px;margin:0 auto;padding:16px;background:#f5f6f8;color:#1c1e21}" +
    "h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:28px}" +
    ".carte{background:#fff;border-radius:10px;padding:14px;margin:12px 0;box-shadow:0 1px 3px rgba(0,0,0,.12)}" +
    ".badge{display:inline-block;padding:1px 8px;border-radius:10px;color:#fff;font-size:.75rem}" +
    ".facebook{background:#1877f2}.instagram{background:#c13584}.tiktok{background:#111}.whatsapp{background:#128c7e}.meta{color:#65676b;font-size:.85rem}" +
    "blockquote{margin:10px 0;padding:8px 12px;border-left:4px solid #ccd0d5;background:#f0f2f5;white-space:pre-wrap}" +
    "textarea{width:100%;box-sizing:border-box;font:inherit;padding:8px;margin-top:4px}" +
    "button{font:inherit;padding:8px 18px;border:0;border-radius:6px;cursor:pointer;color:#fff}" +
    ".publier{background:#2e7d32}.ignorer{background:#757575}.erreur{color:#b00020}.test{background:#fff3cd;padding:8px;border-radius:6px}" +
    ".info{background:#e7f3ff;padding:8px;border-radius:6px}ul{padding-left:0;list-style:none}li{background:#fff;margin:6px 0;padding:8px 12px;border-radius:8px}" +
    "</style></head><body>" +
    "<h1>Commentaires à valider</h1>" + bandeau +
    '<p class="meta">Mode : ' + modeTexte + " · Modèle IA : " + echapper(cfg.geminiModel) + "</p>" +
    (message ? '<p class="info">' + echapper(message) + "</p>" : "") +
    "<h2>En attente (" + attente.length + ")</h2>" +
    (attente.length ? attente.map((e) => carteEnAttente(cfg, e)).join("") : "<p>Aucun commentaire en attente. 🎉</p>") +
    "<h2>Historique récent</h2>" +
    (historique.length ? "<ul>" + historique.map((e) => ligneHistorique(cfg, e)).join("") + "</ul>" : "<p>Rien pour le moment.</p>") +
    "</body></html>"
  );
}

export function routeurValidation(cfg: Config, agent: Agent): Router {
  const r = express.Router();
  r.use(rateLimit({ windowMs: 60_000, limit: cfg.limiteReviewParMinute, standardHeaders: true, legacyHeaders: false, message: "Trop de requêtes, patientez un instant." }));
  r.use(authentification(cfg));
  r.use(express.urlencoded({ extended: false, limit: "20kb" }));

  const retour = (res: Response, msg: string) => res.redirect(303, "/review?msg=" + encodeURIComponent(msg));

  r.get(["/", ""], (req, res) => {
    const msg = typeof req.query.msg === "string" ? req.query.msg.slice(0, 300) : undefined;
    res.set("Cache-Control", "no-store").type("html").send(pageHtml(cfg, agent.store.tous(), msg));
  });

  const verifier = (req: Request, res: Response): string | null => {
    const id = String(req.params.id ?? "");
    const csrf = String(req.body?.csrf ?? "");
    const attendu = jetonCsrf(cfg, id);
    if (csrf.length !== attendu.length || !timingSafeEqual(Buffer.from(csrf), Buffer.from(attendu))) {
      res.status(403).type("text/plain; charset=utf-8").send("Formulaire expiré ou invalide. Rechargez la page.");
      return null;
    }
    return id;
  };

  r.post("/:id/publier", async (req, res) => {
    const id = verifier(req, res);
    if (!id) return;
    const resultat = await agent.publier(id, String(req.body?.reponse ?? ""));
    retour(res, resultat.ok ? "Réponse publiée ✔" : "Échec : " + resultat.erreur);
  });

  r.post("/:id/ignorer", (req, res) => {
    const id = verifier(req, res);
    if (!id) return;
    const el = agent.ignorer(id);
    retour(res, el ? "Commentaire ignoré." : "Impossible d'ignorer ce commentaire.");
  });

  return r;
}
