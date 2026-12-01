// Étiquettes des opérations (salaire, charge, quotidien...) et bilans par période.
// Fonctions pures, sans React : l'onglet Opérations et l'assistant IA s'en servent.
// Les opérations arrivent analysées par lib/flux.js (champ nature).
import { posteCourt } from "./postes";

const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

// Nos salaires, repérés par le libellé du virement reçu (décidé avec Lionel le 29 novembre 2026).
// Finary les range dans « Revenus » sans sous-catégorie (HIWAY en « Transfert », mais en entrée sur le compte courant) :
// le site les étiquette « Salaire ». EPSA et HIWAY sont les employeurs de Lionel en portage et en mission (ajoutés le 1er décembre 2026).
export const SALAIRES = [
  { recherche: "RENNER ENERGIES", personne: "Ophélie" },
  { recherche: "PORTAD", personne: "Lionel" },
  { recherche: "EPSA", personne: "Lionel" },
  { recherche: "HIWAY", personne: "Lionel" },
];

export function salaireDe(t) {
  if (!(t.montant > 0) || t.nature !== "entrees") return null;
  const l = norm(t.libelle);
  return SALAIRES.find((s) => l.includes(s.recherche)) || null;
}

// Familles d'étiquettes, dans l'ordre d'affichage. « Sorties » regroupe quotidien et charges.
export const FAMILLES = [
  { k: "salaire", label: "Salaires", un: "Salaire" },
  { k: "revenu", label: "Autres entrées", un: "Autre entrée" },
  { k: "quotidien", label: "Quotidien", un: "Quotidien" },
  { k: "charges", label: "Charges", un: "Charge" },
  { k: "epargne", label: "Mis de côté", un: "Mis de côté" },
  { k: "invest", label: "Investissements", un: "Investissement" },
  { k: "courant", label: "Entre comptes courants", un: "Entre comptes courants" },
  { k: "interne", label: "Entre vos comptes", un: "Entre vos comptes" },
];
export const FILTRES = [
  ["tout", "Tout", null],
  ["sorties", "Sorties", ["quotidien", "charges"]],
  ["quotidien", "Quotidien", ["quotidien"]],
  ["charges", "Charges", ["charges"]],
  ["salaire", "Salaires", ["salaire"]],
  ["revenu", "Autres entrées", ["revenu"]],
  ["epargne", "Mis de côté", ["epargne"]],
  ["invest", "Investissements", ["invest"]],
  ["courant", "Entre comptes courants", ["courant"]],
  ["interne", "Entre vos comptes", ["interne"]],
];

export function famille(t) {
  if (t.nature === "entrees") return salaireDe(t) ? "salaire" : "revenu";
  if (t.nature === "interne" && t.virementCourant) return "courant";
  return t.nature || "interne";
}

// Étiquette affichée sur l'opération. Les charges gardent leur poste (Électricité, Prêt...) :
// le filtre « Charges » les prend toutes.
export function etiquette(t) {
  const f = famille(t);
  if (f === "salaire") return "Salaire";
  if (f === "epargne") return "Mis de côté";
  if (f === "interne") return "Entre vos comptes";
  if (f === "invest") return "Investissement";
  if (f === "courant") return "Entre comptes courants";
  return posteCourt(t);
}

// Étiquette fine, pour les filtres et le détail du bilan : les salaires s'y séparent par personne.
export function etiquetteFine(t) {
  return famille(t) === "salaire" ? `Salaire ${salaireDe(t).personne}` : etiquette(t);
}

// Montant compté dans le bilan : les entrées en positif, les sorties en positif aussi.
// « Mis de côté » ne compte que les versements des comptes courants vers l'épargne : les retraits ne sont pas déduits.
export function valeur(t) {
  const f = famille(t);
  if (f === "salaire" || f === "revenu") return t.montant;
  if (f === "interne" || f === "courant") return 0;
  return -t.montant;
}

export function sommes(rows) {
  const s = { salaire: 0, revenu: 0, quotidien: 0, charges: 0, epargne: 0, invest: 0, courant: 0, n: { salaire: 0, revenu: 0, quotidien: 0, charges: 0, epargne: 0, invest: 0, courant: 0, interne: 0 } };
  for (const t of rows) {
    const f = famille(t);
    s.n[f] = (s.n[f] || 0) + 1;
    if (f !== "interne" && f !== "courant") s[f] += valeur(t);
  }
  s.entrees = s.salaire + s.revenu;
  s.sorties = s.quotidien + s.charges;
  return s;
}

// Détail d'une famille par étiquette fine, du plus gros au plus petit.
export function parEtiquette(rows, fam) {
  const m = new Map();
  for (const t of rows) {
    if (famille(t) !== fam) continue;
    const k = etiquetteFine(t);
    if (!m.has(k)) m.set(k, { k, total: 0, n: 0 });
    const g = m.get(k);
    g.total += valeur(t);
    g.n += 1;
  }
  return [...m.values()].sort((a, b) => b.total - a.total);
}

// ─── Dates ───────────────────────────────────────────────────────────────────
export const ajouterJours = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const moisDe = (iso) => iso.slice(0, 7);
export const ajouterMois = (mois, n) => {
  const [a, m] = mois.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
};
export const premierJour = (mois) => `${mois}-01`;
export const dernierJour = (mois) => ajouterJours(premierJour(ajouterMois(mois, 1)), -1);
const MOIS_L = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export const nomMois = (mois, court = false) => (court ? MOIS_C : MOIS_L)[Number(mois.slice(5, 7)) - 1];
export const jourMois = (iso) => {
  const j = Number(iso.slice(8, 10));
  return `${j === 1 ? "1er" : j} ${MOIS_C[Number(iso.slice(5, 7)) - 1]}`;
};
export const libelleSemaine = (w) => {
  const f = ajouterJours(w, 6);
  return moisDe(w) === moisDe(f) ? `${jourMois(w).replace(/ \S+$/, "")} au ${jourMois(f)}` : `${jourMois(w)} au ${jourMois(f)}`;
};

// Étendue des données : première opération, dernière semaine recopiée et son samedi.
export function etendue(rows) {
  const semaines = [...new Set(rows.map((t) => t.semaine).filter(Boolean))].sort();
  if (!semaines.length) return null;
  const debut = rows.reduce((m, t) => (t.date && t.date < m ? t.date : m), "9999-12-31");
  const derniere = semaines[semaines.length - 1];
  return { debut: debut < semaines[0] ? debut : semaines[0], semaines, derniere, fin: ajouterJours(derniere, 6) };
}

// Mois complet le plus récent : celui qui finit au plus tard au samedi des données.
export function moisComplet(fin) {
  return ajouterMois(moisDe(ajouterJours(fin, 1)), -1);
}

// Une période : semaine (cle = dimanche), mois (cle = AAAA-MM), 6 ou 12 derniers mois complets.
export function periode(type, cle, e) {
  if (!e) return null;
  if (type === "semaine") {
    const w = e.semaines.includes(cle) ? cle : e.derniere;
    return { type, cle: w, du: w, au: ajouterJours(w, 6), label: `Semaine du ${libelleSemaine(w)}`, court: libelleSemaine(w) };
  }
  if (type === "mois") {
    const mois = cle || moisDe(e.fin);
    const au = dernierJour(mois);
    const enCours = au > e.fin;
    const nom = nomMois(mois);
    return { type, cle: mois, du: premierJour(mois), au: enCours ? e.fin : au, enCours, label: `${nom[0].toUpperCase()}${nom.slice(1)} ${mois.slice(0, 4)}${enCours ? `, au ${jourMois(e.fin)}` : ""}`, court: `${nom} ${mois.slice(0, 4)}` };
  }
  const n = type === "6m" ? 6 : 12;
  const finM = moisComplet(e.fin);
  const debM = ajouterMois(finM, 1 - n);
  return { type, cle: type, du: premierJour(debM), au: dernierJour(finM), mois: n, label: `${n} derniers mois, de ${nomMois(debM)} ${debM.slice(0, 4)} à ${nomMois(finM)} ${finM.slice(0, 4)}`, court: `${n} mois` };
}

// Partie d'une période couverte par les opérations recopiées.
export function couverture(p, e) {
  if (!p || !e) return null;
  const du = p.du < e.debut ? e.debut : p.du;
  const au = p.au > e.fin ? e.fin : p.au;
  if (du > au) return { vide: true, partiel: true, du, au };
  return { vide: false, partiel: du > p.du, du, au };
}

export const dans = (t, du, au) => t.date >= du && t.date <= au;

// Série pour la courbe : 12 semaines jusqu'à la dernière, ou 12 mois jusqu'au mois en cours.
export function serie(rows, e, pas) {
  if (!e) return [];
  const out = [];
  if (pas === "semaine") {
    for (let i = 11; i >= 0; i--) {
      const w = ajouterJours(e.derniere, -7 * i);
      if (ajouterJours(w, 6) < e.debut) continue;
      out.push({ cle: w, du: w, au: ajouterJours(w, 6), court: jourMois(w), partiel: w < e.debut });
    }
  } else {
    const dernier = moisDe(e.fin);
    for (let i = 11; i >= 0; i--) {
      const m = ajouterMois(dernier, -i);
      if (dernierJour(m) < e.debut) continue;
      out.push({ cle: m, du: premierJour(m), au: dernierJour(m) > e.fin ? e.fin : dernierJour(m), court: nomMois(m, true), enCours: dernierJour(m) > e.fin, partiel: premierJour(m) < e.debut });
    }
  }
  return out.map((p) => ({ ...p, ...sommes(rows.filter((t) => dans(t, p.du, p.au))) }));
}

// Nombre de mois (fractions comprises) couverts entre deux dates : sert aux moyennes mensuelles.
export function moisCouverts(du, au) {
  const jours = (new Date(`${au}T12:00:00Z`) - new Date(`${du}T12:00:00Z`)) / 86400000 + 1;
  return jours / 30.44;
}
