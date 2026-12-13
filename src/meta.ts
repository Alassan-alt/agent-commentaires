
// Publication des réponses via la Graph API de Meta.
import type { Config } from "./config.js";
import { journal } from "./logger.js";
import type { Plateforme } from "./types.js";

export class ErreurMeta extends Error {
  constructor(message: string, public code?: number, public statutHttp?: number) {
    super(message);
  }
}

/** Facebook : POST /{comment-id}/comments ; Instagram : POST /{ig-comment-id}/replies */
export function urlPublication(cfg: Config, plateforme: Plateforme, commentId: string): string {
  const fin = plateforme === "facebook" ? "comments" : "replies";
  return cfg.graphBaseUrl + "/" + cfg.graphVersion + "/" + encodeURIComponent(commentId) + "/" + fin;
}

export async function publierReponse(cfg: Config, plateforme: Plateforme, commentId: string, message: string): Promise<string> {
  if (cfg.dryRun) {
    journal.info("[TEST] Publication simulée sur " + plateforme + " pour le commentaire " + commentId + " : " + message);
    return "dryrun-" + commentId;
  }
  const jeton = plateforme === "facebook" ? cfg.fbPageToken : cfg.igToken;
  if (!jeton) throw new ErreurMeta("Aucun jeton d'accès configuré pour " + plateforme + ".");

  const corps = new URLSearchParams({ message, access_token: jeton });
  let rep: Response;
  try {
    rep = await fetch(urlPublication(cfg, plateforme, commentId), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: corps,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new ErreurMeta("Graph API injoignable : " + String(err));
  }
  const texte = await rep.text();
  let json: { id?: string; error?: { message?: string; code?: number; error_subcode?: number } } = {};
  try {
    json = JSON.parse(texte);
  } catch {
    /* réponse non JSON */
  }
  if (!rep.ok || json.error) {
    const e = json.error;
    const indice =
      e?.code === 190
        ? " (jeton expiré ou invalide : générez un nouveau jeton de Page)"
        : e?.code === 10 || e?.code === 200
          ? " (permission manquante : vérifiez les autorisations de l'app)"
          : "";
    throw new ErreurMeta("Meta a refusé la publication : " + (e?.message ?? texte.slice(0, 200)) + indice, e?.code, rep.status);
  }
  return json.id ?? "";
}
