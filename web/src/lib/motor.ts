import { type Aeropuerto, NO_PENINSULA, CANARIAS } from "./aeropuertos";
import { DIAS, diaSemana, diasEntre, type Par } from "./fechas";

// ---------- Tipos de la API ----------
type Hora = [number, number];
interface Tramo {
  de: string;
  a: string;
  salida: { fecha: [number, number, number]; hora: Hora };
  llegada: { fecha: [number, number, number]; hora: Hora };
  duracion: number;
}
interface Vuelo {
  precio: number;
  aerolineas: string[];
  tramos: Tramo[];
}

export interface Opciones {
  origenes: string[];
  destinos: string[];
  pares: Par[];
  adultos: number;
  ninos: number;
  bebes: number;
  escalas: "" | "0" | "1";
  todas: boolean;
  conVuelta: boolean;
  residentes: number;
  hubs: string[];
  conexion: [number, number]; // horas
  horasIda: Hora | null;
  horasVta: Hora | null;
  signal?: AbortSignal;
}

export interface Fila {
  ruta: string;
  ida: string;
  vuelta: string | null;
  noches: number | null;
  precioTotal: number;
  precioPP: number;
  residentePP: number | null;
  totalResidentes: number | null;
  aerolinea: string;
  salidaIda: string;
  llegadaIda: string;
  fechaLlegadaIda: string;
  escalas: string;
  duracion: string;
  ocasion: string;
  enlace: string;
  salidaVuelta?: string;
  llegadaVuelta?: string;
  fechaLlegadaVuelta?: string;
  aerolineaVuelta?: string;
}

// ---------- Residente ----------
const DESCUENTO_RES = 0.75;
// Tasas AENA aprox. por salida (no bonificables)
const TASAS: Record<string, number> = { MAD: 17, BCN: 16, PMI: 10, AGP: 11, ALC: 11, SVQ: 10, VLC: 10, BIO: 10 };
const tasa = (a: string) => TASAS[a] ?? (CANARIAS.has(a) ? 6 : 9);

export function aplicaResidente(mapa: Map<string, Aeropuerto>, o: string, d: string) {
  const es = (x: string) => mapa.get(x)?.pais === "ES";
  return es(o) && es(d) && (NO_PENINSULA.has(o) || NO_PENINSULA.has(d));
}

function precioResidente(mapa: Map<string, Aeropuerto>, pp: number, o: string, d: string, idaVuelta: boolean) {
  if (!aplicaResidente(mapa, o, d)) return null;
  const t = tasa(o) + (idaVuelta ? tasa(d) : 0);
  return Math.round(Math.max(pp - t, 0) * (1 - DESCUENTO_RES) + t);
}

// ---------- Utilidades de horario ----------
const hhmm = (h: Hora) => `${String(h[0]).padStart(2, "0")}:${String(h[1]).padStart(2, "0")}`;
const fstr = (f: number[]) => `${f[0]}-${String(f[1]).padStart(2, "0")}-${String(f[2]).padStart(2, "0")}`;
const minutos = (x: { fecha: number[]; hora: Hora }) => Date.UTC(x.fecha[0], x.fecha[1] - 1, x.fecha[2], x.hora[0], x.hora[1]) / 60000;

function llegada(s: Tramo[]) {
  const dif = diasEntre(fstr(s[0].salida.fecha), fstr(s.at(-1)!.llegada.fecha));
  return { hora: hhmm(s.at(-1)!.llegada.hora) + (dif ? ` (+${dif})` : ""), fecha: fstr(s.at(-1)!.llegada.fecha) };
}

function duracion(s: Tramo[]) {
  let m = s.reduce((t, x) => t + x.duracion, 0);
  for (let i = 0; i < s.length - 1; i++) m += minutos(s[i + 1].salida) - minutos(s[i].llegada);
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

const enlace = (o: string, d: string, ida: string, vuelta: string | null) =>
  `https://www.google.com/travel/flights?q=Flights%20from%20${o}%20to%20${d}%20on%20${ida}`
  + (vuelta ? `%20through%20${vuelta}` : "") + "&curr=EUR";

// ---------- Llamada a la API ----------
async function consulta(o: string, d: string, ida: string, vuelta: string | null, op: Opciones,
                        hIda: Hora | null, hVta: Hora | null): Promise<Vuelo[] | null> {
  const q = new URLSearchParams({ o, d, ida, adultos: String(op.adultos), ninos: String(op.ninos),
    bebes: String(op.bebes), escalas: op.escalas });
  if (vuelta) q.set("vuelta", vuelta);
  if (hIda) q.set("hida", `${hIda[0]}-${hIda[1]}`);
  if (hVta && vuelta) q.set("hvta", `${hVta[0]}-${hVta[1]}`);
  for (let i = 0; i < 3; i++) {
    try {
      if (op.signal?.aborted) return null;
      const r = await fetch(`/api/buscar?${q}`, { signal: op.signal });
      if (r.ok) return (await r.json()).vuelos;
      if (r.status === 400) return null;
    } catch {
      if (op.signal?.aborted) return null;
    }
    await new Promise((res) => setTimeout(res, 1000 * (i + 1)));
  }
  return null;
}

/** Ejecuta tareas con un máximo de `limite` a la vez. */
async function enParalelo<T>(tareas: (() => Promise<T>)[], limite: number, progreso: (r: T) => void,
                            signal?: AbortSignal): Promise<T[]> {
  const out: T[] = new Array(tareas.length);
  let i = 0;
  const trabajador = async () => {
    while (i < tareas.length && !signal?.aborted) {
      const k = i++;
      out[k] = await tareas[k]();
      progreso(out[k]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, tareas.length) }, trabajador));
  return out;
}

// ---------- Construcción de filas ----------
function base(mapa: Map<string, Aeropuerto>, ruta: string, par: Par, total: number, nPax: number, op: Opciones,
              ahorroResPP: number | null) {
  const pp = total / nPax;
  return {
    ruta, ida: par.ida, vuelta: par.vuelta,
    noches: par.vuelta ? diasEntre(par.ida, par.vuelta) : null,
    precioTotal: total, precioPP: Math.round(pp),
    residentePP: op.residentes && ahorroResPP != null ? Math.round(pp - ahorroResPP) : null,
    totalResidentes: op.residentes ? Math.round(total - op.residentes * (ahorroResPP ?? 0)) : null,
    ocasion: par.ocasion,
  };
}

function filasDirectas(mapa: Map<string, Aeropuerto>, o: string, d: string, par: Par, vuelos: Vuelo[], op: Opciones): Fila[] {
  const nPax = op.adultos + op.ninos;
  const lista = [...vuelos].sort((a, b) => a.precio - b.precio).slice(0, op.todas ? undefined : 1);
  return lista.map((v) => {
    const pp = v.precio / nPax;
    const pr = precioResidente(mapa, pp, o, d, !!par.vuelta);
    const s = v.tramos;
    const ll = llegada(s);
    return {
      ...base(mapa, `${o}→${d}`, par, v.precio, nPax, op, pr == null ? null : pp - pr),
      aerolinea: v.aerolineas.join(", "),
      salidaIda: hhmm(s[0].salida.hora), llegadaIda: ll.hora, fechaLlegadaIda: ll.fecha,
      escalas: s.slice(0, -1).map((x) => x.a).join(" / ") || "Directo",
      duracion: duracion(s),
      enlace: enlace(o, d, par.ida, par.vuelta),
    };
  });
}

function mejorConexion(l1: Vuelo[], l2: Vuelo[], minMin: number, maxMin: number) {
  let mejor: [Vuelo, Vuelo, number] | null = null;
  for (const a of l1) for (const b of l2) {
    const espera = minutos(b.tramos[0].salida) - minutos(a.tramos.at(-1)!.llegada);
    if (espera >= minMin && espera <= maxMin && (!mejor || a.precio + b.precio < mejor[0].precio + mejor[1].precio)) {
      mejor = [a, b, espera];
    }
  }
  return mejor;
}

async function combinar(mapa: Map<string, Aeropuerto>, o: string, h: string, d: string, par: Par, op: Opciones): Promise<Fila | null | "fallo"> {
  const tramos: [string, string, string, Hora | null][] = [[o, h, par.ida, op.horasIda], [h, d, par.ida, null]];
  if (par.vuelta) tramos.push([d, h, par.vuelta, op.horasVta], [h, o, par.vuelta, null]);
  const res = await Promise.all(tramos.map(([x, y, f, hr]) => consulta(x, y, f, null, op, hr, null)));
  if (res.some((r) => r === null)) return "fallo";
  const [cMin, cMax] = [op.conexion[0] * 60, op.conexion[1] * 60];
  const ci = mejorConexion(res[0]!, res[1]!, cMin, cMax);
  const cv = par.vuelta ? mejorConexion(res[2]!, res[3]!, cMin, cMax) : null;
  if (!ci || (par.vuelta && !cv)) return null;
  const vuelos = [ci[0], ci[1], ...(cv ? [cv[0], cv[1]] : [])];
  const rutas = [[o, h], [h, d], [d, h], [h, o]];
  const nPax = op.adultos + op.ninos;
  const total = vuelos.reduce((t, v) => t + v.precio, 0);
  let ahorro = 0;
  vuelos.forEach((v, i) => {
    const pp = v.precio / nPax;
    const pr = precioResidente(mapa, pp, rutas[i][0], rutas[i][1], false);
    if (pr != null) ahorro += pp - pr;
  });
  const s1 = [...ci[0].tramos, ...ci[1].tramos];
  const ll = llegada(s1);
  const fila: Fila = {
    ...base(mapa, `${o}→${h}→${d} (billetes separados)`, par, total, nPax, op, ahorro || null),
    aerolinea: [ci[0], ci[1]].map((v) => v.aerolineas.join(", ")).join(" + "),
    salidaIda: hhmm(s1[0].salida.hora), llegadaIda: ll.hora, fechaLlegadaIda: ll.fecha,
    escalas: `${h} (cambio ${Math.floor(ci[2] / 60)}h${String(ci[2] % 60).padStart(2, "0")}, recoger maleta)`,
    duracion: duracion(s1),
    enlace: enlace(o, h, par.ida, null),
  };
  if (cv) {
    const s2 = [...cv[0].tramos, ...cv[1].tramos];
    const l2 = llegada(s2);
    Object.assign(fila, { salidaVuelta: hhmm(s2[0].salida.hora), llegadaVuelta: l2.hora, fechaLlegadaVuelta: l2.fecha,
      aerolineaVuelta: [cv[0], cv[1]].map((v) => v.aerolineas.join(", ")).join(" + ") });
  }
  return fila;
}

async function horarioVuelta(o: string, d: string, vuelta: string, op: Opciones, aerolineas: string[]) {
  const r = await consulta(d, o, vuelta, null, op, op.horasVta, null);
  if (!r?.length) return {};
  const misma = r.filter((v) => v.aerolineas.some((a) => aerolineas.includes(a)));
  const v = (misma.length ? misma : r).reduce((a, b) => (a.precio <= b.precio ? a : b));
  const ll = llegada(v.tramos);
  return { salidaVuelta: hhmm(v.tramos[0].salida.hora), llegadaVuelta: ll.hora, fechaLlegadaVuelta: ll.fecha,
    aerolineaVuelta: v.aerolineas.join(", ") };
}

export function contarConsultas(op: Pick<Opciones, "origenes" | "destinos" | "pares" | "conVuelta" | "hubs">, soloIda: boolean) {
  const rutas = op.origenes.flatMap((o) => op.destinos.filter((d) => d !== o)).length;
  const n = rutas * op.pares.length;
  return { combinaciones: n, consultas: n * (op.conVuelta && !soloIda ? 2 : 1) + n * op.hubs.length * (soloIda ? 2 : 4) };
}

/** Lanza todas las búsquedas. Devuelve filas y nº de fallos. */
export async function buscar(mapa: Map<string, Aeropuerto>, op: Opciones,
                             progreso: (hechas: number, total: number, encontrados: number) => void) {
  const tareas: (() => Promise<{ filas: Fila[]; fallo: boolean }>)[] = [];
  for (const o of op.origenes) for (const d of op.destinos) {
    if (o === d) continue;
    for (const par of op.pares) {
      tareas.push(async () => {
        const r = await consulta(o, d, par.ida, par.vuelta, op, op.horasIda, op.horasVta);
        if (r === null) return { filas: [], fallo: true };
        const filas = filasDirectas(mapa, o, d, par, r, op);
        if (filas.length && par.vuelta && op.conVuelta) {
          const hv = await horarioVuelta(o, d, par.vuelta, op, r.reduce((a, b) => (a.precio <= b.precio ? a : b)).aerolineas);
          filas.forEach((f) => Object.assign(f, hv));
        }
        return { filas, fallo: false };
      });
      for (const h of op.hubs) {
        if (h === o || h === d) continue;
        tareas.push(async () => {
          const r = await combinar(mapa, o, h, d, par, op);
          return r === "fallo" ? { filas: [], fallo: true } : { filas: r ? [r] : [], fallo: false };
        });
      }
    }
  }
  let hechas = 0, encontrados = 0;
  const res = (await enParalelo(tareas, 6, (r) => {
    encontrados += r.filas.length;
    progreso(++hechas, tareas.length, encontrados);
  }, op.signal)).filter(Boolean);
  const cancelada = !!op.signal?.aborted;
  return { filas: res.flatMap((r) => r.filas), fallos: cancelada ? 0 : res.filter((r) => r.fallo).length, cancelada };
}

export const diaTxt = (s: string | null) => (s ? DIAS[diaSemana(s)] : "");
