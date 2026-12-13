
// WhatsApp Business Cloud API (Meta) : réponse à un message client.
// Réponse libre (sans modèle de message) possible uniquement dans les 24 h qui suivent le dernier message du client.
import type { Config } from "./config.js";
import { journal } from "./logger.js";

export const FENETRE_MS = 24 * 3600 * 1000;

export class ErreurWhatsApp extends Error {
  constructor(message: string, public code?: number) {
    super(message);
  }
}

export function urlMessages(cfg: Config): string {
  return cfg.graphBaseUrl + "/" + cfg.graphVersion + "/" + encodeURIComponent(cfg.waPhoneNumberId) + "/messages";
}

/** POST /{phone-number-id}/messages (message texte, en citant le message du client). */
export async function envoyerMessageWhatsApp(cfg: Config, destinataire: string, texte: string, repondAMessageId?: string): Promise<string> {
  if (cfg.dryRun) {
    journal.info("[TEST] Message WhatsApp simulé vers " + destinataire + " : " + texte);
    return "dryrun-wa";
  }
  const corps: Record<string, unknown> = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: destinataire,
    type: "text",
    text: { preview_url: false, body: texte },
  };
  if (repondAMessageId) corps.context = { message_id: repondAMessageId };

  let rep: Response;
  try {
    rep = await fetch(urlMessages(cfg), {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + cfg.waToken },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (err) {
    throw new ErreurWhatsApp("API WhatsApp injoignable : " + String(err));
  }
  const brut = await rep.text();
  let json: { messages?: { id?: string }[]; error?: { message?: string; code?: number } } = {};
  try {
    json = JSON.parse(brut);
  } catch {
    /* réponse non JSON */
  }
  if (!rep.ok || json.error) {
    const e = json.error;
    const indice =
      e?.code === 190
        ? " (jeton expiré : les jetons temporaires durent 24 h, créez un jeton permanent)"
        : e?.code === 131047
          ? " (fenêtre de 24 h fermée : seul un modèle de message approuvé peut être envoyé)"
          : e?.code === 131030
            ? " (ce numéro n'est pas dans la liste des destinataires de test de l'app)"
            : "";
    throw new ErreurWhatsApp("WhatsApp a refusé le message : " + (e?.message ?? brut.slice(0, 200)) + indice, e?.code);
  }
  return json.messages?.[0]?.id ?? "";
}
