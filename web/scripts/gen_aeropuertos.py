"""Genera public/aeropuertos.json desde airportsdata: [iata, nombre, ciudad, país, lat, lon]."""
import json
from pathlib import Path

import airportsdata

datos = [
    [c, a["name"], a["city"], a["country"], round(a["lat"], 3), round(a["lon"], 3)]
    for c, a in sorted(airportsdata.load("IATA").items()) if c
]
salida = Path(__file__).resolve().parent.parent / "public" / "aeropuertos.json"
salida.parent.mkdir(exist_ok=True)
salida.write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(datos), "aeropuertos →", salida, f"{salida.stat().st_size // 1024} KB")
