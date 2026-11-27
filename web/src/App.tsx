import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Dias, Fecha, Menu, Numero, Plegable, Rango, Segmentado, SelectorAeropuertos } from "./componentes";
import {
  añadirHistorial, cargarEstado, cargarHistorial, cargarResultado, type Estado, estadoInicial, guardarEstado,
  guardarResultado, type Reciente, type Resultado,
} from "./estado";
import { type Aeropuerto, cargarAeropuertos, cercanos, sugerirHubs } from "./lib/aeropuertos";
import { DIAS, fechasEstancia, fechasFlexibles, fmtCorta, hoy, mezclar, type Par, puentes, sumarDias } from "./lib/fechas";
import { buscar, contarConsultas } from "./lib/motor";
import { Resultados } from "./Resultados";

const ESCALAS = [["0", "Directo"], ["1", "Máx. 1 escala"], ["", "Cualquiera"]] as const;
const MODOS = [["flexible", "Flexibles"], ["estancia", "Tengo que estar allí"], ["concretas", "Fechas concretas"]] as const;
const LIMITE_AVISO = 250;

interface Toast { id: number; texto: string; deshacer?: () => void }

const diasTxt = (d: number[]) => (d.length === 7 || !d.length ? "cualquier día" : d.map((i) => DIAS[i]).join(", "));
const plural = (n: number, s: string, p = `${s}s`) => `${n} ${n === 1 ? s : p}`;

export default function App() {
  const [e, setE] = useState<Estado>(cargarEstado);
  const [mapa, setMapa] = useState<Map<string, Aeropuerto> | null>(null);
  const [paresCalc, setParesCalc] = useState<{ clave: string; p: Par[] }>({ clave: "", p: [] });
  const [progreso, setProgreso] = useState<{ hechas: number; total: number; encontrados: number; t0: number } | null>(null);
  const [res, setRes] = useState<Resultado | null>(cargarResultado);
  const [historial, setHistorial] = useState<Reciente[]>(cargarHistorial);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [segPorConsulta, setSegPorConsulta] = useState(() => Number(localStorage.getItem("buscador-vuelos:seg") || 0.6));
  const abortar = useRef<AbortController | null>(null);

  useEffect(() => { cargarAeropuertos().then(setMapa); }, []);

  const avisar = useCallback((texto: string, deshacer?: () => void) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, texto, deshacer }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), deshacer ? 7000 : 4000);
  }, []);

  const set = <K extends keyof Estado>(k: K, v: Estado[K]) => setE((x) => ({ ...x, [k]: v }));

  /** Cambios de aeropuertos con opción de deshacer al quitar. */
  const cambiarAeropuertos = (k: "origenes" | "destinos") => (v: string[]) => {
    const antes = e[k];
    set(k, v);
    const quitados = antes.filter((c) => !v.includes(c));
    if (quitados.length) avisar(`Quitado ${quitados.join(", ")}`, () => set(k, antes));
  };

  // ----- Aeropuertos cercanos y escalas sugeridas -----
  const cercanosOpc = useMemo(() => {
    if (!mapa || !e.radioKm) return { o: [], d: [] };
    const lista = (base: string[]) => base.flatMap((b) => cercanos(mapa, b, e.radioKm).map((c) => ({ ...c, base: b })))
      .filter((c) => !base.includes(c.a.iata));
    return { o: lista(e.origenes), d: lista(e.destinos) };
  }, [mapa, e.radioKm, e.origenes, e.destinos]);
  const elegidos = (l: { a: Aeropuerto }[]) => (e.radioKm ? l.filter((c) => e.cercanosElegidos.includes(c.a.iata)).map((c) => c.a.iata) : []);
  const origenes = [...new Set([...e.origenes, ...elegidos(cercanosOpc.o)])];
  const destinos = [...new Set([...e.destinos, ...elegidos(cercanosOpc.d)])];
  const claveRuta = `${origenes.join()}|${destinos.join()}`;
  const sugeridos = useMemo(() => (mapa ? sugerirHubs(mapa, origenes, destinos) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mapa, claveRuta]);
  const hubs = e.usarHubs ? (e.hubs ?? sugeridos.slice(0, 2)).filter((h) => sugeridos.includes(h)) : [];

  // ----- Combinaciones de fechas (se calculan aparte; la clave evita buscar con fechas desfasadas) -----
  const claveFechas = JSON.stringify([e.modo, e.desde, e.hasta, e.diasIda, e.diasVuelta, e.noches, e.festOrigen, e.festDestino,
    e.soloIda, e.ventana, e.fijos, e.diasIdaE, e.diasVtaE, e.concretas, !!mapa, claveRuta]);
  const pares = paresCalc.clave === claveFechas ? paresCalc.p : [];
  const fechasListas = paresCalc.clave === claveFechas;
  useEffect(() => {
    let vivo = true;
    (async () => {
      let p: Par[] = [];
      if (e.modo === "flexible") {
        p = fechasFlexibles(e.desde, e.hasta, e.diasIda, e.diasVuelta, e.noches[0], e.noches[1], e.soloIda);
        const aps = [...(e.festOrigen ? origenes : []), ...(e.festDestino ? destinos : [])]
          .map((iata) => ({ iata, pais: mapa?.get(iata)?.pais ?? "" })).filter((a) => a.pais);
        if (aps.length && !e.soloIda) p = mezclar(p, await puentes(aps, e.desde, e.hasta));
      } else if (e.modo === "estancia") {
        p = fechasEstancia(e.ventana, e.fijos, e.diasIdaE, e.diasVtaE, e.soloIda);
      } else {
        p = e.concretas.filter((c) => c.ida && c.ida >= hoy() && (e.soloIda || !c.vuelta || c.vuelta >= c.ida))
          .map((c) => ({ ida: c.ida, vuelta: e.soloIda ? null : c.vuelta || null, ocasion: c.ocasion }));
      }
      if (vivo) setParesCalc({ clave: claveFechas, p });
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveFechas]);

  // ----- Validación (prevención de errores) -----
  const conVuelta = e.conVuelta && !e.soloIda;
  const { combinaciones, consultas } = contarConsultas({ origenes, destinos, pares, conVuelta, hubs }, e.soloIda);
  const estimado = consultas * segPorConsulta;
  const problemas: string[] = [];
  if (!origenes.length) problemas.push("Elige al menos un aeropuerto de origen.");
  else if (!destinos.length) problemas.push("Elige al menos un aeropuerto de destino.");
  else if (origenes.every((o) => destinos.includes(o)) && destinos.every((d) => origenes.includes(d)))
    problemas.push("Origen y destino son el mismo.");
  if (e.modo === "estancia" && !(e.ventana[0] <= e.fijos[0] && e.fijos[1] < e.ventana[1]))
    problemas.push("Los días fijos tienen que estar dentro de la ventana en la que puedes viajar.");
  if (e.modo === "flexible" && !e.diasIda.length) problemas.push("Elige al menos un día de salida.");
  if (e.modo === "flexible" && !e.soloIda && !e.diasVuelta.length) problemas.push("Elige al menos un día de vuelta.");
  if (!problemas.length && fechasListas && !combinaciones) problemas.push("Con esas fechas no sale ninguna combinación: amplía el rango o los días.");
  const puedeBuscar = !problemas.length && fechasListas && !!mapa && !progreso;

  // ----- Resumen legible (reduce la carga de memoria) -----
  const pax = [plural(e.adultos, "adulto"), e.ninos && plural(e.ninos, "niño"), e.bebes && plural(e.bebes, "bebé")].filter(Boolean).join(", ");
  const resumenFechas = e.modo === "flexible"
    ? `del ${fmtCorta(e.desde)} al ${fmtCorta(e.hasta)}, salida ${diasTxt(e.diasIda)}${e.soloIda ? "" : `, vuelta ${diasTxt(e.diasVuelta)}, ${e.noches[0]}–${e.noches[1]} noches`}`
    : e.modo === "estancia"
      ? `estar del ${fmtCorta(e.fijos[0])} al ${fmtCorta(e.fijos[1])} (viajando entre ${fmtCorta(e.ventana[0])} y ${fmtCorta(e.ventana[1])})`
      : plural(pares.length, "fecha concreta", "fechas concretas");
  const resumen = `${origenes.join("/") || "¿origen?"} ${e.soloIda ? "→" : "⇄"} ${destinos.join("/") || "¿destino?"} · ${resumenFechas} · ${pax}`;

  async function lanzar() {
    if (!puedeBuscar || !mapa) return;
    if (consultas > LIMITE_AVISO && !confirm(`Son ${consultas} consultas (≈ ${Math.round(estimado / 60)} min). ¿Seguir?`)) return;
    const ctrl = new AbortController();
    abortar.current = ctrl;
    const t0 = performance.now();
    setProgreso({ hechas: 0, total: consultas, encontrados: 0, t0 });
    const residentes = e.esResidente ? Math.min(e.residentes, e.adultos + e.ninos) : 0;
    const r = await buscar(mapa, {
      origenes, destinos, pares, adultos: e.adultos, ninos: e.ninos, bebes: e.bebes, escalas: e.escalas,
      todas: e.todas, conVuelta, residentes, hubs, conexion: e.conexion,
      horasIda: e.filtrarHoraIda ? e.horasIda : null,
      horasVta: e.filtrarHoraVta && !e.soloIda ? e.horasVta : null,
      signal: ctrl.signal,
    }, (hechas, total, encontrados) => setProgreso({ hechas, total, encontrados, t0 }));
    const segundos = (performance.now() - t0) / 1000;
    if (!r.cancelada && consultas) {
      setSegPorConsulta(segundos / consultas);
      localStorage.setItem("buscador-vuelos:seg", String(segundos / consultas));
    }
    const resultado: Resultado = {
      ...r, segundos, nPax: e.adultos + e.ninos, residente: residentes > 0,
      parametros: {
        Búsqueda: resumen, Residentes: residentes ? String(residentes) : "No",
        Escalas: ESCALAS.find(([k]) => k === e.escalas)![1], "Billetes separados vía": hubs.join(", ") || "No",
        "Hora salida ida": e.filtrarHoraIda ? `${e.horasIda[0]}:00–${e.horasIda[1]}:00` : "Cualquiera",
        "Hora salida vuelta": e.filtrarHoraVta && !e.soloIda ? `${e.horasVta[0]}:00–${e.horasVta[1]}:00` : "Cualquiera",
        "Combinaciones de fechas": String(pares.length), Consultado: new Date().toLocaleString("es-ES"),
      },
    };
    setRes(resultado);
    setProgreso(null);
    abortar.current = null;
    guardarResultado(resultado);
    guardarEstado(e);
    setHistorial(añadirHistorial({ resumen, fecha: new Date().toISOString(), estado: e }));
    avisar(r.cancelada ? `Búsqueda cancelada · ${plural(r.filas.length, "opción", "opciones")} hasta ahora`
      : `Listo: ${plural(r.filas.length, "opción", "opciones")} en ${Math.round(segundos)} s`);
    setTimeout(() => document.getElementById("resultados")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
  }

  // Atajo de teclado: Ctrl/Cmd + Enter busca
  useEffect(() => {
    const k = (ev: KeyboardEvent) => { if ((ev.ctrlKey || ev.metaKey) && ev.key === "Enter") lanzar(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  const restablecer = () => {
    const antes = e;
    setE(estadoInicial());
    avisar("Formulario vacío", () => setE(antes));
  };
  const cargarReciente = (r: Reciente) => {
    const antes = e;
    const ini = estadoInicial();
    setE({ ...ini, ...r.estado, desde: r.estado.desde < hoy() ? ini.desde : r.estado.desde });
    avisar("Búsqueda cargada", () => setE(antes));
  };

  const historialVisible = historial.filter((h) => h.resumen !== resumen).slice(0, 4);
  const opcionesActivas = [
    e.filtrarHoraIda && "hora ida", e.filtrarHoraVta && !e.soloIda && "hora vuelta", e.usarHubs && "billetes separados",
    e.radioKm > 0 && "cercanos", e.todas && "todas las opciones", conVuelta && "horario vuelta",
  ].filter(Boolean) as string[];

  return (
    <div className="app">
      <header className="cabecera">
        <span className="marca">✈️ <span>Buscador de vuelos</span></span>
        <button type="button" className="boton fantasma" onClick={restablecer} disabled={!!progreso}>↺ Empezar de cero</button>
      </header>

      <form className="buscador" onSubmit={(ev) => { ev.preventDefault(); lanzar(); }}>
        <div className="barra-opciones">
          <Segmentado etiqueta="Tipo de viaje" opciones={[["iv", "Ida y vuelta"], ["i", "Solo ida"]] as const}
                      valor={e.soloIda ? "i" : "iv"} cambiar={(v) => set("soloIda", v === "i")} />
          <Segmentado etiqueta="Escalas" opciones={ESCALAS} valor={e.escalas} cambiar={(v) => set("escalas", v)} />
          <Menu boton={<>👤 {pax}{e.esResidente ? " · residente" : ""}</>}>
            <Numero label="Adultos" ayuda="12 años o más" valor={e.adultos} min={1} max={9} cambiar={(v) => set("adultos", v)} />
            <Numero label="Niños" ayuda="De 2 a 11 años" valor={e.ninos} min={0} max={9} cambiar={(v) => set("ninos", v)} />
            <Numero label="Bebés" ayuda="En brazos, menos de 2" valor={e.bebes} min={0} max={4} cambiar={(v) => set("bebes", v)} />
            <hr />
            <Check label="Residente canario o balear" valor={e.esResidente} cambiar={(v) => set("esResidente", v)}
                   ayuda="75 % en vuelos nacionales" />
            {e.esResidente && (
              <>
                <Numero label="Residentes" valor={Math.min(e.residentes, e.adultos + e.ninos)} min={1} max={e.adultos + e.ninos}
                        cambiar={(v) => set("residentes", v)} />
                <p className="nota">No aplica en internacionales (p. ej. BRU→LPA). Estimación: 75 % sobre la tarifa, tasas enteras.</p>
              </>
            )}
          </Menu>
        </div>

        <div className="ruta">
          <SelectorAeropuertos label="Desde" icono="🛫" mapa={mapa} valor={e.origenes} cambiar={cambiarAeropuertos("origenes")}
                               recientes={historial.flatMap((h) => h.estado.origenes)} autoFocus={!e.origenes.length} />
          <button type="button" className="intercambiar" title="Intercambiar origen y destino" aria-label="Intercambiar origen y destino"
                  onClick={() => setE((x) => ({ ...x, origenes: x.destinos, destinos: x.origenes }))}>⇄</button>
          <SelectorAeropuertos label="Hasta" icono="🛬" mapa={mapa} valor={e.destinos} cambiar={cambiarAeropuertos("destinos")}
                               recientes={historial.flatMap((h) => h.estado.destinos)} />
        </div>

        <div className="bloque">
          <div className="bloque-cab">
            <h2>📅 ¿Cuándo?</h2>
            <Segmentado etiqueta="Modo de fechas" opciones={MODOS} valor={e.modo} cambiar={(v) => set("modo", v)} />
          </div>

          {e.modo === "flexible" && (
            <div className="rejilla">
              <Fecha label="Desde" valor={e.desde} min={hoy()} cambiar={(v) => set("desde", v)} />
              <Fecha label="Hasta" valor={e.hasta} min={e.desde} cambiar={(v) => set("hasta", v)} />
              <div className="campo ancho">
                <span>Atajos</span>
                <div className="atajos-fila">
                  {([["Próximo mes", 30], ["3 meses", 90], ["6 meses", 180]] as const).map(([t, n]) => (
                    <button key={t} type="button" className="pastilla"
                            onClick={() => setE((x) => ({ ...x, desde: sumarDias(hoy(), 2), hasta: sumarDias(hoy(), n) }))}>{t}</button>
                  ))}
                  <span className="sep" />
                  <button type="button" className="pastilla" onClick={() => setE((x) => ({ ...x, diasIda: [4, 5], diasVuelta: [6], noches: [1, 2] }))}>Finde</button>
                  <button type="button" className="pastilla" onClick={() => setE((x) => ({ ...x, diasIda: [3, 4], diasVuelta: [6, 0], noches: [2, 4] }))}>Finde largo</button>
                  <button type="button" className="pastilla" onClick={() => setE((x) => ({ ...x, diasIda: [0, 1, 2, 3, 4, 5, 6], diasVuelta: [0, 1, 2, 3, 4, 5, 6], noches: [6, 8] }))}>Una semana</button>
                </div>
              </div>
              <Dias label="Días de salida" valor={e.diasIda} cambiar={(v) => set("diasIda", v)} />
              {!e.soloIda && <Dias label="Días de vuelta" valor={e.diasVuelta} cambiar={(v) => set("diasVuelta", v)} />}
              {!e.soloIda && <Rango label="Noches" valor={e.noches} min={1} max={21} cambiar={(v) => set("noches", v)} />}
              {!e.soloIda && (
                <div className="campo">
                  <span>Añadir puentes por festivos</span>
                  <Check label="del país de origen" valor={e.festOrigen} cambiar={(v) => set("festOrigen", v)} />
                  <Check label="del país de destino" valor={e.festDestino} cambiar={(v) => set("festDestino", v)} />
                </div>
              )}
            </div>
          )}

          {e.modo === "estancia" && (
            <div className="rejilla">
              <div className="campo">
                <span>Puedo viajar entre</span>
                <div className="par-fechas">
                  <input type="date" aria-label="Primer día para viajar" value={e.ventana[0]} min={hoy()}
                         onChange={(x) => x.target.value && set("ventana", [x.target.value, e.ventana[1]])} />
                  <span>y</span>
                  <input type="date" aria-label="Último día para volver" value={e.ventana[1]} min={e.ventana[0]}
                         onChange={(x) => x.target.value && set("ventana", [e.ventana[0], x.target.value])} />
                </div>
              </div>
              <div className="campo">
                <span>Tengo que estar allí sí o sí del</span>
                <div className="par-fechas">
                  <input type="date" aria-label="Primer día fijo" value={e.fijos[0]} min={e.ventana[0]} max={e.ventana[1]}
                         onChange={(x) => x.target.value && set("fijos", [x.target.value, e.fijos[1] < x.target.value ? x.target.value : e.fijos[1]])} />
                  <span>al</span>
                  <input type="date" aria-label="Último día fijo" value={e.fijos[1]} min={e.fijos[0]} max={e.ventana[1]}
                         onChange={(x) => x.target.value && set("fijos", [e.fijos[0], x.target.value])} />
                </div>
              </div>
              <Dias label="Solo salir estos días" vacioTodos valor={e.diasIdaE} cambiar={(v) => set("diasIdaE", v)} />
              {!e.soloIda && <Dias label="Solo volver estos días" vacioTodos valor={e.diasVtaE} cambiar={(v) => set("diasVtaE", v)} />}
              {pares.length > 0 && (
                <p className="nota ancho">→ Ida entre el {fmtCorta(pares[0].ida)} y el {fmtCorta(pares.at(-1)!.ida)}
                  {!e.soloIda && pares[0].vuelta && <> · vuelta entre el {fmtCorta(pares.reduce((m, p) => (p.vuelta! < m ? p.vuelta! : m), pares[0].vuelta))} y el {fmtCorta(e.ventana[1])}</>}</p>
              )}
            </div>
          )}

          {e.modo === "concretas" && (
            <div className="concretas">
              {e.concretas.map((c, i) => {
                const cambiar = (k: keyof typeof c, v: string) => set("concretas", e.concretas.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                return (
                  <div key={i} className="fila-concreta">
                    <Fecha label="Ida" valor={c.ida} min={hoy()} cambiar={(v) => cambiar("ida", v)} />
                    {!e.soloIda && <Fecha label="Vuelta" valor={c.vuelta} min={c.ida} cambiar={(v) => cambiar("vuelta", v)} />}
                    <label className="campo"><span>Nombre (opcional)</span>
                      <input value={c.ocasion} placeholder="Ej.: cumple de mamá" onChange={(x) => cambiar("ocasion", x.target.value)} /></label>
                    <button type="button" className="boton icono-solo" disabled={e.concretas.length === 1} aria-label="Quitar estas fechas"
                            onClick={() => {
                              const antes = e.concretas;
                              set("concretas", e.concretas.filter((_, j) => j !== i));
                              avisar("Fechas quitadas", () => set("concretas", antes));
                            }}>🗑</button>
                  </div>
                );
              })}
              <button type="button" className="boton secundario" onClick={() => set("concretas", [...e.concretas, { ...e.concretas.at(-1)!, ocasion: "" }])}>
                + Añadir otras fechas
              </button>
            </div>
          )}
        </div>

        <Plegable titulo="⚙️ Más opciones" resumen={opcionesActivas.length ? opcionesActivas.join(" · ") : "ninguna activa"}
                  abierto={opcionesActivas.length > 0}>
          <div className="rejilla-opciones">
            <div className="opcion">
              <h3>🕐 Horario de salida</h3>
              <Check label="Filtrar la hora de la ida" valor={e.filtrarHoraIda} cambiar={(v) => set("filtrarHoraIda", v)} />
              {e.filtrarHoraIda && <Rango label="Salir entre" valor={e.horasIda} min={0} max={24} sufijo=":00" cambiar={(v) => set("horasIda", v)} />}
              {!e.soloIda && <Check label="Filtrar la hora de la vuelta" valor={e.filtrarHoraVta} cambiar={(v) => set("filtrarHoraVta", v)} />}
              {e.filtrarHoraVta && !e.soloIda && <Rango label="Salir entre" valor={e.horasVta} min={0} max={24} sufijo=":00" cambiar={(v) => set("horasVta", v)} />}
            </div>

            <div className="opcion">
              <h3>🔀 Billetes separados con escala</h3>
              <Check label="Probar combinaciones" valor={e.usarHubs} cambiar={(v) => set("usarHubs", v)}
                     ayuda="Origen→escala y escala→destino por separado. A veces más barato." />
              {e.usarHubs && (sugeridos.length ? (
                <>
                  <div className="atajos-fila">
                    {sugeridos.map((h) => (
                      <button key={h} type="button" aria-pressed={hubs.includes(h)} className={`pastilla ${hubs.includes(h) ? "on" : ""}`}
                              onClick={() => set("hubs", hubs.includes(h) ? hubs.filter((x) => x !== h) : [...hubs, h])}>
                        {h} · {mapa?.get(h)?.ciudad}
                      </button>
                    ))}
                  </div>
                  <Rango label="Tiempo para cambiar de avión" valor={e.conexion} min={1} max={12} paso={0.5} sufijo=" h" cambiar={(v) => set("conexion", v)} />
                </>
              ) : <p className="nota">Elige origen y destino para ver escalas sugeridas.</p>)}
            </div>

            <div className="opcion">
              <h3>📍 Aeropuertos cercanos</h3>
              <label className="campo">
                <span>Radio: {e.radioKm ? `${e.radioKm} km` : "desactivado"}</span>
                <input type="range" min={0} max={300} step={10} value={e.radioKm} onChange={(x) => set("radioKm", Number(x.target.value))} />
              </label>
              {e.radioKm > 0 && (["o", "d"] as const).map((k) => cercanosOpc[k].length > 0 && (
                <div key={k} className="lista-cercanos">
                  <small>{k === "o" ? "Cerca del origen" : "Cerca del destino"}</small>
                  {cercanosOpc[k].slice(0, 12).map((c) => (
                    <Check key={c.a.iata} label={<><b>{c.a.iata}</b> {c.a.nombre} <em>{c.km} km</em></>}
                           valor={e.cercanosElegidos.includes(c.a.iata)}
                           cambiar={(v) => set("cercanosElegidos", v ? [...e.cercanosElegidos, c.a.iata] : e.cercanosElegidos.filter((x) => x !== c.a.iata))} />
                  ))}
                </div>
              ))}
            </div>

            <div className="opcion">
              <h3>📋 Resultados</h3>
              <Check label="Todas las opciones de cada fecha" valor={e.todas} cambiar={(v) => set("todas", v)} ayuda="No solo la más barata" />
              {!e.soloIda && <Check label="Incluir horario de la vuelta" valor={e.conVuelta} cambiar={(v) => set("conVuelta", v)} ayuda="Tarda el doble" />}
            </div>
          </div>
        </Plegable>

        <div className="accion">
          <div className="accion-texto">
            <p className="resumen-busqueda">{resumen}</p>
            {problemas.length ? <p className="error" role="alert">⚠️ {problemas[0]}</p> : (
              <p className="nota">{plural(combinaciones, "combinación", "combinaciones")} · {plural(consultas, "consulta")} ·
                ≈ {estimado < 90 ? `${Math.max(1, Math.round(estimado))} s` : `${Math.round(estimado / 60)} min`}
                {consultas > LIMITE_AVISO && " · es mucho, considera acotar"}</p>
            )}
          </div>
          {progreso ? (
            <button type="button" className="boton peligro grande" onClick={() => abortar.current?.abort()}>✕ Cancelar</button>
          ) : (
            <button type="submit" className="boton principal grande" disabled={!puedeBuscar} title="Ctrl + Enter">🔎 Buscar vuelos</button>
          )}
        </div>
        {progreso && (
          <div className="progreso" role="status" aria-live="polite">
            <div className="progreso-barra"><div style={{ width: `${(100 * progreso.hechas) / Math.max(progreso.total, 1)}%` }} /></div>
            <span>{progreso.hechas}/{progreso.total} consultas · {plural(progreso.encontrados, "opción", "opciones")} encontradas
              {progreso.hechas > 0 && ` · quedan ≈ ${Math.max(1, Math.round(((performance.now() - progreso.t0) / 1000 / progreso.hechas) * (progreso.total - progreso.hechas)))} s`}</span>
          </div>
        )}
      </form>

      {!res && !progreso && (
        <section className="vacio-inicial">
          {historialVisible.length > 0 ? (
            <>
              <h2>Búsquedas recientes</h2>
              <div className="recientes">
                {historialVisible.map((h) => <button key={h.fecha} type="button" onClick={() => cargarReciente(h)}>↻ {h.resumen}</button>)}
              </div>
            </>
          ) : (
            <>
              <h2>Cómo funciona</h2>
              <ol>
                <li>Escribe de dónde sales y a dónde vas (ciudad, país o código).</li>
                <li>Elige cómo de flexibles son tus fechas.</li>
                <li>Pulsa <b>Buscar vuelos</b>: se prueban todas las combinaciones y verás lista y calendario de precios.</li>
              </ol>
            </>
          )}
        </section>
      )}

      {res && !progreso && (
        <>
          {historialVisible.length > 0 && (
            <div className="recientes compacto">
              <small>Recientes:</small>
              {historialVisible.map((h) => <button key={h.fecha} type="button" onClick={() => cargarReciente(h)}>{h.resumen.split(" · ")[0]}</button>)}
            </div>
          )}
          <Resultados res={res} />
        </>
      )}

      <footer>Precios de Google Flights en EUR, sin equipaje facturado; pueden cambiar al reservar.</footer>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.texto}</span>
            {t.deshacer && <button type="button" onClick={() => { t.deshacer!(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>Deshacer</button>}
          </div>
        ))}
      </div>
    </div>
  );
}
