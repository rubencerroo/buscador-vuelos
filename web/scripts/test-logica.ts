// Pruebas de la lógica (sin red). Ejecutar: npx tsx scripts/test-logica.ts
import { readFileSync } from "node:fs";
import { diaSemana, fechasEstancia, fechasFlexibles, puentes, sumarDias, diasEntre } from "../src/lib/fechas";
import { aplicaResidente, contarConsultas } from "../src/lib/motor";
import { buscarAeropuertos, cercanos, sugerirHubs, type Aeropuerto } from "../src/lib/aeropuertos";

let fallos = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? "✅" : "❌"} ${msg}`);
  if (!cond) fallos++;
};

// --- Fechas ---
ok(diaSemana("2026-12-24") === 3, "24/12/2026 es jueves");
ok(sumarDias("2026-12-30", 3) === "2027-01-02", "sumarDias cruza de año");
ok(diasEntre("2027-02-27", "2027-03-02") === 3, "diasEntre en febrero no bisiesto");

const flex = fechasFlexibles("2026-12-01", "2026-12-31", [3, 4], [6, 0], 2, 4, false);
ok(flex.every((p) => [3, 4].includes(diaSemana(p.ida)) && [6, 0].includes(diaSemana(p.vuelta!))), "flexible: días de ida y vuelta correctos");
ok(flex.every((p) => { const n = diasEntre(p.ida, p.vuelta!); return n >= 2 && n <= 4; }), "flexible: noches entre 2 y 4");
ok(flex.length === 18, `flexible diciembre (5 jue × 2 + 4 vie × 2) = 18 (sale ${flex.length})`);
ok(fechasFlexibles("2026-12-01", "2026-12-31", [4], [], 1, 1, true).length === 4, "solo ida: 4 viernes en diciembre");

const est = fechasEstancia(["2026-12-18", "2027-01-07"], ["2026-12-24", "2026-12-31"], [], [], false);
ok(est.length === 49, `estancia: 7 idas × 7 vueltas = 49 (sale ${est.length})`);
ok(est.every((p) => p.ida <= "2026-12-24" && p.vuelta! > "2026-12-31"), "estancia: siempre cubre del 24 al 31");
ok(Math.min(...est.map((p) => +p.vuelta!.replace(/-/g, ""))) === 20270101, "estancia: primera vuelta el 01/01");

// --- Festivos ---
const pBE = await puentes([{ iata: "BRU", pais: "BE" }], "2027-01-01", "2027-07-31");
const nombres = pBE.map((p) => `${p.ida}→${p.vuelta} ${p.ocasion}`);
console.log("   Puentes BE:", nombres.join(" | "));
ok(pBE.some((p) => p.ida === "2027-05-05" && p.vuelta === "2027-05-09"), "BE: puente de la Ascensión (jue 6/5) mié→dom");
ok(pBE.some((p) => p.ida === "2027-03-26" && p.vuelta === "2027-03-29"), "BE: lunes de Pascua vie→lun");
ok(pBE.some((p) => p.ocasion.includes("(BE)")), "BE: los festivos llevan país");
const pCN = await puentes([{ iata: "LPA", pais: "ES" }], "2027-01-01", "2027-12-31");
console.log("   Puentes ES-CN:", pCN.map((p) => `${p.ida}→${p.vuelta} ${p.ocasion}`).join(" | "));
ok(pCN.some((p) => /Canarias/i.test(p.ocasion)), "ES-CN: incluye el Día de Canarias");
ok(pCN.some((p) => p.vuelta === "2027-01-10" || p.ida === "2027-01-05"), "ES: puente de Reyes (mié 6/1)");

// --- Aeropuertos ---
const datos: [string, string, string, string, number, number][] = JSON.parse(readFileSync("public/aeropuertos.json", "utf-8"));
const mapa = new Map<string, Aeropuerto>(datos.map(([iata, nombre, ciudad, pais, lat, lon]) => [iata, { iata, nombre, ciudad, pais, lat, lon }]));
ok(buscarAeropuertos(mapa, "Bruselas").map((a) => a.iata).join() === "BRU,CRL", "buscar 'Bruselas' → BRU, CRL");
ok(buscarAeropuertos(mapa, "lpa")[0]?.iata === "LPA", "buscar 'lpa' (minúsculas) → LPA primero");
ok(buscarAeropuertos(mapa, "canarias").length === 8, "buscar 'Canarias' → 8 aeropuertos");
ok(buscarAeropuertos(mapa, "Bélgica").some((a) => a.iata === "BRU"), "buscar por país en español");
ok(cercanos(mapa, "BRU", 50).some((c) => c.a.iata === "CRL"), "CRL está a menos de 50 km de BRU");
const hubs = sugerirHubs(mapa, ["BRU"], ["LPA"]);
ok(hubs[0] === "MAD", `escala sugerida BRU→LPA empieza por MAD (${hubs.join(",")})`);

ok(sugerirHubs(mapa, ["BRU", "MAD"], ["LPA"]).includes("MAD"), "MAD se sugiere como escala aunque también sea origen");

// --- Residente ---
ok(aplicaResidente(mapa, "MAD", "LPA"), "residente: MAD→LPA aplica");
ok(aplicaResidente(mapa, "LPA", "TFN"), "residente: interislas aplica");
ok(!aplicaResidente(mapa, "BRU", "LPA"), "residente: BRU→LPA no aplica (internacional)");
ok(!aplicaResidente(mapa, "MAD", "BCN"), "residente: MAD→BCN no aplica (peninsular)");
ok(aplicaResidente(mapa, "PMI", "BCN"), "residente: Baleares→península aplica");

// --- Conteo de consultas ---
const c = contarConsultas({ origenes: ["BRU", "CRL"], destinos: ["LPA"], pares: flex, conVuelta: true, hubs: ["MAD"] }, false);
ok(c.combinaciones === 36 && c.consultas === 36 * 2 + 36 * 4, `conteo: 36 combinaciones, ${c.consultas} consultas`);

console.log(fallos ? `\n${fallos} pruebas fallidas` : "\nTodas las pruebas OK");
process.exit(fallos ? 1 : 0);
