import datetime as D
import math
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

import airportsdata
import holidays
from fast_flights import FlightQuery, Passengers, create_query
from fast_flights.fetcher import URL, Client
from fast_flights.parser import parse_js

import json as _json
import re as _re


def parse(html):
    """Como fast_flights.parse pero leyendo "Mejores vuelos" (payload[2]) y "Otros vuelos" (payload[3])."""
    m = _re.search(r'<script[^>]*class="ds:1"[^>]*>([\s\S]*?)</script>', html)
    if not m:
        raise ValueError("sin bloque de datos")
    js = m.group(1)
    payload = _json.loads(js[js.index("data:") + 5: js.rindex(",")])
    vuelos, vistos = [], set()
    for idx in (2, 3):
        lista = payload[idx][0] if isinstance(payload[idx], list) and payload[idx] else None
        if not lista:
            continue
        p2 = list(payload)
        p2[3] = [lista] + (payload[3][1:] if isinstance(payload[3], list) else [])
        for f in parse_js("data:" + _json.dumps(p2) + ",0"):
            clave = (f.price, tuple(f.airlines), tuple((x.departure.date, x.departure.time) for x in f.flights))
            if clave not in vistos:
                vistos.add(clave)
                vuelos.append(f)
    return vuelos

H = {"Cookie": "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+"}
DIAS = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]

AEROPUERTOS = airportsdata.load("IATA")
# Subdivisiones para festivos regionales (holidays) según aeropuerto
SUBDIV = {"ES": {"LPA": "CN", "TFN": "CN", "TFS": "CN", "ACE": "CN", "FUE": "CN", "SPC": "CN", "VDE": "CN",
                 "GMZ": "CN", "PMI": "IB", "IBZ": "IB", "MAH": "IB", "MAD": "MD", "BCN": "CT", "AGP": "AN",
                 "SVQ": "AN", "VLC": "VC", "ALC": "VC", "BIO": "PV"}}
# (días antes del festivo para salir, días después para volver) según día de la semana del festivo
VENTANA_PUENTE = {0: (-3, 0), 1: (-4, 0), 2: (-1, 4), 3: (-1, 3), 4: (-1, 3)}


try:
    import gettext

    import pycountry

    _es = gettext.translation("iso3166-1", pycountry.LOCALES_DIR, languages=["es"])

    def nombre_pais(cc):
        c = pycountry.countries.get(alpha_2=cc)
        return _es.gettext(c.name) if c else cc
except Exception:
    def nombre_pais(cc):
        return cc


ALIAS = {"bruselas": "brussels", "londres": "london", "lisboa": "lisbon", "milan": "milan", "roma": "rome",
         "munich": "munich", "amsterdam": "amsterdam", "paris": "paris", "colonia": "cologne", "ginebra": "geneva",
         "copenhague": "copenhagen", "estocolmo": "stockholm", "atenas": "athens", "varsovia": "warsaw",
         "praga": "prague", "viena": "vienna", "berlin": "berlin", "moscu": "moscow", "nueva york": "new york",
         "florencia": "florence", "venecia": "venice", "napoles": "naples", "oporto": "porto", "dublin": "dublin",
         "edimburgo": "edinburgh", "zurich": "zurich", "amberes": "antwerp", "lieja": "liege", "marsella": "marseille",
         "niza": "nice", "burdeos": "bordeaux", "tolosa": "toulouse", "lyon": "lyon", "estambul": "istanbul",
         "bucarest": "bucharest", "cracovia": "krakow", "fráncfort": "frankfurt", "francfort": "frankfurt",
         "hamburgo": "hamburg", "dusseldorf": "dusseldorf", "basilea": "basel", "eindhoven": "eindhoven",
         "la palma": "la palma", "gran canaria": "gran canaria", "lanzarote": "lanzarote", "mallorca": "palma",
         "ibiza": "ibiza", "menorca": "menorca", "sevilla": "sevilla", "malaga": "malaga", "la coruna": "coruna",
         "a coruna": "coruna", "san sebastian": "san sebastian", "pamplona": "pamplona", "tanger": "tangier",
         "marrakech": "marrakech", "el cairo": "cairo"}
CANARIAS_IATA = {"LPA", "TFN", "TFS", "ACE", "FUE", "SPC", "VDE", "GMZ"}
GRUPOS = {"canarias": CANARIAS_IATA, "islas canarias": CANARIAS_IATA,
          "baleares": {"PMI", "IBZ", "MAH"}, "islas baleares": {"PMI", "IBZ", "MAH"}}


def etiqueta_aeropuerto(iata):
    a = AEROPUERTOS.get(iata)
    if not a:
        return iata
    return f"{iata} · {a['city'] or a['name']} — {a['name']} ({nombre_pais(a['country'])})"


def buscar_aeropuertos(texto, limite=200):
    """Busca por código, ciudad, nombre del aeropuerto o país (español o inglés)."""
    import unicodedata

    def norm(x):
        return unicodedata.normalize("NFKD", x or "").encode("ascii", "ignore").decode().lower()

    t = norm(texto.strip())
    if len(t) < 2:
        return []
    if t in GRUPOS:
        return sorted(GRUPOS[t])
    t = ALIAS.get(t, t)
    res = []
    for code, a in AEROPUERTOS.items():
        if not code:
            continue
        campos = [code, a["city"], a["name"], nombre_pais(a["country"]), a["country"]]
        try:
            campos.append(pycountry.countries.get(alpha_2=a["country"]).name)
        except Exception:
            pass
        if code.lower() == t:
            res.insert(0, code)
        elif any(t in norm(c) for c in campos):
            res.append(code)
    return res[:limite]


def pais(iata):
    a = AEROPUERTOS.get(iata)
    return a["country"] if a else None


def festivos(iata, desde, hasta):
    c = pais(iata)
    if not c:
        return {}
    años = range(desde.year, hasta.year + 1)
    sub = SUBDIV.get(c, {}).get(iata)
    h = None
    try:
        idiomas = holidays.country_holidays(c, years=[]).supported_languages
    except Exception:
        return {}
    lang = next((x for x in ("es", "en_US", "en_GB", "fr") if x in idiomas), None)
    try:
        h = holidays.country_holidays(c, subdiv=sub, years=años, language=lang)
    except Exception:
        h = holidays.country_holidays(c, years=años, language=lang)
    return {d: n for d, n in h.items() if desde <= d <= hasta}


def puentes_auto(aeropuertos, desde, hasta):
    """Fines de semana largos alrededor de festivos (lun-vie) de los países indicados."""
    pares = {}
    for ap in aeropuertos:
        for d, nombre in festivos(ap, desde - D.timedelta(days=5), hasta + D.timedelta(days=5)).items():
            if d.weekday() not in VENTANA_PUENTE:
                continue
            a, b = VENTANA_PUENTE[d.weekday()]
            ida, vuelta = d + D.timedelta(days=a), d + D.timedelta(days=b)
            if desde <= ida <= hasta:
                etiqueta = f"{nombre} ({pais(ap)})"
                pares.setdefault((ida, vuelta), set()).add(etiqueta)
    return [(a, b, " · ".join(sorted(t))) for (a, b), t in sorted(pares.items())]


def cercanos(iata, km=150):
    """Aeropuertos con código IATA a menos de `km` del dado (incluye aeródromos pequeños)."""
    o = AEROPUERTOS.get(iata)
    if not o:
        return []
    res = []
    for code, a in AEROPUERTOS.items():
        if code == iata or not code:
            continue
        la1, lo1, la2, lo2 = map(math.radians, (o["lat"], o["lon"], a["lat"], a["lon"]))
        dist = 6371 * 2 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2
                                              + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))
        if dist <= km:
            res.append((code, a["name"], round(dist)))
    return sorted(res, key=lambda x: x[2])


HUBS = ["MAD", "BCN", "AGP", "SVQ", "VLC", "ALC", "PMI", "BIO", "LIS", "OPO", "CDG", "ORY", "AMS", "FRA",
        "MUC", "LHR", "LGW", "STN", "DUB", "ZRH", "FCO", "MXP", "BGY", "CPH", "VIE", "BER", "DUS", "EIN",
        "CRL", "BRU", "IST", "ATH", "WAW", "BUD", "PRG", "MAN", "LYS", "NCE", "MRS", "TLS", "GVA"]


def _dist(a, b):
    a, b = AEROPUERTOS[a], AEROPUERTOS[b]
    la1, lo1, la2, lo2 = map(math.radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    return 6371 * 2 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2
                                          + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))


def sugerir_hubs(origenes, destinos, maximo=8, desvio=1.35):
    """Hubs que quedan 'de camino' (ruta vía hub ≤ desvio × distancia directa), ordenados por desvío.
    Si algún tramo es Canarias/Baleares, se priorizan hubs españoles (descuento de residente)."""
    pares = [(o, d) for o in origenes for d in destinos if o != d and o in AEROPUERTOS and d in AEROPUERTOS]
    if not pares:
        return []
    insulares = any({o, d} & NO_PENINSULA for o, d in pares)
    puntos = {}
    for h in HUBS:
        if h in origenes or h in destinos or h not in AEROPUERTOS:
            continue
        ratios = [(_dist(o, h) + _dist(h, d)) / max(_dist(o, d), 1) for o, d in pares]
        r = min(ratios)
        if r <= desvio:
            # HUBS está ordenada por volumen de vuelos: penaliza ligeramente los menos conectados
            puntos[h] = r + 0.015 * HUBS.index(h) - (0.15 if insulares and pais(h) == "ES" else 0)
    return sorted(puntos, key=puntos.get)[:maximo]


def generar_fechas(desde, hasta, dias_ida, dias_vuelta, noches_min, noches_max, puentes=(), solo_ida=False):
    pares = []
    d = desde
    while d <= hasta:
        if d.weekday() in dias_ida:
            if solo_ida:
                pares.append((d, None, ""))
            else:
                for n in range(noches_min, noches_max + 1):
                    r = d + D.timedelta(days=n)
                    if r.weekday() in dias_vuelta:
                        pares.append((d, r, ""))
        d += D.timedelta(days=1)
    if puentes and not solo_ida:
        ya = {(a, b) for a, b, _ in pares}
        for a, b, t in puentes_auto(puentes, desde, hasta):
            if (a, b) in ya:
                pares = [(x, y, t if (x, y) == (a, b) else z) for x, y, z in pares]
            else:
                pares.append((a, b, t))
    return pares


CANARIAS = {"LPA", "TFN", "TFS", "ACE", "FUE", "SPC", "VDE", "GMZ"}
BALEARES = {"PMI", "IBZ", "MAH"}
NO_PENINSULA = CANARIAS | BALEARES | {"MLN", "JCU"}
PENINSULA = {"MAD", "BCN", "AGP", "ALC", "VLC", "SVQ", "BIO", "SCQ", "VGO", "OVD", "SDR", "ZAZ", "GRX",
             "XRY", "LEI", "MJV", "RMU", "REU", "GRO", "VLL", "LCG", "PNA", "VIT", "BJZ", "SLM", "LEN",
             "EAS", "RJL", "HSK", "ODB", "LEU", "ABC", "CDT", "BCN", "AEI"}
ESPANA = NO_PENINSULA | PENINSULA
DESCUENTO_RES = 0.75
# Tasas AENA aprox. por salida (pasajero + seguridad), no bonificables con el descuento de residente.
TASAS_SALIDA = {"MAD": 17, "BCN": 16, "PMI": 10, "AGP": 11, "ALC": 11, "SVQ": 10, "VLC": 10, "BIO": 10}
TASA_CANARIAS = 6
TASA_DEFECTO = 9


def tasa_salida(aeropuerto):
    if aeropuerto in TASAS_SALIDA:
        return TASAS_SALIDA[aeropuerto]
    return TASA_CANARIAS if aeropuerto in CANARIAS else TASA_DEFECTO


def aplica_residente(origen, destino):
    es = lambda x: x in ESPANA or pais(x) == "ES"
    return es(origen) and es(destino) and bool({origen, destino} & NO_PENINSULA)


def precio_residente(precio_pp, origen, destino, ida_vuelta):
    """75 % sobre la tarifa (precio - tasas de aeropuerto); las tasas se pagan enteras."""
    if not aplica_residente(origen, destino):
        return None
    tasas = tasa_salida(origen) + (tasa_salida(destino) if ida_vuelta else 0)
    tarifa = max(precio_pp - tasas, 0)
    return round(tarifa * (1 - DESCUENTO_RES) + tasas)


def _hhmm(t):
    return f"{t[0]:02d}:{t[1]:02d}"


def _dt(x):
    return D.datetime(*x.date, *x.time)


def _duracion(s):
    """Minutos totales: tramos en el aire + esperas en escalas (misma zona horaria en cada escala)."""
    esperas = sum((_dt(s[i + 1].departure) - _dt(s[i].arrival)).total_seconds() // 60 for i in range(len(s) - 1))
    m = int(sum(x.duration for x in s) + esperas)
    return f"{m // 60}h{m % 60:02d}"


def _llegada(s):
    """Hora de llegada con '+N' si llega días después de la salida (vuelos nocturnos)."""
    sal = D.date(*s[0].departure.date)
    lle = D.date(*s[-1].arrival.date)
    dif = (lle - sal).days
    return _hhmm(s[-1].arrival.time) + (f" (+{dif})" if dif else ""), lle


def horario_vuelta(origen, destino, vuelta, opts, aerolineas, horas_vta=None):
    """Busca el horario del vuelo de vuelta (solo ida) de la misma aerolínea."""
    r = buscar_uno(destino, origen, vuelta, None, opts, horas=(horas_vta, None))
    if not r:
        return {}
    misma = [f for f in r if set(f.airlines) & set(aerolineas)] or r
    f = min(misma, key=lambda x: x.price)
    hora, lle = _llegada(f.flights)
    return {"Salida vuelta": _hhmm(f.flights[0].departure.time), "Llegada vuelta": hora,
            "Fecha llegada vuelta": lle, "Aerolínea vuelta": ", ".join(f.airlines)}


def _fq(fecha, o, d, horas):
    """horas = (desde, hasta) con hasta exclusivo (0-24), o None para cualquier hora."""
    extra = {}
    if horas and tuple(horas) != (0, 24):
        extra = dict(earliest_departure_hour=int(horas[0]), latest_departure_hour=max(int(horas[1]) - 1, int(horas[0])))
    return FlightQuery(date=fecha.isoformat(), from_airport=o, to_airport=d, **extra)


def _en_horas(f, horas):
    if not horas or tuple(horas) == (0, 24):
        return True
    h, m = f.flights[0].departure.time
    return horas[0] <= h + m / 60 < horas[1]


def buscar_uno(origen, destino, ida, vuelta, opts, reintentos=5, horas=(None, None)):
    """Como _buscar_uno, pero si el filtro de escalas no da nada (Google falla p. ej. con niños)
    repite sin filtro y filtra aquí por número de escalas."""
    r = _buscar_uno(origen, destino, ida, vuelta, opts, reintentos, horas)
    ms = opts.get("max_stops")
    if r == [] and ms is not None:
        r = _buscar_uno(origen, destino, ida, vuelta, {**opts, "max_stops": None}, reintentos, horas)
        r = None if r is None else [f for f in r if len(f.flights) - 1 <= ms]
    return r


def _buscar_uno(origen, destino, ida, vuelta, opts, reintentos=5, horas=(None, None)):
    fl = [_fq(ida, origen, destino, horas[0])]
    if vuelta:
        fl.append(_fq(vuelta, destino, origen, horas[1]))
    q = create_query(flights=fl, trip="round-trip" if vuelta else "one-way",
                     language="es", currency="EUR", **opts)
    c = Client(impersonate="chrome_145", impersonate_os="macos", referer=True, cookie_store=True)
    for i in range(reintentos):
        try:
            res = c.get(URL, params=q.params(), headers=H)
        except Exception:
            time.sleep(3 * (i + 1))
            continue
        if res.status_code != 200:
            time.sleep(3 * (i + 1))
            continue
        try:
            return [f for f in parse(res.text) if f.price > 0 and _en_horas(f, horas[0])]
        except Exception:
            # Google a veces responde sin datos: se reintenta y, si persiste, no hay vuelos
            if i == reintentos - 1:
                return []
            time.sleep(1 + i)
    return None


def a_filas(origen, destino, ida, vuelta, ocasion, vuelos, n_pax, todas=False, residentes=0):
    vuelos = sorted(vuelos, key=lambda f: f.price)
    if not todas:
        vuelos = vuelos[:1]
    filas = []
    for f in vuelos:
        s = f.flights
        pp = f.price / n_pax
        extra = {}
        if residentes:
            pr = precio_residente(pp, origen, destino, bool(vuelta))
            extra = {"Residente p.p. (€) aprox.": pr,
                     "Total con residentes (€) aprox.": round(f.price - residentes * (pp - pr)) if pr is not None else f.price}
        filas.append({
            "Ruta": f"{origen}→{destino}",
            "Ida": ida, "Día ida": DIAS[ida.weekday()],
            "Vuelta": vuelta, "Día vuelta": DIAS[vuelta.weekday()] if vuelta else "",
            "Noches": (vuelta - ida).days if vuelta else None,
            "Precio p.p. (€)": round(f.price / n_pax),
            "Precio total (€)": f.price,
            **extra,
            "Aerolínea": ", ".join(f.airlines),
            "Salida ida": _hhmm(s[0].departure.time),
            "Llegada ida": _llegada(s)[0],
            "Fecha llegada ida": _llegada(s)[1],
            "Escalas": " / ".join(x.to_airport.code for x in s[:-1]) or "Directo",
            "Duración": _duracion(s),
            "Ocasión": ocasion,
            "Google Flights": f"https://www.google.com/travel/flights?q=Flights%20from%20{origen}%20to%20{destino}%20on%20{ida}"
                              + (f"%20through%20{vuelta}" if vuelta else "") + "&curr=EUR",
        })
    return filas


def buscar(origenes, destinos, pares, adultos=1, ninos=0, bebes=0, max_stops=0, todas=False, hilos=4, progreso=None, residentes=0, con_vuelta=False,
           hubs=(), conexion_min=120, conexion_max=360,
           horas_ida=None, horas_vta=None):
    pax = Passengers(adults=adultos, children=ninos, infants_on_lap=bebes)
    opts = dict(passengers=pax, max_stops=max_stops)
    n_pax = adultos + ninos
    tareas = [(o, d, a, b, t, None) for o in origenes for d in destinos if o != d for a, b, t in pares]
    tareas += [(o, d, a, b, t, h) for o in origenes for d in destinos if o != d for h in hubs if h not in (o, d)
               for a, b, t in pares]
    filas, fallos, hechas = [], 0, 0

    def tarea(o, d, a, b, t, h):
        if h:
            return combinar(o, h, d, a, b, t, opts, n_pax, residentes, conexion_min, conexion_max,
                            horas_ida, horas_vta), {}
        r = buscar_uno(o, d, a, b, opts, horas=(horas_ida, horas_vta))
        hv = {}
        if r and b and con_vuelta:
            hv = horario_vuelta(o, d, b, opts, min(r, key=lambda f: f.price).airlines, horas_vta)
        return r, hv

    with ThreadPoolExecutor(hilos) as ex:
        futs = {ex.submit(tarea, *x): x for x in tareas}
        for fu in as_completed(futs):
            o, d, a, b, t, h = futs[fu]
            r, hv = fu.result()
            if r is None:
                fallos += 1
            elif h:
                if r:
                    filas.append(r)
            elif r:
                nuevas = a_filas(o, d, a, b, t, r, n_pax, todas, residentes)
                for x in nuevas:
                    x.update(hv)
                filas += nuevas
            hechas += 1
            if progreso:
                progreso(hechas, len(tareas))
    return filas, fallos


def _mejor_conexion(l1, l2, conexion_min, conexion_max):
    """Mejor pareja (vuelo1 → vuelo2) en el hub con al menos `conexion_min` minutos para cambiar."""
    mejor = None
    for f1 in l1:
        for f2 in l2:
            espera = (_dt(f2.flights[0].departure) - _dt(f1.flights[-1].arrival)).total_seconds() / 60
            if conexion_min <= espera <= conexion_max and (mejor is None or f1.price + f2.price < mejor[0].price + mejor[1].price):
                mejor = (f1, f2, int(espera))
    return mejor


def combinar(o, h, d, ida, vuelta, ocasion, opts, n_pax, residentes, conexion_min=120, conexion_max=360,
             horas_ida=None, horas_vta=None):
    """Billetes separados o→h + h→d (y vuelta d→h + h→o), mismo día, con tiempo de conexión mínimo."""
    tramos = [(o, h, ida), (h, d, ida)] + ([(d, h, vuelta), (h, o, vuelta)] if vuelta else [])
    hs = [horas_ida, None, horas_vta, None]
    res = [buscar_uno(x, y, f, None, opts, horas=(hs[i], None)) for i, (x, y, f) in enumerate(tramos)]
    if any(r is None for r in res):
        return None
    if not all(res):
        return {}
    ida_c = _mejor_conexion(res[0], res[1], conexion_min, conexion_max)
    vta_c = _mejor_conexion(res[2], res[3], conexion_min, conexion_max) if vuelta else None
    if not ida_c or (vuelta and not vta_c):
        return {}
    vuelos = [ida_c[0], ida_c[1]] + ([vta_c[0], vta_c[1]] if vuelta else [])
    pares = [(o, h), (h, d)] + ([(d, h), (h, o)] if vuelta else [])
    total = sum(f.price for f in vuelos)
    pp = total / n_pax
    fila = {
        "Ruta": f"{o}→{h}→{d} (billetes separados)",
        "Ida": ida, "Día ida": DIAS[ida.weekday()],
        "Vuelta": vuelta, "Día vuelta": DIAS[vuelta.weekday()] if vuelta else "",
        "Noches": (vuelta - ida).days if vuelta else None,
        "Precio p.p. (€)": round(pp), "Precio total (€)": total,
    }
    if residentes:
        ahorro = 0
        for f, (x, y) in zip(vuelos, pares):
            fpp = f.price / n_pax
            pr = precio_residente(fpp, x, y, False)
            ahorro += (fpp - pr) if pr is not None else 0
        fila["Residente p.p. (€) aprox."] = round(pp - ahorro) if ahorro else None
        fila["Total con residentes (€) aprox."] = round(total - residentes * ahorro)
    s1 = ida_c[0].flights + ida_c[1].flights
    fila.update({
        "Aerolínea": " + ".join(", ".join(f.airlines) for f in vuelos[:2]),
        "Salida ida": _hhmm(s1[0].departure.time),
        "Llegada ida": _llegada(s1)[0], "Fecha llegada ida": _llegada(s1)[1],
        "Escalas": f"{h} (cambio {ida_c[2] // 60}h{ida_c[2] % 60:02d}, recoger maleta)",
        "Duración": _duracion(s1),
        "Ocasión": ocasion,
        "Google Flights": f"https://www.google.com/travel/flights?q=Flights%20from%20{o}%20to%20{h}%20on%20{ida}&curr=EUR",
    })
    if vuelta:
        s2 = vta_c[0].flights + vta_c[1].flights
        fila.update({"Salida vuelta": _hhmm(s2[0].departure.time), "Llegada vuelta": _llegada(s2)[0],
                     "Fecha llegada vuelta": _llegada(s2)[1],
                     "Aerolínea vuelta": " + ".join(", ".join(f.airlines) for f in vuelos[2:])})
    return fila
