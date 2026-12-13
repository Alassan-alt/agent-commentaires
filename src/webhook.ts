
// Vérification de signature et lecture des événements du webhook Meta.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Config } from "./config.js";
import type { CommentaireEntrant } from "./types.js";
import { journal } from "./logger.js";

/** Vérifie l'en-tête X-Hub-Signature-256 (HMAC SHA-256 du corps brut avec le secret de l'app). */
export function signatureValide(corpsBrut: Buffer, entete: string | undefined, secret: string): boolean {
  if (!entete || !entete.startsWith("sha256=")) return false;
  const attendu = createHmac("sha256", secret).update(corpsBrut).digest("hex");
  const recu = entete.slice("sha256=".length);
  const a = Buffer.from(attendu, "utf8");
  const b = Buffer.from(recu, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signer(corpsBrut: Buffer | string, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(corpsBrut).digest("hex");
}

type Obj = Record<string, unknown>;
const estObjet = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const chaine = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : typeof v === "number" ? String(v) : undefined);

/**
 * Transforme le JSON du webhook en liste de commentaires à traiter.
 * Les commentaires écrits par la Page / le compte Instagram lui-même sont écartés (anti-boucle),
 * ainsi que les réponses imbriquées (sauf si REPONDRE_AUX_REPONSES=true) et les comptes non configurés.
 */
export function extraireCommentaires(payload: unknown, cfg: Config): CommentaireEntrant[] {
  const resultat: CommentaireEntrant[] = [];
  if (!estObjet(payload) || !Array.isArray(payload.entry)) return resultat;
  const objet = payload.object;

  for (const entree of payload.entry) {
    if (!estObjet(entree)) continue;
    const compteId = chaine(entree.id);
    const changements = Array.isArray(entree.changes) ? entree.changes : [];
    if (!compteId) continue;

    for (const ch of changements) {
      if (!estObjet(ch) || !estObjet(ch.value)) continue;
      const v = ch.value;

      if (objet === "page" && ch.field === "feed") {
        if (!cfg.plateformes.facebook) continue;
        if (v.item !== "comment" || v.verb !== "add") continue;
        if (cfg.fbPageId && compteId !== cfg.fbPageId) {
          journal.warn("Commentaire ignoré : Page " + compteId + " différente de FB_PAGE_ID.");
          continue;
        }
        const commentId = chaine(v.comment_id);
        const texte = chaine(v.message);
        const postId = chaine(v.post_id);
        if (!commentId || !texte || !postId) continue; // ex. commentaire avec photo seulement
        const auteur = estObjet(v.from) ? v.from : {};
        const auteurId = chaine(auteur.id);
        if (auteurId === compteId || (cfg.fbPageId && auteurId === cfg.fbPageId)) continue; // notre propre commentaire
        const parentId = chaine(v.parent_id);
        const estReponse = parentId !== undefined && parentId !== postId;
        if (estReponse && !cfg.repondreAuxReponses) continue;
        resultat.push({ plateforme: "facebook", compteId, commentId, publicationId: postId, parentId, auteurId, auteurNom: chaine(auteur.name), texte });
      } else if (objet === "instagram" && ch.field === "comments") {
        if (!cfg.plateformes.instagram) continue;
        if (cfg.igAccountId && compteId !== cfg.igAccountId) {
          journal.warn("Commentaire ignoré : compte Instagram " + compteId + " différent de IG_ACCOUNT_ID.");
          continue;
        }
        const commentId = chaine(v.id);
        const texte = chaine(v.text);
        if (!commentId || !texte) continue;
        const auteur = estObjet(v.from) ? v.from : {};
        const auteurId = chaine(auteur.id);
        const pseudo = (chaine(auteur.username) ?? "").toLowerCase();
        if (auteurId === compteId || (cfg.igAccountId && auteurId === cfg.igAccountId)) continue; // notre propre commentaire
        if (cfg.igUsername && pseudo === cfg.igUsername) continue;
        const parentId = chaine(v.parent_id);
        if (parentId && !cfg.repondreAuxReponses) continue;
        const media = estObjet(v.media) ? v.media : {};
        resultat.push({ plateforme: "instagram", compteId, commentId, publicationId: chaine(media.id) ?? "", parentId, auteurId, auteurNom: chaine(auteur.username), texte });
      } else if (objet === "whatsapp_business_account" && ch.field === "messages") {
        // Messages WhatsApp reçus d'un client (les « statuses » = accusés de réception de nos propres messages sont ignorés).
        if (!cfg.plateformes.whatsapp) continue;
        const meta = estObjet(v.metadata) ? v.metadata : {};
        const numeroId = chaine(meta.phone_number_id);
        if (cfg.waPhoneNumberId && numeroId !== cfg.waPhoneNumberId) {
          journal.warn("Message WhatsApp ignoré : numéro " + (numeroId ?? "?") + " différent de WHATSAPP_PHONE_NUMBER_ID.");
          continue;
        }
        const monNumero = (chaine(meta.display_phone_number) ?? "").replace(/\D/g, "");
        const contacts = Array.isArray(v.contacts) ? v.contacts.filter(estObjet) : [];
        const messages = Array.isArray(v.messages) ? v.messages : [];
        for (const msg of messages) {
          if (!estObjet(msg)) continue;
          const commentId = chaine(msg.id);
          const de = chaine(msg.from);
          if (!commentId || !de) continue;
          if (monNumero && de.replace(/\D/g, "") === monNumero) continue; // notre propre numéro
          if (msg.type !== "text" || !estObjet(msg.text)) {
            journal.info("Message WhatsApp de type « " + String(msg.type) + " » ignoré (seuls les textes sont traités).");
            continue;
          }
          const texte = chaine(msg.text.body);
          if (!texte) continue;
          const contact = contacts.find((c) => chaine(c.wa_id) === de);
          const profil = contact && estObjet(contact.profile) ? contact.profile : {};
          const horodatage = Number(msg.timestamp);
          const recuLe = Number.isFinite(horodatage) && horodatage > 0 ? new Date(horodatage * 1000).toISOString() : new Date().toISOString();
          resultat.push({ plateforme: "whatsapp", compteId: numeroId ?? compteId, commentId, publicationId: "", auteurId: de, auteurNom: chaine(profil.name) ?? de, texte, destinataire: de, recuLe });
        }
      }
    }
  }
  return resultat;
}
