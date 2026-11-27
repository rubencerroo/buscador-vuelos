// GET /api/buscar?o=BRU&d=LPA&ida=2027-01-14[&vuelta=2027-01-17][&adultos=1&ninos=0&bebes=0]
//                [&escalas=0|1|] [&hida=14-24] [&hvta=8-22]
// Hace UNA consulta a Google Flights y devuelve los vuelos en JSON (precio total de todos los pasajeros).
// Las horas son "desde-hasta" con hasta exclusivo (0-24).

const URL_GF = "https://www.google.com/travel/flights";
const COOKIE = "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// ---------- Protobuf mínimo (mismo formato que fast-flights) ----------
function varint(n: number): number[] {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  out.push(n);
  return out;
}
const tag = (field: number, wire: number) => varint((field << 3) | wire);
const enc = new TextEncoder();
const lenField = (field: number, bytes: number[]) => [...tag(field, 2), ...varint(bytes.length), ...bytes];
const strField = (field: number, s: string) => lenField(field, [...enc.encode(s)]);
const intField = (field: number, n: number) => [...tag(field, 0), ...varint(n)];

interface Tramo {
  fecha: string;
  o: string;
  d: string;
  maxStops: number | null;
  horas: [number, number] | null;
}

function flightData(t: Tramo): number[] {
  const b = [...strField(2, t.fecha)];
  if (t.maxStops != null) b.push(...intField(5, t.maxStops));
  if (t.horas) {
    b.push(...intField(8, t.horas[0]));
    b.push(...intField(9, Math.max(t.horas[1] - 1, t.horas[0])));
  }
  b.push(...lenField(13, strField(2, t.o)), ...lenField(14, strField(2, t.d)));
  return b;
}

function tfs(tramos: Tramo[], adultos: number, ninos: number, bebes: number): string {
  const b: number[] = [];
  for (const t of tramos) b.push(...lenField(3, flightData(t)));
  const pax = [...Array(adultos).fill(1), ...Array(ninos).fill(2), ...Array(bebes).fill(4)];
  b.push(...lenField(8, pax.flatMap((p) => varint(p))));
  b.push(...intField(9, 1)); // turista
  b.push(...tag(19, 0), ...varint(tramos.length === 2 ? 1 : 2)); // 1 ida y vuelta, 2 solo ida
  return btoa(String.fromCharCode(...b));
}

// ---------- Parser (port de fast_flights/parser.py) ----------
const hora = (v: (number | null)[] | null): [number, number] => [v?.[0] ?? 0, v?.[1] ?? 0];

function parse(html: string) {
  const m = html.match(/<script[^>]*class="ds:1"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  const js = m[1];
  const data = js.slice(js.indexOf("data:") + 5, js.lastIndexOf(","));
  if (data.endsWith("errorHasStatus: true")) return [];
  const payload = JSON.parse(data);
  // payload[2][0] = "Mejores vuelos", payload[3][0] = "Otros vuelos": hay que leer las dos
  const lista = [...(payload?.[2]?.[0] ?? []), ...(payload?.[3]?.[0] ?? [])];
  if (!lista.length) return [];
  const vistos = new Set<string>();
  return lista
    .map((k: any) => {
      const f = k[0];
      return {
        precio: k[1]?.[0]?.[1] ?? 0,
        aerolineas: f[1] as string[],
        tramos: f[2].map((s: any) => ({
          de: s[3],
          a: s[6],
          salida: { fecha: s[20], hora: hora(s[8]) },
          llegada: { fecha: s[21], hora: hora(s[10]) },
          duracion: s[11],
        })),
      };
    })
    .filter((x: any) => {
      const clave = `${x.precio}|${x.aerolineas}|${x.tramos.map((t: any) => `${t.de}${t.salida.fecha}${t.salida.hora}`).join()}`;
      if (x.precio <= 0 || vistos.has(clave)) return false;
      vistos.add(clave);
      return true;
    });
}

function horas(v: string | null): [number, number] | null {
  const m = v?.match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const a = Number(m[1]), b = Number(m[2]);
  return a === 0 && b === 24 ? null : [a, b];
}

const enHoras = (v: any, h: [number, number] | null) => {
  if (!h) return true;
  const [hh, mm] = v.tramos[0].salida.hora;
  const x = hh + mm / 60;
  return x >= h[0] && x < h[1];
};

export const onRequestGet: PagesFunction = async ({ request }) => {
  const p = new URL(request.url).searchParams;
  const o = (p.get("o") || "").toUpperCase();
  const d = (p.get("d") || "").toUpperCase();
  const ida = p.get("ida") || "";
  const vuelta = p.get("vuelta") || "";
  const fechaOk = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (!/^[A-Z0-9]{3}$/.test(o) || !/^[A-Z0-9]{3}$/.test(d) || !fechaOk(ida) || (vuelta && !fechaOk(vuelta))) {
    return Response.json({ error: "Parámetros inválidos" }, { status: 400 });
  }
  const num = (k: string, def: number, max: number) => Math.min(Math.max(Number(p.get(k) ?? def) || 0, 0), max);
  const adultos = Math.max(num("adultos", 1, 9), 1);
  const esc = p.get("escalas");
  const maxStops = esc === null || esc === "" ? null : Number(esc);
  const hIda = horas(p.get("hida"));
  const hVta = horas(p.get("hvta"));

  const ninos = num("ninos", 0, 9), bebes = num("bebes", 0, 4);
  const cabe = (v: any) => maxStops == null || v.tramos.length - 1 <= maxStops;

  /** Una consulta a Google con reintentos. null = Google no respondió. */
  async function consultar(conFiltroEscalas: boolean): Promise<{ vuelos: any[] | null; error?: string }> {
    const ms = conFiltroEscalas ? maxStops : null;
    const tramos: Tramo[] = [{ fecha: ida, o, d, maxStops: ms, horas: hIda }];
    if (vuelta) tramos.push({ fecha: vuelta, o: d, d: o, maxStops: ms, horas: hVta });
    const q = tfs(tramos, adultos, ninos, bebes);
    let ultimo = "";
    for (let intento = 0; intento < 3; intento++) {
      try {
        const res = await fetch(`${URL_GF}?tfs=${encodeURIComponent(q)}&hl=es&curr=EUR`, {
          headers: { "User-Agent": UA, Cookie: COOKIE, "Accept-Language": "es-ES,es;q=0.9" },
        });
        if (res.status !== 200) {
          ultimo = `HTTP ${res.status}`;
        } else {
          const vuelos = parse(await res.text());
          if (vuelos !== null) return { vuelos: vuelos.filter((v: any) => enHoras(v, hIda) && cabe(v)) };
          ultimo = "sin datos"; // Google a veces responde a medias: se reintenta
        }
      } catch (e) {
        ultimo = String(e);
      }
      await new Promise((r) => setTimeout(r, 800 * (intento + 1)));
    }
    return ultimo === "sin datos" ? { vuelos: [] } : { vuelos: null, error: ultimo };
  }

  let r = await consultar(true);
  // Google falla con el filtro de escalas en algunos casos (p. ej. con niños): se repite sin filtro y se filtra aquí
  if (r.vuelos && !r.vuelos.length && maxStops != null) r = await consultar(false);
  if (r.vuelos === null) return Response.json({ error: `Google no respondió (${r.error})` }, { status: 502 });
  return Response.json({ vuelos: r.vuelos }, { headers: { "Cache-Control": `public, max-age=${r.vuelos.length ? 1800 : 600}` } });
};
