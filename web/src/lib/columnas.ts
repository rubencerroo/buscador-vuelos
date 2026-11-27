import type { Fila } from "./motor";
import { diaTxt } from "./motor";

export type Tipo = "texto" | "fecha" | "precio" | "numero" | "enlace";
export interface Columna {
  titulo: string;
  tipo: Tipo;
  valor: (f: Fila) => string | number | null;
}

/** Columnas visibles: solo precios de residente si se marcó; p.p. y total solo si hay más de una persona. */
export function columnas(filas: Fila[], nPax: number, residente: boolean): Columna[] {
  const nombre = residente ? "Precio residente" : "Precio";
  const pp = (f: Fila) => (residente ? f.residentePP ?? f.precioPP : f.precioPP);
  const total = (f: Fila) => (residente ? f.totalResidentes ?? f.precioTotal : f.precioTotal);
  const conVuelta = filas.some((f) => f.vuelta);
  const conHorarioVuelta = filas.some((f) => f.salidaVuelta);
  const cols: Columna[] = [
    { titulo: "Ruta", tipo: "texto", valor: (f) => f.ruta },
    { titulo: "Ida", tipo: "fecha", valor: (f) => f.ida },
    { titulo: "Día ida", tipo: "texto", valor: (f) => diaTxt(f.ida) },
  ];
  if (conVuelta) {
    cols.push(
      { titulo: "Vuelta", tipo: "fecha", valor: (f) => f.vuelta },
      { titulo: "Día vuelta", tipo: "texto", valor: (f) => diaTxt(f.vuelta) },
      { titulo: "Noches", tipo: "numero", valor: (f) => f.noches },
    );
  }
  if (nPax > 1) {
    cols.push({ titulo: `${nombre} p.p. (€)`, tipo: "precio", valor: pp },
      { titulo: `${nombre} total (€)`, tipo: "precio", valor: total });
  } else {
    cols.push({ titulo: `${nombre} (€)`, tipo: "precio", valor: pp });
  }
  if (residente) cols.push({ titulo: "Descuento residente", tipo: "texto", valor: (f) => (f.residentePP != null ? "Sí" : "No aplica") });
  cols.push(
    { titulo: "Aerolínea", tipo: "texto", valor: (f) => f.aerolinea },
    { titulo: "Salida ida", tipo: "texto", valor: (f) => f.salidaIda },
    { titulo: "Llegada ida", tipo: "texto", valor: (f) => f.llegadaIda },
    { titulo: "Fecha llegada ida", tipo: "fecha", valor: (f) => f.fechaLlegadaIda },
    { titulo: "Escalas", tipo: "texto", valor: (f) => f.escalas },
    { titulo: "Duración", tipo: "texto", valor: (f) => f.duracion },
  );
  if (conHorarioVuelta) {
    cols.push(
      { titulo: "Salida vuelta", tipo: "texto", valor: (f) => f.salidaVuelta ?? "" },
      { titulo: "Llegada vuelta", tipo: "texto", valor: (f) => f.llegadaVuelta ?? "" },
      { titulo: "Fecha llegada vuelta", tipo: "fecha", valor: (f) => f.fechaLlegadaVuelta ?? null },
      { titulo: "Aerolínea vuelta", tipo: "texto", valor: (f) => f.aerolineaVuelta ?? "" },
    );
  }
  if (filas.some((f) => f.ocasion)) cols.push({ titulo: "Ocasión", tipo: "texto", valor: (f) => f.ocasion });
  cols.push({ titulo: "Google Flights", tipo: "enlace", valor: (f) => f.enlace });
  return cols;
}

/** Precio por el que se ordena (el primero que se muestra). */
export const precioOrden = (residente: boolean) => (f: Fila) => (residente ? f.residentePP ?? f.precioPP : f.precioPP);
