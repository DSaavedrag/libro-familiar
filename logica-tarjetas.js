// Lógica de "Tarjetas" (consumos en cuotas): tanto las tarjetas personales de
// Diego/Yani como las tarjetas del Hogar (compartidas) usan exactamente la
// misma lógica de cuotas — la única diferencia real es que una tarjeta de
// Hogar genera DOS movimientos por cuota (uno para Diego y otro para Yani,
// repartidos según splitHogar) en vez de uno solo.
//
// Antes había funciones duplicadas para "tarjeta normal" y "tarjeta de
// hogar" (buildCuotaEntry / buildCuotaEntryHogar, writeInstallments /
// writeInstallmentsHogar, etc.), cada una con su propia copia de la misma
// lógica. Acá quedaron unificadas: una sola función que hace lo mismo, con
// un parámetro `hogar` (true/false) que cambia el comportamiento donde
// realmente hace falta.
//
// Estas funciones no tocan el estado de la app directamente (no hacen
// setTarjetas/setTarjetasHogar) — reciben lo que necesitan como parámetros
// (mes actual, movimientos actuales, y la función writeEntriesForMonth para
// guardar) y devuelven el resultado. Quien las llama (menu.js) es el que
// decide qué hacer con ese resultado (guardarlo, avisar un error, etc.).

import { shiftMonth, monthDiff } from "./constants.js";
import { storageUpdateRetry, mapaAArray } from "./storage.js";

// Arma UNA cuota (un movimiento) de una compra en cuotas.
// `montoCuotaUSD`/`cotizacionUsada`: solo se usan para un consumo único
// cargado en dólares (ver cargarConsumoTarjeta en menu.js) — quedan
// guardados en cada cuota únicamente para mostrarlos (mismo patrón que
// montoUSD/cotizacionUsada en los gastos fijos, ver logica-fijos.js), el
// `monto` en pesos de la cuota ya viene convertido desde afuera. A
// diferencia de los fijos, una compra en cuotas es un monto fijo de una
// sola vez: no hay resincronización contra la cotización del día después
// de cargada, la conversión queda congelada desde el momento de la compra.
export function buildCuotaEntry({
  purchaseId,
  personId,
  categoria,
  descripcion,
  montoCuota,
  cuotasNum,
  idx,
  hogar,
  montoCuotaUSD,
  cotizacionUsada
}) {
  const sufijoIdHogar = hogar ? `-${personId}` : "";
  const sufijoTextoHogar = hogar ? ", hogar" : "";
  const sufijoTextoHogarSolo = hogar ? " (hogar)" : "";
  return {
    id: `${purchaseId}-c${idx}${sufijoIdHogar}`,
    person: personId,
    tipo: "gasto",
    categoria,
    monto: montoCuota,
    descripcion: cuotasNum > 1 ? `${descripcion} (cuota ${idx + 1}/${cuotasNum}${sufijoTextoHogar})` : `${descripcion}${sufijoTextoHogarSolo}`,
    tarjetaId: purchaseId,
    ...(hogar ? {
      hogarId: purchaseId
    } : {}),
    cuotaIndex: idx + 1,
    cuotasTotal: cuotasNum,
    montoUSD: montoCuotaUSD,
    cotizacionUsada: montoCuotaUSD ? cotizacionUsada : undefined,
    ts: Date.now() - idx
  };
}

// Arma y escribe TODAS las cuotas de una compra, mes por mes, usando
// writeEntriesForMonth (que ya sabe guardar en el mes actual o en uno
// futuro/pasado, y evita pisar movimientos existentes). Para tarjetas
// personales escribe 1 movimiento por mes; para tarjetas de hogar escribe 2
// (Diego y Yani), repartidos según splitHogar. Devuelve la lista de meses
// (YYYY-MM) que no se pudieron guardar, para poder avisar y reintentar después.
export async function escribirCuotas({
  purchaseId,
  personId,
  categoria,
  descripcion,
  cuotasNum,
  montoCuota,
  montoCuotaTotal,
  startMonth,
  writeEntriesForMonth,
  hogar,
  splitHogar,
  montoCuotaUSD,
  montoCuotaTotalUSD,
  cotizacionUsada
}) {
  const fallidos = [];
  for (let i = 0; i < cuotasNum; i++) {
    const mKey = shiftMonth(startMonth, i);
    const entriesParaEsteMes = hogar ? ["diego", "yani"].map(pid => buildCuotaEntry({
      purchaseId,
      personId: pid,
      categoria,
      descripcion,
      montoCuota: Math.round(montoCuotaTotal * (Number(splitHogar[pid]) || 0) / 100 * 100) / 100,
      cuotasNum,
      idx: i,
      hogar: true,
      montoCuotaUSD: montoCuotaTotalUSD ? Math.round(montoCuotaTotalUSD * (Number(splitHogar[pid]) || 0) / 100 * 100) / 100 : undefined,
      cotizacionUsada
    })) : [buildCuotaEntry({
      purchaseId,
      personId,
      categoria,
      descripcion,
      montoCuota,
      cuotasNum,
      idx: i,
      hogar: false,
      montoCuotaUSD,
      cotizacionUsada
    })];
    const ok = await writeEntriesForMonth(mKey, entriesParaEsteMes);
    if (!ok) fallidos.push(mKey);
    if (i < cuotasNum - 1) await new Promise(r => setTimeout(r, 150));
  }
  return fallidos;
}

// Borra del mes que corresponda (donde sea, no solo el actual) todos los
// movimientos que ya se hayan guardado de una compra en cuotas — se usa
// antes de reescribirla al editarla, y al borrarla del todo.
//
// Devuelve true/false según si se pudo borrar de verdad. Antes esta función
// no devolvía nada: si Firebase rechazaba el PATCH (por ejemplo, permiso
// denegado porque el movimiento quedó con un `person` que no es el de quien
// está borrando, o la sesión estaba corriendo una versión vieja de la app
// de antes de este cambio), quien llamaba nunca se enteraba — el registro
// de la compra desaparecía de "Tarjetas" igual, dando la falsa sensación de
// que se borró todo, mientras los movimientos quedaban sueltos en ese mes
// para siempre.
async function removeEntryFromOtherMonth(mKey, tarjetaId) {
  try {
    const r = await window.storage.get(`entries:${mKey}`, true);
    const existing = r ? mapaAArray(JSON.parse(r.value)) : [];
    const aBorrar = existing.filter(e => e.tarjetaId === tarjetaId);
    if (aBorrar.length === 0) return true; // no había nada que borrar acá: éxito
    // Borrar puntual (PATCH, solo los ids que corresponden), nunca un PUT
    // del mes completo — la regla de seguridad bloquea siempre reemplazar
    // "entries:{mes}" entero de una. De paso corrige un bug viejo: los
    // movimientos se guardan como objeto {id: entry} desde hace rato, no
    // como array — este archivo todavía los trataba como array.
    const patch = {};
    aBorrar.forEach(e => {
      patch[e.id] = null;
    });
    const res = await storageUpdateRetry(`entries:${mKey}`, JSON.stringify(patch), true);
    return Boolean(res);
  } catch {
    return false;
  }
}
// Devuelve la lista de meses (YYYY-MM) donde el borrado NO se pudo completar
// — vacía si se borró todo bien. Quien llama (menu.js) la usa para avisar en
// vez de asumir en silencio que salió todo bien.
export async function removeInstallments({
  purchase,
  month,
  entries,
  persistEntries
}) {
  const fallidos = [];
  for (let i = 0; i < purchase.cuotasTotal; i++) {
    const mKey = shiftMonth(purchase.mesInicio, i);
    let ok;
    if (mKey === month) {
      ok = await persistEntries(entries.filter(e => e.tarjetaId !== purchase.id));
    } else {
      ok = await removeEntryFromOtherMonth(mKey, purchase.id);
    }
    if (!ok) fallidos.push(mKey);
    if (i < purchase.cuotasTotal - 1) await new Promise(r => setTimeout(r, 100));
  }
  return fallidos;
}

// Chequea, mes por mes, si las cuotas de una compra realmente están
// guardadas en ese período (no solo en el registro de la tarjeta). Para
// tarjetas de hogar, un mes solo cuenta como "completo" si están los
// movimientos de Diego Y de Yani.
export async function detectarCuotasFaltantes({
  purchase,
  month,
  entries,
  hogar
}) {
  const faltantes = [];
  for (let i = 0; i < purchase.cuotasTotal; i++) {
    const mKey = shiftMonth(purchase.mesInicio, i);
    let existing;
    if (mKey === month) {
      existing = entries;
    } else {
      try {
        const r = await window.storage.get(`entries:${mKey}`, true);
        existing = r ? mapaAArray(JSON.parse(r.value)) : [];
      } catch {
        existing = [];
      }
    }
    if (hogar) {
      const tieneDiego = existing.some(e => e.tarjetaId === purchase.id && e.cuotaIndex === i + 1 && e.person === "diego");
      const tieneYani = existing.some(e => e.tarjetaId === purchase.id && e.cuotaIndex === i + 1 && e.person === "yani");
      if (!tieneDiego || !tieneYani) faltantes.push(mKey);
    } else {
      if (!existing.some(e => e.tarjetaId === purchase.id && e.cuotaIndex === i + 1)) faltantes.push(mKey);
    }
  }
  return faltantes;
}

// Reescribe únicamente los meses que detectarCuotasFaltantes marcó como
// faltantes. Devuelve la lista de meses que, después de reintentar, siguen sin poder guardarse.
export async function reintentarCuotasFaltantes({
  purchase,
  pendientes,
  writeEntriesForMonth,
  hogar,
  personId,
  splitHogar
}) {
  if (!pendientes || pendientes.length === 0) return [];
  const nuevosFallidos = [];
  for (const mKey of pendientes) {
    const idx = monthDiff(purchase.mesInicio, mKey);
    const entriesParaEsteMes = hogar ? ["diego", "yani"].map(pid => buildCuotaEntry({
      purchaseId: purchase.id,
      personId: pid,
      categoria: purchase.categoria,
      descripcion: purchase.descripcion,
      montoCuota: Math.round(purchase.montoCuota * (Number(splitHogar[pid]) || 0) / 100 * 100) / 100,
      cuotasNum: purchase.cuotasTotal,
      idx,
      hogar: true,
      montoCuotaUSD: purchase.montoCuotaUSD ? Math.round(purchase.montoCuotaUSD * (Number(splitHogar[pid]) || 0) / 100 * 100) / 100 : undefined,
      cotizacionUsada: purchase.cotizacionUsada
    })) : [buildCuotaEntry({
      purchaseId: purchase.id,
      personId,
      categoria: purchase.categoria,
      descripcion: purchase.descripcion,
      montoCuota: purchase.montoCuota,
      cuotasNum: purchase.cuotasTotal,
      idx,
      hogar: false,
      montoCuotaUSD: purchase.montoCuotaUSD,
      cotizacionUsada: purchase.cotizacionUsada
    })];
    const ok = await writeEntriesForMonth(mKey, entriesParaEsteMes);
    if (!ok) nuevosFallidos.push(mKey);
    await new Promise(r => setTimeout(r, 150));
  }
  return nuevosFallidos;
}

// Reconstruye registros de "Tarjetas del hogar" que se perdieron: puede pasar que el guardado de
// los movimientos (entries) funcione pero el guardado del registro maestro (tarjetasHogar) falle
// por separado (dos llamadas de red distintas). El resultado es un consumo que aparece en el
// detalle de tarjeta de cada persona pero no en la lista "Tarjetas del hogar". Esta función busca,
// dentro de los movimientos del mes actual, cualquier consumo de tarjeta del hogar (identificado
// por tener tarjetaId === hogarId, que es como los genera crearConsumoTarjetaHogar) cuyo id no
// esté en la lista de registros, y lo reconstruye a partir de esos mismos movimientos. Es pura
// (no guarda nada) — quien la llama decide si guardar el resultado.
export function calcularRegistrosTarjetaHogarAReparar({
  entries,
  tarjetasHogar,
  month
}) {
  const candidatos = entries.filter(e => e.tarjetaId && e.hogarId && e.tarjetaId === e.hogarId);
  const porId = {};
  candidatos.forEach(e => {
    if (!porId[e.tarjetaId]) porId[e.tarjetaId] = [];
    porId[e.tarjetaId].push(e);
  });
  const idsExistentes = new Set(tarjetasHogar.map(p => p.id));
  const nuevosRegistros = [];
  Object.entries(porId).forEach(([id, grupo]) => {
    if (idsExistentes.has(id)) return;
    const base = grupo[0];
    const montoCuotaTotal = Math.round(grupo.reduce((s, e) => s + e.monto, 0) * 100) / 100;
    const cuotasTotal = base.cuotasTotal || 1;
    const cuotaIndex = base.cuotaIndex || 1;
    const mesInicio = shiftMonth(month, -(cuotaIndex - 1));
    const descripcionBase = (base.descripcion || "").replace(/\s*\(cuota \d+\/\d+, hogar\)\s*$/, "").replace(/\s*\(hogar\)\s*$/, "").trim();
    nuevosRegistros.push({
      id,
      descripcion: descripcionBase || "Consumo del hogar",
      categoria: base.categoria,
      montoTotal: Math.round(montoCuotaTotal * cuotasTotal * 100) / 100,
      montoCuota: montoCuotaTotal,
      cuotasTotal,
      mesInicio,
      mesesFallidos: []
    });
  });
  return nuevosRegistros;
}

// Una cuota de tarjeta cargada en dólares (ver cargarConsumoTarjeta/
// crearConsumoTarjetaHogar en menu.js) guarda su monto en pesos ya
// convertido, más `montoUSD`/`cotizacionUsada` para referencia — pero
// mientras esa cuota puntual no esté pagada, conviene que seguir mostrando
// su equivalente en pesos a la cotización de HOY, no a la de cuando se
// cargó la compra (si no, una deuda en dólares pendiente de pago se ve
// "vieja" apenas se mueve el dólar). Es exactamente el mismo criterio que
// ya usan los gastos fijos en USD (ver entriesActualizadasPorFijos en
// logica-fijos.js): en cuanto se marca "pagado", esa cuota queda
// CONGELADA con el monto que tenía al momento de pagarla — ahí sí importa
// cuánto costó de verdad, no cuánto costaría hoy.
//
// A diferencia de un gasto fijo (un solo movimiento por mes, siempre el
// mismo), acá cada CUOTA es independiente: una compra de 6 cuotas puede
// tener algunas ya pagadas (congeladas, cada una a su propia cotización
// del día que se pagó) y otras todavía no (todas resincronizándose juntas
// contra la cotización de hoy) — es correcto que terminen con montos en
// pesos distintos entre sí, porque el dólar se movió entre pago y pago.
//
// `soloPersona`: igual que en los fijos, para no intentar tocar (y que
// Firebase rechace) un movimiento tarjeta PERSONAL de la otra persona —
// las cuotas de Hogar (con `hogarId`) sí se pueden tocar siempre, para
// cualquiera de los dos, porque la regla de seguridad las permite.
export function entriesActualizadasPorTarjetaUSD(entries, cotizacionDolar, soloPersona) {
  let changed = false;
  const next = entries.map(e => {
    if (!e.tarjetaId || !e.montoUSD || e.pagado) return e;
    if (!e.hogarId && soloPersona && e.person !== soloPersona) return e;
    const monto = Math.round((Number(e.montoUSD) || 0) * (Number(cotizacionDolar) || 0) * 100) / 100;
    const actualizado = {
      ...e,
      monto,
      cotizacionUsada: Number(cotizacionDolar) || 0
    };
    if (JSON.stringify(actualizado) === JSON.stringify(e)) return e;
    changed = true;
    return actualizado;
  });
  return changed ? next : null;
}
