# Buscador de vuelos baratos ✈️

Busca la combinación de vuelos más barata entre varios aeropuertos y un rango de fechas, y la exporta a Excel.

**En vivo:** https://buscador-vuelos.pages.dev

![Captura](docs/captura.png)

## Qué hace

- **Varios orígenes y destinos a la vez**, con opción de añadir aeropuertos cercanos dentro de un radio en km.
- **Rangos de fechas flexibles** (días de la semana, duración de la estancia) teniendo en cuenta los **festivos**.
- **Billetes separados con escala:** prueba combinaciones a través de aeropuertos intermedios con un tiempo de conexión mínimo y máximo.
- Pasajeros por tipo (adultos, niños, bebés) y **descuento de residente** canario o balear.
- **Exportación a Excel** de los resultados.

Los precios se consultan en Google Flights, a través de la librería [fast-flights](https://github.com/AWeirdDev/flights).

## Estructura

| Carpeta | Qué contiene |
|---|---|
| `web/` | Versión web: React + TypeScript + Vite, con la búsqueda en una Cloudflare Pages Function (`functions/api/buscar.ts`) y el Excel generado en el navegador (exceljs) |
| raíz | Primera versión en Python: motor de búsqueda (`vuelos.py`), interfaz Streamlit (`app.py`) y exportación a Excel (`excel.py`) |

## Uso

```bash
# Web
cd web && npm install && npm run pages

# Python
pip install fast-flights airportsdata holidays streamlit pandas openpyxl
streamlit run app.py
```

## Licencia

[MIT](LICENSE)
