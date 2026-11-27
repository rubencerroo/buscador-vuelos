import type { Columna } from "./columnas";
import type { Fila } from "./motor";
import { hoy } from "./fechas";

const AZUL = "FF1F4E78";

function aFecha(s: string | number | null) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export async function generarExcel(filas: Fila[], cols: Columna[], orden: (f: Fila) => number,
                                   parametros: Record<string, string>): Promise<Blob> {
  const { default: ExcelJS } = await import("exceljs");
  const wb = new ExcelJS.Workbook();
  const fecha = hoy().split("-").reverse().join("/");

  const hoja = (nombre: string, titulo: string, sub: string, datos: Fila[], tabla: string) => {
    const ws = wb.addWorksheet(nombre, { views: [{ state: "frozen", ySplit: 4, xSplit: 1 }] });
    ws.getCell("A1").value = titulo;
    ws.getCell("A1").font = { size: 16, bold: true, color: { argb: AZUL } };
    ws.getCell("A2").value = sub;
    ws.getCell("A2").font = { italic: true, color: { argb: "FF595959" } };
    const filasTabla = datos.map((f) => cols.map((c) => {
      const v = c.valor(f);
      if (c.tipo === "fecha") return aFecha(v);
      if (c.tipo === "enlace") return v ? { text: "Abrir ↗", hyperlink: String(v) } : "";
      return v ?? "";
    }));
    ws.addTable({
      name: tabla, ref: "A4", headerRow: true, style: { theme: "TableStyleMedium2", showRowStripes: true },
      columns: cols.map((c) => ({ name: c.titulo, filterButton: true })),
      rows: filasTabla.length ? filasTabla : [cols.map(() => "")],
    });
    const cabecera = ws.getRow(4);
    cabecera.height = 32;
    cabecera.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cols.forEach((c, j) => {
      const col = ws.getColumn(j + 1);
      col.width = ["Ruta", "Aerolínea", "Aerolínea vuelta", "Escalas", "Ocasión"].includes(c.titulo) ? 30
        : c.tipo === "fecha" || c.tipo === "precio" ? 15 : 12;
      if (c.tipo === "fecha") col.numFmt = "ddd dd/mm/yyyy";
      if (c.tipo === "precio") col.numFmt = '#,##0 "€"';
      if (c.tipo === "enlace") {
        for (let i = 0; i < datos.length; i++) ws.getCell(5 + i, j + 1).font = { color: { argb: "FF0563C1" }, underline: true };
      }
      if (c.tipo === "precio" && datos.length) {
        const letra = col.letter;
        ws.addConditionalFormatting({
          ref: `${letra}5:${letra}${4 + datos.length}`,
          rules: [{
            type: "colorScale", priority: 1,
            cfvo: [{ type: "min" }, { type: "percentile", value: 50 }, { type: "max" }],
            color: [{ argb: "FF63BE7B" }, { argb: "FFFFEB84" }, { argb: "FFF8696B" }],
          }],
        });
      }
    });
    if (datos.length) {
      const mejor = datos.reduce((k, f, i) => (orden(f) < orden(datos[k]) ? i : k), 0);
      ws.getRow(5 + mejor).font = { bold: true };
    }
  };

  const porPrecio = [...filas].sort((a, b) => orden(a) - orden(b));
  hoja("Más baratos", "✈️ Vuelos más baratos", `Ordenado por precio · Google Flights · consultado el ${fecha}`, porPrecio, "Baratos");
  hoja("Por fecha", "📅 Vuelos por fecha", `Ordenado por fecha de ida · consultado el ${fecha}`,
    [...filas].sort((a, b) => a.ida.localeCompare(b.ida) || orden(a) - orden(b)), "PorFecha");
  const rutas = new Map<string, Fila>();
  for (const f of porPrecio) if (!rutas.has(f.ruta)) rutas.set(f.ruta, f);
  if (rutas.size > 1) hoja("Mejor por ruta", "🏆 Mejor opción de cada ruta", `Consultado el ${fecha}`, [...rutas.values()], "PorRuta");

  const ws = wb.addWorksheet("Búsqueda");
  ws.getCell("A1").value = "Parámetros de la búsqueda";
  ws.getCell("A1").font = { size: 14, bold: true, color: { argb: AZUL } };
  Object.entries(parametros).forEach(([k, v], i) => {
    ws.getCell(3 + i, 1).value = k;
    ws.getCell(3 + i, 1).font = { bold: true };
    ws.getCell(3 + i, 2).value = v;
  });
  ws.getCell(4 + Object.keys(parametros).length, 1).value =
    "Precios en EUR de Google Flights; pueden cambiar al reservar. El precio de residente es una estimación "
    + "(75 % sobre la tarifa, tasas de aeropuerto sin descuento).";
  ws.getColumn(1).width = 28;
  ws.getColumn(2).width = 70;

  return new Blob([await wb.xlsx.writeBuffer()],
    { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
