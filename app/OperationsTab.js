"use client";
// Onglet Opérations : chaque opération des 12 derniers mois, par semaine, par mois, sur 6 ou 12 mois.
// Qui dépense, où part l'argent, qui verse à qui, et un bilan par étiquette (salaires, charges...).
import { useMemo, useRef, useState } from "react";
import { analyser, mouvements, libelleNoeud, FILLES, PERSONNES } from "../lib/flux";
import { posteIcone, catLabel, posteCourt } from "../lib/postes";
import { famille, etiquette, etiquetteFine, sommes, parEtiquette, FILTRES, etendue, periode, couverture, serie, dans, moisCouverts, jourMois, ajouterJours, ajouterMois, moisDe, moisComplet, nomMois } from "../lib/tags";
import { T, PERS, persOf, NOM_PERS, eur0, eur2, signedEur, Card, CardHead, Note, Segmented, PersonChips, Track, Donut, Legend, Tile, Sphere, Tag, Icon, HeroActions, HeroExtra, useHeroText, ReloadButton, useEtroit } from "./ui";

const JOURS = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const jourCourt = (iso) => {
  const d = new Date(`${iso}T12:00:00`);
  return `${JOURS[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const pctTxt = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(Math.round(x * 100))} %`;
const sum = (a, f) => a.reduce((s, x) => s + (f(x) || 0), 0);
const point = (s) => (/[.!]$/.test(s) ? s : `${s}.`);
const niceCeil = (v) => {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
};
const kEur = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€` : `${Math.round(v)} €`);

// Couleurs des familles (palette vérifiée : écarts suffisants, y compris pour le daltonisme).
export const COUL = { quotidien: "#2a5394", charges: "#cc7d1d", epargne: "#8e5db8", entrees: "#18a06c", salaire: "#18a06c", revenu: "#7cc8a4" };
const DONUT = [T.navy, T.navy2, T.navy3, T.navy4, T.signal, T.navy5];
const TYPES = [["semaine", "Semaine"], ["mois", "Mois"], ["6m", "6 mois"], ["12m", "12 mois"]];
const BILAN = ["salaire", "revenu", "quotidien", "charges", "epargne"];
const NOM_FAM = { salaire: "Salaires", revenu: "Autres entrées", quotidien: "Quotidien", charges: "Charges", epargne: "Mis de côté" };
const DETAIL_FAM = { salaire: "virements de RENNER ENERGIES, PORTAD, EPSA et HIWAY", revenu: "CAF, remboursements, virements reçus", quotidien: "courses, carburant, loisirs, santé", charges: "prêt, impôts, factures, abonnements, frais", epargne: "livrets, placements, épargne des filles" };

// Nom lisible d'un compte, avec son titulaire quand deux comptes portent le même nom.
function nomCompte(t) {
  const n = (t.compte || "").replace(/^Compte Courant /i, "Courant ").replace(/^Compte commun /i, "Commun ");
  return t.fiche?.ambigu && t.personne ? `${n} ${t.personne}` : n;
}
function genreCompte(nom) {
  const n = (nom || "").toUpperCase();
  if (/LIVRET/.test(n)) return "livret A";
  if (/LINXEA|ASSURANCE VIE|SPIRICA/.test(n)) return "assurance vie";
  if (/CTO/.test(n)) return "CTO";
  return "compte";
}

// Une seule ligne par virement apparié : celle qui porte le « mis de côté », sinon la sortie.
const visible = (t) => !t.paire || (t.nature === "epargne" ? true : t.paire.nature === "epargne" ? false : t.montant < 0);

// ─── Courbe miniature des tuiles ─────────────────────────────────────────────
function Sparkline({ values, on, color }) {
  if (values.length < 2) return null;
  const W = 120;
  const H = 34;
  const lo = Math.min(0, ...values);
  const hi = Math.max(1, ...values);
  const X = (i) => (i / (values.length - 1)) * W;
  const Y = (v) => H - 3 - ((v - lo) / (hi - lo || 1)) * (H - 6);
  const d = values.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  return (
    <svg aria-hidden="true" viewBox={`-4 0 ${W + 8} ${H}`} preserveAspectRatio="none" className="spark">
      <path d={`${d} L${W},${H} L0,${H} Z`} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {values.map((v, i) => (on.includes(i) ? <circle key={i} cx={X(i)} cy={Y(v)} r="3.5" fill="#fff" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" /> : null))}
    </svg>
  );
}

function Kpi({ tile, tone, badge, label, value, sub, values, on, color }) {
  return (
    <article className="card lift kpi">
      <div className="kpi-top">
        <Tile icon={tile} tone={tone} />
        {badge && <span className="badge">{badge}</span>}
      </div>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {values && <Sparkline values={values} on={on} color={color} />}
      {sub && <span className="kpi-sub">{sub}</span>}
    </article>
  );
}

// ─── Évolution : sorties empilées (quotidien, charges, mis de côté) et courbe des entrées ───
function Evolution({ points, actifs, onPick, etroit, pas }) {
  const [survol, setSurvol] = useState(null);
  if (!points.length) return null;
  const W = etroit ? 340 : 1000;
  const H = etroit ? 190 : 230;
  const G = etroit ? 40 : 56; // marge gauche pour l'axe
  const D = etroit ? 14 : 10; // marge droite : la dernière étiquette reste lisible
  const hiV = Math.max(1, ...points.map((p) => Math.max(p.entrees, p.quotidien + p.charges + Math.max(0, p.epargne))));
  const hi = niceCeil(hiV);
  const pw = (W - G - D) / points.length;
  const bw = Math.min(etroit ? 18 : 44, pw * 0.56);
  const Y = (v) => H - (v / hi) * H;
  const cx = (i) => G + pw * i + pw / 2;
  const ligne = points.map((p, i) => `${i ? "L" : "M"}${cx(i).toFixed(1)},${Y(p.entrees).toFixed(1)}`).join(" ");
  const graduations = [0, 0.5, 1].map((k) => hi * k);
  const montre = survol ?? points.findLastIndex((p) => actifs.includes(p.cle));
  const p = points[montre];
  const pas2 = etroit && points.length > 8 ? 2 : 1;
  const aria = `${pas === "semaine" ? "Par semaine" : "Par mois"} : ${points.map((q) => `${q.court}, entrées ${eur0(q.entrees)}, quotidien ${eur0(q.quotidien)}, charges ${eur0(q.charges)}, mis de côté ${eur0(q.epargne)}`).join(" ; ")}.`;
  return (
    <div className="evo">
      <svg role="img" aria-label={aria} viewBox={`0 -14 ${W} ${H + 40}`} style={{ width: "100%", height: "auto", display: "block" }} onMouseLeave={() => setSurvol(null)}>
        <g fontFamily="JetBrains Mono, monospace" fontSize={etroit ? 12 : 12} fill={T.muted}>
          {graduations.map((g) => (
            <g key={g}>
              <line x1={G} x2={W - D} y1={Y(g)} y2={Y(g)} stroke={g === 0 ? T.line : T.lineSoft} strokeWidth="1" />
              <text x={G - 6} y={Y(g) + 4} textAnchor="end">{kEur(g)}</text>
            </g>
          ))}
        </g>
        {points.map((q, i) => {
          const on = actifs.includes(q.cle);
          const segs = [["quotidien", q.quotidien], ["charges", q.charges], ["epargne", Math.max(0, q.epargne)]].filter(([, v]) => v > 0.5);
          let base = H;
          const x0 = cx(i) - bw / 2;
          const x1 = cx(i) + bw / 2;
          return (
            <g key={q.cle} opacity={on || survol === i ? 1 : 0.42}>
              {segs.map(([k, v], j) => {
                // Empilé du bas vers le haut, 2 px d'écart entre deux segments, haut arrondi.
                const h = (v / hi) * H;
                const haut = base - h;
                base = haut;
                const dessus = j === segs.length - 1;
                const y0 = dessus ? haut : haut + 2;
                const hh = Math.max(0.5, h - (dessus ? 0 : 2));
                if (!dessus) return <rect key={k} x={x0} y={y0} width={bw} height={hh} fill={COUL[k]} />;
                const r = Math.min(4, hh, bw / 2);
                return <path key={k} d={`M${x0},${y0 + hh} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x1 - r} Q${x1},${y0} ${x1},${y0 + r} V${y0 + hh} Z`} fill={COUL[k]} />;
              })}
              {q.enCours && <text x={cx(i)} y={H + 34} textAnchor="middle" fontSize={11} fill={T.muted} fontFamily="Manrope, sans-serif">en cours</text>}
            </g>
          );
        })}
        <path d={ligne} fill="none" stroke={COUL.entrees} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((q, i) => (
          <circle key={q.cle} cx={cx(i)} cy={Y(q.entrees)} r={montre === i ? 5.5 : 4} fill="#fff" stroke={COUL.entrees} strokeWidth="2.5" />
        ))}
        <g fontFamily="Manrope, sans-serif" fontSize={etroit ? 12 : 12} fontWeight="700" fill={T.ink}>
          {points.map((q, i) => (i % pas2 === (points.length - 1) % pas2 ? <text key={q.cle} x={cx(i)} y={H + 20} textAnchor="middle" fill={actifs.includes(q.cle) ? T.navy : T.muted}>{q.court}</text> : null))}
        </g>
        {points.map((q, i) => (
          <rect key={q.cle} x={G + pw * i} y={-14} width={pw} height={H + 54} fill="transparent" style={{ cursor: "pointer" }}
            onMouseEnter={() => setSurvol(i)} onClick={() => onPick(q)}>
            <title>{`${q.court} : entrées ${eur0(q.entrees)}, quotidien ${eur0(q.quotidien)}, charges ${eur0(q.charges)}, mis de côté ${eur0(q.epargne)}`}</title>
          </rect>
        ))}
        {montre >= 0 && <line x1={cx(montre)} x2={cx(montre)} y1={-6} y2={H} stroke={T.navy} strokeOpacity="0.18" strokeWidth="1" strokeDasharray="3 3" pointerEvents="none" />}
      </svg>
      {p && (
        <div className="evo-detail" aria-live="polite">
          <b>{pas === "semaine" ? `Semaine du ${jourMois(p.cle)}` : `${nomMois(p.cle)[0].toUpperCase()}${nomMois(p.cle).slice(1)} ${p.cle.slice(0, 4)}`}{p.enCours ? " (en cours)" : ""}{p.partiel ? " (partiel)" : ""}</b>
          <span><i style={{ background: COUL.entrees }} />Entrées <span className="mono">{eur0(p.entrees)}</span></span>
          <span><i style={{ background: COUL.quotidien }} />Quotidien <span className="mono">{eur0(p.quotidien)}</span></span>
          <span><i style={{ background: COUL.charges }} />Charges <span className="mono">{eur0(p.charges)}</span></span>
          <span><i style={{ background: COUL.epargne }} />Mis de côté <span className="mono">{p.epargne < 0 ? `−${eur0(-p.epargne)}` : eur0(p.epargne)}</span></span>
        </div>
      )}
    </div>
  );
}

// ─── Schéma des flux (bureau) ──────────────────────────────────────────────
const ORDRE_G = ["Lionel|courant", "Ophélie|courant", "Commun|courant", "Lionel|epargne", "Ophélie|epargne", "Commun|epargne"];
const ORDRE_D = ["Commun|courant", "Lionel|courant", "Ophélie|courant", "Lionel|epargne", "Ophélie|epargne", "Commun|epargne", "Alizée", "Noémie", "Camille", "Extérieur"];
const couleurNoeud = (n) => (n === "Extérieur" ? PERS.Extérieur.c : persOf(n.split("|")[0]).c);

function Sankey({ flux }) {
  const total = sum(flux, (f) => f.v);
  if (!total) return null;
  const S = 340 / total;
  const place = (keys, side, gap) => {
    const out = {};
    let y = 0;
    for (const k of keys) {
      const v = sum(flux.filter((f) => f[side] === k), (f) => f.v);
      out[k] = { y, h: Math.max(v * S, 3), v };
      y += out[k].h + gap;
    }
    return [out, y - gap];
  };
  const gauche = ORDRE_G.filter((k) => flux.some((f) => f.de === k));
  const droite = ORDRE_D.filter((k) => flux.some((f) => f.vers === k));
  const [LP, lh] = place(gauche, "de", 16);
  const [RP, rh] = place(droite, "vers", 16);
  const H = Math.max(lh, rh);
  const rIn = {};
  for (const d of droite) {
    let y = RP[d].y;
    for (const f of flux.filter((f) => f.vers === d).sort((a, b) => gauche.indexOf(a.de) - gauche.indexOf(b.de))) {
      rIn[`${f.de}>${f.vers}`] = y;
      y += f.v * S;
    }
  }
  const paths = [];
  for (const s of gauche) {
    let y = LP[s].y;
    for (const f of flux.filter((f) => f.de === s).sort((a, b) => droite.indexOf(a.vers) - droite.indexOf(b.vers))) {
      const h = f.v * S;
      const d0 = rIn[`${f.de}>${f.vers}`];
      paths.push({ id: `g${paths.length}`, d: `M14,${y.toFixed(1)} C280,${y.toFixed(1)} 280,${d0.toFixed(1)} 546,${d0.toFixed(1)} L546,${(d0 + h).toFixed(1)} C280,${(d0 + h).toFixed(1)} 280,${(y + h).toFixed(1)} 14,${(y + h).toFixed(1)} Z`, a: couleurNoeud(f.de), b: couleurNoeud(f.vers) });
      y += h;
    }
  }
  const label = (k, pos, x, anchor) => {
    const cy = pos.y + pos.h / 2 + 8;
    const name = libelleNoeud(k);
    if (pos.h > 60)
      return (
        <g key={`${anchor}${k}`}>
          <text x={x} y={cy - 4} textAnchor={anchor} fontWeight="800">{name}</text>
          <text x={x} y={cy + 14} textAnchor={anchor} fill={T.muted} fontFamily="JetBrains Mono, monospace" fontSize="13">{eur0(pos.v)}</text>
        </g>
      );
    return (
      <text key={`${anchor}${k}`} x={x} y={cy + 5} textAnchor={anchor} fontWeight="800">
        {name} <tspan fill={T.muted} fontWeight="500" fontFamily="JetBrains Mono, monospace" fontSize="13">{eur0(pos.v)}</tspan>
      </text>
    );
  };
  const aria = `Flux : ${gauche.map((k) => `${libelleNoeud(k)} verse ${eur0(LP[k].v)}`).join(", ")}. Arrivées : ${droite.map((k) => `${libelleNoeud(k)} ${eur0(RP[k].v)}`).join(", ")}.`;
  return (
    <svg role="img" aria-label={aria} viewBox={`0 0 970 ${Math.ceil(H + 20)}`} style={{ width: "100%", height: "auto", display: "block" }}>
      <defs>
        {paths.map((p) => (
          <linearGradient key={p.id} id={`sk${p.id}`} x1="0" x2="1">
            <stop offset="0" stopColor={p.a} stopOpacity="0.55" />
            <stop offset="1" stopColor={p.b} stopOpacity="0.42" />
          </linearGradient>
        ))}
        <filter id="skNode" x="-60%" y="-20%" width="220%" height="140%">
          <feDropShadow dx="0" dy="4" stdDeviation="4" floodColor="#12305c" floodOpacity="0.35" />
        </filter>
      </defs>
      <g transform="translate(196,8)">
        {paths.map((p) => (
          <path key={p.id} d={p.d} fill={`url(#sk${p.id})`} />
        ))}
        <g filter="url(#skNode)">
          {gauche.map((k) => (
            <rect key={`l${k}`} x="0" y={LP[k].y} width="14" height={LP[k].h} rx={Math.min(7, LP[k].h / 2)} fill={couleurNoeud(k)} />
          ))}
          {droite.map((k) => (
            <rect key={`r${k}`} x="546" y={RP[k].y} width="14" height={RP[k].h} rx={Math.min(7, RP[k].h / 2)} fill={couleurNoeud(k)} />
          ))}
        </g>
      </g>
      <g fontFamily="Manrope, system-ui, sans-serif" fontSize="14" fill={T.ink}>
        {gauche.map((k) => label(k, LP[k], 184, "end"))}
        {droite.map((k) => label(k, RP[k], 770, "start"))}
      </g>
    </svg>
  );
}

// ─── Liste « qui verse à qui » (mobile) ─────────────────────────────────────
function FluxListe({ flux }) {
  const sources = ORDRE_G.filter((k) => flux.some((f) => f.de === k));
  const echelle = niceCeil(Math.max(...sources.map((s) => sum(flux.filter((f) => f.de === s), (f) => f.v))));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {sources.map((s) => {
        const p = s.split("|")[0];
        const rows = flux.filter((f) => f.de === s).sort((a, b) => b.v - a.v);
        return (
          <div key={s} className="flow-box">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <Sphere p={s.endsWith("epargne") ? "Épargne" : p} label={s.endsWith("epargne") ? "É" : undefined} size={34} />
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 800 }}>{libelleNoeud(s)}</span>
              <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{eur0(sum(rows, (r) => r.v))}</span>
            </div>
            {rows.map((r) => {
              const c = r.vers === "Extérieur" ? PERS.Extérieur : persOf(r.vers.split("|")[0]);
              return (
                <div key={r.vers} className="flow-row">
                  <Icon name="arrow" size={16} color={T.muted} stroke={2.4} />
                  <span style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
                    <span style={{ fontWeight: 700, overflowWrap: "anywhere" }}>
                      {libelleNoeud(r.vers)} {r.detail && <span className="hint">{r.detail}</span>}
                      {r.retrait && <Tag tone="orange">retrait d'épargne</Tag>}
                    </span>
                    <Track parts={[{ value: r.v, grad: c.bar }]} max={echelle} height={8} />
                  </span>
                  <span className="mono" style={{ textAlign: "right", fontWeight: 600 }}>{eur0(r.v)}</span>
                </div>
              );
            })}
          </div>
        );
      })}
      <Note>Barres à la même échelle : une barre pleine vaut {eur0(echelle)}.</Note>
    </div>
  );
}

export function OperationsTab({ finary }) {
  const d = finary.data;
  const etroit = useEtroit();
  const A = useMemo(() => (d ? analyser(d.transactions || [], d.comptes || []) : null), [d]);
  const e = useMemo(() => (A ? etendue(A.rows) : null), [A]);
  const [type, setType] = useState("semaine");
  const [cleSem, setCleSem] = useState(null);
  const [cleMois, setCleMois] = useState(null);
  const [qui, setQui] = useState("Famille");
  const [compte, setCompte] = useState("");
  const [filtre, setFiltre] = useState("sorties");
  const [etiq, setEtiq] = useState("");
  const [q, setQ] = useState("");
  const [ouvert, setOuvert] = useState(null);
  const [bilanOuvert, setBilanOuvert] = useState(() => new Set());
  const [nb, setNb] = useState(12);
  const listeRef = useRef(null);

  const P = e ? periode(type, type === "semaine" ? cleSem : type === "mois" ? cleMois : null, e) : null;
  const cov = couverture(P, e);
  const match = (t) => (qui === "Famille" || t.personne === qui) && (!compte || t.compte === compte);
  const rowsM = useMemo(() => (A ? A.rows.filter(match) : []), [A, qui, compte]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = P ? rowsM.filter((t) => dans(t, P.du, P.au)) : [];
  const tot = sommes(cur);

  // Période précédente de même durée, quand les opérations la couvrent.
  const precedente = (() => {
    if (!P || !e) return null;
    if (type === "semaine") {
      const w = ajouterJours(P.cle, -7);
      return w >= e.semaines[0] ? periode("semaine", w, e) : null;
    }
    if (type === "mois") {
      const m = ajouterMois(P.cle, -1);
      const pp = periode("mois", m, e);
      return pp.du >= e.debut ? { ...pp, au: P.enCours ? ajouterJours(pp.du, Number(P.au.slice(8, 10)) - 1) : pp.au } : null;
    }
    return null;
  })();
  const totP = precedente ? sommes(rowsM.filter((t) => dans(t, precedente.du, precedente.au))) : null;
  const pas = type === "semaine" ? "semaine" : "mois";
  const points = useMemo(() => serie(rowsM, e, pas), [rowsM, e, pas]);
  const actifs = P ? points.filter((p) => p.du <= P.au && p.au >= P.du).map((p) => p.cle) : [];
  const onIdx = points.map((p, i) => (actifs.includes(p.cle) ? i : -1)).filter((i) => i >= 0);
  const nbMois = cov && !cov.vide ? moisCouverts(cov.du, cov.au) : 1;
  const parMois = (v) => (type === "6m" || type === "12m" ? `≈ ${eur0(v / nbMois)} par mois` : null);
  const comptes = useMemo(() => [...new Set((A?.rows || []).map((t) => t.compte).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), [A]);

  const sync = (d?.synthese || []).find((r) => r.cle === "derniere_synchro")?.texte;
  const syncTxt = sync ? new Date(sync).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).replace(":", " h ") : null;
  useHeroText({
    eyebrow: P ? `Opérations bancaires · ${P.label}` : "Opérations bancaires",
    title: "Où est parti l'argent",
    sub: syncTxt ? `Chaque opération de vos comptes, relue de Finary le ${syncTxt}.` : "Chaque opération de vos comptes, relue de Finary chaque dimanche.",
  });

  // Choisir une période depuis la courbe ou le bilan.
  const choisir = (t, cle) => {
    setType(t);
    if (t === "semaine") setCleSem(cle);
    if (t === "mois") setCleMois(cle);
    setNb(12);
  };
  const versListe = () => setTimeout(() => listeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  const voirPersonne = (p) => {
    setQui(p);
    setFiltre("sorties");
    setEtiq("");
    setQ("");
    setNb(30);
    versListe();
  };

  // Navigation semaine par semaine, mois par mois.
  const moisDispo = (() => {
    if (!e) return [];
    const out = [];
    for (let m = moisDe(e.debut); m <= moisDe(e.fin); m = ajouterMois(m, 1)) out.push(m);
    return out;
  })();
  const pasPeriode = (n) => {
    if (type === "semaine") {
      const i = e.semaines.indexOf(P.cle) + n;
      if (i >= 0 && i < e.semaines.length) setCleSem(e.semaines[i]);
    } else if (type === "mois") {
      const i = moisDispo.indexOf(P.cle) + n;
      if (i >= 0 && i < moisDispo.length) setCleMois(moisDispo[i]);
    }
  };
  const peutAvant = type === "semaine" ? P && e.semaines.indexOf(P.cle) > 0 : type === "mois" ? P && moisDispo.indexOf(P.cle) > 0 : false;
  const peutApres = type === "semaine" ? P && e.semaines.indexOf(P.cle) < e.semaines.length - 1 : type === "mois" ? P && moisDispo.indexOf(P.cle) < moisDispo.length - 1 : false;

  // Postes de sortie
  const sorties = cur.filter((t) => t.nature === "quotidien" || t.nature === "charges");
  const totalSorties = tot.quotidien + tot.charges;
  const postes = (() => {
    const m = new Map();
    for (const t of sorties) {
      const k = `${t.categorie}|${t.sous_categorie || ""}`;
      if (!m.has(k)) m.set(k, { k, label: posteCourt(t), cat: catLabel(t), charge: t.nature === "charges", rows: [], total: 0 });
      const g = m.get(k);
      g.rows.push(t);
      g.total -= t.montant;
    }
    return [...m.values()].filter((g) => g.total > 0.005).sort((a, b) => b.total - a.total);
  })();
  const top = postes.slice(0, 5);
  const autres = postes.slice(5);
  const sansSc = sorties.filter((t) => !t.sous_categorie).length;
  const topDe = (rows) => {
    const m = new Map();
    for (const t of rows) m.set(posteCourt(t), (m.get(posteCourt(t)) || 0) - t.montant);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  // Qui dépense
  const parPersonne = PERSONNES.map((p) => {
    const r = sorties.filter((t) => t.personne === p);
    return { p, q: -sum(r.filter((t) => t.nature === "quotidien"), (t) => t.montant), c: -sum(r.filter((t) => t.nature === "charges"), (t) => t.montant), n: r.length, top: topDe(r.filter((t) => t.nature === "quotidien"))[0] };
  });
  const actifsP = parPersonne.filter((x) => x.q + x.c > 0.005).sort((a, b) => b.q + b.c - (a.q + a.c));
  const muets = parPersonne.filter((x) => x.q + x.c <= 0.005).map((x) => NOM_PERS[x.p] || x.p);
  const maxP = Math.max(1, ...actifsP.map((x) => x.q + x.c));

  // Mouvements entre comptes, sur la période choisie
  const mv = mouvements(A ? A.rows.filter((t) => P && dans(t, P.du, P.au)) : []).filter((m) => {
    const pers = (n) => (n || "").split("|")[0];
    if (qui !== "Famille" && pers(m.de) !== qui && pers(m.vers) !== qui) return false;
    if (compte && m.t.compte !== compte && m.t.paire?.compte !== compte) return false;
    return true;
  });
  const flux = (() => {
    const m = new Map();
    for (const x of mv) {
      const k = `${x.de}>${x.vers}`;
      if (!m.has(k)) m.set(k, { de: x.de, vers: x.vers, v: 0, dest: new Map() });
      const f = m.get(k);
      f.v += x.montant;
      const g = x.t.paire ? genreCompte(x.t.paire.compte) : x.t.fille ? "CTO" : null;
      if (g) f.dest.set(g, (f.dest.get(g) || 0) + x.montant);
    }
    return [...m.values()].map((f) => ({ ...f, retrait: f.de.endsWith("|epargne") && f.vers.endsWith("|courant"), detail: FILLES.includes(f.vers) ? [...f.dest.entries()].map(([g, v]) => `${g} ${eur0(v)}`).join(", ") : null }));
  })();
  const principaux = (() => {
    const m = new Map();
    for (const x of mv) {
      if (FILLES.includes(x.vers) || x.vers === "Extérieur") continue;
      const k = `${nomCompte(x.t)}>${nomCompte(x.t.paire)}`;
      if (!m.has(k)) m.set(k, { de: nomCompte(x.t), vers: nomCompte(x.t.paire), v: 0, retrait: x.de.endsWith("|epargne") && x.vers.endsWith("|courant") });
      m.get(k).v += x.montant;
    }
    const filles = FILLES.map((f) => {
      const r = mv.filter((x) => x.vers === f);
      if (!r.length) return null;
      const de = [...new Set(r.map((x) => x.t.personne))];
      const dest = new Map();
      for (const x of r) {
        const g = x.t.paire ? genreCompte(x.t.paire.compte) : "CTO";
        dest.set(g, (dest.get(g) || 0) + x.montant);
      }
      return { de: de.length > 1 ? de.map((p) => NOM_PERS[p] || p).join(" et ") : nomCompte(r[0].t), vers: f, v: sum(r, (x) => x.montant), sub: [...dest.entries()].map(([g, v]) => `${g} ${eur0(v)}`).join(" · ") };
    }).filter(Boolean);
    return [...[...m.values()].sort((a, b) => b.v - a.v).slice(0, 4), ...filles];
  })();
  const exterieur = mv.filter((x) => x.vers === "Extérieur");

  // Bilan par étiquette : la dernière semaine, le dernier mois complet, 6 et 12 mois complets.
  const colonnes = e
    ? [periode("semaine", e.derniere, e), periode("mois", moisComplet(e.fin), e), periode("6m", null, e), periode("12m", null, e)].map((c) => {
        const cv = couverture(c, e);
        const rows = cv.vide ? [] : rowsM.filter((t) => dans(t, cv.du, cv.au));
        return { ...c, cv, rows, s: sommes(rows), nbm: cv.vide ? 0 : moisCouverts(cv.du, cv.au), titre: c.type === "semaine" ? "Dernière semaine" : c.type === "mois" ? `${nomMois(c.cle)[0].toUpperCase()}${nomMois(c.cle).slice(1)}` : c.court };
      })
    : [];
  const sousLignes = (f) => {
    const ref = parEtiquette(colonnes[3]?.rows || [], f).slice(0, 8);
    return ref.map((r) => ({ k: r.k, vals: colonnes.map((c) => parEtiquette(c.rows, f).find((x) => x.k === r.k)?.total || 0) }));
  };
  const ouvrirBilan = (f) => setBilanOuvert((s) => {
    const n = new Set(s);
    n.has(f) ? n.delete(f) : n.add(f);
    return n;
  });
  const depuisBilan = (c, f, sous) => {
    choisir(c.type, c.cle);
    setFiltre(f);
    setEtiq(sous || "");
    setQ("");
    setNb(30);
    versListe();
  };

  // Liste
  const needle = q.trim().toLowerCase();
  const vis = cur.filter(visible);
  const familles = FILTRES.find(([k]) => k === filtre)?.[2];
  const parFiltre = vis.filter((t) => !familles || familles.includes(famille(t)));
  const etiquettes = (() => {
    const m = new Map();
    for (const t of parFiltre) {
      const k = etiquetteFine(t);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "fr"));
  })();
  const etiqOk = etiq && etiquettes.some(([k]) => k === etiq) ? etiq : "";
  const liste = parFiltre
    .filter((t) => !etiqOk || etiquetteFine(t) === etiqOk)
    .filter((t) => !needle || `${t.libelle} ${etiquette(t)} ${t.compte} ${t.paire?.compte || ""} ${Math.abs(t.montant).toFixed(2).replace(".", ",")}`.toLowerCase().includes(needle))
    .sort((a, b) => b.date.localeCompare(a.date) || a.montant - b.montant);
  const totListe = sommes(liste);
  const doublons = (A?.doublons || []).filter((t) => P && dans(t, P.du, P.au));
  const filtreActif = qui !== "Famille" || compte || etiqOk || needle || filtre !== "sorties";
  const effacer = () => {
    setQui("Famille");
    setCompte("");
    setFiltre("sorties");
    setEtiq("");
    setQ("");
    setNb(12);
  };

  const topQ = topDe(cur.filter((t) => t.nature === "quotidien"))[0];
  const topC = topDe(cur.filter((t) => t.nature === "charges")).slice(0, 3).map(([l]) => l.toLowerCase());
  const comparer = (a, b) => (b > 0 ? pctTxt(a / b - 1) : null);
  const libPrec = type === "semaine" ? "la semaine d'avant" : P?.enCours ? `au même jour de ${precedente ? nomMois(precedente.cle) : "le mois d'avant"}` : "le mois d'avant";

  // Choix de la durée et de la période. Affiché en haut de l'onglet et répété au-dessus de la liste.
  const controlePeriode = (sombre) => (
    <div className="periode-ctl">
      <Segmented dark={sombre} label="Durée" value={type} onChange={(k) => { setType(k); setNb(12); }} options={TYPES} />
      {(type === "semaine" || type === "mois") && P && (
        <div className="stepper" role="group" aria-label={type === "semaine" ? "Semaine" : "Mois"}>
          <button type="button" onClick={() => pasPeriode(-1)} disabled={!peutAvant} aria-label={type === "semaine" ? "Semaine précédente" : "Mois précédent"}>‹</button>
          <span aria-live="polite">{type === "semaine" ? P.court : `${P.court}${P.enCours ? " · en cours" : ""}`}</span>
          <button type="button" onClick={() => pasPeriode(1)} disabled={!peutApres} aria-label={type === "semaine" ? "Semaine suivante" : "Mois suivant"}>›</button>
        </div>
      )}
    </div>
  );

  const filtres = (
    <HeroExtra>
      <section aria-label="Filtres" className="hero-filters">
        {controlePeriode(true)}
        <PersonChips options={["Famille", ...PERSONNES]} value={qui} onChange={setQui} />
        <label className="pill-field hero-compte">
          <span className="pill-label">Compte</span>
          <select value={compte} onChange={(ev) => setCompte(ev.target.value)}>
            <option value="">Tous les comptes ({comptes.length})</option>
            {comptes.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
      </section>
    </HeroExtra>
  );

  if (!d) return null;
  if (!e)
    return (
      <>
        <HeroActions><ReloadButton finary={finary} /></HeroActions>
        <Card><p className="card-sub">Aucune opération pour l'instant. Elles arrivent avec la prochaine synchro du dimanche.</p></Card>
      </>
    );

  const val = (f) => points.map((p) => (f === "epargne" ? p.epargne : p[f]));
  return (
    <div className="stack">
      <HeroActions><ReloadButton finary={finary} /></HeroActions>
      {filtres}

      {cov?.partiel && (
        <p className="note-box" role="status">
          Les opérations sont recopiées depuis le {jourMois(e.debut)} {e.debut.slice(0, 4)} : cette période n'est couverte qu'à partir de cette date.
        </p>
      )}

      <section aria-label="Chiffres clés" className="grid-kpi">
        <Kpi tile="up" tone="green" label="Entrées" value={eur0(tot.entrees)} color={COUL.entrees} values={val("entrees")} on={onIdx}
          badge={totP ? comparer(tot.entrees, totP.entrees) : parMois(tot.entrees)}
          sub={tot.salaire > 0 ? `dont ${eur0(tot.salaire)} de salaires` : tot.entrees > 0 ? "aucun salaire sur la période" : "aucune entrée"} />
        <Kpi tile="cart" tone="navy" label="Quotidien" value={eur0(tot.quotidien)} color={COUL.quotidien} values={val("quotidien")} on={onIdx}
          badge={totP ? comparer(tot.quotidien, totP.quotidien) : parMois(tot.quotidien)}
          sub={[totP ? `${eur0(totP.quotidien)} ${libPrec}` : null, topQ && topQ[1] > 0.3 * tot.quotidien ? `dont ${eur0(topQ[1])} ${topQ[0].toLowerCase()}` : null].filter(Boolean).join(" · ") || `${tot.n.quotidien} opérations`} />
        <Kpi tile="box" tone="orange" label="Charges" value={eur0(tot.charges)} color={COUL.charges} values={val("charges")} on={onIdx}
          badge={totP ? signedEur(tot.charges - totP.charges) : parMois(tot.charges)} sub={topC.length ? topC.join(", ") : "aucune sur la période"} />
        <Kpi tile="down" tone="violet" label="Mis de côté" value={tot.epargne < 0 ? `−${eur0(-tot.epargne)}` : eur0(tot.epargne)} color={COUL.epargne} values={val("epargne")} on={onIdx}
          badge={totP ? signedEur(tot.epargne - totP.epargne) : parMois(tot.epargne)}
          sub={tot.epargne < 0 ? `plus repris que versé : ${eur0(-tot.epargne)} revenus sur les comptes courants` : "livrets, placements, épargne des filles"} />
      </section>

      <Card>
        <CardHead title="Évolution" sub={`${pas === "semaine" ? "Par semaine, du dimanche au samedi" : "Par mois"}. Barres : ce qui sort. Courbe : ce qui entre. Touche une colonne pour l'afficher.`}
          right={
            <div className="legend-inline" style={{ marginTop: 0 }}>
              <span><span aria-hidden="true" className="sw" style={{ background: COUL.quotidien }} />Quotidien</span>
              <span><span aria-hidden="true" className="sw" style={{ background: COUL.charges }} />Charges</span>
              <span><span aria-hidden="true" className="sw" style={{ background: COUL.epargne }} />Mis de côté</span>
              <span><span aria-hidden="true" className="sw-line" style={{ borderColor: COUL.entrees }} />Entrées</span>
            </div>
          } />
        <Evolution points={points} actifs={actifs} etroit={etroit} pas={pas} onPick={(p) => choisir(pas, p.cle)} />
      </Card>

      <div className="grid-auto-2">
        <Card>
          <CardHead title="Qui dépense" sub="Sorties de la période, par titulaire du compte débité. Touche un nom pour voir ses opérations." />
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {actifsP.map((x) => {
              const c = persOf(x.p);
              const nom = NOM_PERS[x.p] || x.p;
              return (
                <button key={x.p} type="button" className="person-row person-btn" onClick={() => voirPersonne(x.p)} aria-label={`Voir les opérations de ${nom}`}>
                  <Sphere p={x.p} size={52} />
                  <span style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
                    <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", gap: "2px 12px" }}>
                      <span style={{ fontSize: 15, fontWeight: 800 }}>{nom}</span>
                      <span className="mono" style={{ fontSize: 15, fontWeight: 600 }}>{eur0(x.q + x.c)}</span>
                    </span>
                    <Track max={maxP} parts={[{ value: x.q, grad: c.bar, title: `Quotidien ${eur0(x.q)}` }, { value: x.c, color: c.c, stripes: c.soft, title: `Charges ${eur0(x.c)}` }]} />
                    <span className="hint">
                      {eur0(x.q)} de quotidien{x.top && x.top[1] > 0.3 * x.q && x.q > 0 ? `, dont ${eur0(x.top[1])} ${x.top[0].toLowerCase()}` : ""} · {eur0(x.c)} de charges
                    </span>
                  </span>
                  <span aria-hidden="true" className="person-go"><Icon name="arrow" size={16} color={T.navy} stroke={2.4} /></span>
                </button>
              );
            })}
            {!actifsP.length && <p className="card-sub">Aucune sortie pour ce filtre.</p>}
          </div>
          <div className="legend-inline">
            <span><span aria-hidden="true" className="sw" style={{ background: T.muted }} />Quotidien</span>
            <span><span aria-hidden="true" className="sw" style={{ background: `repeating-linear-gradient(135deg, ${T.muted} 0 2px, #fff 2px 5px)`, border: `1px solid ${T.muted}` }} />Charges</span>
            {qui === "Famille" && muets.length > 0 && <span>{muets.join(", ")} : aucune sortie</span>}
            {qui !== "Famille" && <button type="button" className="link-btn" onClick={() => setQui("Famille")}>Revenir à toute la famille</button>}
          </div>
        </Card>

        <Card>
          <CardHead title="Par poste" sub={`${eur0(totalSorties)} de sorties sur la période. Touche un poste pour voir ses opérations.`} />
          <div className="poste-donut">
            <Donut size={etroit ? 168 : 200} label={`Répartition des sorties : ${top.map((p) => `${p.label} ${Math.round((p.total / (totalSorties || 1)) * 100)} %`).join(", ")}${autres.length ? `, autres ${Math.round((sum(autres, (p) => p.total) / (totalSorties || 1)) * 100)} %` : ""}.`}
              parts={[...top.map((p, i) => ({ value: p.total, color: DONUT[i], label: p.label })), ...(autres.length ? [{ value: sum(autres, (p) => p.total), color: DONUT[5], label: "Autres postes" }] : [])]}
              center={eur0(totalSorties)} sub={`${sorties.length} sortie${sorties.length > 1 ? "s" : ""}`} />
            <Legend items={[...top.map((p, i) => ({ color: DONUT[i], label: p.label, hint: p.charge ? "charge" : null, value: eur0(p.total) })), ...(autres.length ? [{ color: DONUT[5], label: `${autres.length} autre${autres.length > 1 ? "s" : ""} poste${autres.length > 1 ? "s" : ""}`, value: eur0(sum(autres, (p) => p.total)) }] : [])]} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {postes.slice(0, ouvert === "*" ? postes.length : 8).map((p) => {
              const open = ouvert === p.k;
              return (
                <div key={p.k} className="poste">
                  <button type="button" aria-expanded={open} onClick={() => setOuvert(open ? null : p.k)} className="poste-head">
                    <span style={{ fontSize: 14, fontWeight: 800, minWidth: 0 }}>
                      {p.label} <span className="hint">· {p.label !== p.cat ? `${p.cat} · ` : ""}{p.rows.length} op.{p.charge ? " · charge" : ""}</span>
                    </span>
                    <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{eur0(p.total)}</span>
                  </button>
                  {open && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "0 12px 12px" }}>
                      {p.rows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40).map((t) => (
                        <div key={t.cle} className="poste-op">
                          <span className="hint">{jourCourt(t.date)}</span>
                          <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{t.libelle} <span className="hint">· {nomCompte(t)}</span></span>
                          <span className="mono" style={{ fontWeight: 600 }}>{eur2(t.montant)}</span>
                        </div>
                      ))}
                      {p.rows.length > 40 && <span className="hint">et {p.rows.length - 40} autres, dans la liste du bas.</span>}
                    </div>
                  )}
                </div>
              );
            })}
            {postes.length > 8 && ouvert !== "*" && <button type="button" className="more-btn left" onClick={() => setOuvert("*")}>Afficher les {postes.length - 8} autres postes</button>}
            {!postes.length && <p className="card-sub">Aucune sortie pour ce filtre.</p>}
            {sansSc > 0 && <Note tone="box">{sansSc} sortie{sansSc > 1 ? "s" : ""} sur {sorties.length} n'ont que la catégorie de la banque. Demande à Claude, dans le projet Organisation Famille, une règle Finary pour les ranger.</Note>}
          </div>
        </Card>
      </div>

      <Card>
        <CardHead title="Mouvements entre comptes" sub={point(`Qui verse à qui : ${P.label.charAt(0).toLowerCase()}${P.label.slice(1)}`)} />
        {flux.length === 0 ? (
          <p className="card-sub">Aucun virement entre vos comptes pour ce filtre.</p>
        ) : (
          <>
            <div className="only-desktop">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 28, alignItems: "flex-start" }}>
                <div style={{ flex: "1.8 1 600px", minWidth: 0 }}>
                  <Sankey flux={flux} />
                </div>
                <div style={{ flex: "1 1 340px", display: "flex", flexDirection: "column", gap: 8 }}>
                  {principaux.map((r) => (
                    <div key={`${r.de}>${r.vers}`} className="vir-row">
                      <span style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 800, minWidth: 0 }}>
                        {r.de}
                        <span role="img" aria-label="vers" className="vir-arrow"><Icon name="arrow" size={14} color={T.navy} stroke={2.4} /></span>
                        {r.vers}
                        {r.retrait && <Tag tone="orange">retrait d'épargne</Tag>}
                        {r.sub && <span className="hint" style={{ fontWeight: 500 }}>{r.sub}</span>}
                      </span>
                      <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{eur0(r.v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="only-mobile">
              <FluxListe flux={flux} />
            </div>
            {exterieur.length > 0 && (
              <p className="card-sub" style={{ margin: 0, overflowWrap: "anywhere" }}>
                <b style={{ color: T.ink }}>Vers l'extérieur :</b> {exterieur.slice(0, 12).map((x) => `${x.t.libelle.replace(/^(INST|SEPA|VIR\.?)\s+/i, "")} ${eur0(x.montant)}`).join(", ")}{exterieur.length > 12 ? `, et ${exterieur.length - 12} autres` : ""}.
              </p>
            )}
          </>
        )}
      </Card>

      <Card>
        <CardHead title="Bilan par étiquette" sub={`${qui === "Famille" ? "Toute la famille" : NOM_PERS[qui] || qui}${compte ? `, ${compte}` : ""}. Touche un montant pour voir ses opérations. Les charges regroupent prêt, impôts, factures, abonnements et frais.`} />
        <div className="bilan">
          <div className="bilan-head" aria-hidden="true">
            <span>Étiquette</span>
            {colonnes.map((c) => (
              <span key={c.type}>
                {c.titre}
                <small>{c.type === "semaine" ? c.court : c.type === "mois" ? c.cle.slice(0, 4) : c.cv.partiel && !c.cv.vide ? `depuis le ${jourMois(c.cv.du)}` : c.label.replace(/^\d+ derniers mois, /, "")}</small>
              </span>
            ))}
          </div>
          {BILAN.map((f) => {
            const open = bilanOuvert.has(f);
            const sl = open ? sousLignes(f) : [];
            return (
              <div key={f} className="bilan-group" role="group" aria-label={NOM_FAM[f]}>
                <div className="bilan-row">
                  <button type="button" className="bilan-name" aria-expanded={open} onClick={() => ouvrirBilan(f)}>
                    <span aria-hidden="true" className="bilan-dot" style={{ background: COUL[f] }} />
                    <span style={{ minWidth: 0 }}>
                      <b>{NOM_FAM[f]}</b>
                      <small>{DETAIL_FAM[f]}</small>
                    </span>
                    <span aria-hidden="true" className={`chev ${open ? "on" : ""}`}>›</span>
                  </button>
                  {colonnes.map((c) => {
                    const v = c.s[f];
                    const moy = (c.type === "6m" || c.type === "12m") && c.nbm > 0 ? v / c.nbm : null;
                    return (
                      <button key={c.type} type="button" className="bilan-cell" disabled={c.cv.vide} onClick={() => depuisBilan(c, f)} aria-label={`${NOM_FAM[f]}, ${c.label} : ${eur0(v)}. Voir les opérations.`}>
                        <small className="bilan-col">{c.titre}</small>
                        <span className="mono">{c.cv.vide ? "—" : v < 0 ? `−${eur0(-v)}` : eur0(v)}</span>
                        {moy != null && !c.cv.vide && <small>≈ {eur0(moy)} / mois</small>}
                      </button>
                    );
                  })}
                </div>
                {sl.map((r) => (
                  <div key={r.k} className="bilan-row bilan-sub">
                    <span className="bilan-name"><span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{r.k}</span></span>
                    {colonnes.map((c, i) => (
                      <button key={c.type} type="button" className="bilan-cell" disabled={c.cv.vide || !r.vals[i]} onClick={() => depuisBilan(c, f, r.k)} aria-label={`${r.k}, ${c.label} : ${r.vals[i] ? eur0(r.vals[i]) : "rien"}. Voir les opérations.`}>
                        <small className="bilan-col">{c.titre}</small>
                        <span className="mono">{r.vals[i] ? eur0(r.vals[i]) : "—"}</span>
                      </button>
                    ))}
                  </div>
                ))}
                {open && !sl.length && <p className="hint" style={{ padding: "4px 16px 10px" }}>Rien sur les 12 derniers mois.</p>}
              </div>
            );
          })}
        </div>
        <Note>
          Semaine du dimanche au samedi, mois complets. Les salaires sont les virements de RENNER ENERGIES FRANCE (Ophélie) et de PORTAD, EPSA et HIWAY (Lionel). Les autres entrées comptent la CAF, les remboursements et les virements reçus de l'extérieur. Mis de côté : ce qui part des comptes courants vers les livrets, les placements et l'épargne des filles, moins ce qui en revient.
          {colonnes.some((c) => c.cv.partiel) ? ` Les opérations sont recopiées depuis le ${jourMois(e.debut)} ${e.debut.slice(0, 4)} : les colonnes plus longues se complètent au fil des semaines.` : ""}
        </Note>
      </Card>

      <Card>
        <div ref={listeRef} className="liste-head">
          <CardHead title="Toutes les opérations" sub={point(`${P.label}${qui !== "Famille" ? `, ${NOM_PERS[qui] || qui}` : ""}${compte ? `, ${compte}` : ""}`)} />
          {controlePeriode(false)}
          <div className="seg-scroll">
            <Segmented small label="Étiquette" value={filtre} onChange={(k) => { setFiltre(k); setEtiq(""); setNb(12); }}
              options={FILTRES.map(([k, l, fs]) => [k, `${l} ${vis.filter((t) => !fs || fs.includes(famille(t))).length}`])} />
          </div>
          <div className="liste-filtres">
            <label className="pill-field pill-field-light">
              <span className="pill-label">Étiquette</span>
              <select value={etiqOk} onChange={(ev) => { setEtiq(ev.target.value); setNb(12); }}>
                <option value="">Toutes ({parFiltre.length})</option>
                {etiquettes.map(([k, n]) => (
                  <option key={k} value={k}>{k} ({n})</option>
                ))}
              </select>
            </label>
            <label className="pill-field pill-field-light">
              <Icon name="search" size={16} color={T.muted} stroke={2.2} />
              <span className="sr-only">Chercher une opération</span>
              <input type="search" value={q} onChange={(ev) => { setQ(ev.target.value); setNb(12); }} placeholder="Libellé ou montant" />
            </label>
          </div>
          <div className="liste-total" role="status">
            <span><b>{liste.length}</b> opération{liste.length > 1 ? "s" : ""}</span>
            {totListe.entrees > 0.005 && <span>entrées <b className="mono">{eur0(totListe.entrees)}</b>{totListe.salaire > 0.005 && totListe.revenu > 0.005 ? <span className="hint"> dont salaires {eur0(totListe.salaire)}</span> : null}</span>}
            {totListe.sorties > 0.005 && <span>sorties <b className="mono">{eur0(totListe.sorties)}</b>{totListe.charges > 0.005 && totListe.quotidien > 0.005 ? <span className="hint"> dont charges {eur0(totListe.charges)}</span> : null}</span>}
            {Math.abs(totListe.epargne) > 0.005 && <span>mis de côté <b className="mono">{totListe.epargne < 0 ? `−${eur0(-totListe.epargne)}` : eur0(totListe.epargne)}</b></span>}
            {filtreActif && <button type="button" className="link-btn" onClick={effacer}>Tout effacer</button>}
          </div>
        </div>
        <div role="list" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {liste.slice(0, nb).map((t) => {
            const paire = !!t.paire;
            const f = famille(t);
            const [ic, tone] = paire ? ["swap", "orange"] : t.vers && t.fille ? ["trend", "teal"] : f === "salaire" ? ["up", "green"] : posteIcone(t);
            const titre = paire ? `${nomCompte(t.montant < 0 ? t : t.paire)} → ${nomCompte(t.montant < 0 ? t.paire : t)}` : t.libelle;
            const sous = paire ? `${jourCourt(t.date)} · ${t.libelle}` : `${jourCourt(t.date)} · ${nomCompte(t)}${t.vers ? ` → ${t.vers}` : ""}`;
            const tag = etiquette(t);
            const ton = f === "charges" ? "orange" : f === "salaire" ? "teal" : paire ? "white" : "navy";
            return (
              <div key={t.cle} role="listitem" className={`op-row ${paire ? "op-pair" : ""}`}>
                <Tile icon={ic} tone={tone} size={46} />
                <span className="op-main">
                  <span className="op-title">{titre}</span>
                  <span className="hint">{sous}</span>
                  <span className="op-mob">
                    <Tag tone={ton}>{tag}{f === "charges" && !paire ? " · charge" : ""}</Tag>
                    <Sphere p={t.personne || "Extérieur"} size={16} label="" />
                  </span>
                </span>
                <span className="op-tag"><Tag tone={ton}>{tag}{f === "charges" && !paire ? " · charge" : ""}</Tag></span>
                <span className="op-who">
                  <Sphere p={t.personne || "Extérieur"} size={22} label="" />
                  {t.personne ? NOM_PERS[t.personne] || t.personne : "Lionel ou Ophélie"}
                </span>
                <span className="mono op-amount">{paire ? eur2(Math.abs(t.montant)) : eur2(t.montant)}</span>
              </div>
            );
          })}
          {liste.length === 0 && <p className="card-sub" style={{ textAlign: "center" }}>Aucune opération pour ce filtre.</p>}
        </div>
        {liste.length > nb && (
          <button type="button" className="more-btn" onClick={() => setNb((n) => n + 30)}>
            {liste.length - nb <= 30
              ? `Afficher ${liste.length - nb > 1 ? `les ${liste.length - nb} autres opérations` : "l'opération restante"}`
              : `Afficher 30 opérations de plus, ${liste.length - nb} restantes`}
          </button>
        )}
        <Note>
          Un virement entre deux de vos comptes n'apparaît qu'une fois, départ et arrivée reliés. Les virements vers Alizée, Noémie et Camille comptent dans « Mis de côté » : livret A, compte, assurance vie ou CTO. Les banques transmettent certaines opérations avec un à trois jours de retard : les 4 dernières semaines sont relues chaque dimanche.
          {doublons.length > 0 && ` ${doublons.length} opération${doublons.length > 1 ? "s" : ""} en double dans Finary ${doublons.length > 1 ? "sont ignorées" : "est ignorée"} (${[...new Set(doublons.map((t) => t.compte))].join(", ")}).`}
        </Note>
      </Card>
    </div>
  );
}
