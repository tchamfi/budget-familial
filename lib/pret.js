// Prêt immobilier : le tableau d'amortissement de la Caisse d'Epargne, reconstruit à l'identique.
// Source : tableau prévisionnel du 7 décembre 2018, prêt PRIMO+ n° 5663126. Les 300 lignes
// recalculées ici donnent au centime près celles du PDF de la banque (vérifié le 1er décembre 2026).
// Fonctions pures, sans React : l'onglet Patrimoine, le simulateur immobilier et l'assistant IA s'en servent.
import { lireTitulaires } from "./comptes";

export const PRET = {
  banque: "Caisse d'Epargne",
  numero: "5663126",
  montant: 417833.33,
  taux: 1.6, // % par an, fixe
  duree: 300, // mensualités
  mensualite: 1690.77, // hors assurance
  // Première échéance le 5 juin 2019. L'acte a été signé le 28 février 2019 et l'argent des travaux
  // débloqué ensuite. La banque déclare 305 mois depuis l'offre du 18 décembre 2018 : dernière échéance en mai 2044.
  premiere: "2019-06",
  jour: 5,
};

// Assurance emprunteur : deux contrats Kereis France, prélevés vers le 1er du mois sur le compte commun.
// Les relevés bancaires remontent à février 2026 : avant, l'assurance n'est pas connue.
export const ASSURANCE_CONNUE_DEPUIS = "2026-02";
export const ASSURANCES = [
  { personne: "Ophélie", mensuel: 51.46, debut: "2026-02" },
  // Premier prélèvement de 145,68 € en mars 2026, puis 48,34 € par mois.
  { personne: "Lionel", mensuel: 48.34, debut: "2026-03", premier: 145.68 },
];
export const assuranceMensuelle = () => Math.round(ASSURANCES.reduce((s, a) => s + a.mensuel, 0) * 100) / 100;

// ─── Dates ───────────────────────────────────────────────────────────────────
export const ajouterMois = (mois, n) => {
  const [a, m] = mois.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const ecart = (de, a) => {
  const [a1, m1] = de.split("-").map(Number);
  const [a2, m2] = a.split("-").map(Number);
  return (a2 - a1) * 12 + (m2 - m1);
};
export const moisEcheance = (n) => ajouterMois(PRET.premiere, n - 1);
export const dateEcheance = (n) => `${moisEcheance(n)}-${String(PRET.jour).padStart(2, "0")}`;
export const moisFin = () => moisEcheance(PRET.duree);

// Nombre d'échéances prélevées à une date (AAAA-MM-JJ), de 0 à 300.
export function rangAu(iso) {
  const k = ecart(PRET.premiere, iso.slice(0, 7)) + (Number(iso.slice(8, 10)) >= PRET.jour ? 1 : 0);
  return Math.max(0, Math.min(PRET.duree, k));
}
export const aujourdHui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

// ─── Tableau ─────────────────────────────────────────────────────────────────
// Calcul en centimes, comme la banque : intérêts du mois arrondis au centime sur le capital restant,
// le reste de la mensualité rembourse le capital. La dernière échéance solde le capital, ses intérêts complètent la mensualité.
let cache = null;
export function tableau() {
  if (cache) return cache;
  const t = PRET.taux / 100 / 12;
  const m = Math.round(PRET.mensualite * 100);
  let crd = Math.round(PRET.montant * 100);
  let capCumul = 0;
  let intCumul = 0;
  const rows = [];
  for (let n = 1; n <= PRET.duree; n++) {
    let i = Math.round(crd * t);
    let c = m - i;
    if (n === PRET.duree) {
      c = crd;
      i = m - c;
    }
    crd -= c;
    capCumul += c;
    intCumul += i;
    rows.push({ n, mois: moisEcheance(n), date: dateEcheance(n), echeance: m / 100, capital: c / 100, interets: i / 100, crd: crd / 100, capCumul: capCumul / 100, intCumul: intCumul / 100 });
  }
  cache = rows;
  return rows;
}
export const totalInterets = () => tableau()[PRET.duree - 1].intCumul;

// ─── Assurance ───────────────────────────────────────────────────────────────
// Montant prélevé un mois donné : null avant les premiers relevés, le tarif actuel ensuite.
export function assuranceDuMois(mois) {
  if (mois < ASSURANCE_CONNUE_DEPUIS || mois > moisFin()) return mois > moisFin() ? 0 : null;
  const x = ASSURANCES.reduce((s, a) => (mois < a.debut ? s : s + (mois === a.debut && a.premier != null ? a.premier : a.mensuel)), 0);
  return Math.round(x * 100) / 100;
}
// Assurance payée jusqu'au mois inclus, et restant à payer après ce mois. Seuls les mois connus comptent.
export function assuranceCumul(mois) {
  let paye = 0;
  for (let k = ASSURANCE_CONNUE_DEPUIS; k <= mois && k <= moisFin(); k = ajouterMois(k, 1)) paye += assuranceDuMois(k) || 0;
  let reste = 0;
  const debut = ajouterMois(mois, 1) > ASSURANCE_CONNUE_DEPUIS ? ajouterMois(mois, 1) : ASSURANCE_CONNUE_DEPUIS;
  for (let k = debut; k <= moisFin(); k = ajouterMois(k, 1)) reste += assuranceDuMois(k) || 0;
  return { paye: Math.round(paye * 100) / 100, reste: Math.round(reste * 100) / 100, connuAvant: mois >= ASSURANCE_CONNUE_DEPUIS };
}

// ─── État du prêt après n échéances ─────────────────────────────────────────
export function etat(n) {
  const rows = tableau();
  const k = Math.max(0, Math.min(PRET.duree, n));
  const r = k > 0 ? rows[k - 1] : null;
  const crd = r ? r.crd : PRET.montant;
  const capRemb = r ? r.capCumul : 0;
  const intPayes = r ? r.intCumul : 0;
  const mois = r ? r.mois : ajouterMois(PRET.premiere, -1);
  const ass = assuranceCumul(mois);
  return {
    n: k,
    ligne: r,
    suivante: k < PRET.duree ? rows[k] : null,
    mois,
    date: r ? r.date : null,
    crd,
    capRemb,
    partRemb: capRemb / PRET.montant,
    intPayes,
    intRestants: Math.round((totalInterets() - intPayes) * 100) / 100,
    echPayees: k,
    echRestantes: PRET.duree - k,
    assPayee: ass.paye,
    assRestante: ass.reste,
    assMois: r ? assuranceDuMois(r.mois) : null,
    // Indemnités de remboursement anticipé en cas de vente : au plus 6 mois d'intérêts au taux du prêt
    // sur le capital remboursé, et au plus 3 % du capital restant dû (article R313-25 du Code de la consommation).
    iraMax: Math.round(Math.min(crd * 0.03, (crd * PRET.taux) / 100 / 2)),
  };
}

// Première échéance après laquelle la moitié du capital est remboursée.
export function rangMoitie() {
  return tableau().find((r) => r.crd <= PRET.montant / 2)?.n ?? null;
}

// Une ligne par année civile, avec ses mois.
export function parAnnee() {
  const m = new Map();
  for (const r of tableau()) {
    const a = r.mois.slice(0, 4);
    if (!m.has(a)) m.set(a, { annee: a, lignes: [], capital: 0, interets: 0, assurance: 0, assuranceInconnue: false });
    const g = m.get(a);
    g.lignes.push(r);
    g.capital += r.capital;
    g.interets += r.interets;
    const ass = assuranceDuMois(r.mois);
    if (ass == null) g.assuranceInconnue = true;
    else g.assurance += ass;
  }
  return [...m.values()].map((g) => ({ ...g, capital: Math.round(g.capital * 100) / 100, interets: Math.round(g.interets * 100) / 100, assurance: Math.round(g.assurance * 100) / 100, crdFin: g.lignes[g.lignes.length - 1].crd, du: g.lignes[0].n, au: g.lignes[g.lignes.length - 1].n }));
}

// ─── Finary remplacé par la banque ──────────────────────────────────────────
// Finary refait le calcul du prêt à sa façon : 417 833 € sur 305 mois depuis l'offre du 18 décembre 2018,
// avec une mensualité recalculée et une échéance le 5 de chaque mois depuis décembre 2018. Cette formule
// redonne au centime son chiffre de novembre 2026 (304 118,92 €). Elle sert seulement à retirer le chiffre
// de Finary des points passés de la courbe du patrimoine, pour y mettre celui de la banque.
export function crdFinary(iso) {
  const P = 417833;
  const t = PRET.taux / 100 / 12;
  const n = 305;
  const m = (P * t) / (1 - (1 + t) ** -n);
  const k = Math.max(0, Math.min(n, ecart("2018-11", iso.slice(0, 7)) - (Number(iso.slice(8, 10)) >= PRET.jour ? 0 : 1)));
  return Math.round((P * (1 + t) ** k - (m * ((1 + t) ** k - 1)) / t) * 100) / 100;
}

const r2 = (x) => Math.round(x * 100) / 100;
export const crdAu = (iso) => etat(rangAu(iso)).crd;

// Données Finary avec le capital restant dû de la banque à la place de celui de Finary :
// compte du prêt, dettes et patrimoine net de chaque relevé (foyer et titulaires du prêt, selon leur part),
// courbe du patrimoine sur 12 mois et fiche du prêt. Chaque relevé prend la dernière échéance prélevée
// à sa date, le compte du prêt celle du dernier relevé : le chiffre change chaque mois, à la synchro
// qui suit le 5. Tout le site lit ces données corrigées.
export function alignerSurBanque(d, iso = aujourdHui()) {
  if (!d || !Array.isArray(d.comptes)) return d;
  const i = d.comptes.findIndex((c) => c.type === "loan" && String(c.nom || "").includes(PRET.numero));
  if (i < 0) return d;
  const pretC = d.comptes[i];
  const parts = lireTitulaires(pretC.titulaires);
  const autres = d.comptes.reduce((s, c, j) => (j !== i && (c.type === "loan" || c.type === "credit") ? s + (c.solde_eur || 0) : s), 0);
  const patrimoine = d.patrimoine || [];
  const dates = [...new Set(patrimoine.map((r) => r.date).filter(Boolean))].sort();
  const derniere = dates[dates.length - 1];
  const dettesFoyer = new Map(patrimoine.filter((r) => r.personne === "Foyer" && r.dettes != null).map((r) => [r.date, r.dettes]));
  const ref = derniere || iso;
  // Écart à ajouter aux dettes à la date D : chiffre de la banque moins chiffre de Finary.
  const ecartAu = (D) => {
    const f = dettesFoyer.has(D) ? dettesFoyer.get(D) - autres : crdFinary(D);
    return r2(crdAu(D) - f);
  };
  const part = (p) => (p === "Foyer" ? 1 : parts.find((o) => o.name === p)?.share || 0);
  const crd = crdAu(ref);
  return {
    ...d,
    comptes: d.comptes.map((c, j) => (j === i ? { ...c, solde: crd, solde_eur: crd, solde_finary: c.solde_eur } : c)),
    patrimoine: patrimoine.map((r) => {
      const s = part(r.personne);
      if (!s || !r.date) return r;
      const x = ecartAu(r.date) * s;
      return { ...r, dettes: r.dettes != null ? r2(r.dettes + x) : r.dettes, net: r.net != null ? r2(r.net - x) : r.net };
    }),
    historique: (d.historique || []).map((p) => (p.date && p.net != null ? { ...p, net: r2(p.net - ecartAu(p.date)) } : p)),
    pret: (d.pret || []).map((p) => ({ ...p, capital_restant: crd, capital_restant_finary: p.capital_restant, duree_mois: PRET.duree, mensualite: PRET.mensualite, debut: dateEcheance(1), fin: dateEcheance(PRET.duree) })),
    pretBanque: { crd, finary: pretC.solde_eur, date: etat(rangAu(ref)).date, releve: ref },
  };
}

// Résumé texte pour l'assistant IA.
export function contextePret(iso = aujourdHui()) {
  const e = etat(rangAu(iso));
  const f = (x) => `${Math.round(x).toLocaleString("fr-FR")} €`;
  const c = (x) => `${x.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const fin = moisFin();
  const am = assuranceMensuelle();
  return `Prêt immobilier (tableau d'amortissement de la ${PRET.banque}, prêt n° ${PRET.numero}) : ${f(PRET.montant)} empruntés à ${PRET.taux.toLocaleString("fr-FR")} % fixe sur ${PRET.duree} mois, mensualité ${c(PRET.mensualite)} hors assurance, première échéance le 5 juin 2019, dernière le 5 ${MOIS[Number(fin.slice(5, 7)) - 1]} ${fin.slice(0, 4)}. Au ${iso} : ${e.echPayees} échéances payées sur ${PRET.duree}, capital restant dû ${f(e.crd)}, capital remboursé ${f(e.capRemb)} (${Math.round(e.partRemb * 100)} %), intérêts payés ${f(e.intPayes)}, intérêts restants ${f(e.intRestants)}, coût total des intérêts ${f(totalInterets())}. Assurance emprunteur Kereis : ${c(am)} par mois (${ASSURANCES.map((a) => `${a.personne} ${c(a.mensuel)}`).join(", ")}), relevés connus depuis février 2026, ${f(e.assRestante)} restant à payer au tarif actuel. Indemnités de remboursement anticipé en cas de vente aujourd'hui : au plus ${f(e.iraMax)}. Finary calcule un autre capital restant dû sur 305 mois : le site le remplace partout (comptes, dettes, patrimoine net, courbes) par celui de la banque, qui fait foi.\n`;
}
