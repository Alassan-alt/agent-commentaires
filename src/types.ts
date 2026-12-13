
export type Plateforme = "facebook" | "instagram" | "tiktok" | "whatsapp";

export const NOMS_PLATEFORMES: Record<Plateforme, string> = {
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  whatsapp: "WhatsApp",
};

/** Un commentaire (ou message WhatsApp) reçu, normalisé. */
export interface CommentaireEntrant {
  plateforme: Plateforme;
  compteId: string; // Page Facebook, compte Instagram, compte TikTok ou numéro WhatsApp qui reçoit
  commentId: string; // id du commentaire, ou id du message WhatsApp (wamid)
  publicationId: string; // id du post (Facebook), du média (Instagram), de la vidéo (TikTok) ; vide pour WhatsApp
  parentId?: string;
  auteurId?: string;
  auteurNom?: string;
  texte: string;
  /** WhatsApp : numéro (wa_id) du client à qui répondre. */
  destinataire?: string;
  /** WhatsApp : date de réception du message (ISO) ; la réponse libre n'est possible que 24 h après. */
  recuLe?: string;
}

export type Statut = "en_attente" | "publie" | "ignore" | "ignore_ia";

/** Un commentaire enregistré dans le fichier local. */
export interface Element {
  id: string; // « facebook:123 », « instagram:456 », « tiktok:789 », « whatsapp:wamid... »
  plateforme: Plateforme;
  commentId: string;
  publicationId: string;
  auteurId?: string;
  auteurNom?: string;
  texte: string;
  destinataire?: string;
  fenetreJusqua?: string; // WhatsApp : fin de la fenêtre de 24 h (ISO)
  reponseProposee: string;
  reponseFinale?: string;
  statut: Statut;
  raisonIA?: string;
  erreur?: string;
  creeLe: string;
  modifieLe: string;
}
