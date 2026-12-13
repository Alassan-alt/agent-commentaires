
// Cœur de l'agent : file d'attente -> Gemini -> stockage -> (publication automatique si MODE=auto).
import type { Config } from "./config.js";
import { proposerReponse } from "./gemini.js";
import { journal } from "./logger.js";
import { publierReponse } from "./meta.js";
import { Store } from "./store.js";
import type { TikTokClient } from "./tiktok.js";
import type { CommentaireEntrant, Element } from "./types.js";
import { envoyerMessageWhatsApp, FENETRE_MS } from "./whatsapp.js";

const MAX_FILE = 500;
const LONGUEUR_MAX_PUBLICATION = 2000; // Instagram limite les commentaires à 2200 caractères

export class Agent {
  private file: Promise<void> = Promise.resolve();
  private enAttente = 0;
  private publiesAuto: number[] = [];
  private dernierAppel = 0;

  constructor(
    public cfg: Config,
    public store: Store,
    public tiktok?: TikTokClient,
  ) {}

  /** Ajoute un commentaire à traiter (retourne tout de suite ; le traitement se fait en arrière-plan). */
  soumettre(c: CommentaireEntrant): Promise<void> {
    const id = Store.cle(c.plateforme, c.commentId);
    if (this.store.a(id)) {
      journal.debug("Commentaire déjà connu, ignoré : " + id);
      return Promise.resolve();
    }
    if (this.enAttente >= MAX_FILE) {
      journal.error("File d'attente pleine : le commentaire " + id + " est abandonné.");
      return Promise.resolve();
    }
    // WhatsApp : l'historique doit être lu AVANT d'ajouter le message courant.
    const contexte = c.plateforme === "whatsapp" ? this.contexteWhatsApp(c) : [];
    // Réserve la place tout de suite pour éviter les doublons si Meta renvoie l'événement.
    const maintenant = new Date().toISOString();
    const recu = c.recuLe ? Date.parse(c.recuLe) : NaN;
    this.store.ajouter({
      id,
      plateforme: c.plateforme,
      commentId: c.commentId,
      publicationId: c.publicationId,
      auteurId: c.auteurId,
      auteurNom: c.auteurNom,
      texte: c.texte,
      destinataire: c.destinataire,
      fenetreJusqua: c.plateforme === "whatsapp" ? new Date((Number.isFinite(recu) ? recu : Date.now()) + FENETRE_MS).toISOString() : undefined,
      reponseProposee: "",
      statut: "en_attente",
      erreur: "Génération de la réponse en cours…",
      creeLe: maintenant,
      modifieLe: maintenant,
    });
    this.enAttente++;
    const tache = this.file.then(() => this.traiter(id, c, contexte)).finally(() => {
      this.enAttente--;
    });
    this.file = tache.catch(() => undefined);
    return tache;
  }

  /** Derniers échanges avec ce client WhatsApp (messages du client et nos réponses publiées), du plus ancien au plus récent. */
  private contexteWhatsApp(c: CommentaireEntrant): string[] {
    const n = this.cfg.waContexteMessages;
    if (n <= 0 || !c.destinataire) return [];
    const precedents = this.store
      .tous()
      .filter((e) => e.plateforme === "whatsapp" && e.destinataire === c.destinataire)
      .sort((a, b) => a.creeLe.localeCompare(b.creeLe));
    const lignes: string[] = [];
    for (const e of precedents) {
      lignes.push("Client : " + e.texte);
      if (e.statut === "publie" && e.reponseFinale) lignes.push("Nous : " + e.reponseFinale);
    }
    return lignes.slice(-n * 2).slice(-n);
  }

  private async respecterIntervalle(): Promise<void> {
    const attente = this.dernierAppel + this.cfg.geminiIntervalleMs - Date.now();
    if (attente > 0) await new Promise((r) => setTimeout(r, attente));
    this.dernierAppel = Date.now();
  }

  private async traiter(id: string, c: CommentaireEntrant, contexte: string[]): Promise<void> {
    try {
      if (!this.cfg.dryRun) await this.respecterIntervalle();
      const d = await proposerReponse(this.cfg, c, contexte);
      if (d.action === "ignorer") {
        this.store.modifier(id, { statut: "ignore_ia", raisonIA: d.raison ?? "Ignoré par l'IA", erreur: undefined });
        journal.info("Commentaire " + id + " ignoré par l'IA : " + (d.raison ?? ""));
        return;
      }
      this.store.modifier(id, { reponseProposee: d.reponse, raisonIA: d.raison, erreur: undefined });
      journal.info("Réponse proposée pour " + id);
      if (this.cfg.mode === "auto") {
        if (this.limiteAutoAtteinte()) {
          this.store.modifier(id, { erreur: "Limite de publications automatiques par heure atteinte : validez manuellement." });
          journal.warn("Limite AUTO_MAX_PAR_HEURE atteinte ; " + id + " attend votre validation.");
          return;
        }
        const res = await this.publier(id, d.reponse);
        if (!res.ok) journal.error("Publication automatique échouée pour " + id, res.erreur);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      journal.error("Échec du traitement de " + id, msg);
      this.store.modifier(id, { erreur: "L'IA n'a pas pu proposer de réponse : " + msg + " (vous pouvez écrire la réponse vous-même)." });
    }
  }

  private limiteAutoAtteinte(): boolean {
    const uneHeure = Date.now() - 3_600_000;
    this.publiesAuto = this.publiesAuto.filter((t) => t > uneHeure);
    return this.cfg.autoMaxParHeure > 0 && this.publiesAuto.length >= this.cfg.autoMaxParHeure;
  }

  private async envoyer(el: Element, message: string): Promise<void> {
    switch (el.plateforme) {
      case "facebook":
      case "instagram":
        await publierReponse(this.cfg, el.plateforme, el.commentId, message);
        return;
      case "whatsapp":
        if (!el.destinataire) throw new Error("Numéro du client inconnu.");
        if (el.fenetreJusqua && Date.now() > Date.parse(el.fenetreJusqua)) {
          throw new Error("La fenêtre de 24 h est fermée : WhatsApp n'autorise plus de réponse libre à ce message (seul un modèle de message approuvé le permet).");
        }
        await envoyerMessageWhatsApp(this.cfg, el.destinataire, message, el.commentId);
        return;
      case "tiktok":
        if (!this.tiktok) throw new Error("TikTok n'est pas activé.");
        await this.tiktok.repondre(el.publicationId, el.commentId, message);
        return;
    }
  }

  /** Publie la réponse (texte éventuellement modifié par l'utilisateur). */
  async publier(id: string, texte: string): Promise<{ ok: true } | { ok: false; erreur: string }> {
    const el = this.store.get(id);
    if (!el) return { ok: false, erreur: "Commentaire introuvable." };
    if (el.statut === "publie") return { ok: false, erreur: "Déjà publié." };
    const message = texte.trim();
    if (!message) return { ok: false, erreur: "La réponse est vide." };
    if (message.length > LONGUEUR_MAX_PUBLICATION) return { ok: false, erreur: "La réponse est trop longue (maximum " + LONGUEUR_MAX_PUBLICATION + " caractères)." };
    try {
      await this.envoyer(el, message);
      if (this.cfg.mode === "auto") this.publiesAuto.push(Date.now());
      this.store.modifier(id, { statut: "publie", reponseFinale: message, erreur: undefined });
      journal.info("Réponse publiée pour " + id);
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.store.modifier(id, { erreur: msg, reponseProposee: message });
      return { ok: false, erreur: msg };
    }
  }

  ignorer(id: string): Element | undefined {
    const el = this.store.get(id);
    if (!el || el.statut === "publie") return undefined;
    return this.store.modifier(id, { statut: "ignore", erreur: undefined });
  }
}
