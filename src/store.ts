
// Stockage local très simple : un fichier JSON (écriture atomique).
import { mkdirSync, readFileSync, renameSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import { journal } from "./logger.js";
import type { Element, Statut } from "./types.js";

const MAX_ELEMENTS = 5000;

export class Store {
  private elements = new Map<string, Element>();
  private ecriture: Promise<void> = Promise.resolve();

  constructor(private fichier: string) {
    this.charger();
  }

  private charger(): void {
    const complet = path.resolve(this.fichier);
    mkdirSync(path.dirname(complet), { recursive: true });
    if (!existsSync(complet)) return;
    try {
      const liste = JSON.parse(readFileSync(complet, "utf8")) as Element[];
      for (const e of liste) this.elements.set(e.id, e);
      journal.info("Fichier de données chargé : " + liste.length + " commentaire(s).");
    } catch (err) {
      const sauvegarde = complet + ".corrompu-" + Date.now();
      renameSync(complet, sauvegarde);
      journal.error("Le fichier de données était illisible ; il a été mis de côté ici : " + sauvegarde, String(err));
    }
  }

  private sauvegarder(): void {
    // Garde au plus MAX_ELEMENTS éléments : on supprime d'abord les plus anciens déjà traités.
    if (this.elements.size > MAX_ELEMENTS) {
      const traites = [...this.elements.values()]
        .filter((e) => e.statut !== "en_attente")
        .sort((a, b) => a.modifieLe.localeCompare(b.modifieLe));
      for (const e of traites) {
        if (this.elements.size <= MAX_ELEMENTS) break;
        this.elements.delete(e.id);
      }
    }
    const complet = path.resolve(this.fichier);
    const contenu = JSON.stringify([...this.elements.values()], null, 2);
    this.ecriture = this.ecriture
      .then(() => {
        const tmp = complet + ".tmp";
        writeFileSync(tmp, contenu, "utf8");
        renameSync(tmp, complet);
      })
      .catch((err) => journal.error("Impossible d'écrire le fichier de données", String(err)));
  }

  /** Attend la fin des écritures en cours (utile pour les tests et l'arrêt du serveur). */
  async vider(): Promise<void> {
    await this.ecriture;
  }

  static cle(plateforme: string, commentId: string): string {
    return plateforme + ":" + commentId;
  }

  a(id: string): boolean {
    return this.elements.has(id);
  }

  get(id: string): Element | undefined {
    return this.elements.get(id);
  }

  ajouter(e: Element): void {
    this.elements.set(e.id, e);
    this.sauvegarder();
  }

  modifier(id: string, patch: Partial<Element>): Element | undefined {
    const actuel = this.elements.get(id);
    if (!actuel) return undefined;
    const suivant: Element = { ...actuel, ...patch, modifieLe: new Date().toISOString() };
    this.elements.set(id, suivant);
    this.sauvegarder();
    return suivant;
  }

  parStatut(statut: Statut): Element[] {
    return [...this.elements.values()].filter((e) => e.statut === statut);
  }

  tous(): Element[] {
    return [...this.elements.values()];
  }
}
