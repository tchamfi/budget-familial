// Ventes de maisons DVF (Demandes de valeurs foncières géolocalisées, DGFiP et Etalab, data.gouv.fr).
// Calculs sans accès réseau, utilisés par app/api/dvf/route.js.
//
// Le jeu publie un fichier par année, ou par semestre pour la première et la dernière période
// (en novembre 2026 : juillet 2021 à juin 2026). Les ventes plus anciennes ne sont plus publiées.
// Le « fichier unique » n'est pas servi par l'API tabulaire, on l'ignore.

export const DATASET_DVF = "5cc1b94a634f4165e96436c1";

// Repli si la liste des ressources ne répond pas. Identifiants relevés le 28/11/2026.
export const RESSOURCES_CONNUES = [
  { id: "57ec266f-be5f-4daf-a9ce-b3af60391708", titre: "DVF 2021 (2nd semestre)" },
  { id: "8e32f824-9382-40b3-b0f5-3997aa4c4351", titre: "DVF 2022" },
  { id: "c7cc1608-2e27-4754-8f59-54391ef363c6", titre: "DVF 2023" },
  { id: "e7421d40-c719-459c-a942-38d3a0a23fdf", titre: "DVF 2024" },
  { id: "b3a0c6d2-2a5a-45a3-81a8-9e860caf5e14", titre: "DVF 2025" },
  { id: "4fa87df4-ac08-447f-8460-2daed16c2cfb", titre: "DVF 2026 (1er semestre)" },
];

// Prix au m² retenus pour les médianes : hors ventes symboliques ou aberrantes.
export const PRIX_M2_MIN = 1000;
export const PRIX_M2_MAX = 20000;

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// « DVF 2025 » couvre l'année, « DVF 2026 (1er semestre) » janvier à juin, « DVF 2021 (2nd semestre) » juillet à décembre.
export function periodeRessource(titre) {
  const m = /^DVF (\d{4})(?: \((1er|2nd|2e|second) semestre\))?$/i.exec(String(titre || "").trim());
  if (!m) return null;
  const annee = m[1];
  if (!m[2]) return { annee, debut: `${annee}-01-01`, fin: `${annee}-12-31`, semestre: null };
  if (m[2].toLowerCase() === "1er") return { annee, debut: `${annee}-01-01`, fin: `${annee}-06-30`, semestre: 1 };
  return { annee, debut: `${annee}-07-01`, fin: `${annee}-12-31`, semestre: 2 };
}

// Ressources annuelles ou semestrielles lisibles sur l'API tabulaire, de la plus ancienne à la plus récente.
// Une ressource n'y répond que si data.gouv.fr l'a analysée (clé analysis:parsing:parsing_table).
// Si une année existe en entier et par semestre, le fichier annuel l'emporte pour ne pas compter deux fois.
export function lireRessources(json) {
  const liste = [];
  for (const r of json?.data || []) {
    if (!r?.id || r.type !== "main" || !r.extras?.["analysis:parsing:parsing_table"]) continue;
    const p = periodeRessource(r.title);
    if (p) liste.push({ id: r.id, titre: r.title.trim(), ...p });
  }
  const anneesEntieres = new Set(liste.filter((r) => r.semestre === null).map((r) => r.annee));
  return liste
    .filter((r) => r.semestre === null || !anneesEntieres.has(r.annee))
    .sort((a, b) => a.debut.localeCompare(b.debut));
}

export function ressourcesDeRepli() {
  return RESSOURCES_CONNUES.map((r) => ({ ...r, ...periodeRessource(r.titre) }));
}

export function moisAnnee(iso) {
  const [a, m] = String(iso).split("-");
  return `${MOIS[Number(m) - 1]} ${a}`;
}

export function textePeriode(debut, fin) {
  return debut && fin ? `de ${moisAnnee(debut)} à ${moisAnnee(fin)}` : "";
}

// Premier jour de la fenêtre de 24 mois qui se termine le jour « fin » (2026-06-30 donne 2024-07-01).
export function debutFenetre24Mois(fin) {
  const d = new Date(`${fin}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  d.setUTCFullYear(d.getUTCFullYear() - 2);
  return d.toISOString().slice(0, 10);
}

// Noms de voie DVF : majuscules sans accents, type abrégé (AV, ALL, VLA), tirets et apostrophes
// tantôt gardés (CHARLES-GUSTAVE, L'HERMINIER), tantôt non (JEAN JAURES), SAINT écrit ST.
// On cherche donc le mot le plus long de la saisie, puis on garde les voies qui contiennent tous ses mots utiles.
const MOTS_IGNORES = new Set([
  "RUE", "AVENUE", "AV", "BOULEVARD", "BD", "IMPASSE", "IMP", "ALLEE", "ALL", "CHEMIN", "CHE", "PLACE", "PL",
  "VILLA", "VLA", "SQUARE", "SQ", "PASSAGE", "PAS", "ROUTE", "RTE", "QUAI", "SENTE", "SENTIER", "COURS", "CRS",
  "RESIDENCE", "RES", "CITE", "HAMEAU", "CLOS", "VOIE", "PROMENADE", "PARC", "LOTISSEMENT",
  "SAINT", "SAINTE", "ST", "STE", "DE", "DU", "DES", "LA", "LE", "LES", "L", "D", "ET", "AUX", "AU", "A",
]);

export const normaliserVoie = (s) =>
  String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[-'’.,]/g, " ").replace(/\s+/g, " ").trim();

export function motsRue(saisie) {
  const propre = normaliserVoie(saisie);
  const mots = propre.split(" ").filter((m) => m.length > 1 && !MOTS_IGNORES.has(m));
  if (!mots.length) return { filtre: propre, mots: [] };
  const filtre = mots.reduce((a, b) => (b.length > a.length ? b : a));
  return { filtre, mots };
}

export function voieCorrespond(voie, mots) {
  if (!mots?.length) return true;
  const v = ` ${normaliserVoie(voie)}`;
  return mots.every((m) => v.includes(` ${m}`));
}

const nombre = (v) => {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

// Une vente (id_mutation) occupe une ligne par maison et par nature de terrain (sols, jardins…).
// On regroupe ces lignes : une maison est reconnue à sa surface et à son nombre de pièces,
// le terrain additionne chaque couple parcelle et nature une seule fois.
// Une vente de plusieurs maisons garde son prix global : elle reste dans la liste, hors médianes.
export function regrouperVentes(lignes, { communeNom } = {}) {
  const groupes = new Map();
  for (const l of lignes || []) {
    if (!l?.id_mutation) continue;
    let g = groupes.get(l.id_mutation);
    if (!g) {
      g = { l, maisons: new Map(), terrains: new Map() };
      groupes.set(l.id_mutation, g);
    }
    const surface = nombre(l.surface_reelle_bati);
    const pieces = parseInt(l.nombre_pieces_principales, 10) || null;
    if (surface > 0) g.maisons.set(`${surface}|${pieces ?? ""}`, { surface, pieces });
    const terrain = nombre(l.surface_terrain);
    if (terrain > 0) g.terrains.set(`${l.id_parcelle ?? ""}|${l.nature_culture ?? ""}`, terrain);
  }
  const ventes = [];
  for (const [id, { l, maisons, terrains }] of groupes) {
    const prix = Math.round(nombre(l.valeur_fonciere) || 0);
    const liste = [...maisons.values()];
    if (!liste.length || prix <= 10000) continue;
    const surface = liste.reduce((s, m) => s + m.surface, 0);
    const terrain = [...terrains.values()].reduce((s, t) => s + t, 0);
    const pieces = liste.reduce((s, m) => s + (m.pieces || 0), 0);
    ventes.push({
      id,
      date: l.date_mutation,
      adresse: [l.adresse_numero, l.adresse_suffixe, l.adresse_nom_voie].filter((v) => v != null && v !== "").join(" "),
      prix,
      surface,
      pieces: pieces || null,
      terrain: terrain || null,
      maisons: liste.length,
      prixM2: Math.round(prix / surface),
      lat: nombre(l.latitude),
      lng: nombre(l.longitude),
      commune: l.nom_commune || communeNom || l.code_commune || "",
      source: `DVF data.gouv.fr ${String(l.date_mutation || "").slice(0, 4)}`,
    });
  }
  return ventes.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.id.localeCompare(a.id));
}

// Vente retenue pour une médiane : une seule maison et un prix au m² plausible.
export const prixFiable = (v) => v.maisons === 1 && v.prixM2 >= PRIX_M2_MIN && v.prixM2 <= PRIX_M2_MAX;

export function mediane(valeurs) {
  if (!valeurs.length) return null;
  const t = [...valeurs].sort((a, b) => a - b);
  const mid = Math.floor(t.length / 2);
  return t.length % 2 ? Math.round(t[mid]) : Math.round((t[mid - 1] + t[mid]) / 2);
}

export function medianePrixM2(ventes, { depuis } = {}) {
  const retenues = ventes.filter((v) => prixFiable(v) && (!depuis || v.date >= depuis));
  return { prixM2: mediane(retenues.map((v) => v.prixM2)), nb: retenues.length };
}

// Médiane par année civile. Une année couverte par un seul semestre est signalée comme partielle.
export function evolutionParAnnee(ventes, ressources) {
  const partielles = new Map();
  for (const r of ressources || []) {
    if (r.semestre) partielles.set(r.annee, r.semestre === 1 ? "janvier à juin" : "juillet à décembre");
  }
  const parAnnee = new Map();
  for (const v of ventes) {
    const a = String(v.date || "").slice(0, 4);
    if (!a) continue;
    if (!parAnnee.has(a)) parAnnee.set(a, []);
    parAnnee.get(a).push(v);
  }
  return [...parAnnee.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([year, liste]) => {
      const m = medianePrixM2(liste);
      return { year, nb: liste.length, nbPrix: m.nb, prixM2Median: m.prixM2, partiel: partielles.get(year) || null };
    });
}
