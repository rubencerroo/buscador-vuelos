export interface Aeropuerto {
  iata: string;
  nombre: string;
  ciudad: string;
  pais: string;
  lat: number;
  lon: number;
}

let cache: Map<string, Aeropuerto> | null = null;

export async function cargarAeropuertos(): Promise<Map<string, Aeropuerto>> {
  if (cache) return cache;
  const datos: [string, string, string, string, number, number][] = await (await fetch("/aeropuertos.json")).json();
  cache = new Map(datos.map(([iata, nombre, ciudad, pais, lat, lon]) => [iata, { iata, nombre, ciudad, pais, lat, lon }]));
  return cache;
}

const regiones = new Intl.DisplayNames(["es"], { type: "region" });
const regionesEn = new Intl.DisplayNames(["en"], { type: "region" });
export const nombrePais = (cc: string) => {
  try {
    return regiones.of(cc) || cc;
  } catch {
    return cc;
  }
};

export const etiqueta = (a: Aeropuerto | undefined, iata = "") =>
  a ? `${a.iata} · ${a.ciudad || a.nombre} — ${a.nombre} (${nombrePais(a.pais)})` : iata;

const norm = (x: string) => (x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export const CANARIAS = new Set(["LPA", "TFN", "TFS", "ACE", "FUE", "SPC", "VDE", "GMZ"]);
export const BALEARES = new Set(["PMI", "IBZ", "MAH"]);
export const NO_PENINSULA = new Set([...CANARIAS, ...BALEARES, "MLN", "JCU"]);

const ALIAS: Record<string, string> = {
  bruselas: "brussels", londres: "london", lisboa: "lisbon", roma: "rome", colonia: "cologne", ginebra: "geneva",
  copenhague: "copenhagen", estocolmo: "stockholm", atenas: "athens", varsovia: "warsaw", praga: "prague",
  viena: "vienna", moscu: "moscow", "nueva york": "new york", florencia: "florence", venecia: "venice",
  napoles: "naples", oporto: "porto", edimburgo: "edinburgh", amberes: "antwerp", lieja: "liege",
  marsella: "marseille", niza: "nice", burdeos: "bordeaux", estambul: "istanbul", bucarest: "bucharest",
  cracovia: "krakow", francfort: "frankfurt", hamburgo: "hamburg", basilea: "basel", mallorca: "palma",
  "la coruna": "coruna", "a coruna": "coruna", tanger: "tangier", "el cairo": "cairo", munich: "munich",
  milan: "milan", zurich: "zurich",
};
const GRUPOS: Record<string, Set<string>> = {
  canarias: CANARIAS, "islas canarias": CANARIAS, baleares: BALEARES, "islas baleares": BALEARES,
};

/** Busca por código, ciudad, nombre o país (en español o inglés). */
export function buscarAeropuertos(mapa: Map<string, Aeropuerto>, texto: string, limite = 200): Aeropuerto[] {
  let t = norm(texto.trim());
  if (t.length < 2) return [];
  if (GRUPOS[t]) return [...GRUPOS[t]].sort().map((c) => mapa.get(c)!).filter(Boolean);
  t = ALIAS[t] ?? t;
  const exactos: Aeropuerto[] = [];
  const res: Aeropuerto[] = [];
  for (const a of mapa.values()) {
    if (norm(a.iata) === t) {
      exactos.push(a);
      continue;
    }
    let en = "";
    try {
      en = regionesEn.of(a.pais) || "";
    } catch { /* código desconocido */ }
    if ([a.ciudad, a.nombre, nombrePais(a.pais), en, a.pais].some((c) => norm(c).includes(t))) res.push(a);
    if (res.length > limite) break;
  }
  return [...exactos, ...res].slice(0, limite);
}

export function distancia(a: Aeropuerto, b: Aeropuerto): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const [la1, lo1, la2, lo2] = [r(a.lat), r(a.lon), r(b.lat), r(b.lon)];
  return 6371 * 2 * Math.asin(Math.sqrt(Math.sin((la2 - la1) / 2) ** 2
    + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2));
}

export function cercanos(mapa: Map<string, Aeropuerto>, iata: string, km: number) {
  const o = mapa.get(iata);
  if (!o) return [];
  const res: { a: Aeropuerto; km: number }[] = [];
  for (const a of mapa.values()) {
    if (a.iata === iata) continue;
    const d = distancia(o, a);
    if (d <= km) res.push({ a, km: Math.round(d) });
  }
  return res.sort((x, y) => x.km - y.km);
}

// Ordenados por volumen de vuelos (los primeros pesan más)
const HUBS = ["MAD", "BCN", "AGP", "SVQ", "VLC", "ALC", "PMI", "BIO", "LIS", "OPO", "CDG", "ORY", "AMS", "FRA",
  "MUC", "LHR", "LGW", "STN", "DUB", "ZRH", "FCO", "MXP", "BGY", "CPH", "VIE", "BER", "DUS", "EIN",
  "CRL", "BRU", "IST", "ATH", "WAW", "BUD", "PRG", "MAN", "LYS", "NCE", "MRS", "TLS", "GVA"];

/** Aeropuertos de escala que quedan "de camino". Con islas se priorizan los españoles (residente). */
export function sugerirHubs(mapa: Map<string, Aeropuerto>, origenes: string[], destinos: string[], maximo = 8, desvio = 1.35) {
  const pares = origenes.flatMap((o) => destinos.filter((d) => d !== o).map((d) => [o, d]))
    .filter(([o, d]) => mapa.has(o) && mapa.has(d));
  if (!pares.length) return [];
  const insulares = pares.some(([o, d]) => NO_PENINSULA.has(o) || NO_PENINSULA.has(d));
  const puntos = new Map<string, number>();
  HUBS.forEach((h, i) => {
    if (!mapa.has(h)) return;
    // Un aeropuerto de la búsqueda puede ser escala para otro trayecto (p. ej. MAD para BRU→LPA si buscas BRU y MAD)
    const paresH = pares.filter(([o, d]) => o !== h && d !== h);
    if (!paresH.length) return;
    const H = mapa.get(h)!;
    const r = Math.min(...paresH.map(([o, d]) => {
      const O = mapa.get(o)!, D = mapa.get(d)!;
      return (distancia(O, H) + distancia(H, D)) / Math.max(distancia(O, D), 1);
    }));
    if (r <= desvio) puntos.set(h, r + 0.015 * i - (insulares && H.pais === "ES" ? 0.15 : 0));
  });
  return [...puntos.keys()].sort((a, b) => puntos.get(a)! - puntos.get(b)!).slice(0, maximo);
}
