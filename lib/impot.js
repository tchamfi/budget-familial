// Impôt sur le revenu du foyer : barèmes et calcul, sans accès réseau.
// Utilisé par app/SimulateurIR.js. app/api/bareme/route.js renvoie un barème au même format, lu sur OpenFisca.
//
// Une tranche est [seuil bas du quotient familial, taux marginal]. Montants en euros par an.

export const BAREMES = [
  {
    revenus: 2026,
    impot: 2027,
    statut: "projet",
    source: "Projet de loi de finances pour 2027, article 2 : seuils relevés de 2,1 % (rapport du Sénat du 19 novembre 2026).",
    lien: "https://www.senat.fr/rap/l26-156-21/l26-156-21_mono.html",
    tranches: [[0, 0], [11844, 0.11], [30200, 0.3], [86353, 0.41], [185737, 0.45]],
    plafondDemiPart: 1845,
    decote: { celib: 915, couple: 1513, taux: 0.4525 },
    // Article 83 du CGI : minimum et maximum relevés comme la première tranche (11 600 à 11 844 €), arrondis à l'euro.
    abattement: { taux: 0.1, min: 520, max: 14861, calcule: true },
  },
  {
    revenus: 2025,
    impot: 2026,
    statut: "loi",
    source: "Loi de finances pour 2026 (loi 2026-103 du 19 février 2026), article 4.",
    lien: "https://www.legifrance.gouv.fr/jorf/article_jo/JORFARTI000053508182",
    tranches: [[0, 0], [11600, 0.11], [29579, 0.3], [84577, 0.41], [181917, 0.45]],
    plafondDemiPart: 1807,
    decote: { celib: 897, couple: 1483, taux: 0.4525 },
    abattement: { taux: 0.1, min: 509, max: 14555 },
  },
];

// Plafonds des avantages, vérifiés sur service-public.gouv.fr (15 avril 2026) et le BOFiP.
export const PLAFONDS = {
  donsTaux: 0.66, donsPartRevenu: 0.2, // dons aux associations d'intérêt général : réduction de 66 %, versements retenus jusqu'à 20 % du revenu imposable
  emploiTaux: 0.5, emploiBase: 12000, emploiParEnfant: 1500, emploiMax: 15000, // emploi à domicile : crédit de 50 %
  gardeTaux: 0.5, gardeParEnfant: 3500, // garde hors du domicile d'un enfant de moins de 6 ans : crédit de 50 %
  deficitFoncier: 10700, // déficit foncier déduit du revenu global
};

export function partsFiscales(couple, enfants) {
  const n = Math.max(0, Math.floor(enfants || 0));
  return (couple ? 2 : 1) + Math.min(n, 2) * 0.5 + Math.max(0, n - 2);
}

// Impôt du barème pour un revenu et un nombre de parts, avant plafonnement et décote.
export function impotBareme(revenu, parts, tranches) {
  const qf = revenu / parts;
  let impot = 0;
  for (let i = 0; i < tranches.length; i++) {
    const [bas, taux] = tranches[i];
    const haut = i + 1 < tranches.length ? tranches[i + 1][0] : Infinity;
    if (qf > bas) impot += (Math.min(qf, haut) - bas) * taux;
  }
  return impot * parts;
}

// Déduction forfaitaire de 10 % sur un salaire net imposable, bornée par le minimum et le maximum.
export function abattement10(salaire, ab) {
  if (!(salaire > 0)) return 0;
  return Math.min(salaire, Math.max(ab.min, Math.min(ab.max, salaire * ab.taux)));
}

const pos = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);
const arrondi = (v) => Math.round(v);

// entree : salaireL, salaireO (salaires nets imposables de l'année, ceux des bulletins), couple, enfants,
// enfantsMoins6, dons, emploiDomicile, garde, deficitFoncier, autresReductions, autresCredits,
// pasL, pasO (impôt prélevé à la source sur l'année), tauxPasL, tauxPasO (en %, si le montant manque), avance.
export function calculerImpot(entree, bareme) {
  const e = entree || {};
  const couple = !!e.couple;
  const salaireL = pos(e.salaireL);
  const salaireO = couple ? pos(e.salaireO) : 0;
  const abL = abattement10(salaireL, bareme.abattement);
  const abO = abattement10(salaireO, bareme.abattement);
  const revenuSalaires = salaireL - abL + salaireO - abO;
  const deficit = Math.min(pos(e.deficitFoncier), PLAFONDS.deficitFoncier, revenuSalaires);
  const revenuImposable = Math.max(0, Math.floor(revenuSalaires - deficit));

  const enfants = Math.max(0, Math.floor(pos(e.enfants)));
  const parts = partsFiscales(couple, enfants);
  const partsBase = couple ? 2 : 1;
  const impotParts = impotBareme(revenuImposable, parts, bareme.tranches);
  const impotBase = impotBareme(revenuImposable, partsBase, bareme.tranches);
  const plafondQF = (parts - partsBase) * 2 * bareme.plafondDemiPart;
  const plafonnement = Math.max(0, impotBase - impotParts - plafondQF);
  const avantDecote = impotParts + plafonnement;
  const forfait = couple ? bareme.decote.couple : bareme.decote.celib;
  const decote = Math.max(0, Math.min(avantDecote, forfait - bareme.decote.taux * avantDecote));
  const impotBrut = arrondi(avantDecote - decote);

  // Réductions : elles ne font que baisser l'impôt, sans remboursement.
  const redDons = Math.min(pos(e.dons), revenuImposable * PLAFONDS.donsPartRevenu) * PLAFONDS.donsTaux;
  const reductionsDemandees = redDons + pos(e.autresReductions);
  const reductions = Math.min(impotBrut, reductionsDemandees);
  const impotNet = impotBrut - reductions;

  // Crédits : remboursés s'ils dépassent l'impôt.
  const plafondEmploi = Math.min(PLAFONDS.emploiMax, PLAFONDS.emploiBase + PLAFONDS.emploiParEnfant * enfants);
  const credEmploi = Math.min(pos(e.emploiDomicile), plafondEmploi) * PLAFONDS.emploiTaux;
  const enfantsMoins6 = Math.min(enfants, Math.floor(pos(e.enfantsMoins6)));
  const credGarde = Math.min(pos(e.garde), PLAFONDS.gardeParEnfant * enfantsMoins6) * PLAFONDS.gardeTaux;
  const credits = credEmploi + credGarde + pos(e.autresCredits);
  const impotDu = arrondi(impotNet - credits); // négatif : l'État rembourse

  // Prélèvement à la source : le montant des bulletins, sinon le taux appliqué au salaire net imposable.
  const pas = (montant, taux, salaire) => (pos(montant) > 0
    ? { montant: arrondi(pos(montant)), origine: "saisi" }
    : pos(taux) > 0 && salaire > 0 ? { montant: arrondi(salaire * pos(taux) / 100), origine: "taux" } : { montant: 0, origine: "aucun" });
  const pasL = pas(e.pasL, e.tauxPasL, salaireL);
  const pasO = couple ? pas(e.pasO, e.tauxPasO, salaireO) : { montant: 0, origine: "aucun" };
  const totalPas = pasL.montant + pasO.montant;
  const avance = arrondi(pos(e.avance));
  const solde = impotDu - totalPas + avance; // positif : reste à payer, négatif : remboursement

  const qf = revenuImposable / parts;
  let tmi = 0;
  for (const [bas, taux] of bareme.tranches) if (qf > bas) tmi = taux;
  const detail = bareme.tranches.map(([bas, taux], i) => {
    const haut = i + 1 < bareme.tranches.length ? bareme.tranches[i + 1][0] : Infinity;
    return { bas, haut, taux, montant: qf > bas ? arrondi((Math.min(qf, haut) - bas) * taux * parts) : 0 };
  }).filter((d) => d.bas < qf || d.bas === 0);

  return {
    abattementL: arrondi(abL), abattementO: arrondi(abO), deficit: arrondi(deficit), revenuImposable, parts,
    impotParts: arrondi(impotParts), plafonnement: arrondi(plafonnement), decote: arrondi(decote), impotBrut,
    redDons: arrondi(redDons), reductions: arrondi(reductions), reductionsPerdues: arrondi(reductionsDemandees - reductions), impotNet: arrondi(impotNet),
    credEmploi: arrondi(credEmploi), credGarde: arrondi(credGarde), credits: arrondi(credits), plafondEmploi, impotDu,
    pasL, pasO, totalPas, avance, solde,
    tmi, tauxMoyen: revenuImposable > 0 ? Math.max(0, impotDu) / revenuImposable : 0,
    tauxSurSalaires: salaireL + salaireO > 0 ? Math.max(0, impotNet) / (salaireL + salaireO) : 0,
    detail,
  };
}

// Contrôle un barème reçu de l'extérieur avant de s'en servir.
export function baremeValide(b) {
  if (!b || !Array.isArray(b.tranches) || b.tranches.length < 3 || b.tranches[0][0] !== 0) return false;
  for (let i = 0; i < b.tranches.length; i++) {
    const [seuil, taux] = b.tranches[i];
    if (!Number.isFinite(seuil) || !(taux >= 0 && taux < 1)) return false;
    if (i > 0 && !(seuil > b.tranches[i - 1][0] && taux > b.tranches[i - 1][1])) return false;
  }
  const d = b.decote || {};
  const a = b.abattement || {};
  return b.plafondDemiPart > 500 && b.plafondDemiPart < 5000
    && d.celib > 100 && d.couple > d.celib && d.taux > 0 && d.taux < 1
    && a.taux > 0 && a.taux < 1 && a.min > 0 && a.max > a.min
    && Number.isInteger(b.revenus) && b.revenus > 2000;
}

// Barèmes proposés : le barème lu sur OpenFisca remplace celui de la même année (une loi votée remplace le projet).
// Une valeur officielle de la déduction de 10 % (décret publié) l'emporte sur une valeur recalculée.
export function fusionnerBaremes(fixes, recu) {
  if (!baremeValide(recu)) return fixes;
  const fixe = fixes.find((b) => b.revenus === recu.revenus);
  const retenu = fixe && !fixe.abattement.calcule && recu.abattement.calcule ? { ...recu, abattement: fixe.abattement } : recu;
  const autres = fixes.filter((b) => b.revenus !== recu.revenus);
  return [...autres, retenu].sort((a, b) => b.revenus - a.revenus);
}
