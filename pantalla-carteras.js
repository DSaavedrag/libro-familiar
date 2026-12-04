// Pantalla "Carteras": los lugares físicos/digitales donde Diego y Yani
// tienen su plata en este momento (Mercadopago, Fiwind, Lemon, efectivo,
// etc.) — a diferencia de Ahorros (que es plata guardada aparte, con una
// meta), acá la idea es simplemente llevar un registro manual de "cuánto
// tengo en cada lugar" para poder compararlo contra lo que la app CALCULA
// que debería tener (Saldo + lo pendiente de pago) y detectar si algo no
// cierra. La llama LibroFamiliar (menu.js).
//
// Cada cartera es personal (pertenece a Diego o a Yani, nunca compartida) y
// puede estar en una divisa distinta a pesos — Diego pidió esto después de
// comprar dólares: esa plata vive en una cartera en USD, no en ARS, y
// necesita verse reflejada así. Se reutilizan las mismas divisas y el mismo
// formato que ya usa Ahorros (ver MONEDAS/fmtNativo en pantalla-ahorros.js).
// La diferencia es la cotización: acá, para USD, siempre se usa la
// cotización del dólar que ya maneja el resto de la app (`cotizacionDolar`,
// la misma que ven Fijos/Tarjetas) — así una cartera en USD no se queda
// vieja, igual que el resto de la app. Para BTC/ETH/Otra (sin una
// cotización global propia) sigue siendo manual, con el mismo botón
// "Traer en vivo" para BTC/ETH que ya tiene Ahorros.
//
// Se guardan todas juntas bajo una sola clave de Firebase (`carteras`,
// mismo patrón que `reservas`) y esta pantalla sólo muestra/edita las que
// son de `activePerson`.
import React, { useState } from "react";
import { Wallet, Plus, Trash2, Pencil, Check, X, RefreshCw } from "lucide-react";
import { fmt } from "./constants.js";
import { fetchCotizacionCripto } from "./storage.js";
import { MONEDAS, fmtNativo } from "./pantalla-ahorros.js";

export function CarterasSection({
  carteras,
  activePerson,
  onSaveCarteras,
  saldo,
  pendienteTotal,
  cotizacionDolar
}) {
  const e = React.createElement;
  const [creating, setCreating] = useState(false);
  const [newNombre, setNewNombre] = useState("");
  const [newSaldo, setNewSaldo] = useState("");
  const [newMoneda, setNewMoneda] = useState("ARS");
  const [newMonedaOtra, setNewMonedaOtra] = useState("");
  const [newCotizacion, setNewCotizacion] = useState("");
  const [loadingLiveNew, setLoadingLiveNew] = useState(false);
  const [liveFailedNew, setLiveFailedNew] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editNombre, setEditNombre] = useState("");
  const [editSaldo, setEditSaldo] = useState("");
  const [editMoneda, setEditMoneda] = useState("ARS");
  const [editMonedaOtra, setEditMonedaOtra] = useState("");
  const [editCotizacion, setEditCotizacion] = useState("");
  const [loadingLiveEdit, setLoadingLiveEdit] = useState(false);
  const [liveFailedEdit, setLiveFailedEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Equivalente en pesos de una cartera, sea cual sea su divisa. Para USD
  // usa siempre la cotización de HOY (la misma que el resto de la app, no
  // una guardada en la cartera) — a propósito distinto de Ahorros, donde la
  // cotización de cada reserva es manual: acá nos importa que el balance de
  // Carteras no se desactualice solo por moverse el dólar.
  function totalArsDe(c) {
    const monto = Number(c.saldo) || 0;
    const moneda = c.moneda || "ARS";
    if (moneda === "ARS") return monto;
    if (moneda === "USD") return monto * (Number(cotizacionDolar) || 0);
    return monto * (Number(c.cotizacion) || 0);
  }

  const misCarteras = carteras.filter(c => c.person === activePerson);
  const sumaCarteras = misCarteras.reduce((s, c) => s + totalArsDe(c), 0);
  // El "Saldo" de Mi cuenta (Ingresos - Gastos) ya resta TODO lo que está
  // cargado como gasto, se haya pagado o no — un fijo recién creado al abrir
  // el mes (ej. la niñera, que se paga recién a fin de mes), una cuota de
  // tarjeta, un gasto de hogar... Pero mientras algo de eso no esté marcado
  // "pagado", esa plata sigue físicamente en alguna cartera. Por eso, para
  // comparar contra lo que Diego realmente tiene guardado, hay que sumarle
  // de vuelta TODO lo pendiente de pago (pendienteTotalDePago en
  // logica-movimientos.js), no sólo lo de tarjeta.
  const referencia = (Number(saldo) || 0) + (Number(pendienteTotal) || 0);
  // Redondeamos a pesos enteros antes de comparar: con decimales sueltos
  // (centavos de conversiones previas, o de convertir USD) siempre iba a
  // dar "desbalanceado" por una diferencia que no significa nada en la
  // práctica.
  const diferencia = Math.round(sumaCarteras) - Math.round(referencia);
  const balanceado = diferencia === 0;

  async function traerCotizacionLiveNew() {
    const m = MONEDAS.find(x => x.id === newMoneda);
    if (!m || !m.coingeckoId) return;
    setLoadingLiveNew(true);
    setLiveFailedNew(false);
    const valor = await fetchCotizacionCripto(m.coingeckoId);
    setLoadingLiveNew(false);
    if (valor) setNewCotizacion(String(valor));
    else setLiveFailedNew(true);
  }
  async function traerCotizacionLiveEdit() {
    const m = MONEDAS.find(x => x.id === editMoneda);
    if (!m || !m.coingeckoId) return;
    setLoadingLiveEdit(true);
    setLiveFailedEdit(false);
    const valor = await fetchCotizacionCripto(m.coingeckoId);
    setLoadingLiveEdit(false);
    if (valor) setEditCotizacion(String(valor));
    else setLiveFailedEdit(true);
  }

  function crearCartera() {
    const nombre = newNombre.trim();
    if (!nombre) return;
    const moneda = newMoneda === "OTRA" ? newMonedaOtra.trim().toUpperCase() : newMoneda;
    if (!moneda) return;
    const nueva = {
      id: `cart-${Date.now()}`,
      person: activePerson,
      nombre,
      moneda,
      saldo: Number(newSaldo) || 0,
      cotizacion: moneda === "ARS" || moneda === "USD" ? null : Number(newCotizacion) || 0
    };
    onSaveCarteras([...carteras, nueva]);
    setNewNombre("");
    setNewSaldo("");
    setNewMoneda("ARS");
    setNewMonedaOtra("");
    setNewCotizacion("");
    setCreating(false);
  }

  function iniciarEdicion(c) {
    setEditingId(c.id);
    setEditNombre(c.nombre);
    setEditSaldo(String(c.saldo || 0));
    const monedaActual = c.moneda || "ARS";
    const esPreset = MONEDAS.some(m => m.id === monedaActual);
    setEditMoneda(esPreset ? monedaActual : "OTRA");
    setEditMonedaOtra(esPreset ? "" : monedaActual);
    setEditCotizacion(c.cotizacion ? String(c.cotizacion) : "");
  }

  function guardarEdicion(id) {
    const nombre = editNombre.trim();
    if (!nombre) return;
    const moneda = editMoneda === "OTRA" ? editMonedaOtra.trim().toUpperCase() : editMoneda;
    if (!moneda) return;
    const next = carteras.map(c => c.id === id ? {
      ...c,
      nombre,
      moneda,
      saldo: Number(editSaldo) || 0,
      cotizacion: moneda === "ARS" || moneda === "USD" ? null : Number(editCotizacion) || 0
    } : c);
    onSaveCarteras(next);
    setEditingId(null);
  }

  function borrarCartera(id) {
    onSaveCarteras(carteras.filter(c => c.id !== id));
    setConfirmDeleteId(null);
    if (editingId === id) setEditingId(null);
  }

  function selectorMoneda(moneda, setMoneda, cotizacion, setCotizacion, monedaOtra, setMonedaOtra, loadingLive, traerLive, liveFailed) {
    return e(React.Fragment, null, e("div", {
      className: "lf-moneda-toggle"
    }, MONEDAS.map(m => e("button", {
      key: m.id,
      type: "button",
      className: moneda === m.id ? "on" : "",
      onClick: () => setMoneda(m.id)
    }, m.label)), e("button", {
      type: "button",
      className: moneda === "OTRA" ? "on" : "",
      onClick: () => setMoneda("OTRA")
    }, "Otra")), moneda === "OTRA" ? e("input", {
      type: "text",
      placeholder: "Código de la divisa (ej: SOL, DOGE)",
      value: monedaOtra,
      onChange: ev => setMonedaOtra(ev.target.value)
    }) : null, moneda === "USD" ? e("p", {
      className: "lf-empty"
    }, `Se usa la cotización del dólar de hoy: ${fmt(cotizacionDolar)}`) : null, moneda !== "ARS" && moneda !== "USD" ? e("div", {
      className: "lf-cotizacion-edit-row"
    }, e("input", {
      type: "number",
      placeholder: `Cotización (1 ${moneda === "OTRA" ? monedaOtra.trim().toUpperCase() || "?" : moneda} = $ X ARS)`,
      value: cotizacion,
      onChange: ev => setCotizacion(ev.target.value)
    }), MONEDAS.find(m => m.id === moneda && m.coingeckoId) ? e("button", {
      type: "button",
      className: "lf-cotizacion-live-btn",
      onClick: traerLive,
      disabled: loadingLive,
      title: "Traer cotización en vivo"
    }, e(RefreshCw, {
      size: 13,
      className: loadingLive ? "lf-spin" : ""
    }), " Traer en vivo") : null) : null, moneda !== "ARS" && moneda !== "USD" && liveFailed ? e("p", {
      className: "lf-empty"
    }, "No se pudo traer la cotización en vivo. Cargala a mano.") : null);
  }

  return e("section", {
    className: "lf-carteras"
  }, e("div", {
    className: "lf-ahorros-head"
  }, e("h2", null, "Carteras")), e("div", {
    className: "lf-ahorros-totals"
  }, e("div", null, e("span", {
    className: "lf-label"
  }, "Suma de tus carteras"), e("span", {
    className: "lf-num"
  }, fmt(sumaCarteras))), e("div", null, e("span", {
    className: "lf-label"
  }, "Saldo"), e("span", {
    className: "lf-num"
  }, fmt(saldo))), pendienteTotal > 0 ? e("div", null, e("span", {
    className: "lf-label"
  }, "+ Pendiente de pago"), e("span", {
    className: "lf-num"
  }, fmt(pendienteTotal))) : null, e("div", null, e("span", {
    className: "lf-label"
  }, "Referencia (lo que deberías tener)"), e("span", {
    className: "lf-num"
  }, fmt(referencia)))), e("div", {
    className: "lf-cartera-balance " + (balanceado ? "lf-cartera-balance-ok" : "lf-cartera-balance-bad")
  }, balanceado ? "✓ Balanceado: tus carteras coinciden con tu saldo." : `⚠ Desbalanceado: tus carteras tienen ${fmt(Math.abs(diferencia))} ${diferencia > 0 ? "de más" : "de menos"} respecto a tu saldo.`), e("div", {
    className: "lf-reservas-list"
  }, misCarteras.map(c => {
    const editando = editingId === c.id;
    if (editando) {
      return e("div", {
        key: c.id,
        className: "lf-reserva-card lf-cartera-card-edit"
      }, e("input", {
        type: "text",
        placeholder: "Nombre",
        value: editNombre,
        onChange: ev => setEditNombre(ev.target.value)
      }), selectorMoneda(editMoneda, setEditMoneda, editCotizacion, setEditCotizacion, editMonedaOtra, setEditMonedaOtra, loadingLiveEdit, traerCotizacionLiveEdit, liveFailedEdit), e("input", {
        type: "number",
        placeholder: `Saldo en ${editMoneda === "OTRA" ? editMonedaOtra.trim().toUpperCase() || "?" : editMoneda}`,
        value: editSaldo,
        onChange: ev => setEditSaldo(ev.target.value)
      }), e("div", {
        className: "lf-reserva-nueva-btns"
      }, e("button", {
        className: "lf-reset-confirm-yes",
        onClick: () => guardarEdicion(c.id),
        disabled: !editNombre.trim()
      }, "Guardar"), e("button", {
        className: "lf-reset-confirm-no",
        onClick: () => setEditingId(null)
      }, "Cancelar")));
    }
    const moneda = c.moneda || "ARS";
    return e("div", {
      key: c.id,
      className: "lf-reserva-card lf-cartera-card"
    }, e("div", {
      className: "lf-reserva-card-head"
    }, e(Wallet, {
      size: 16
    }), e("span", {
      className: "lf-reserva-card-nombre"
    }, c.nombre), moneda !== "ARS" ? e("span", {
      className: "lf-reserva-scope-badge"
    }, moneda) : null), e("span", {
      className: "lf-num"
    }, fmtNativo(c.saldo, moneda), moneda !== "ARS" ? e("span", {
      className: "lf-reserva-card-ars"
    }, ` ≈ ${fmt(totalArsDe(c))}`) : null), e("div", {
      className: "lf-cartera-card-actions"
    }, confirmDeleteId === c.id ? e(React.Fragment, null, e("button", {
      className: "lf-entry-del-confirm-yes",
      onClick: () => borrarCartera(c.id),
      title: "Sí, borrar"
    }, e(Check, {
      size: 12
    })), e("button", {
      className: "lf-entry-del-confirm-no",
      onClick: () => setConfirmDeleteId(null),
      title: "Cancelar"
    }, e(X, {
      size: 12
    }))) : e(React.Fragment, null, e("button", {
      className: "lf-mini-del",
      onClick: () => iniciarEdicion(c),
      title: "Editar cartera"
    }, e(Pencil, {
      size: 13
    })), e("button", {
      className: "lf-mini-del",
      onClick: () => setConfirmDeleteId(c.id),
      title: "Borrar cartera"
    }, e(Trash2, {
      size: 13
    })))));
  })), misCarteras.length === 0 && !creating ? e("p", {
    className: "lf-empty"
  }, "Todavía no agregaste ninguna cartera.") : null, creating ? e("div", {
    className: "lf-reserva-nueva-form"
  }, e("input", {
    type: "text",
    placeholder: "Nombre (ej: Mercadopago, Fiwind, Lemon)",
    value: newNombre,
    onChange: ev => setNewNombre(ev.target.value)
  }), selectorMoneda(newMoneda, setNewMoneda, newCotizacion, setNewCotizacion, newMonedaOtra, setNewMonedaOtra, loadingLiveNew, traerCotizacionLiveNew, liveFailedNew), e("input", {
    type: "number",
    placeholder: `Saldo en ${newMoneda === "OTRA" ? newMonedaOtra.trim().toUpperCase() || "?" : newMoneda}`,
    value: newSaldo,
    onChange: ev => setNewSaldo(ev.target.value)
  }), e("div", {
    className: "lf-reserva-nueva-btns"
  }, e("button", {
    className: "lf-reset-confirm-yes",
    onClick: crearCartera,
    disabled: !newNombre.trim()
  }, "Agregar"), e("button", {
    className: "lf-reset-confirm-no",
    onClick: () => setCreating(false)
  }, "Cancelar"))) : e("button", {
    className: "lf-reserva-add-btn",
    onClick: () => setCreating(true)
  }, e(Plus, {
    size: 14
  }), " Agregar cartera"));
}
