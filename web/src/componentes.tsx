import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type Aeropuerto, buscarAeropuertos, etiqueta, nombrePais } from "./lib/aeropuertos";
import { DIAS } from "./lib/fechas";

export function Tarjeta({ titulo, icono, children, extra }: { titulo?: string; icono?: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="tarjeta">
      {titulo && (
        <div className="tarjeta-cab">
          <h2>{icono && <span className="icono">{icono}</span>}{titulo}</h2>
          {extra}
        </div>
      )}
      {children}
    </section>
  );
}

export function Plegable({ titulo, resumen, children, abierto }: { titulo: string; resumen?: string; children: ReactNode; abierto?: boolean }) {
  return (
    <details className="plegable" open={abierto}>
      <summary>
        <span>{titulo}</span>
        {resumen && <span className="resumen">{resumen}</span>}
      </summary>
      <div className="plegable-cuerpo">{children}</div>
    </details>
  );
}

export function Segmentado<T extends string>({ opciones, valor, cambiar, etiqueta: et }: {
  opciones: readonly (readonly [T, string])[]; valor: T; cambiar: (v: T) => void; etiqueta?: string;
}) {
  return (
    <div className="segmentado" role="radiogroup" aria-label={et}>
      {opciones.map(([k, t]) => (
        <button key={k} type="button" role="radio" aria-checked={valor === k} className={valor === k ? "on" : ""}
                onClick={() => cambiar(k)}>{t}</button>
      ))}
    </div>
  );
}

export function Check({ label, valor, cambiar, ayuda, desactivado }: {
  label: ReactNode; valor: boolean; cambiar: (v: boolean) => void; ayuda?: string; desactivado?: boolean;
}) {
  return (
    <label className={`interruptor ${desactivado ? "off" : ""}`} title={ayuda}>
      <input type="checkbox" checked={valor} disabled={desactivado} onChange={(e) => cambiar(e.target.checked)} />
      <span className="pista" aria-hidden />
      <span>{label}{ayuda && <small>{ayuda}</small>}</span>
    </label>
  );
}

export function Numero({ label, ayuda, valor, min, max, cambiar }: {
  label: string; ayuda?: string; valor: number; min: number; max: number; cambiar: (v: number) => void;
}) {
  return (
    <div className="contador">
      <div><b>{label}</b>{ayuda && <small>{ayuda}</small>}</div>
      <div className="contador-ctrl">
        <button type="button" disabled={valor <= min} onClick={() => cambiar(valor - 1)} aria-label={`Menos ${label}`}>−</button>
        <output>{valor}</output>
        <button type="button" disabled={valor >= max} onClick={() => cambiar(valor + 1)} aria-label={`Más ${label}`}>+</button>
      </div>
    </div>
  );
}

export function Fecha({ label, valor, cambiar, min, max }: { label: string; valor: string; cambiar: (v: string) => void; min?: string; max?: string }) {
  return (
    <label className="campo">
      <span>{label}</span>
      <input type="date" value={valor} min={min} max={max} onChange={(e) => e.target.value && cambiar(e.target.value)} />
    </label>
  );
}

export function Dias({ label, valor, cambiar, desactivado, vacioTodos }: {
  label: string; valor: number[]; cambiar: (v: number[]) => void; desactivado?: boolean; vacioTodos?: boolean;
}) {
  return (
    <div className={`campo ${desactivado ? "off" : ""}`}>
      <span>{label}{vacioTodos && !valor.length && <em> · todos</em>}</span>
      <div className="dias-semana">
        {DIAS.map((d, i) => (
          <button key={d} type="button" disabled={desactivado} aria-pressed={valor.includes(i)}
                  className={valor.includes(i) ? "on" : ""}
                  onClick={() => cambiar(valor.includes(i) ? valor.filter((x) => x !== i) : [...valor, i].sort())}>
            {d}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Rango({ label, valor, min, max, paso = 1, sufijo = "", cambiar, desactivado }: {
  label: string; valor: [number, number]; min: number; max: number; paso?: number; sufijo?: string;
  cambiar: (v: [number, number]) => void; desactivado?: boolean;
}) {
  const opciones: number[] = [];
  for (let x = min; x <= max + 1e-9; x += paso) opciones.push(Math.round(x * 10) / 10);
  return (
    <div className={`campo ${desactivado ? "off" : ""}`}>
      <span>{label}</span>
      <div className="rango">
        <select value={valor[0]} disabled={desactivado} aria-label={`${label} desde`}
                onChange={(e) => cambiar([Number(e.target.value), Math.max(Number(e.target.value), valor[1])])}>
          {opciones.map((o) => <option key={o} value={o}>{o}{sufijo}</option>)}
        </select>
        <span>–</span>
        <select value={valor[1]} disabled={desactivado} aria-label={`${label} hasta`}
                onChange={(e) => cambiar([Math.min(valor[0], Number(e.target.value)), Number(e.target.value)])}>
          {opciones.map((o) => <option key={o} value={o}>{o}{sufijo}</option>)}
        </select>
      </div>
    </div>
  );
}

/** Menú desplegable con botón (cierra al hacer clic fuera). */
export function Menu({ boton, children }: { boton: ReactNode; children: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc); };
  }, []);
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="menu-boton" aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>{boton} ▾</button>
      {abierto && <div className="menu-panel">{children}
        <button type="button" className="boton secundario listo" onClick={() => setAbierto(false)}>Listo</button></div>}
    </div>
  );
}

/** Selector de aeropuertos: escribe ciudad, país, aeropuerto o código y elige de la lista. */
export function SelectorAeropuertos({ label, icono, mapa, valor, cambiar, recientes = [], autoFocus }: {
  label: string; icono: string; mapa: Map<string, Aeropuerto> | null; valor: string[]; cambiar: (v: string[]) => void;
  recientes?: string[]; autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const [activo, setActivo] = useState(0);
  const [foco, setFoco] = useState(false);
  const res = useMemo(() => (mapa ? buscarAeropuertos(mapa, q, 60).filter((a) => !valor.includes(a.iata)) : []), [mapa, q, valor]);
  const atajos = recientes.filter((c) => !valor.includes(c)).slice(0, 5);
  const añadir = (codigos: string[]) => {
    cambiar([...valor, ...codigos.filter((c) => !valor.includes(c))]);
    setQ("");
    setActivo(0);
  };
  const abierto = foco && q.trim().length >= 2;
  return (
    <div className="aeropuertos">
      <span className="aeropuertos-label">{icono} {label}</span>
      <div className={`aeropuertos-caja ${foco ? "foco" : ""}`}>
        {valor.map((c) => (
          <span key={c} className="ficha" title={etiqueta(mapa?.get(c), c)}>
            <b>{c}</b> {mapa?.get(c)?.ciudad || ""}
            <button type="button" onClick={() => cambiar(valor.filter((x) => x !== c))} aria-label={`Quitar ${c}`}>×</button>
          </span>
        ))}
        <input value={q} autoFocus={autoFocus} aria-label={label}
               placeholder={valor.length ? "Añadir otro…" : "Ciudad, país, aeropuerto o código"}
               onFocus={() => setFoco(true)} onBlur={() => setTimeout(() => setFoco(false), 150)}
               onChange={(e) => { setQ(e.target.value); setActivo(0); }}
               onKeyDown={(e) => {
                 if (e.key === "ArrowDown") { e.preventDefault(); setActivo((a) => Math.min(a + 1, res.length - 1)); }
                 if (e.key === "ArrowUp") { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
                 if (e.key === "Enter" && res[activo]) { e.preventDefault(); añadir([res[activo].iata]); }
                 if (e.key === "Backspace" && !q && valor.length) cambiar(valor.slice(0, -1));
                 if (e.key === "Escape") setQ("");
               }} />
      </div>
      {!q && atajos.length > 0 && (
        <div className="atajos">
          {atajos.map((c) => <button key={c} type="button" onClick={() => añadir([c])} title={etiqueta(mapa?.get(c), c)}>+ {c}</button>)}
        </div>
      )}
      {abierto && (
        <div className="desplegable" role="listbox">
          {!mapa && <div className="vacio">Cargando aeropuertos…</div>}
          {mapa && res.length === 0 && <div className="vacio">Sin resultados para «{q}»</div>}
          {res.length > 1 && (
            <button type="button" className="todos" onMouseDown={(e) => e.preventDefault()} onClick={() => añadir(res.map((a) => a.iata))}>
              Añadir los {res.length} resultados
            </button>
          )}
          {res.map((a, i) => (
            <button type="button" key={a.iata} role="option" aria-selected={i === activo} className={i === activo ? "activo" : ""}
                    onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActivo(i)} onClick={() => añadir([a.iata])}>
              <b>{a.iata}</b>
              <span>{a.ciudad || a.nombre}<small>{a.nombre} · {nombrePais(a.pais)}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
