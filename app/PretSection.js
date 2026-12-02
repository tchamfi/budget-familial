"use client";
// Prêt immobilier, en bas de l'onglet Patrimoine : le tableau d'amortissement de la banque,
// un curseur pour avancer dans le temps, la courbe du prêt et le détail année par année.
// Les chiffres viennent de lib/pret.js (tableau de la Caisse d'Epargne recalculé au centime).
import { useEffect, useMemo, useRef, useState } from "react";
import { PRET, ASSURANCES, ASSURANCE_CONNUE_DEPUIS, tableau, etat, rangAu, aujourdHui, parAnnee, rangMoitie, totalInterets, assuranceMensuelle, assuranceCumul, assuranceDuMois, ajouterMois } from "../lib/pret";
import { T, eur0, eur2, Gauge, Segmented, Track, Icon, useEtroit } from "./ui";

// Couleurs vérifiées pour le daltonisme (validateur dataviz) : chaque série garde la sienne partout.
const COUL = { capital: "#2a5394", rembourse: "#13a1b5", interets: "#cc7d1d", assurance: "#8e5db8" };
const CLAIR = { capital: "#c3d2ea", rembourse: "#c9eef3", interets: "#f6e1c4", assurance: "#e8dcf3" };

const MOIS_L = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateLongue = (iso) => {
  const j = Number(iso.slice(8, 10));
  return `${j === 1 ? "1er" : j} ${MOIS_L[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
};
const moisCourt = (mois) => `${MOIS_C[Number(mois.slice(5, 7)) - 1]} ${mois.slice(0, 4)}`;
const moisLong = (mois) => `${MOIS_L[Number(mois.slice(5, 7)) - 1]} ${mois.slice(0, 4)}`;
const enDuree = (m) => {
  const a = Math.floor(m / 12);
  const r = m % 12;
  return [a ? `${a} an${a > 1 ? "s" : ""}` : "", r ? `${r} mois` : ""].filter(Boolean).join(" et ") || "0 mois";
};
const pct0 = (x) => `${Math.round(x * 100)} %`;
const insec = (s) => s.replace(/\s/g, "\u00a0");
const kEur = (v) => (v >= 1000 ? `${Math.round(v / 1000)} k€` : `${Math.round(v)} €`);

const VUES = [
  ["capital", "Capital"],
  ["interets", "Intérêts"],
  ["total", "Capital + intérêts"],
  ["assurance", "Avec assurance"],
];
const PARTS = { capital: ["capital"], interets: ["interets"], total: ["capital", "interets"], assurance: ["capital", "interets", "assurance"] };
const PAYE = { capital: "Capital payé", interets: "Intérêts payés", assurance: "Assurance payée" };

export function PretSection({ maison, finaryCrd }) {
  const etroit = useEtroit();
  const auj = useMemo(() => Math.max(1, rangAu(aujourdHui())), []);
  const [n, setN] = useState(auj);
  const [vue, setVue] = useState("capital");
  const [lecture, setLecture] = useState(false);
  const e = useMemo(() => etat(n), [n]);
  const eAuj = useMemo(() => etat(auj), [auj]);
  const moitie = useMemo(() => rangMoitie(), []);

  // Lecture : le curseur avance d'un mois toutes les 45 ms jusqu'à la fin du prêt.
  useEffect(() => {
    if (!lecture) return undefined;
    const id = setInterval(() => setN((k) => Math.min(PRET.duree, k + 1)), 45);
    return () => clearInterval(id);
  }, [lecture]);
  useEffect(() => {
    if (lecture && n >= PRET.duree) setLecture(false);
  }, [lecture, n]);
  const aller = (k) => {
    setLecture(false);
    setN(Math.max(1, Math.min(PRET.duree, k)));
  };
  const lancer = () => {
    if (lecture) return setLecture(false);
    if (n >= PRET.duree) setN(auj);
    setLecture(true);
  };

  const parts = PARTS[vue];
  const lignes = parts.map((k) => {
    if (k === "capital") return { k, paye: e.capRemb, reste: e.crd, labelPaye: "Capital remboursé", labelReste: "Capital restant dû" };
    if (k === "interets") return { k, paye: e.intPayes, reste: e.intRestants, labelPaye: "Intérêts payés", labelReste: "Intérêts restants" };
    return {
      k,
      paye: e.mois >= ASSURANCE_CONNUE_DEPUIS ? e.assPayee : null,
      reste: e.assRestante,
      labelPaye: "Assurance payée",
      hintPaye: e.mois >= ASSURANCE_CONNUE_DEPUIS ? `depuis ${moisCourt(ASSURANCE_CONNUE_DEPUIS)}` : `relevés connus à partir de ${moisCourt(ASSURANCE_CONNUE_DEPUIS)}`,
      labelReste: "Assurance restante",
      hintReste: `au tarif actuel, ${eur2(assuranceMensuelle())} par mois`,
    };
  });
  const totPaye = lignes.reduce((s, l) => s + (l.paye || 0), 0);
  const totReste = lignes.reduce((s, l) => s + l.reste, 0);
  const part = totPaye + totReste > 0 ? totPaye / (totPaye + totReste) : 0;
  const gaugeSub = { capital: "du capital remboursé", interets: "des intérêts payés", total: "du crédit payé", assurance: "du crédit payé" }[vue];
  const gaugeCourt = vue === "capital" ? "remboursé" : "payé";
  // Une seule série : la ligne répéterait le total, on dit plutôt d'où il vient.
  const finTxt = e.echRestantes ? `${e.echRestantes} mensualités, jusqu'au ${dateLongue(tableau()[PRET.duree - 1].date)}` : "Prêt soldé";
  const notes = vue === "capital"
    ? { paye: `${pct0(e.partRemb)} des ${eur0(PRET.montant)} empruntés`, reste: finTxt }
    : vue === "interets"
      ? { paye: `sur ${eur0(totalInterets())} d'intérêts en 25 ans`, reste: finTxt }
      : {};
  const ecartMois = n - auj;
  const relatif = ecartMois === 0 ? "Dernière échéance payée" : ecartMois < 0 ? `Il y a ${enDuree(-ecartMois)}` : `Dans ${enDuree(ecartMois)}`;
  const r = e.ligne;
  const avecAss = vue === "assurance";
  const assMois = avecAss && e.assMois != null ? e.assMois : 0;
  const ecartFinary = finaryCrd != null && Math.abs(finaryCrd - eAuj.crd) > 100 ? finaryCrd : null;

  const valeurTexte = `${dateLongue(r.date)}, échéance ${n} sur ${PRET.duree}, capital restant dû ${eur0(e.crd)}`;
  const posPct = (k) => ((k - 1) / (PRET.duree - 1)) * 100;
  const annees = [2020, 2025, 2030, 2035, 2040];

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <section className="card fade-up pret" aria-labelledby="pret-titre">
        <div className="pret-head">
          <div style={{ minWidth: 0 }}>
            <h2 className="card-title" id="pret-titre">Prêt immobilier</h2>
            <p className="card-sub">{PRET.banque}, {eur0(PRET.montant)} empruntés à {PRET.taux.toLocaleString("fr-FR", { minimumFractionDigits: 2 })} % fixe sur 25 ans. Mensualité {eur2(PRET.mensualite)} hors assurance.</p>
          </div>
          <span className="tag tag-navy">Échéance {auj} sur {PRET.duree} payée</span>
        </div>

        {/* Machine à remonter le temps */}
        <div className="pret-machine">
          <div className="pret-machine-top">
            <div style={{ minWidth: 0 }}>
              <div className="pret-kicker">{relatif}</div>
              <div className="pret-date" aria-live="polite">{dateLongue(r.date)}</div>
              <div className="pret-sous">{e.echRestantes ? `Échéance ${n} sur ${PRET.duree}, ${n > auj ? "à venir" : "payée"}. Encore ${e.echRestantes} mensualités` : `Dernière échéance${n > auj ? ", à venir" : ""}. Le prêt est alors soldé`}</div>
            </div>
            <button type="button" className="pret-play" onClick={lancer} aria-label={lecture ? "Mettre en pause" : "Faire défiler le prêt jusqu'à la fin"}>
              {lecture ? (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.5" /><rect x="14" y="5" width="4" height="14" rx="1.5" /></svg>
              ) : (
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.2-6.5a1 1 0 0 0 0-1.7L9.5 4.6A1 1 0 0 0 8 5.5z" /></svg>
              )}
              <span>{lecture ? "Pause" : "Faire défiler"}</span>
            </button>
          </div>

          <div className="pret-rail">
            <div className="pret-reperes" aria-hidden="true">
              <span className="pret-repere auj" style={{ left: `${posPct(auj)}%` }}><i />Aujourd'hui</span>
              {moitie && <span className="pret-repere moitie" style={{ left: `${posPct(moitie)}%` }}><i />Moitié du capital</span>}
            </div>
            <input
              type="range"
              className="pret-range"
              min={1}
              max={PRET.duree}
              step={1}
              value={n}
              onChange={(ev) => aller(Number(ev.target.value))}
              aria-label="Date dans la vie du prêt"
              aria-valuetext={valeurTexte}
              style={{ "--p": `${posPct(n)}%`, "--a": `${posPct(auj)}%` }}
            />
            <div className="pret-annees" aria-hidden="true">
              {annees.map((a) => {
                const k = (a - 2019) * 12 - 5 + 1;
                return <span key={a} className={a === 2020 || a === 2030 ? "" : "mid"} style={{ left: `${posPct(k)}%` }}>{a}</span>;
              })}
              <span className="fin" style={{ left: "100%" }}>2044</span>
            </div>
          </div>

          <div className="pret-pas" role="group" aria-label="Avancer ou reculer">
            <button type="button" onClick={() => aller(n - 12)} disabled={n <= 1}>−1 an</button>
            <button type="button" onClick={() => aller(n - 1)} disabled={n <= 1}>−1 mois</button>
            <button type="button" className="auj" onClick={() => aller(auj)} disabled={n === auj}>Aujourd'hui</button>
            <button type="button" onClick={() => aller(n + 1)} disabled={n >= PRET.duree}>+1 mois</button>
            <button type="button" onClick={() => aller(n + 12)} disabled={n >= PRET.duree}>+1 an</button>
          </div>
        </div>

        {/* Ce qui est payé, ce qui reste */}
        <div className="pret-vue">
          <span className="pret-vue-label">Afficher</span>
          <Segmented options={VUES} value={vue} onChange={setVue} label="Ce que comptent les montants" small />
        </div>

        {etroit ? (
          <div className="pret-resume">
            <Gauge value={part} size={124} sub={gaugeCourt} label={`${pct0(part)} ${gaugeSub}`} />
            <div className="pret-resume-tot">
              <div><div className="kpi-label">Déjà payé</div><div className="pret-total mono">{eur0(totPaye)}</div></div>
              <div><div className="kpi-label">Reste à payer</div><div className="pret-total mono">{eur0(totReste)}</div></div>
            </div>
          </div>
        ) : null}
        {(!etroit || parts.length > 1) && (
          <div className="pret-bilan">
            {!etroit && (
              <div className="pret-gauge">
                <Gauge value={part} size={176} sub={gaugeSub} label={`${pct0(part)} ${gaugeSub}`} />
              </div>
            )}
            <Colonne titre="Déjà payé" total={etroit ? null : totPaye} note={notes.paye} lignes={lignes.map((l) => ({ k: l.k, label: l.labelPaye, hint: l.hintPaye, v: l.paye }))} />
            <Colonne titre="Reste à payer" total={etroit ? null : totReste} note={notes.reste} lignes={lignes.map((l) => ({ k: l.k, label: l.labelReste, hint: l.hintReste, v: l.reste }))} accent />
          </div>
        )}
        <div>
          <Track
            height={18}
            parts={[
              ...lignes.map((l) => ({ key: `p${l.k}`, value: l.paye || 0, grad: [COUL[l.k], COUL[l.k]], title: `${l.labelPaye} : ${eur0(l.paye)}` })),
              ...lignes.map((l) => ({ key: `r${l.k}`, value: l.reste, color: CLAIR[l.k], stripes: "#ffffff", title: `${l.labelReste} : ${eur0(l.reste)}` })),
            ]}
          />
          <div className="legend-inline pret-leg">
            {lignes.map((l) => <span key={l.k}><i className="sw" style={{ background: COUL[l.k] }} />{PAYE[l.k]}</span>)}
            <span><i className="sw pret-raye" />Hachuré : reste à payer</span>
          </div>
        </div>

        {/* L'échéance choisie */}
        <div className="pret-duo">
          <div className="pret-bloc">
            <div className="kpi-label">L'échéance du {dateLongue(r.date)}</div>
            <div className="pret-mens">{eur2(r.echeance + assMois)}<span>{assMois ? " avec l'assurance" : " hors assurance"}</span></div>
            <Track
              height={16}
              parts={[
                { key: "c", value: r.capital, grad: ["#4f7cc0", COUL.capital], title: `Capital : ${eur2(r.capital)}` },
                { key: "i", value: r.interets, grad: ["#e1a24e", COUL.interets], title: `Intérêts : ${eur2(r.interets)}` },
                ...(assMois ? [{ key: "a", value: assMois, grad: ["#a982cc", COUL.assurance], title: `Assurance : ${eur2(assMois)}` }] : []),
              ]}
            />
            <div className="legend-inline">
              <span><i className="sw" style={{ background: COUL.capital }} />Capital <b className="mono">{eur2(r.capital)}</b></span>
              <span><i className="sw" style={{ background: COUL.interets }} />Intérêts <b className="mono">{eur2(r.interets)}</b></span>
              {assMois > 0 && <span><i className="sw" style={{ background: COUL.assurance }} />Assurance <b className="mono">{eur2(assMois)}</b></span>}
            </div>
            <p className="note">
              {pct0(r.capital / r.echeance)} de la mensualité rembourse le capital, contre {pct0(tableau()[0].capital / PRET.mensualite)} à la première échéance. La part des intérêts baisse chaque mois.
              {avecAss && e.assMois == null ? ` L'assurance de ce mois n'est pas connue : les relevés commencent en ${moisLong(ASSURANCE_CONNUE_DEPUIS)}.` : ""}
            </p>
          </div>
          <div className="pret-bloc">
            <div className="kpi-label">À cette date</div>
            <dl className="facts pret-facts">
              <div><dt>Mensualités restantes</dt><dd className="mono">{e.echRestantes}<span className="pret-dd-hint"> {e.echRestantes ? `soit ${enDuree(e.echRestantes)}` : ""}</span></dd></div>
              <div><dt>Fin du prêt</dt><dd>{dateLongue(tableau()[PRET.duree - 1].date)}</dd></div>
              <div><dt>Si vous vendiez</dt><dd className="mono">{eur0(e.iraMax)}<span className="pret-dd-hint"> d'indemnités au plus</span></dd></div>
              {maison > 0 ? (
                <div><dt>Votre part de la maison</dt><dd className="mono">{eur0(maison - e.crd)}<span className="pret-dd-hint"> sur {eur0(maison)}</span></dd></div>
              ) : (
                <div><dt>Intérêts sur 25 ans</dt><dd className="mono">{eur0(totalInterets())}</dd></div>
              )}
            </dl>
            <p className="note">
              Indemnités en cas de vente : 6 mois d'intérêts au plus, plafonnés à 3 % du capital restant dû, et aucune si la vente suit une mutation, un licenciement ou un décès.
              {maison > 0 ? ` Part de la maison calculée avec la valeur saisie dans Finary, supposée constante.` : ""}
            </p>
          </div>
        </div>

        <Courbe n={n} auj={auj} moitie={moitie} vue={vue} etroit={etroit} onPick={aller} />
      </section>

      <TableauAnnees n={n} auj={auj} vue={vue} onPick={aller} />

      <section className="card fade-up pret-notes">
        <p className="note">
          Tableau d'amortissement prévisionnel de la {PRET.banque} du 7 décembre 2018, prêt n° {PRET.numero}, recalculé au centime près sur ses 300 lignes. Première échéance le 5 juin 2019, prélevée le 5 de chaque mois.
          Assurance emprunteur : deux contrats Kereis France prélevés sur le compte commun ({ASSURANCES.map((a) => `${a.personne} ${eur2(a.mensuel)}`).join(", ")} par mois), connus depuis {moisLong(ASSURANCE_CONNUE_DEPUIS)}.
        </p>
        {ecartFinary != null && (
          <p className="note">Finary affiche {eur0(ecartFinary)} de capital restant dû : il le calcule lui-même sur 305 mois. Le site met partout le chiffre du tableau de la banque, confirmé dans l'appli Caisse d'Epargne : dettes, patrimoine net de chacun, comptes et courbes. Il change à la synchro qui suit chaque échéance du 5.</p>
        )}
      </section>
    </>
  );
}

function Colonne({ titre, total, lignes, accent, note }) {
  return (
    <div className={`pret-col ${accent ? "accent" : ""}`}>
      <div className="kpi-label">{titre}</div>
      {total != null && <div className="pret-total mono">{eur0(total)}</div>}
      {note && lignes.length === 1 ? (
        <div className="pret-ligne">
          <i className="sw" style={{ background: COUL[lignes[0].k] }} aria-hidden="true" />
          <span className="pret-ligne-txt">{lignes[0].label}<span className="hint">, {note}</span></span>
        </div>
      ) : (
      <div className="pret-lignes">
        {lignes.map((l) => (
          <div key={l.k} className="pret-ligne">
            <i className="sw" style={{ background: COUL[l.k] }} aria-hidden="true" />
            <span className="pret-ligne-txt">{l.label}{l.hint && <span className="hint"> {l.hint}</span>}</span>
            <span className="mono">{l.v == null ? "—" : eur0(l.v)}</span>
          </div>
        ))}
      </div>
      )}
    </div>
  );
}

// ─── Courbe du prêt ─────────────────────────────────────────────────────────
// Le capital restant dû en aire, les montants payés en lignes. Passé en trait plein, avenir en pointillé.
// Un clic ou un glisser sur la courbe déplace le curseur.
function Courbe({ n, auj, moitie, vue, etroit, onPick }) {
  const svgRef = useRef(null);
  const tire = useRef(false);
  const rows = tableau();
  const W = etroit ? 360 : 1000;
  const H = etroit ? 190 : 250;
  const G = etroit ? 56 : 58;
  const D = etroit ? 12 : 18;
  const HI = 450000;
  const X = (k) => G + (k / PRET.duree) * (W - G - D);
  const Y = (v) => H - (v / HI) * H;
  const crd = (k) => (k > 0 ? rows[k - 1].crd : PRET.montant);
  const series = useMemo(() => {
    const assC = [];
    for (let k = 0; k <= PRET.duree; k++) {
      const mois = k > 0 ? rows[k - 1].mois : ajouterMois(PRET.premiere, -1);
      assC.push(mois >= ASSURANCE_CONNUE_DEPUIS ? assuranceCumul(mois).paye : null);
    }
    return { assC };
  }, [rows]);
  const chemin = (f, de = 0, a = PRET.duree) => {
    let d = "";
    for (let k = de; k <= a; k++) {
      const v = f(k);
      if (v == null) continue;
      d += `${d ? "L" : "M"}${X(k).toFixed(1)},${Y(v).toFixed(1)}`;
    }
    return d;
  };
  const aire = (f) => `${chemin(f)} L${X(PRET.duree).toFixed(1)},${H} L${X(0).toFixed(1)},${H} Z`;
  const capRemb = (k) => (k > 0 ? rows[k - 1].capCumul : 0);
  const intPay = (k) => (k > 0 ? rows[k - 1].intCumul : 0);
  const ass = (k) => series.assC[k];
  const lignes = [
    ...(vue === "capital" || vue === "total" || vue === "assurance" ? [{ k: "rembourse", f: capRemb, label: "Capital remboursé" }] : []),
    ...(vue !== "capital" ? [{ k: "interets", f: intPay, label: "Intérêts payés" }] : []),
    ...(vue === "assurance" ? [{ k: "assurance", f: ass, label: "Assurance payée" }] : []),
  ];
  const kDe = (clientX) => {
    const svg = svgRef.current;
    if (!svg) return n;
    const b = svg.getBoundingClientRect();
    const x = ((clientX - b.left) / b.width) * W;
    return Math.round(((x - G) / (W - G - D)) * PRET.duree);
  };
  const choisir = (ev) => onPick(Math.max(1, Math.min(PRET.duree, kDe(ev.clientX))));
  const graduations = [0, 100000, 200000, 300000, 400000];
  const annees = [2020, 2025, 2030, 2035, 2040, 2044];
  const kAnnee = (a) => (a - 2019) * 12 - 4;
  const valeurs = [{ k: "capital", label: "Capital restant dû", v: crd(n) }, ...lignes.map((l) => ({ k: l.k, label: l.label, v: l.f(n) }))];
  const aria = `Évolution du prêt de juin 2019 à mai 2044 : capital restant dû de ${eur0(PRET.montant)} à 0 €, moitié du capital remboursée en ${moisLong(rows[moitie - 1].mois)}, ${eur0(totalInterets())} d'intérêts au total. Au curseur, ${moisLong(rows[n - 1].mois)} : ${valeurs.map((x) => `${x.label} ${x.v == null ? "inconnu" : eur0(x.v)}`).join(", ")}.`;

  return (
    <div className="pret-courbe">
      <div className="pret-courbe-head">
        <div className="kpi-label">Évolution du prêt</div>
        <div className="legend-inline">
          <span><i className="sw" style={{ background: COUL.capital }} />Capital restant dû</span>
          {lignes.map((l) => <span key={l.k}><i className="sw-line" style={{ borderColor: COUL[l.k] }} />{l.label}</span>)}
        </div>
      </div>
      <svg
        ref={svgRef}
        role="img"
        aria-label={aria}
        viewBox={`0 -22 ${W} ${H + 50}`}
        className="pret-svg"
        style={{ touchAction: "pan-y" }}
        onPointerDown={(ev) => { tire.current = true; ev.currentTarget.setPointerCapture?.(ev.pointerId); choisir(ev); }}
        onPointerMove={(ev) => { if (tire.current) choisir(ev); }}
        onPointerUp={() => { tire.current = false; }}
        onPointerCancel={() => { tire.current = false; }}
      >
        <defs>
          <linearGradient id="pretAire" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#4f7cc0" stopOpacity="0.55" />
            <stop offset="1" stopColor="#c3d2ea" stopOpacity="0.15" />
          </linearGradient>
          <linearGradient id="pretAireFutur" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#86a6d6" stopOpacity="0.28" />
            <stop offset="1" stopColor="#e3eaf5" stopOpacity="0.1" />
          </linearGradient>
          <clipPath id="pretPasse"><rect x="0" y="-30" width={X(auj)} height={H + 60} /></clipPath>
          <clipPath id="pretFutur"><rect x={X(auj)} y="-30" width={W} height={H + 60} /></clipPath>
          <filter id="pretOmbre" x="-5%" y="-20%" width="110%" height="160%">
            <feDropShadow dx="0" dy="6" stdDeviation="5" floodColor="#12305c" floodOpacity="0.3" />
          </filter>
          <radialGradient id="pretBille" cx="35%" cy="30%" r="70%">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="0.3" stopColor="#7fe0ec" />
            <stop offset="1" stopColor="#0e8fa1" />
          </radialGradient>
        </defs>
        <g fontFamily="JetBrains Mono, monospace" fontSize="12" fill={T.muted}>
          {graduations.map((g) => (
            <g key={g}>
              <line x1={G} x2={W - D} y1={Y(g)} y2={Y(g)} stroke={g === 0 ? T.line : T.lineSoft} strokeWidth="1" />
              <text x={G - 8} y={Y(g) + 4} textAnchor="end">{kEur(g)}</text>
            </g>
          ))}
        </g>
        <path d={aire(crd)} fill="url(#pretAireFutur)" clipPath="url(#pretFutur)" />
        <path d={aire(crd)} fill="url(#pretAire)" clipPath="url(#pretPasse)" />
        <path d={chemin(crd)} fill="none" stroke={COUL.capital} strokeWidth="3" strokeLinejoin="round" filter="url(#pretOmbre)" clipPath="url(#pretPasse)" />
        <path d={chemin(crd)} fill="none" stroke={COUL.capital} strokeWidth="2.5" strokeDasharray="6 5" strokeOpacity="0.7" clipPath="url(#pretFutur)" />
        {lignes.map((l) => (
          <g key={l.k}>
            <path d={chemin(l.f)} fill="none" stroke={COUL[l.k]} strokeWidth="2.5" strokeLinejoin="round" clipPath="url(#pretPasse)" />
            <path d={chemin(l.f)} fill="none" stroke={COUL[l.k]} strokeWidth="2" strokeDasharray="6 5" strokeOpacity="0.8" clipPath="url(#pretFutur)" />
          </g>
        ))}
        {/* Aujourd'hui */}
        <line x1={X(auj)} x2={X(auj)} y1={-4} y2={H} stroke={T.muted} strokeWidth="1" strokeDasharray="2 4" />
        <text x={X(auj) - 14} y={-10} textAnchor="end" fontFamily="Manrope, sans-serif" fontSize="12" fontWeight="700" fill={T.muted}>Aujourd'hui</text>
        {/* Moitié du capital */}
        {moitie && !etroit && (
          <g>
            <circle cx={X(moitie)} cy={Y(crd(moitie))} r="4.5" fill="#fff" stroke={COUL.capital} strokeWidth="2" />
            <text x={X(moitie) + 8} y={Y(crd(moitie)) - 8} fontFamily="Manrope, sans-serif" fontSize="12" fontWeight="700" fill={T.navy}>Moitié du capital, {moisCourt(rows[moitie - 1].mois)}</text>
          </g>
        )}
        {/* Curseur */}
        <line x1={X(n)} x2={X(n)} y1={-14} y2={H} stroke={T.navy} strokeWidth="2" />
        <circle cx={X(n)} cy={-14} r="8" fill="url(#pretBille)" stroke="#fff" strokeWidth="2" filter="url(#pretOmbre)" />
        {valeurs.map((x) => (x.v == null ? null : <circle key={x.k} cx={X(n)} cy={Y(x.v)} r="5.5" fill="#fff" stroke={COUL[x.k]} strokeWidth="3" />))}
        <g fontFamily="Manrope, sans-serif" fontSize="12" fontWeight="700" fill={T.muted}>
          {annees.filter((a) => !etroit || a === 2020 || a === 2030 || a === 2044).map((a) => {
            const k = a === 2044 ? PRET.duree : kAnnee(a);
            return <text key={a} x={X(k)} y={H + 20} textAnchor={a === 2044 ? "end" : "middle"}>{a}</text>;
          })}
        </g>
        <rect x={G} y={-22} width={W - G - D} height={H + 50} fill="transparent" style={{ cursor: "ew-resize", touchAction: "pan-y" }} />
      </svg>
      <div className="evo-detail" aria-hidden="true">
        <b>{moisLong(rows[n - 1].mois)}</b>
        {valeurs.map((x) => (
          <span key={x.k}><i style={{ background: COUL[x.k] }} />{x.label} <span className="mono">{x.v == null ? "inconnue" : eur0(x.v)}</span></span>
        ))}
      </div>
      <p className="note">Glisse le doigt ou la souris sur la courbe pour déplacer le curseur. Trait plein : déjà payé. Pointillés : à venir.</p>
    </div>
  );
}

// ─── Tableau d'amortissement, année par année ───────────────────────────────
function TableauAnnees({ n, auj, vue, onPick }) {
  const annees = useMemo(() => parAnnee(), []);
  const anneeDe = (k) => tableau()[k - 1].mois.slice(0, 4);
  const [ouverte, setOuverte] = useState(() => anneeDe(n));
  const [suivre, setSuivre] = useState(true);
  // Le tableau complet est replié par défaut : on l'ouvre à la demande.
  const [ouvert, setOuvert] = useState(false);
  const anneeN = anneeDe(n);
  // L'année du curseur s'ouvre d'elle-même tant qu'on n'a pas ouvert une autre année à la main.
  useEffect(() => {
    if (suivre) setOuverte(anneeN);
  }, [anneeN, suivre]);
  const avecAss = vue === "assurance";
  const telecharger = () => {
    const l = [["Rang", "Date", "Mensualité", "Capital", "Intérêts", "Assurance", "Capital restant dû"].join(";")];
    for (const r of tableau()) {
      const am = assuranceDuMois(r.mois);
      l.push([r.n, r.date, r.echeance, r.capital, r.interets, am == null ? "" : am, r.crd].map((x) => String(x).replace(".", ",")).join(";"));
    }
    const blob = new Blob([`﻿${l.join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tableau-amortissement-pret-${PRET.numero}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const maxAn = Math.max(...annees.map((a) => a.capital + a.interets + (avecAss ? a.assurance : 0)));

  return (
    <section className="card fade-up pret-tableau" aria-labelledby="pret-tab-titre">
      <div className="pret-head">
        <button type="button" className="pret-repli" aria-expanded={ouvert} aria-controls="pret-tab-zone" onClick={() => setOuvert((o) => !o)}>
          <span style={{ minWidth: 0 }}>
            <span className="card-title" id="pret-tab-titre" style={{ display: "block" }}>Tableau d'amortissement</span>
            <span className="card-sub" style={{ display: "block" }}>{ouvert ? "Une ligne par année. Ouvre une année pour voir ses mensualités, choisis-en une pour y placer le curseur." : "Touche la flèche pour afficher le tableau, année par année."}</span>
          </span>
          <span className={`pret-chev ${ouvert ? "on" : ""}`} aria-hidden="true"><Icon name="chevron" size={20} color="currentColor" stroke={2.2} /></span>
        </button>
        {ouvert && (
          <button type="button" className="more-btn pret-csv" onClick={telecharger}>
            <Icon name="down" size={16} color="currentColor" />Télécharger le tableau
          </button>
        )}
      </div>
      {ouvert && <>
      <div id="pret-tab-zone" className="pret-tab">
        <div className={`pret-tr pret-th ${avecAss ? "ass" : ""}`} aria-hidden="true">
          <span>Année</span>
          <span className="pret-c-bar">Répartition</span>
          <span className="num">Capital</span>
          <span className="num">Intérêts</span>
          {avecAss && <span className="num">Assurance</span>}
          <span className="num">Restant dû fin d'année</span>
          <span />
        </div>
        {annees.map((a) => {
          const ouv = ouverte === a.annee;
          const passe = a.au <= auj;
          const enCours = a.du <= auj && a.au > auj;
          const tot = a.capital + a.interets + (avecAss ? a.assurance : 0);
          return (
            <div key={a.annee} className={`pret-an ${a.annee === anneeN ? "cur" : ""} ${passe ? "passe" : ""}`}>
              <button
                type="button"
                className={`pret-tr pret-an-row ${avecAss ? "ass" : ""}`}
                aria-expanded={ouv}
                aria-label={`${a.annee} : capital ${eur0(a.capital)}, intérêts ${eur0(a.interets)}${avecAss && a.assurance > 0 ? `, assurance ${eur0(a.assurance)}` : ""}, restant dû fin d'année ${eur0(a.crdFin)}`}
                onClick={() => {
                  setSuivre(false);
                  setOuverte(ouv ? null : a.annee);
                }}
              >
                <span className="pret-an-nom">
                  {a.annee}
                  <small>{a.lignes.length} mois{enCours ? ", en cours" : passe ? ", payé" : ""}</small>
                </span>
                <span className="pret-c-bar">
                  <span className="pret-mini" style={{ width: `${(tot / maxAn) * 100}%` }}>
                    <i style={{ flex: a.capital, background: COUL.capital }} />
                    <i style={{ flex: a.interets, background: COUL.interets }} />
                    {avecAss && a.assurance > 0 && <i style={{ flex: a.assurance, background: COUL.assurance }} />}
                  </span>
                </span>
                <span className="num mono">{eur0(a.capital)}</span>
                <span className="num mono">{eur0(a.interets)}</span>
                {avecAss && <span className="num mono">{a.assurance > 0 ? eur0(a.assurance) : "—"}{a.assuranceInconnue && a.assurance > 0 ? "*" : ""}</span>}
                <span className="num mono strong">{eur0(a.crdFin)}</span>
                <span className="pret-chev" aria-hidden="true">{ouv ? "−" : "+"}</span>
                <span className="pret-mob">Capital {insec(eur0(a.capital))} · intérêts {insec(eur0(a.interets))}{avecAss && a.assurance > 0 ? ` · assurance ${insec(eur0(a.assurance))}` : ""}</span>
              </button>
              {ouv && (
                <div className="pret-mois">
                  {a.lignes.map((r) => {
                    const am = avecAss ? assuranceDuMois(r.mois) : null;
                    return (
                      <button
                        key={r.n}
                        type="button"
                        className={`pret-tr pret-m ${avecAss ? "ass" : ""} ${r.n === n ? "on" : ""} ${r.n <= auj ? "paye" : ""}`}
                        onClick={() => {
                          setSuivre(true);
                          onPick(r.n);
                        }}
                        aria-current={r.n === n ? "true" : undefined}
                        aria-label={`${dateLongue(r.date)}, échéance ${r.n} : capital ${eur2(r.capital)}, intérêts ${eur2(r.interets)}${am ? `, assurance ${eur2(am)}` : ""}, restant dû ${eur2(r.crd)}`}
                      >
                        <span className="pret-m-date"><i aria-hidden="true" />{dateLongue(r.date)}<small> n° {r.n}</small></span>
                        <span className="pret-c-bar">
                          <span className="pret-mini" style={{ width: "100%" }} title={`Mensualité ${eur2(r.echeance)}`}>
                            <i style={{ flex: r.capital, background: COUL.capital }} />
                            <i style={{ flex: r.interets, background: COUL.interets }} />
                            {am > 0 && <i style={{ flex: am, background: COUL.assurance }} />}
                          </span>
                        </span>
                        <span className="num mono">{eur2(r.capital)}</span>
                        <span className="num mono">{eur2(r.interets)}</span>
                        {avecAss && <span className="num mono">{am == null ? "—" : eur2(am)}</span>}
                        <span className="num mono strong">{eur2(r.crd)}</span>
                        <span aria-hidden="true" />
                        <span className="pret-mob">Capital {insec(eur2(r.capital))} · intérêts {insec(eur2(r.interets))}{am ? ` · assurance ${insec(eur2(am))}` : ""}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="note">
        Montants de la banque, hors assurance sauf colonne Assurance. {avecAss ? `Assurance : relevés connus à partir de ${moisLong(ASSURANCE_CONNUE_DEPUIS)}, tarif actuel ensuite (* année incomplète).` : "Choisis « Avec assurance » pour ajouter la colonne Assurance."} Le fichier téléchargé s'ouvre dans Excel ou Numbers.
      </p>
      </>}
    </section>
  );
}

const CSS = `
.pret{gap:20px;}
.pret-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:8px 16px;}
.pret-machine{position:relative;border-radius:26px;padding:22px 24px 18px;color:#fff;background:radial-gradient(circle at 96% -12%,rgba(31,181,201,.42) 0,rgba(31,181,201,.1) 22%,rgba(31,181,201,0) 40%),linear-gradient(165deg,#1b4378 0%,#12305c 50%,#0a1f40 100%);box-shadow:0 22px 40px -18px rgba(10,31,64,.7),inset 0 1px 0 rgba(255,255,255,.12);}
.pret-machine-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;}
.pret-kicker{font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#a8e9f1;}
.pret-date{font-size:34px;line-height:40px;font-weight:800;letter-spacing:-.02em;margin-top:4px;}
.pret-sous{font-size:14px;color:#c9d5e8;margin-top:2px;font-weight:600;}
.pret-play{flex:none;display:inline-flex;align-items:center;gap:8px;padding:10px 16px 10px 12px;border:none;border-radius:999px;cursor:pointer;font:inherit;font-size:13px;font-weight:800;color:#0b1b33;background:linear-gradient(180deg,#ffffff,#d6e9f5);box-shadow:0 8px 18px -6px rgba(0,0,0,.5),inset 0 -2px 0 rgba(18,48,92,.12);}
.pret-play svg{color:#0e8fa1;}
.pret-play:focus-visible,.pret-pas button:focus-visible,.pret-range:focus-visible{outline:3px solid #7fe0ec;outline-offset:3px;}
.pret-rail{position:relative;margin:30px 0 4px;padding:0 14px;}
.pret-reperes{position:absolute;left:14px;right:14px;top:-24px;height:20px;pointer-events:none;}
.pret-repere{position:absolute;transform:translateX(-50%);font-size:11px;font-weight:800;white-space:nowrap;color:#a8e9f1;display:flex;flex-direction:column;align-items:center;}
.pret-repere i{order:2;width:2px;height:8px;margin-top:2px;border-radius:2px;background:#a8e9f1;}
.pret-repere.moitie{color:#c9d5e8;}
.pret-repere.moitie i{background:#c9d5e8;}
.pret-range{-webkit-appearance:none;appearance:none;width:100%;height:34px;background:transparent;cursor:pointer;margin:0;display:block;touch-action:pan-y;}
.pret-range::-webkit-slider-runnable-track{height:16px;border-radius:999px;background:linear-gradient(90deg,#7fe0ec 0%,#1fb5c9 var(--p),rgba(255,255,255,.16) var(--p));box-shadow:inset 0 2px 5px rgba(0,0,0,.35),0 1px 0 rgba(255,255,255,.12);}
.pret-range::-moz-range-track{height:16px;border-radius:999px;background:linear-gradient(90deg,#7fe0ec 0%,#1fb5c9 var(--p),rgba(255,255,255,.16) var(--p));box-shadow:inset 0 2px 5px rgba(0,0,0,.35);}
.pret-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:32px;height:32px;margin-top:-8px;border-radius:50%;border:3px solid #fff;background:radial-gradient(circle at 32% 28%,#ffffff 0%,#7fe0ec 30%,#0e8fa1 100%);box-shadow:0 8px 16px -4px rgba(0,0,0,.55);}
.pret-range::-moz-range-thumb{width:26px;height:26px;border-radius:50%;border:3px solid #fff;background:radial-gradient(circle at 32% 28%,#ffffff 0%,#7fe0ec 30%,#0e8fa1 100%);box-shadow:0 8px 16px -4px rgba(0,0,0,.55);}
.pret-annees{position:relative;height:18px;margin-top:4px;}
.pret-annees span{position:absolute;transform:translateX(-50%);font-size:11px;font-weight:700;color:#c9d5e8;font-family:'JetBrains Mono',monospace;}
.pret-annees span.fin{transform:translateX(-100%);}
.pret-pas{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-top:12px;}
.pret-pas button{padding:8px 14px;border:none;border-radius:999px;cursor:pointer;font:inherit;font-size:13px;font-weight:700;color:#fff;background:rgba(255,255,255,.12);box-shadow:inset 0 1px 0 rgba(255,255,255,.15),0 4px 10px -4px rgba(0,0,0,.4);}
.pret-pas button.auj{background:linear-gradient(180deg,#4fd0de,#0e8fa1);font-weight:800;}
.pret-pas button:disabled{opacity:.35;cursor:default;}
.pret-vue{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;}
.pret-vue-label{font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#4b5b72;}
.pret-bilan{display:grid;grid-template-columns:auto minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:stretch;}
.pret-gauge{display:flex;align-items:center;justify-content:center;}
.pret-col{border-radius:22px;padding:18px 20px;background:linear-gradient(180deg,#f7f9fc,#eef2f8);box-shadow:inset 0 1px 0 #fff,0 10px 22px -16px rgba(18,48,92,.45);display:flex;flex-direction:column;gap:8px;min-width:0;}
.pret-col.accent{background:linear-gradient(180deg,#ffffff,#e3eaf5);}
.pret-total{font-size:32px;line-height:38px;font-weight:800;color:#12305c;letter-spacing:-.02em;}
.pret-lignes{display:flex;flex-direction:column;gap:6px;}
.pret-ligne{display:grid;grid-template-columns:12px minmax(0,1fr) auto;line-height:19px;gap:8px;align-items:baseline;font-size:13px;font-weight:600;color:#0b1b33;}
.pret-ligne .sw,.pret .sw,.pret-tableau .sw{width:10px;height:10px;border-radius:3px;display:inline-block;}
.pret-ligne-txt .hint{font-size:11px;}
.pret-leg{margin-top:10px;}
.pret-raye{background:repeating-linear-gradient(135deg,#c3d2ea 0 3px,#ffffff 3px 6px)!important;box-shadow:inset 0 0 0 1px #c3d2ea;}
.pret-duo{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;}
.pret-bloc{border:1px solid #e6ebf3;border-radius:22px;padding:18px 20px;display:flex;flex-direction:column;gap:12px;min-width:0;}
.pret-mens{font-size:26px;line-height:32px;font-weight:800;color:#12305c;font-variant-numeric:tabular-nums;}
.pret-mens span{font-size:13px;font-weight:600;color:#4b5b72;}
.pret-facts dd{font-size:17px;}
.pret-dd-hint{font-family:Manrope,sans-serif;font-size:12px;font-weight:600;color:#4b5b72;white-space:normal;}
.pret-courbe{display:flex;flex-direction:column;gap:10px;}
.pret-courbe-head{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px 16px;}
.pret-svg{width:100%;height:auto;display:block;user-select:none;-webkit-user-select:none;}
.pret-tableau{gap:16px;}
.pret-repli{display:flex;justify-content:space-between;align-items:center;gap:12px;flex:1;min-width:0;padding:0;border:none;background:none;text-align:left;cursor:pointer;color:inherit;font:inherit;}
.pret-chev{display:inline-flex;flex:0 0 auto;transition:transform .2s;transform:rotate(-90deg);}
.pret-chev.on{transform:none;}
.pret-csv{display:inline-flex;align-items:center;gap:6px;}
.pret-tab{display:flex;flex-direction:column;}
.pret-tr{display:grid;grid-template-columns:minmax(92px,1.1fr) minmax(90px,1.6fr) repeat(2,minmax(0,1fr)) minmax(0,1.2fr) 24px;gap:10px;align-items:center;width:100%;text-align:left;font:inherit;color:inherit;background:none;border:none;padding:10px 12px;}
.pret-tr.ass{grid-template-columns:minmax(92px,1.1fr) minmax(90px,1.4fr) repeat(3,minmax(0,1fr)) minmax(0,1.2fr) 24px;}
.pret-th{font-size:11px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#4b5b72;border-bottom:2px solid #d5dde8;}
.pret-tr .num{text-align:right;font-size:13px;}
.pret-tr .strong{font-weight:700;color:#12305c;}
.pret-an{border-bottom:1px solid #e6ebf3;}
.pret-an-row{cursor:pointer;border-radius:14px;}
.pret-an-row:hover{background:#f3f6fb;}
.pret-an-row:focus-visible,.pret-m:focus-visible{outline:3px solid #1fb5c9;outline-offset:-3px;}
.pret-an.cur>.pret-an-row{background:linear-gradient(180deg,#f3f6fb,#e3eaf5);box-shadow:inset 3px 0 0 #1fb5c9;}
.pret-an-nom{font-weight:800;font-size:15px;color:#0b1b33;display:flex;flex-direction:column;}
.pret-an-nom small{font-size:11px;font-weight:600;color:#4b5b72;}
.pret-mini{display:flex;gap:2px;height:12px;min-width:8px;border-radius:999px;overflow:hidden;box-shadow:0 3px 6px -3px rgba(18,48,92,.4);}
.pret-mini i{display:block;height:100%;}
.pret-chev{width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:#eef2f8;font-weight:800;color:#12305c;}
.pret-mois{padding:4px 0 10px;}
.pret-m{cursor:pointer;border-radius:12px;padding:7px 12px;font-size:13px;}
.pret-m:hover{background:#f3f6fb;}
.pret-m.on{background:linear-gradient(180deg,#2a5394,#12305c);color:#fff;box-shadow:0 6px 14px -6px rgba(18,48,92,.6);}
.pret-m.on .strong,.pret-m.on small{color:#fff;}
.pret-m.on .pret-mini{box-shadow:0 0 0 2px rgba(255,255,255,.7);}
.pret-resume{display:flex;align-items:center;gap:14px;}
.pret-resume-tot{display:flex;flex-direction:column;gap:10px;min-width:0;}
.pret-resume .pret-total{font-size:24px;line-height:30px;}
.pret-m-date{display:flex;align-items:center;gap:8px;font-weight:600;}
.pret-m-date i{width:8px;height:8px;border-radius:50%;border:2px solid #86a6d6;flex:none;}
.pret-m.paye .pret-m-date i{background:#1fb5c9;border-color:#1fb5c9;}
.pret-m-date small{font-size:11px;color:#8392a8;font-weight:600;}
.pret-notes{gap:8px;}
.pret-mob{display:none;}
@media (max-width:768px){
  .pret-machine{padding:18px 16px 14px;border-radius:22px;}
  .pret-date{font-size:26px;line-height:32px;}
  .pret-sous{font-size:13px;}
  .pret-play span{display:none;}
  .pret-play{padding:10px;}
  .pret-rail{padding:0 10px;}
  .pret-reperes{left:10px;right:10px;}
  .pret-bilan{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;}
  .pret-col{padding:14px;}
  .pret-annees span.mid{display:none;}
  .pret-pas{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));}
  .pret-pas button{padding:8px 2px;font-size:12px;white-space:nowrap;letter-spacing:-.01em;}
  .pret-pas button.auj{grid-column:1 / -1;order:5;}
  .pret-vue .seg{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);border-radius:22px;width:100%;}
  .pret-vue .seg button{white-space:normal;}
  .pret-duo{grid-template-columns:minmax(0,1fr);}
  .pret-bloc{padding:14px;}
  .pret-tr,.pret-tr.ass{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 24px;gap:4px 10px;padding:10px 8px;}
  .pret-th{display:none;}
  .pret-tr .num{display:none;}
  .pret-tr .num.strong{display:block;}
  .pret-an-row .pret-c-bar{grid-column:1 / 3;grid-row:2;}
  .pret-m,.pret-m.ass{grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) 0;}
  .pret-m .pret-c-bar{display:none;}
  .pret-mob{display:block;grid-column:1 / -1;font-size:12px;font-weight:600;color:#4b5b72;font-variant-numeric:tabular-nums;}
  .pret-an-row .pret-mob{grid-row:3;}
  .pret-m.on .pret-mob{color:#c9d5e8;}
}
@media (max-width:400px){
  .pret-bilan{grid-template-columns:minmax(0,1fr);}
  .pret-repere.moitie{display:none;}
  .pret .pret-facts{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}
  .pret-facts dd{font-size:15px;}
  .pret-dd-hint{display:block;}
}
@media (max-width:360px){
  .pret .pret-facts{grid-template-columns:minmax(0,1fr);}
  .pret-resume{gap:10px;}
  .pret-resume .pret-total{font-size:21px;line-height:26px;}
}
`;
