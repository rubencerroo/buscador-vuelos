// Fechas como "YYYY-MM-DD" (sin zonas horarias). Día de la semana: 0 = lunes … 6 = domingo.
export const DIAS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];

const aDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const aStr = (d: Date) => d.toISOString().slice(0, 10);

export const sumarDias = (s: string, n: number) => {
  const d = aDate(s);
  d.setUTCDate(d.getUTCDate() + n);
  return aStr(d);
};
export const diaSemana = (s: string) => (aDate(s).getUTCDay() + 6) % 7;
export const diasEntre = (a: string, b: string) => Math.round((aDate(b).getTime() - aDate(a).getTime()) / 86400000);
export const hoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fmtCorta = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
export const fmtLarga = (s: string) => `${DIAS[diaSemana(s)]} ${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

export interface Par {
  ida: string;
  vuelta: string | null;
  ocasion: string;
}

export function rango(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a; d <= b; d = sumarDias(d, 1)) out.push(d);
  return out;
}

/** Modo flexible: días de la semana + noches. */
export function fechasFlexibles(desde: string, hasta: string, diasIda: number[], diasVuelta: number[],
                                nochesMin: number, nochesMax: number, soloIda: boolean): Par[] {
  const pares: Par[] = [];
  for (const d of rango(desde, hasta)) {
    if (!diasIda.includes(diaSemana(d))) continue;
    if (soloIda) {
      pares.push({ ida: d, vuelta: null, ocasion: "" });
      continue;
    }
    for (let n = nochesMin; n <= nochesMax; n++) {
      const r = sumarDias(d, n);
      if (diasVuelta.includes(diaSemana(r))) pares.push({ ida: d, vuelta: r, ocasion: "" });
    }
  }
  return pares;
}

/** Modo "tengo que estar allí": ventana completa + días fijos. */
export function fechasEstancia(ventana: [string, string], fijos: [string, string], diasIda: number[],
                               diasVuelta: number[], soloIda: boolean): Par[] {
  const h = hoy();
  const idas = rango(ventana[0], fijos[0]).filter((d) => d >= h && (!diasIda.length || diasIda.includes(diaSemana(d))));
  if (soloIda) return idas.map((d) => ({ ida: d, vuelta: null, ocasion: "" }));
  const vueltas = rango(sumarDias(fijos[1], 1), ventana[1])
    .filter((v) => !diasVuelta.length || diasVuelta.includes(diaSemana(v)));
  return idas.flatMap((d) => vueltas.map((v) => ({ ida: d, vuelta: v, ocasion: "" })));
}

// (días antes del festivo para salir, días después para volver) según el día de la semana del festivo
const VENTANA_PUENTE: Record<number, [number, number]> = { 0: [-3, 0], 1: [-4, 0], 2: [-1, 4], 3: [-1, 3], 4: [-1, 3] };
const SUBDIV: Record<string, string> = {
  LPA: "CN", TFN: "CN", TFS: "CN", ACE: "CN", FUE: "CN", SPC: "CN", VDE: "CN", GMZ: "CN",
  PMI: "IB", IBZ: "IB", MAH: "IB", MAD: "MD", BCN: "CT", AGP: "AN", SVQ: "AN", VLC: "VC", ALC: "VC", BIO: "PV",
};

/** Puentes (fines de semana largos) alrededor de festivos entre semana del país de cada aeropuerto. */
export async function puentes(aeropuertos: { iata: string; pais: string }[], desde: string, hasta: string): Promise<Par[]> {
  const { default: Holidays } = await import("date-holidays");
  const mapa = new Map<string, Set<string>>();
  const años = [...new Set([Number(desde.slice(0, 4)), Number(hasta.slice(0, 4))])];
  for (const { iata, pais } of aeropuertos) {
    const sub = pais === "ES" ? SUBDIV[iata] : undefined;
    const hd = sub ? new Holidays(pais, sub) : new Holidays(pais);
    for (const año of años) {
      let lista: { date: string; name: string; type: string }[] = [];
      try {
        lista = hd.getHolidays(año, "es") || [];
      } catch { /* país sin datos */ }
      for (const f of lista) {
        if (f.type !== "public") continue;
        const dia = f.date.slice(0, 10);
        const v = VENTANA_PUENTE[diaSemana(dia)];
        if (!v) continue;
        const ida = sumarDias(dia, v[0]);
        const vuelta = sumarDias(dia, v[1]);
        if (ida < desde || ida > hasta) continue;
        const k = `${ida}|${vuelta}`;
        if (!mapa.has(k)) mapa.set(k, new Set());
        mapa.get(k)!.add(`${f.name} (${pais})`);
      }
    }
  }
  return [...mapa.entries()].sort().map(([k, t]) => {
    const [ida, vuelta] = k.split("|");
    return { ida, vuelta, ocasion: [...t].sort().join(" · ") };
  });
}

/** Añade los puentes; si coinciden con una fecha ya incluida solo le pone el nombre. */
export function mezclar(base: Par[], extra: Par[]): Par[] {
  const out = base.map((p) => ({ ...p }));
  for (const e of extra) {
    const ya = out.find((p) => p.ida === e.ida && p.vuelta === e.vuelta);
    if (ya) ya.ocasion = e.ocasion;
    else out.push(e);
  }
  return out;
}
