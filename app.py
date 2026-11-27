import datetime as D
import json
import time
from pathlib import Path

import pandas as pd
import streamlit as st

from excel import generar_excel
from vuelos import (AEROPUERTOS, DIAS, buscar, buscar_aeropuertos, cercanos, etiqueta_aeropuerto, generar_fechas,
                    nombre_pais, pais, sugerir_hubs)

st.set_page_config(page_title="Buscador de vuelos", page_icon="✈️", layout="wide")
st.title("✈️ Buscador de vuelos baratos")
TODOS = sorted(c for c in AEROPUERTOS if c)

MEMORIA = Path(__file__).with_name("ultima_busqueda.json")
RESULTADOS = Path(__file__).with_name("ultima_busqueda_resultados.pkl")
CLAVES = ["orig", "dest", "radio_km", "usar_hubs", "conex", "adultos", "ninos", "bebes", "es_res", "residentes",
          "solo_ida", "escalas", "todas", "con_vuelta", "modo", "desde", "hasta", "dias_ida", "dias_vuelta",
          "noches", "fest_o", "fest_d", "ventana", "r_ob", "dias_ida_r", "dias_vta_r",
          "f_h_ida", "horas_ida", "f_h_vta", "horas_vta"]


def _a_json(v):
    if isinstance(v, D.date):
        return {"_fecha": v.isoformat()}
    if isinstance(v, (list, tuple)):
        return {"_tupla": [_a_json(x) for x in v]} if isinstance(v, tuple) else [_a_json(x) for x in v]
    return v


def _de_json(v):
    if isinstance(v, dict) and "_fecha" in v:
        return D.date.fromisoformat(v["_fecha"])
    if isinstance(v, dict) and "_tupla" in v:
        return tuple(_de_json(x) for x in v["_tupla"])
    if isinstance(v, list):
        return [_de_json(x) for x in v]
    return v


def guardar_memoria():
    datos = {k: _a_json(st.session_state[k]) for k in CLAVES if k in st.session_state}
    MEMORIA.write_text(json.dumps(datos, ensure_ascii=False, indent=1), encoding="utf-8")


if "_memoria" not in st.session_state:
    st.session_state["_memoria"] = True
    try:
        guardado = json.loads(MEMORIA.read_text(encoding="utf-8"))
    except Exception:
        guardado = {}
    for k, v in guardado.items():
        v = _de_json(v)
        # fechas ya pasadas no sirven: se usan los valores por defecto
        if isinstance(v, D.date) and v < D.date.today():
            continue
        if isinstance(v, tuple) and any(isinstance(x, D.date) and x < D.date.today() for x in v):
            continue
        st.session_state[k] = v
    if RESULTADOS.exists():
        try:
            st.session_state["res"], st.session_state["params"] = pd.read_pickle(RESULTADOS)
        except Exception:
            pass


def ini(clave, defecto):
    st.session_state.setdefault(clave, defecto)
    return clave


def _anadir(destino_clave, codigos_clave):
    actual = list(st.session_state.get(destino_clave, []))
    st.session_state[destino_clave] = actual + [c for c in st.session_state.get(codigos_clave, []) if c not in actual]
    st.session_state[codigos_clave] = []


with st.sidebar:
    st.header("Ruta")
    st.multiselect("Origen", TODOS, key=ini("orig", ["BRU"]), format_func=etiqueta_aeropuerto,
                   placeholder="Escribe ciudad, aeropuerto o código…")
    st.multiselect("Destino", TODOS, key=ini("dest", ["LPA"]), format_func=etiqueta_aeropuerto,
                   placeholder="Escribe ciudad, aeropuerto o código…")

    with st.expander("🌍 Buscar aeropuertos por ciudad o país"):
        q = st.text_input("Ciudad, país o aeropuerto", placeholder="Ej.: Londres, España, Tenerife")
        encontrados = buscar_aeropuertos(q)
        if q and not encontrados:
            st.caption("Sin resultados.")
        if encontrados:
            st.dataframe(pd.DataFrame([{"Código": c, "Ciudad": AEROPUERTOS[c]["city"],
                                        "Aeropuerto": AEROPUERTOS[c]["name"],
                                        "País": nombre_pais(AEROPUERTOS[c]["country"])} for c in encontrados]),
                         hide_index=True, use_container_width=True, height=min(35 * len(encontrados) + 38, 250))
            st.multiselect("Elegir de la lista", encontrados, key="sel_busq", format_func=etiqueta_aeropuerto)
            c1, c2 = st.columns(2)
            c1.button("➕ A origen", on_click=_anadir, args=("orig", "sel_busq"), use_container_width=True)
            c2.button("➕ A destino", on_click=_anadir, args=("dest", "sel_busq"), use_container_width=True)
        st.caption("Incluye aeródromos pequeños sin vuelos comerciales: elige los conocidos.")

    radio_km = st.slider("Añadir aeropuertos cercanos (radio km)", 0, 300, step=10, key=ini("radio_km", 0))

    def _extra(lista, etiqueta):
        if not radio_km:
            return []
        opciones = {f"{c} · {n} ({d} km de {base})": c for base in lista for c, n, d in cercanos(base, radio_km)
                    if c not in lista}
        elegidos = st.multiselect(f"Cercanos a {etiqueta}", list(opciones),
                                  help="Incluye aeródromos pequeños: elige solo los que tengan vuelos comerciales.")
        return [opciones[e] for e in elegidos]

    origenes = list(st.session_state["orig"])
    origenes += _extra(origenes, "origen")
    destinos = list(st.session_state["dest"])
    destinos += _extra(destinos, "destino")

    st.header("Combinaciones")
    hubs = []
    if st.checkbox("Probar billetes separados con escala", key=ini("usar_hubs", False),
                   help="Busca origen→escala y escala→destino como billetes distintos el mismo día; "
                        "a veces sale más barato (sobre todo con descuento de residente en el tramo nacional)."):
        sugeridos = sugerir_hubs(origenes, destinos)
        if sugeridos:
            hubs = st.multiselect("Aeropuertos de escala sugeridos (de camino)", sugeridos, sugeridos[:2],
                                  format_func=lambda c: f"{c} · {AEROPUERTOS[c]['city']}")
        else:
            st.caption("No hay escalas razonables para esta ruta.")
    if hubs:
        conex = st.slider("Tiempo de conexión en el hub (h)", 1.0, 12.0, step=0.5, key=ini("conex", (2.0, 6.0)),
                          help="Con billetes separados hay que recoger maleta y volver a pasar control: deja margen.")

    st.header("Pasajeros")
    c1, c2, c3 = st.columns(3)
    adultos = c1.number_input("Adultos", 1, 9, key=ini("adultos", 1))
    ninos = c2.number_input("Niños", 0, 9, key=ini("ninos", 0))
    bebes = c3.number_input("Bebés", 0, 4, key=ini("bebes", 0))

    es_res = st.checkbox("Residente canario/balear (descuento 75 %)", key=ini("es_res", False))
    residentes = st.number_input("¿Cuántos pasajeros son residentes?", 1, 9, key=ini("residentes", 1)) if es_res else 0
    if es_res:
        st.caption("Solo se aplica a vuelos nacionales (Canarias/Baleares/Ceuta/Melilla ↔ resto de España "
                   "o entre islas), también con escalas. En internacionales como BRU→LPA no aplica. "
                   "75 % sobre la tarifa; las tasas de aeropuerto se pagan enteras (estimadas). "
                   "Iberia exige que todos los pasajeros de la reserva sean residentes.")

    st.header("Vuelo")
    solo_ida = st.toggle("Solo ida", key=ini("solo_ida", False))
    escalas = st.radio("Escalas", ["Solo directos", "Máx. 1 escala", "Cualquiera"], horizontal=True,
                       key=ini("escalas", "Solo directos"))
    todas = st.checkbox("Mostrar todas las opciones de cada fecha (no solo la más barata)", key=ini("todas", False))
    con_vuelta = st.checkbox("Incluir horario de la vuelta (tarda el doble)", disabled=solo_ida,
                             key=ini("con_vuelta", False))

    st.header("Horario de salida")
    horas_ida = horas_vta = None
    if st.checkbox("Filtrar hora de salida de la ida", key=ini("f_h_ida", False)):
        horas_ida = st.slider("Ida: salir entre (h)", 0, 24, key=ini("horas_ida", (8, 22)), format="%d:00")
    if not solo_ida and st.checkbox("Filtrar hora de salida de la vuelta", key=ini("f_h_vta", False)):
        horas_vta = st.slider("Vuelta: salir entre (h)", 0, 24, key=ini("horas_vta", (8, 22)), format="%d:00")
    if horas_ida or horas_vta:
        st.caption("Sin marcar = cualquier hora.")


hoy = D.date.today()


def preparar(df, n_pax, residente):
    """Deja solo las columnas de precio que tienen sentido: residente o normal, p.p. y total solo si >1 persona."""
    if df.empty:
        return df
    if residente:
        aplica = df["Residente p.p. (€) aprox."].notna()
        pp = df["Residente p.p. (€) aprox."].fillna(df["Precio p.p. (€)"])
        total = df["Total con residentes (€) aprox."]
        nombre = "Precio residente"
    else:
        pp, total, nombre = df["Precio p.p. (€)"], df["Precio total (€)"], "Precio"
    df = df.drop(columns=[c for c in ("Precio p.p. (€)", "Precio total (€)", "Residente p.p. (€) aprox.",
                                      "Total con residentes (€) aprox.") if c in df.columns])
    pos = list(df.columns).index("Noches") + 1
    if n_pax > 1:
        df.insert(pos, f"{nombre} p.p. (€)", pp.round().astype(int))
        df.insert(pos + 1, f"{nombre} total (€)", total.round().astype(int))
    else:
        df.insert(pos, f"{nombre} (€)", pp.round().astype(int))
    if residente:
        df.insert(pos + (2 if n_pax > 1 else 1), "Descuento residente", aplica.map({True: "Sí", False: "No aplica"}))
    return df
modo = st.radio("Fechas", ["Flexibles (días de la semana)", "Tengo que estar allí", "Concretas (elijo yo)"],
                horizontal=True, key=ini("modo", "Flexibles (días de la semana)"))

if modo.startswith("Flexibles"):
    c1, c2 = st.columns(2)
    desde = c1.date_input("Buscar desde", format="DD/MM/YYYY", key=ini("desde", hoy + D.timedelta(days=7)))
    hasta = c2.date_input("Hasta", format="DD/MM/YYYY", key=ini("hasta", hoy + D.timedelta(days=120)))

    c1, c2 = st.columns(2)
    dias_ida = c1.multiselect("Días de salida", DIAS, key=ini("dias_ida", ["jue", "vie"]))
    dias_vuelta = c2.multiselect("Días de vuelta", DIAS, disabled=solo_ida, key=ini("dias_vuelta", ["dom", "lun"]))
    noches = st.slider("Noches", 1, 21, disabled=solo_ida, key=ini("noches", (2, 4)))
    c1, c2 = st.columns(2)
    fest_o = c1.checkbox("Añadir puentes por festivos del origen", disabled=solo_ida, key=ini("fest_o", True))
    fest_d = c2.checkbox("Añadir puentes por festivos del destino", disabled=solo_ida, key=ini("fest_d", False))
    aps_fest = (origenes if fest_o else []) + (destinos if fest_d else [])
    if aps_fest and not solo_ida:
        st.caption("Países: " + ", ".join(sorted({pais(a) or "?" for a in aps_fest}))
                   + " (festivos nacionales y regionales cuando se conocen)")
    pares = generar_fechas(desde, hasta, {DIAS.index(d) for d in dias_ida}, {DIAS.index(d) for d in dias_vuelta},
                           noches[0], noches[1], aps_fest, solo_ida)
elif modo.startswith("Tengo"):
    st.caption("Ej. Navidad: puedo viajar del 18/12 al 07/01 y tengo que estar sí o sí del 24/12 al 31/12.")
    c1, c2 = st.columns(2)
    ventana = c1.date_input("Puedo viajar desde … hasta …", format="DD/MM/YYYY",
                            key=ini("ventana", (hoy + D.timedelta(days=14), hoy + D.timedelta(days=35))))
    r_ob = c2.date_input("Tengo que estar allí sí o sí del … al …", format="DD/MM/YYYY",
                         key=ini("r_ob", (hoy + D.timedelta(days=20), hoy + D.timedelta(days=27))))
    c1, c2 = st.columns(2)
    dias_ida_r = c1.multiselect("Solo estos días de salida (vacío = todos)", DIAS, key=ini("dias_ida_r", []))
    dias_vta_r = c2.multiselect("Solo estos días de vuelta (vacío = todos)", DIAS, disabled=solo_ida,
                                key=ini("dias_vta_r", []))
    pares = []
    if len(r_ob) == 2 and len(ventana) == 2:
        ini, fin = r_ob
        v_ini, v_fin = ventana
        if not (v_ini <= ini and fin < v_fin):
            st.warning("Las fechas fijas tienen que estar dentro de la ventana (y volver después del último día fijo).")
        idas = [v_ini + D.timedelta(days=k) for k in range((ini - v_ini).days + 1)]
        vueltas = [fin + D.timedelta(days=k) for k in range(1, (v_fin - fin).days + 1)]
        idas = [d for d in idas if d >= hoy and (not dias_ida_r or DIAS[d.weekday()] in dias_ida_r)]
        vueltas = [v for v in vueltas if not dias_vta_r or DIAS[v.weekday()] in dias_vta_r]
        pares = [(d, None, "") for d in idas] if solo_ida else [(d, v, "") for d in idas for v in vueltas]
        if idas and (solo_ida or vueltas):
            st.caption(f"Ida entre {idas[0]:%d/%m} y {idas[-1]:%d/%m}"
                       + ("" if solo_ida else f" · vuelta entre {vueltas[0]:%d/%m} y {vueltas[-1]:%d/%m}"))
    else:
        st.warning("Elige día inicial y final en ambos campos.")
else:
    st.caption("Añade una fila por cada combinación de fechas (botón + al final de la tabla).")
    base = pd.DataFrame({"Ida": [hoy + D.timedelta(days=14)], "Vuelta": [hoy + D.timedelta(days=17)],
                         "Ocasión": [""]})
    tabla = st.data_editor(base, num_rows="dynamic", use_container_width=True, hide_index=True,
                           column_config={"Ida": st.column_config.DateColumn(format="DD/MM/YYYY", required=True),
                                          "Vuelta": st.column_config.DateColumn(format="DD/MM/YYYY", disabled=solo_ida),
                                          "Ocasión": st.column_config.TextColumn()})
    pares = [(r["Ida"], None if solo_ida or pd.isna(r["Vuelta"]) else r["Vuelta"], r["Ocasión"] or "")
             for _, r in tabla.dropna(subset=["Ida"]).iterrows()
             if solo_ida or pd.isna(r["Vuelta"]) or r["Vuelta"] >= r["Ida"]]

rutas = sum(1 for o in origenes for d in destinos if o != d)
n = len(pares) * rutas
n_q = n * (2 if con_vuelta and not solo_ida else 1) + n * len(hubs) * (2 if solo_ida else 4)
seg_q = st.session_state.get("seg_por_consulta", 0.5)
est = n_q * seg_q
st.info(f"{n} combinaciones · {n_q} consultas (≈ {f'{round(est)} s' if est < 90 else f'{round(est / 60)} min'} aprox.)")

if st.button("🔎 Buscar", type="primary", disabled=n == 0):
    barra = st.progress(0.0, "Buscando…")
    t0 = time.time()
    filas, fallos = buscar(origenes, destinos, pares, adultos, ninos, bebes,
                           {"Solo directos": 0, "Máx. 1 escala": 1, "Cualquiera": None}[escalas], todas,
                           progreso=lambda h, t: barra.progress(h / t, f"Buscando… {h}/{t}"),
                           residentes=min(residentes, adultos + ninos), con_vuelta=con_vuelta and not solo_ida,
                           hubs=hubs, horas_ida=horas_ida, horas_vta=horas_vta,
                           conexion_min=int(conex[0] * 60) if hubs else 120,
                           conexion_max=int(conex[1] * 60) if hubs else 360)
    barra.empty()
    dur = time.time() - t0
    if n_q:
        st.session_state["seg_por_consulta"] = dur / n_q
    st.session_state["dur"] = dur
    st.session_state["params"] = {
        "Origen": ", ".join(origenes), "Destino": ", ".join(destinos),
        "Pasajeros": f"{adultos} adultos, {ninos} niños, {bebes} bebés",
        "Residentes": residentes or "No", "Tipo": "Solo ida" if solo_ida else "Ida y vuelta",
        "Escalas": escalas, "Billetes separados vía": ", ".join(hubs) or "No",
        "Hora salida ida": f"{horas_ida[0]}:00–{horas_ida[1]}:00" if horas_ida else "Cualquiera",
        "Hora salida vuelta": f"{horas_vta[0]}:00–{horas_vta[1]}:00" if horas_vta else "Cualquiera",
        "Combinaciones de fechas": len(pares), "Consultado": D.datetime.now().strftime("%d/%m/%Y %H:%M"),
    }
    st.session_state["res"] = (preparar(pd.DataFrame(filas), adultos + ninos, bool(residentes)), fallos)
    guardar_memoria()
    pd.to_pickle((st.session_state["res"], st.session_state["params"]), RESULTADOS)

if "res" in st.session_state:
    df, fallos = st.session_state["res"]
    if "dur" in st.session_state:
        st.caption(f"Búsqueda completada en {st.session_state['dur']:.0f} s")
    if fallos:
        st.warning(f"{fallos} búsquedas fallaron (Google no respondió).")
    if df.empty:
        st.error("No se encontraron vuelos con esos filtros.")
    else:
        col_precio = next(c for c in df.columns if "(€)" in c)
        df = df.sort_values(col_precio).reset_index(drop=True)
        best = df.iloc[0]
        c1, c2, c3 = st.columns(3)
        c1.metric("Más barato" + (" p.p." if "p.p." in col_precio else ""), f"{best[col_precio]} €")
        c2.metric("Fechas", f"{best['Ida']:%d/%m} → {best['Vuelta']:%d/%m}" if pd.notna(best["Vuelta"]) else f"{best['Ida']:%d/%m}")
        c3.metric("Ruta / aerolínea", f"{best['Ruta']} · {best['Aerolínea']}")

        rutas = st.multiselect("Filtrar rutas", sorted(df["Ruta"].unique()), sorted(df["Ruta"].unique()))
        vista = df[df["Ruta"].isin(rutas)]
        st.dataframe(vista, use_container_width=True, hide_index=True, column_config={
            "Ida": st.column_config.DateColumn(format="DD/MM/YYYY"),
            "Vuelta": st.column_config.DateColumn(format="DD/MM/YYYY"),
            "Fecha llegada ida": st.column_config.DateColumn(format="DD/MM/YYYY"),
            "Fecha llegada vuelta": st.column_config.DateColumn(format="DD/MM/YYYY"),
            **{c: st.column_config.NumberColumn(format="%d €") for c in df.columns if "(€)" in c},
            "Google Flights": st.column_config.LinkColumn(display_text="Abrir"),
        })

        st.download_button("⬇️ Descargar Excel", generar_excel(vista, st.session_state.get("params", {})),
                           f"vuelos_{D.date.today():%Y%m%d}.xlsx",
                           "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
