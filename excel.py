import datetime as D
import io

from openpyxl import Workbook
from openpyxl.formatting.rule import ColorScaleRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.table import Table, TableStyleInfo

AZUL = "1F4E78"
FECHAS = {"Ida", "Vuelta", "Fecha llegada ida", "Fecha llegada vuelta"}
ANCHOS = {"Ruta": 30, "Aerolínea": 26, "Aerolínea vuelta": 26, "Escalas": 30, "Ocasión": 30, "Google Flights": 14}


def _es_precio(col):
    return "(€)" in col


def _hoja(ws, df, nombre_tabla, titulo, subtitulo):
    cols = list(df.columns)
    n = len(df)
    ws["A1"] = titulo
    ws["A1"].font = Font(size=16, bold=True, color=AZUL)
    ws["A2"] = subtitulo
    ws["A2"].font = Font(italic=True, color="595959")
    fila0 = 4
    for j, c in enumerate(cols, 1):
        ws.cell(fila0, j, c)
    for i, row in enumerate(df.itertuples(index=False), fila0 + 1):
        for j, (c, v) in enumerate(zip(cols, row), 1):
            if v is None or (isinstance(v, float) and v != v):
                v = None
            cel = ws.cell(i, j, v)
            if c in FECHAS:
                cel.number_format = "ddd dd/mm/yyyy"
            elif _es_precio(c):
                cel.number_format = '#,##0 "€"'
            elif c == "Google Flights" and v:
                cel.value = "Abrir ↗"
                cel.hyperlink = v
                cel.font = Font(color="0563C1", underline="single")
            cel.alignment = Alignment(vertical="center", horizontal="center" if c not in ANCHOS else "left")
    ultima = fila0 + n
    ref = f"A{fila0}:{get_column_letter(len(cols))}{max(ultima, fila0 + 1)}"
    t = Table(displayName=nombre_tabla, ref=ref)
    t.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2", showRowStripes=True)
    ws.add_table(t)
    for j, c in enumerate(cols, 1):
        h = ws.cell(fila0, j)
        h.font = Font(bold=True, color="FFFFFF")
        h.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        letra = get_column_letter(j)
        ws.column_dimensions[letra].width = ANCHOS.get(c, 13 if c in FECHAS or _es_precio(c) else 11)
        if _es_precio(c) and n:
            ws.conditional_formatting.add(f"{letra}{fila0 + 1}:{letra}{ultima}", ColorScaleRule(
                start_type="min", start_color="63BE7B", mid_type="percentile", mid_value=50,
                mid_color="FFEB84", end_type="max", end_color="F8696B"))
    ws.row_dimensions[fila0].height = 32
    ws.freeze_panes = ws.cell(fila0 + 1, 2)
    precio = next((c for c in cols if "(€)" in c), None)
    if precio and n:
        # resalta la fila más barata
        j = cols.index(precio)
        mejor = min(range(n), key=lambda k: df.iloc[k, j])
        for jj in range(1, len(cols) + 1):
            ws.cell(fila0 + 1 + mejor, jj).font = Font(bold=True)


def generar_excel(df, parametros):
    wb = Workbook()
    hoy = D.date.today().strftime("%d/%m/%Y")
    precio = next(c for c in df.columns if "(€)" in c)
    _hoja(wb.active, df.sort_values(precio).reset_index(drop=True), "Baratos", "✈️ Vuelos más baratos",
          f"Ordenado por precio · Google Flights · consultado el {hoy}")
    wb.active.title = "Más baratos"
    _hoja(wb.create_sheet("Por fecha"), df.sort_values(["Ida", precio]).reset_index(drop=True), "PorFecha",
          "📅 Vuelos por fecha", f"Ordenado por fecha de ida · consultado el {hoy}")

    if df["Ruta"].nunique() > 1:
        mejor = df.loc[df.groupby("Ruta")[precio].idxmin()].sort_values(precio).reset_index(drop=True)
        _hoja(wb.create_sheet("Mejor por ruta"), mejor, "PorRuta", "🏆 Mejor opción de cada ruta",
              f"Consultado el {hoy}")

    ws = wb.create_sheet("Búsqueda")
    ws["A1"] = "Parámetros de la búsqueda"
    ws["A1"].font = Font(size=14, bold=True, color=AZUL)
    borde = Border(bottom=Side(style="thin", color="D9D9D9"))
    for i, (k, v) in enumerate(parametros.items(), 3):
        ws.cell(i, 1, k).font = Font(bold=True)
        ws.cell(i, 2, str(v))
        ws.cell(i, 1).border = ws.cell(i, 2).border = borde
    nota = len(parametros) + 4
    ws.cell(nota, 1, "Precios en EUR de Google Flights; pueden cambiar al reservar. "
                     "el precio de residente es una estimación (75 % sobre la tarifa, tasas sin descuento).").font = Font(
        italic=True, color="595959")
    ws.column_dimensions["A"].width = 28
    ws.column_dimensions["B"].width = 70

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
