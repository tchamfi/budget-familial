import { NextResponse } from "next/server";
import { getSessionUser, unauthorized } from "../../../lib/session";
import { CONSIGNES, SOURCES_WEB } from "../../../lib/conseiller";

export const dynamic = "force-dynamic";
// Recherches web, lectures de pages et data.gouv.fr : une réponse peut prendre plusieurs minutes.
// 300 s est le maximum du plan Vercel Hobby (fluid compute).
export const maxDuration = 300;

const MAX_MESSAGES = 12;
const MAX_DONNEES_CHARS = 120_000;
const MAX_PROFIL_CHARS = 3_000;
const MAX_MESSAGE_CHARS = 20_000;
// Modèle par défaut : Claude Opus 5.5. ASSISTANT_MODEL dans Vercel permet d'en choisir un autre
// (par exemple claude-sonnet-5-5, deux fois moins cher).
const MODEL = process.env.ASSISTANT_MODEL || "claude-opus-5-5";
const MAX_TOKENS = 16_000;
const MAX_CONTINUATIONS = 4;

// Serveur MCP public de data.gouv.fr : lecture seule, sans clé.
// Mettre DATAGOUV_MCP_URL=off dans Vercel pour le couper.
const DATAGOUV_MCP_URL = process.env.DATAGOUV_MCP_URL || "https://mcp.data.gouv.fr/mcp";
const DATAGOUV_TOOLS = ["search_datasets", "get_dataset_info", "list_dataset_resources", "get_resource_info", "query_resource_data"];
const MCP_BETA = "mcp-client-2025-11-20";

// Recherche et lecture web limitées aux sites de référence (lib/conseiller.js).
// ASSISTANT_WEB=off les coupe. ASSISTANT_WEB_DOMAINES=libre lève la liste de sites.
const WEB_ON = process.env.ASSISTANT_WEB !== "off";
const DOMAINES = process.env.ASSISTANT_WEB_DOMAINES === "libre" ? null : SOURCES_WEB;

function outils({ mcp, web }) {
  const tools = [];
  if (web) {
    const filtre = DOMAINES ? { allowed_domains: DOMAINES } : {};
    tools.push(
      {
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 8,
        user_location: { type: "approximate", city: "Paris", region: "Île-de-France", country: "FR", timezone: "Europe/Paris" },
        ...filtre,
      },
      { type: "web_fetch_20250910", name: "web_fetch", max_uses: 4, max_content_tokens: 15_000, citations: { enabled: true }, ...filtre }
    );
  }
  if (mcp) {
    tools.push({
      type: "mcp_toolset",
      mcp_server_name: "datagouv",
      default_config: { enabled: false },
      configs: Object.fromEntries(DATAGOUV_TOOLS.map((t) => [t, { enabled: true }])),
    });
  }
  return tools;
}

async function appeler(key, payload, opts) {
  const headers = { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" };
  const body = { ...payload, stream: true };
  const tools = outils(opts);
  if (tools.length) body.tools = tools;
  if (opts.mcp) {
    headers["anthropic-beta"] = MCP_BETA;
    body.mcp_servers = [{ type: "url", url: DATAGOUV_MCP_URL, name: "datagouv" }];
  }
  return fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(body) });
}

const hote = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

// Lit le flux SSE d'Anthropic, reconstruit les blocs (pour reprendre un tour en pause_turn)
// et relaie au navigateur le texte, l'avancement et les sources.
async function lireFlux(res, emit, compteurs, pagesLues) {
  const blocks = [];
  let stop = null;
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const traiter = (ev) => {
    if (ev.type === "content_block_start") {
      const b = JSON.parse(JSON.stringify(ev.content_block || {}));
      if (b.type === "text") {
        b.text = b.text || "";
        if (compteurs.texte) emit({ t: "text", s: "\n\n" });
      }
      if (b.type === "thinking") b.thinking = b.thinking || "";
      if (b.type === "server_tool_use" || b.type === "tool_use" || b.type === "mcp_tool_use") b._json = "";
      if (b.type === "web_fetch_tool_result" && b.content?.type === "web_fetch_result") {
        const url = b.content.url;
        const title = b.content.content?.title || hote(url);
        pagesLues.push({ url, title });
        emit({ t: "cite", url, title });
      }
      if (b.type === "web_search_tool_result" && !Array.isArray(b.content)) compteurs.erreursWeb++;
      if (b.type === "mcp_tool_result" && b.is_error) compteurs.datagouvErreurs++;
      blocks[ev.index] = b;
    } else if (ev.type === "content_block_delta") {
      const b = blocks[ev.index];
      const d = ev.delta || {};
      if (!b) return;
      if (d.type === "text_delta") {
        b.text += d.text;
        compteurs.texte = true;
        emit({ t: "text", s: d.text });
      } else if (d.type === "input_json_delta") b._json += d.partial_json || "";
      else if (d.type === "thinking_delta") b.thinking += d.thinking || "";
      else if (d.type === "signature_delta") b.signature = d.signature;
      else if (d.type === "citations_delta" && d.citation) {
        (b.citations ||= []).push(d.citation);
        const c = d.citation;
        const page = c.url ? { url: c.url, title: c.title } : pagesLues.find((p) => p.title === c.document_title) || pagesLues[c.document_index];
        if (page?.url) emit({ t: "cite", url: page.url, title: page.title || hote(page.url) });
      }
    } else if (ev.type === "content_block_stop") {
      const b = blocks[ev.index];
      if (!b) return;
      if ("_json" in b) {
        try {
          b.input = b._json ? JSON.parse(b._json) : b.input || {};
        } catch {
          b.input = b.input || {};
        }
        delete b._json;
        if (b.type === "server_tool_use" && b.name === "web_search") {
          compteurs.recherches++;
          emit({ t: "status", s: `Recherche : ${b.input.query || ""}` });
        } else if (b.type === "server_tool_use" && b.name === "web_fetch") {
          compteurs.lectures++;
          emit({ t: "status", s: `Lecture : ${hote(b.input.url || "")}` });
        } else if (b.type === "mcp_tool_use") {
          compteurs.datagouv++;
          emit({ t: "status", s: "Données publiques data.gouv.fr" });
        }
      }
      if (b.type === "text" && (!b.citations || !b.citations.length)) delete b.citations;
    } else if (ev.type === "message_delta") {
      if (ev.delta?.stop_reason) stop = ev.delta.stop_reason;
    } else if (ev.type === "error") {
      throw new Error(ev.error?.message || "Erreur du flux");
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = raw
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        continue;
      }
      traiter(ev);
    }
  }
  return { blocks: blocks.filter(Boolean), stop };
}

const aujourdhui = () =>
  new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });

export async function POST(request) {
  // Sans session valide, personne ne consomme la clé Anthropic.
  if (!getSessionUser(request)) return unauthorized();

  const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
  if (!ANTHROPIC_KEY) {
    return NextResponse.json(
      { error: "Clé API Anthropic non configurée. Ajoutez ANTHROPIC_API_KEY dans les variables d'environnement Vercel." },
      { status: 500 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  const raw = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  const donnees = typeof body.donnees === "string" ? body.donnees : "";
  const profil = typeof body.profil === "string" ? body.profil.trim() : "";
  const invalide =
    donnees.length > MAX_DONNEES_CHARS ||
    profil.length > MAX_PROFIL_CHARS ||
    raw.some((m) => typeof m?.content !== "string" || m.content.length > MAX_MESSAGE_CHARS) ||
    raw.some((m) => m?.role !== "user" && m?.role !== "assistant");
  const messages = invalide ? [] : raw.map((m) => ({ role: m.role, content: m.content }));
  // La conversation envoyée à Claude doit commencer par un message de l'utilisateur.
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });

  // Consignes fixes, puis profil et données du foyer. Le bloc est mis en cache : les questions
  // suivantes de la conversation relisent les données à moindre coût.
  const system = [
    {
      type: "text",
      text: `${CONSIGNES}\n\nNous sommes le ${aujourdhui()}.\n\nPROFIL DÉCLARÉ PAR LA FAMILLE (à respecter, ne pas inventer au-delà)\n${profil || "Non renseigné. Pour une question d'allocation, demande l'horizon, les projets et la tolérance au risque, ou dis quelle hypothèse tu retiens."}\n${donnees || "\nAucune donnée Finary n'a pu être chargée. Dis-le et propose de recharger la page."}`,
      cache_control: { type: "ephemeral" },
    },
  ];
  const payload = { model: MODEL, max_tokens: MAX_TOKENS, system, messages };

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (o) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      const compteurs = { recherches: 0, lectures: 0, datagouv: 0, datagouvErreurs: 0, erreursWeb: 0, texte: false };
      const pagesLues = [];
      let opts = { mcp: DATAGOUV_MCP_URL.startsWith("https://"), web: WEB_ON };
      const indispo = { datagouv: false, web: false };
      try {
        emit({ t: "status", s: "Lecture de vos données" });
        // Si data.gouv.fr ou la recherche web refusent la requête, l'assistant répond quand même sans eux.
        let res = await appeler(ANTHROPIC_KEY, payload, opts);
        if (!res.ok && opts.mcp) {
          opts = { ...opts, mcp: false };
          indispo.datagouv = true;
          res = await appeler(ANTHROPIC_KEY, payload, opts);
        }
        if (!res.ok && opts.web && res.status === 400) {
          opts = { ...opts, web: false };
          indispo.web = true;
          res = await appeler(ANTHROPIC_KEY, payload, opts);
        }
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          emit({ t: "error", s: data.error?.message || `Erreur API (${res.status})` });
          controller.close();
          return;
        }
        let { blocks, stop } = await lireFlux(res, emit, compteurs, pagesLues);
        // Un tour long peut s'arrêter en pause_turn : on renvoie tout le contenu reçu pour que Claude termine.
        const contenu = [...blocks];
        for (let i = 0; i < MAX_CONTINUATIONS && stop === "pause_turn"; i++) {
          res = await appeler(ANTHROPIC_KEY, { ...payload, messages: [...messages, { role: "assistant", content: contenu }] }, opts);
          if (!res.ok) break;
          ({ blocks, stop } = await lireFlux(res, emit, compteurs, pagesLues));
          contenu.push(...blocks);
        }
        emit({
          t: "done",
          stop,
          modele: MODEL,
          recherches: compteurs.recherches,
          lectures: compteurs.lectures,
          erreursWeb: compteurs.erreursWeb,
          datagouv: compteurs.datagouv,
          datagouvErreurs: compteurs.datagouvErreurs,
          datagouvIndisponible: indispo.datagouv,
          webIndisponible: indispo.web,
        });
      } catch (e) {
        emit({ t: "error", s: "La réponse a été interrompue. Réessaie." });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
