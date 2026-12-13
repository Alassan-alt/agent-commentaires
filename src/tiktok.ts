
// TikTok API for Business (« Accounts API ») : lecture et réponse aux commentaires de VOS vidéos.
//  - lecture : GET  /business/comment/list/        (sondage régulier, ou webhook comment.update)
//  - réponse : POST /business/comment/reply/create/
// Nécessite une app TikTok approuvée avec la portée « TikTok Accounts » (voir README).
import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Config } from "./config.js";
import { journal } from "./logger.js";
import type { CommentaireEntrant } from "./types.js";

export class ErreurTikTok extends Error {
  constructor(message: string, public code?: number, public authentification = false) {
    super(message);
  }
}

export interface CommentaireTikTok {
  commentId: string;
  videoId: string;
  texte: string;
  auteurNom?: string;
  auteurId?: string;
  creeLe: number; // secondes Unix
  proprietaire: boolean; // écrit par le propriétaire de la vidéo (donc par nous)
  parentId?: string;
}

interface Jetons {
  access: string;
  refresh?: string;
  expireLe?: number; // ms
}

type Reponse = { code?: number; message?: string; data?: Record<string, unknown> };

/** Vérifie l'en-tête Tiktok-Signature : « t=<timestamp>,s=<HMAC-SHA256 hex de "<t>.<corps>"> ». */
export function signatureTikTokValide(corps: string, entete: string | undefined, secret: string, toleranceSec = 300, maintenantSec = Math.floor(Date.now() / 1000)): boolean {
  if (!entete) return false;
  const parties = Object.fromEntries(entete.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = parties["t"];
  const s = parties["s"];
  if (!t || !s) return false;
  if (Math.abs(maintenantSec - Number(t)) > toleranceSec) return false;
  const attendu = createHmac("sha256", secret).update(t + "." + corps).digest("hex");
  const a = Buffer.from(attendu);
  const b = Buffer.from(s);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signerTikTok(corps: string, secret: string, t = Math.floor(Date.now() / 1000)): string {
  return "t=" + t + ",s=" + createHmac("sha256", secret).update(t + "." + corps).digest("hex");
}

const txt = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : undefined);

export class TikTokClient {
  private jetons: Jetons;
  private enSondage = false;

  constructor(private cfg: Config) {
    this.jetons = { access: cfg.tiktokAccessToken, refresh: cfg.tiktokRefreshToken || undefined };
    // Les jetons renouvelés sont conservés dans un fichier local (le jeton de rafraîchissement change à chaque renouvellement).
    const f = path.resolve(cfg.tiktokJetonsFichier);
    if (existsSync(f)) {
      try {
        const lu = JSON.parse(readFileSync(f, "utf8")) as Jetons;
        if (lu.access) this.jetons = lu;
      } catch {
        journal.warn("Fichier des jetons TikTok illisible, ignoré.");
      }
    }
  }

  private sauverJetons(): void {
    const f = path.resolve(this.cfg.tiktokJetonsFichier);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f + ".tmp", JSON.stringify(this.jetons), { encoding: "utf8", mode: 0o600 });
    renameSync(f + ".tmp", f);
  }

  /** Renouvelle le jeton d'accès (valable 24 h) avec le jeton de rafraîchissement (valable 1 an). */
  async rafraichir(): Promise<void> {
    if (!this.jetons.refresh || !this.cfg.tiktokClientId || !this.cfg.tiktokClientSecret) {
      throw new ErreurTikTok("Jeton TikTok expiré et aucun moyen de le renouveler (TIKTOK_REFRESH_TOKEN, TIKTOK_CLIENT_ID, TIKTOK_CLIENT_SECRET).", undefined, true);
    }
    const rep = await fetch(this.cfg.tiktokBaseUrl + "/tt_user/oauth2/refresh_token/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        client_id: this.cfg.tiktokClientId,
        client_secret: this.cfg.tiktokClientSecret,
        grant_type: "refresh_token",
        refresh_token: this.jetons.refresh,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await rep.json().catch(() => ({}))) as Reponse;
    const d = json.data ?? {};
    const access = txt(d.access_token);
    if (!rep.ok || (json.code ?? 0) !== 0 || !access) {
      throw new ErreurTikTok("Renouvellement du jeton TikTok refusé : " + (json.message ?? "HTTP " + rep.status), json.code, true);
    }
    this.jetons = { access, refresh: txt(d.refresh_token) ?? this.jetons.refresh, expireLe: Date.now() + 23 * 3600 * 1000 };
    this.sauverJetons();
    journal.info("Jeton TikTok renouvelé.");
  }

  private async requete(methode: "GET" | "POST", chemin: string, params?: Record<string, string>, corps?: unknown, deuxiemeEssai = false): Promise<Record<string, unknown>> {
    if (!deuxiemeEssai && this.jetons.expireLe && Date.now() > this.jetons.expireLe && this.jetons.refresh) await this.rafraichir();
    let url = this.cfg.tiktokBaseUrl + chemin;
    if (params) url += "?" + new URLSearchParams(params).toString();
    let rep: Response;
    try {
      rep = await fetch(url, {
        method: methode,
        headers: { "Access-Token": this.jetons.access, ...(corps ? { "content-type": "application/json" } : {}) },
        body: corps ? JSON.stringify(corps) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      throw new ErreurTikTok("API TikTok injoignable : " + String(err));
    }
    const json = (await rep.json().catch(() => ({}))) as Reponse;
    const code = json.code ?? (rep.ok ? 0 : rep.status);
    if (rep.status === 401 || (code !== 0 && /token|authori[sz]/i.test(json.message ?? ""))) {
      if (!deuxiemeEssai && this.jetons.refresh) {
        await this.rafraichir();
        return this.requete(methode, chemin, params, corps, true);
      }
      throw new ErreurTikTok("Jeton TikTok invalide ou expiré : " + (json.message ?? ""), code, true);
    }
    if (!rep.ok || code !== 0) throw new ErreurTikTok("TikTok a refusé la requête " + chemin + " : " + (json.message ?? "HTTP " + rep.status), code);
    return json.data ?? {};
  }

  /** Identifiants des vidéos à surveiller : liste fixe (TIKTOK_VIDEO_IDS) ou les dernières vidéos du compte. */
  async listerVideos(): Promise<string[]> {
    if (this.cfg.dryRun) return ["video_test_1"];
    if (this.cfg.tiktokVideoIds.length > 0) return this.cfg.tiktokVideoIds;
    const d = await this.requete("GET", "/business/video/list/", {
      business_id: this.cfg.tiktokBusinessId,
      fields: JSON.stringify(["item_id", "create_time"]),
      max_count: String(Math.min(20, Math.max(1, this.cfg.tiktokNbVideos))),
    });
    const videos = Array.isArray(d.videos) ? d.videos : Array.isArray(d.list) ? d.list : [];
    return videos.map((v) => txt((v as Record<string, unknown>).item_id)).filter((x): x is string => !!x);
  }

  async listerCommentaires(videoId: string, commentIds?: string[]): Promise<CommentaireTikTok[]> {
    if (this.cfg.dryRun) {
      const maintenant = Math.floor(Date.now() / 1000);
      const faux: CommentaireTikTok[] = [
        { commentId: "tt_test_1", videoId, texte: "Super vidéo, où peut-on acheter ça ?", auteurNom: "fan_test", auteurId: "u1", creeLe: maintenant, proprietaire: false },
        { commentId: "tt_test_2", videoId, texte: "Gagnez de l'argent vite http://arnaque.example", auteurNom: "spam_test", auteurId: "u2", creeLe: maintenant, proprietaire: false },
      ];
      return commentIds ? faux.filter((c) => commentIds.includes(c.commentId)) : faux;
    }
    const params: Record<string, string> = {
      business_id: this.cfg.tiktokBusinessId,
      video_id: videoId,
      status: "PUBLIC",
      sort_field: "create_time",
      sort_order: "desc",
      max_count: "30",
    };
    if (commentIds) params.comment_ids = JSON.stringify(commentIds);
    const d = await this.requete("GET", "/business/comment/list/", params);
    const liste = Array.isArray(d.comments) ? d.comments : [];
    const res: CommentaireTikTok[] = [];
    for (const c of liste) {
      const o = c as Record<string, unknown>;
      const commentId = txt(o.comment_id);
      const texte = txt(o.text);
      if (!commentId || !texte) continue;
      res.push({
        commentId,
        videoId: txt(o.video_id) ?? videoId,
        texte,
        auteurNom: txt(o.display_name) ?? txt(o.username),
        auteurId: txt(o.unique_identifier) ?? txt(o.user_id),
        creeLe: Number(o.create_time) || 0,
        proprietaire: o.owner === true,
        parentId: txt(o.parent_comment_id),
      });
    }
    return res;
  }

  /** POST /business/comment/reply/create/ */
  async repondre(videoId: string, commentId: string, texte: string): Promise<string> {
    if (this.cfg.dryRun) {
      journal.info("[TEST] Réponse TikTok simulée au commentaire " + commentId + " : " + texte);
      return "dryrun-tt";
    }
    const d = await this.requete("POST", "/business/comment/reply/create/", undefined, {
      business_id: this.cfg.tiktokBusinessId,
      video_id: videoId,
      comment_id: commentId,
      text: texte,
    });
    return txt(d.comment_id) ?? "";
  }

  /** Transforme un commentaire TikTok en commentaire entrant, ou null s'il faut l'ignorer. */
  versEntrant(c: CommentaireTikTok): CommentaireEntrant | null {
    if (c.proprietaire) return null; // écrit par nous : pas de boucle
    if (c.parentId && !this.cfg.repondreAuxReponses) return null; // réponse à un commentaire
    if (c.creeLe && Date.now() / 1000 - c.creeLe > this.cfg.tiktokAgeMaxHeures * 3600) return null; // trop ancien
    return {
      plateforme: "tiktok",
      compteId: this.cfg.tiktokBusinessId,
      commentId: c.commentId,
      publicationId: c.videoId,
      parentId: c.parentId,
      auteurId: c.auteurId,
      auteurNom: c.auteurNom,
      texte: c.texte,
    };
  }

  /** Un tour de sondage : lit les commentaires récents des dernières vidéos et les envoie à l'agent. */
  async sonder(agent: { soumettre(c: CommentaireEntrant): Promise<void> }): Promise<number> {
    if (this.enSondage) return 0;
    this.enSondage = true;
    let nouveaux = 0;
    try {
      for (const videoId of await this.listerVideos()) {
        for (const c of await this.listerCommentaires(videoId)) {
          const e = this.versEntrant(c);
          if (e) {
            nouveaux++;
            await agent.soumettre(e);
          }
        }
      }
    } finally {
      this.enSondage = false;
    }
    return nouveaux;
  }

  /** Événement webhook comment.update : on relit le commentaire concerné (pour savoir qui l'a écrit). */
  async traiterWebhook(payload: unknown, agent: { soumettre(c: CommentaireEntrant): Promise<void> }): Promise<number> {
    if (typeof payload !== "object" || payload === null) return 0;
    const p = payload as Record<string, unknown>;
    if (p.event !== "comment.update") return 0;
    let contenu: Record<string, unknown> = {};
    try {
      contenu = typeof p.content === "string" ? JSON.parse(p.content) : (p.content as Record<string, unknown>);
    } catch {
      return 0;
    }
    if (contenu.comment_action !== "insert") return 0;
    const commentId = txt(contenu.comment_id);
    const videoId = txt(contenu.video_id);
    if (!commentId || !videoId) return 0;
    let n = 0;
    for (const c of await this.listerCommentaires(videoId, [commentId])) {
      const e = this.versEntrant(c);
      if (e) {
        n++;
        await agent.soumettre(e);
      }
    }
    return n;
  }

  demarrerSondage(agent: { soumettre(c: CommentaireEntrant): Promise<void> }): () => void {
    const tour = () =>
      this.sonder(agent)
        .then((n) => journal.debug("Sondage TikTok terminé : " + n + " commentaire(s) examiné(s)."))
        .catch((err) => journal.error("Sondage TikTok en échec", err instanceof Error ? err.message : String(err)));
    void tour();
    const id = setInterval(tour, Math.max(1, this.cfg.tiktokIntervalleMin) * 60_000);
    return () => clearInterval(id);
  }
}
