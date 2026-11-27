import { hoy, sumarDias } from "./lib/fechas";
import type { Fila } from "./lib/motor";

export type Modo = "flexible" | "estancia" | "concretas";

export interface Estado {
  origenes: string[];
  destinos: string[];
  radioKm: number;
  cercanosElegidos: string[];
  usarHubs: boolean;
  hubs: string[] | null; // null = usar sugeridos por defecto
  conexion: [number, number];
  adultos: number;
  ninos: number;
  bebes: number;
  esResidente: boolean;
  residentes: number;
  soloIda: boolean;
  escalas: "" | "0" | "1";
  todas: boolean;
  conVuelta: boolean;
  filtrarHoraIda: boolean;
  horasIda: [number, number];
  filtrarHoraVta: boolean;
  horasVta: [number, number];
  modo: Modo;
  desde: string;
  hasta: string;
  diasIda: number[];
  diasVuelta: number[];
  noches: [number, number];
  festOrigen: boolean;
  festDestino: boolean;
  ventana: [string, string];
  fijos: [string, string];
  diasIdaE: number[];
  diasVtaE: number[];
  concretas: { ida: string; vuelta: string; ocasion: string }[];
}

export function estadoInicial(): Estado {
  const h = hoy();
  return {
    origenes: [], destinos: [], radioKm: 0, cercanosElegidos: [],
    usarHubs: false, hubs: null, conexion: [2, 6],
    adultos: 1, ninos: 0, bebes: 0, esResidente: false, residentes: 1,
    soloIda: false, escalas: "0", todas: false, conVuelta: false,
    filtrarHoraIda: false, horasIda: [8, 22], filtrarHoraVta: false, horasVta: [8, 22],
    modo: "flexible",
    desde: sumarDias(h, 7), hasta: sumarDias(h, 120), diasIda: [3, 4], diasVuelta: [6, 0], noches: [2, 4],
    festOrigen: true, festDestino: false,
    ventana: [sumarDias(h, 14), sumarDias(h, 35)], fijos: [sumarDias(h, 20), sumarDias(h, 27)],
    diasIdaE: [], diasVtaE: [],
    concretas: [{ ida: sumarDias(h, 14), vuelta: sumarDias(h, 17), ocasion: "" }],
  };
}

const CLAVE = "buscador-vuelos:estado";
const CLAVE_RES = "buscador-vuelos:resultados";

/** Carga la última búsqueda; las fechas ya pasadas vuelven a su valor por defecto. */
export function cargarEstado(): Estado {
  const base = estadoInicial();
  try {
    const g = JSON.parse(localStorage.getItem(CLAVE) || "{}");
    const h = hoy();
    const e = { ...base, ...g } as Estado;
    if (e.desde < h) e.desde = base.desde;
    if (e.hasta < h) e.hasta = base.hasta;
    if (e.ventana[0] < h) e.ventana = base.ventana;
    if (e.fijos[0] < h) e.fijos = base.fijos;
    e.concretas = e.concretas.filter((c) => c.ida >= h);
    if (!e.concretas.length) e.concretas = base.concretas;
    return e;
  } catch {
    return base;
  }
}

export function guardarEstado(e: Estado) {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(e));
  } catch { /* sin almacenamiento */ }
}

export interface Resultado {
  filas: Fila[];
  fallos: number;
  cancelada?: boolean;
  segundos: number;
  nPax: number;
  residente: boolean;
  parametros: Record<string, string>;
}

export function cargarResultado(): Resultado | null {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_RES) || "null");
  } catch {
    return null;
  }
}

export function guardarResultado(r: Resultado) {
  try {
    localStorage.setItem(CLAVE_RES, JSON.stringify(r));
  } catch { /* demasiado grande o sin almacenamiento */ }
}

// ---------- Historial de búsquedas (atajos) ----------
export interface Reciente {
  resumen: string;
  fecha: string;
  estado: Estado;
}
const CLAVE_HIST = "buscador-vuelos:historial";

export function cargarHistorial(): Reciente[] {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_HIST) || "[]");
  } catch {
    return [];
  }
}

export function añadirHistorial(r: Reciente): Reciente[] {
  const lista = [r, ...cargarHistorial().filter((x) => x.resumen !== r.resumen)].slice(0, 6);
  try {
    localStorage.setItem(CLAVE_HIST, JSON.stringify(lista));
  } catch { /* sin almacenamiento */ }
  return lista;
}
