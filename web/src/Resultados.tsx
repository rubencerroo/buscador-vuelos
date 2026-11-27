import { useMemo, useState } from "react";
import type { Resultado } from "./estado";
import { columnas, precioOrden } from "./lib/columnas";
import { generarExcel } from "./lib/excel";
import { DIAS, diaSemana, fmtLarga, hoy } from "./lib/fechas";
import type { Fila } from "./lib/motor";

export function colorPrecio(v: number, min: number, max: number) {
  const t = max > min ? (v - min) / (max - min) : 0;
  return `hsl(${130 - 130 * t} 70% 45% / 0.2)`;
}

const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;

export function Resultados({ res }: { res: Resultado }) {
  const orden = precioOrden(res.residente);
  const cols = useMemo(() => columnas(res.filas, res.nPax, res.residente), [res]);
  const [vistaModo, setVistaModo] = useState<"tabla" | "calendario">("tabla");
  const [diaFiltro, setDiaFiltro] = useState<string | null>(null);
  const [rutasOcultas, setRutasOcultas] = useState<string[]>([]);
  const [aeroOcultas, setAeroOcultas] = useState<string[]>([]);
  const [soloDirectos, setSoloDirectos] = useState(false);
  const precios = res.filas.map(orden);
  const maxTotal = precios.length ? Math.max(...precios) : 0;
  const [precioMax, setPrecioMax] = useState<number | null>(null);
  const [ordenCol, setOrdenCol] = useState<{ i: number; asc: boolean } | null>(null);
  const [generando, setGenerando] = useState(false);

  const rutas = [...new Set(res.filas.map((f) => f.ruta))].sort();
  const aerolineas = [...new Set(res.filas.flatMap((f) => f.aerolinea.split(/ \+ |, /)))].sort();
  const hayEscalas = res.filas.some((f) => f.escalas !== "Directo");

  const filtradas = res.filas.filter((f) =>
    !rutasOcultas.includes(f.ruta)
    && !f.aerolinea.split(/ \+ |, /).every((a) => aeroOcultas.includes(a))
    && (!soloDirectos || f.escalas === "Directo")
    && (precioMax == null || orden(f) <= precioMax));
  let vista: Fila[] = filtradas.filter((f) => !diaFiltro || f.ida === diaFiltro).sort((a, b) => orden(a) - orden(b));
  if (ordenCol) {
    const c = cols[ordenCol.i];
    vista = [...vista].sort((a, b) => {
      const x = c.valor(a) ?? "", y = c.valor(b) ?? "";
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return ordenCol.asc ? r : -r;
    });
  }
  const filtrosActivos = rutasOcultas.length + aeroOcultas.length + (soloDirectos ? 1 : 0) + (precioMax != null ? 1 : 0) + (diaFiltro ? 1 : 0);
  const limpiar = () => { setRutasOcultas([]); setAeroOcultas([]); setSoloDirectos(false); setPrecioMax(null); setDiaFiltro(null); };

  if (!res.filas.length) {
    return (
      <section className="resultados" id="resultados">
        <div className="sin-resultados">
          <h2>😕 No hay vuelos con esos filtros</h2>
          <p>Prueba a permitir escalas, ampliar las fechas o quitar el filtro de horario.
            {res.fallos > 0 && ` (${plural(res.fallos, "consulta")} no respondieron; puedes reintentar.)`}</p>
        </div>
      </section>
    );
  }

  const mejor = [...filtradas].sort((a, b) => orden(a) - orden(b))[0];
  const minVista = vista.length ? Math.min(...vista.map(orden)) : 0;
  const maxVista = vista.length ? Math.max(...vista.map(orden)) : 0;

  async function excel() {
    setGenerando(true);
    try {
      const blob = await generarExcel(vista, cols, orden, res.parametros);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `vuelos_${hoy().replace(/-/g, "")}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
    } finally {
      setGenerando(false);
    }
  }

  const toggle = (lista: string[], set: (v: string[]) => void, v: string) => set(lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  return (
    <section className="resultados" id="resultados">
      <div className="res-cab">
        <div>
          <h2>{plural(res.filas.length, "opción", "opciones")}</h2>
          <p className="nota">{res.parametros["Búsqueda"]} · {Math.round(res.segundos)} s · {res.parametros.Consultado}
            {res.cancelada && " · búsqueda cancelada (resultados parciales)"}
            {res.fallos > 0 && <span className="error"> · {plural(res.fallos, "consulta")} sin respuesta</span>}</p>
        </div>
        <button type="button" className="boton secundario" onClick={excel} disabled={generando || !vista.length}>
          {generando ? "Generando…" : "⬇ Excel"}
        </button>
      </div>

      {mejor && (
        <div className="destacado">
          <div className="destacado-precio"><small>Más barato{res.nPax > 1 ? " por persona" : ""}</small><b>{orden(mejor)} €</b></div>
          <div><small>Fechas</small><b>{fmtLarga(mejor.ida)}{mejor.vuelta ? ` → ${fmtLarga(mejor.vuelta)}` : ""}</b>
            {mejor.ocasion && <small>{mejor.ocasion}</small>}</div>
          <div><small>Vuelo</small><b>{mejor.ruta}</b><small>{mejor.aerolinea} · {mejor.salidaIda}→{mejor.llegadaIda} · {mejor.escalas}</small></div>
          <a className="boton principal" href={mejor.enlace} target="_blank" rel="noreferrer">Ver en Google ↗</a>
        </div>
      )}

      <div className="filtros">
        <label className="filtro-precio">
          <span>Precio máx.: <b>{precioMax ?? maxTotal} €</b></span>
          <input type="range" min={Math.min(...precios)} max={maxTotal} value={precioMax ?? maxTotal}
                 onChange={(e) => setPrecioMax(Number(e.target.value) >= maxTotal ? null : Number(e.target.value))} />
        </label>
        {hayEscalas && (
          <button type="button" className={`pastilla ${soloDirectos ? "on" : ""}`} aria-pressed={soloDirectos} onClick={() => setSoloDirectos(!soloDirectos)}>
            Solo directos
          </button>
        )}
        {aerolineas.length > 1 && aerolineas.map((a) => (
          <button key={a} type="button" className={`pastilla ${aeroOcultas.includes(a) ? "" : "on"}`} aria-pressed={!aeroOcultas.includes(a)}
                  onClick={() => toggle(aeroOcultas, setAeroOcultas, a)}>{a}</button>
        ))}
        {rutas.length > 1 && rutas.map((r) => (
          <button key={r} type="button" className={`pastilla ${rutasOcultas.includes(r) ? "" : "on"}`} aria-pressed={!rutasOcultas.includes(r)}
                  onClick={() => toggle(rutasOcultas, setRutasOcultas, r)}>{r}</button>
        ))}
        {filtrosActivos > 0 && <button type="button" className="enlace" onClick={limpiar}>Quitar filtros ({filtrosActivos})</button>}
      </div>

      <div className="res-barra">
        <div className="segmentado">
          <button type="button" className={vistaModo === "tabla" ? "on" : ""} onClick={() => setVistaModo("tabla")}>📋 Lista</button>
          <button type="button" className={vistaModo === "calendario" ? "on" : ""} onClick={() => setVistaModo("calendario")}>📅 Calendario</button>
        </div>
        <span className="nota">
          {diaFiltro ? <>Salidas del {fmtLarga(diaFiltro)} · <button type="button" className="enlace" onClick={() => setDiaFiltro(null)}>ver todas</button></>
            : `Mostrando ${vista.length} de ${res.filas.length}`}
        </span>
      </div>

      {vistaModo === "calendario" ? (
        <Calendario filas={filtradas} orden={orden} elegir={(d) => { setDiaFiltro(d); setVistaModo("tabla"); }} />
      ) : vista.length === 0 ? (
        <p className="nota centrado">Ningún vuelo cumple los filtros. <button type="button" className="enlace" onClick={limpiar}>Quitar filtros</button></p>
      ) : (
        <div className="tabla-wrap">
          <table>
            <thead>
              <tr>
                {cols.map((c, i) => (
                  <th key={c.titulo} scope="col" aria-sort={ordenCol?.i === i ? (ordenCol.asc ? "ascending" : "descending") : "none"}>
                    <button type="button" onClick={() => setOrdenCol(ordenCol?.i === i ? (ordenCol.asc ? { i, asc: false } : null) : { i, asc: true })}>
                      {c.titulo}<span>{ordenCol?.i === i ? (ordenCol.asc ? "▲" : "▼") : "↕"}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {vista.map((f, k) => (
                <tr key={k} className={f === mejor ? "mejor" : ""}>
                  {cols.map((c, i) => {
                    const v = c.valor(f);
                    const props = { key: i, "data-label": c.titulo };
                    if (c.tipo === "enlace") return <td {...props}><a href={String(v)} target="_blank" rel="noreferrer">Ver ↗</a></td>;
                    if (c.tipo === "fecha") return <td {...props} className="nowrap">{v ? fmtLarga(String(v)) : ""}</td>;
                    if (c.tipo === "precio") {
                      return <td {...props} className="precio" style={{ background: colorPrecio(Number(v), minVista, maxVista) }}>{v} €</td>;
                    }
                    return <td {...props}>{v ?? ""}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Calendario por meses: precio más barato de cada día de salida. */
function Calendario({ filas, orden, elegir }: { filas: Fila[]; orden: (f: Fila) => number; elegir: (d: string) => void }) {
  const minimo = new Map<string, number>();
  for (const f of filas) {
    const p = orden(f);
    if (!minimo.has(f.ida) || p < minimo.get(f.ida)!) minimo.set(f.ida, p);
  }
  const dias = [...minimo.keys()].sort();
  if (!dias.length) return <p className="nota centrado">Ningún vuelo cumple los filtros.</p>;
  const valores = [...minimo.values()];
  const [min, max] = [Math.min(...valores), Math.max(...valores)];
  const meses: string[] = [];
  for (let m = dias[0].slice(0, 7); m <= dias.at(-1)!.slice(0, 7);) {
    meses.push(m);
    const [y, mm] = m.split("-").map(Number);
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, "0")}`;
  }
  const nombreMes = (m: string) => {
    const t = new Date(`${m}-15`).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
    return t.charAt(0).toUpperCase() + t.slice(1);
  };
  return (
    <>
      <p className="nota">Precio más barato saliendo cada día. Pulsa un día para ver sus vuelos.
        <span className="leyenda"><i style={{ background: colorPrecio(0, 0, 1) }} />barato <i style={{ background: colorPrecio(1, 0, 1) }} />caro</span></p>
      <div className="calendario">
        {meses.map((m) => {
          const hueco = diaSemana(`${m}-01`);
          const n = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
          return (
            <div key={m} className="mes">
              <h3>{nombreMes(m)}</h3>
              <div className="dias-grid">
                {DIAS.map((d) => <small key={d}>{d}</small>)}
                {Array.from({ length: hueco }, (_, i) => <span key={`h${i}`} />)}
                {Array.from({ length: n }, (_, i) => {
                  const dia = `${m}-${String(i + 1).padStart(2, "0")}`;
                  const p = minimo.get(dia);
                  return p == null ? <span key={dia} className="dia vacio">{i + 1}</span> : (
                    <button key={dia} type="button" className={`dia ${p === min ? "minimo" : ""}`} style={{ background: colorPrecio(p, min, max) }}
                            onClick={() => elegir(dia)} title={`Salida ${fmtLarga(dia)}: desde ${p} €`}>
                      <span>{i + 1}</span><b>{p}€</b>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
