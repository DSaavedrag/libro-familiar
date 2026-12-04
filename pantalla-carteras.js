// Pantalla "Carteras": los lugares físicos/digitales donde Diego y Yani
// tienen su plata en este momento (Mercadopago, Fiwind, Lemon, efectivo,
// etc.) — a diferencia de Ahorros (que es plata guardada aparte, con una
// meta), acá la idea es simplemente llevar un registro manual de "cuánto
// tengo en cada lugar" para poder compararlo contra lo que la app CALCULA
// que debería tener (Ingresos - Gastos, el mismo "Saldo" de Mi cuenta) y
// detectar si algo no cierra. La llama LibroFamiliar (menu.js).
//
// Cada cartera es siempre en pesos (sin selector de moneda, a diferencia de
// Ahorros) y es personal: pertenece a Diego o a Yani, nunca compartida — se
// guardan todas juntas bajo una sola clave de Firebase (`carteras`, mismo
// patrón que `reservas`) y esta pantalla sólo muestra/edita las que son de
// `activePerson`.
import React, { useState } from "react";
import { Wallet, Plus, Trash2, Pencil, Check, X } from "lucide-react";
import { fmt } from "./constants.js";

export function CarterasSection({
  carteras,
  activePerson,
  onSaveCarteras,
  saldo,
  pendienteTotal
}) {
  const e = React.createElement;
  const [creating, setCreating] = useState(false);
  const [newNombre, setNewNombre] = useState("");
  const [newSaldo, setNewSaldo] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editNombre, setEditNombre] = useState("");
  const [editSaldo, setEditSaldo] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const misCarteras = carteras.filter(c => c.person === activePerson);
  const sumaCarteras = misCarteras.reduce((s, c) => s + (Number(c.saldo) || 0), 0);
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
  // (centavos de conversiones previas) siempre iba a dar "desbalanceado"
  // por una diferencia que no significa nada en la práctica.
  const diferencia = Math.round(sumaCarteras) - Math.round(referencia);
  const balanceado = diferencia === 0;

  function crearCartera() {
    const nombre = newNombre.trim();
    if (!nombre) return;
    const nueva = {
      id: `cart-${Date.now()}`,
      person: activePerson,
      nombre,
      saldo: Number(newSaldo) || 0
    };
    onSaveCarteras([...carteras, nueva]);
    setNewNombre("");
    setNewSaldo("");
    setCreating(false);
  }

  function iniciarEdicion(c) {
    setEditingId(c.id);
    setEditNombre(c.nombre);
    setEditSaldo(String(c.saldo || 0));
  }

  function guardarEdicion(id) {
    const nombre = editNombre.trim();
    if (!nombre) return;
    const next = carteras.map(c => c.id === id ? {
      ...c,
      nombre,
      saldo: Number(editSaldo) || 0
    } : c);
    onSaveCarteras(next);
    setEditingId(null);
  }

  function borrarCartera(id) {
    onSaveCarteras(carteras.filter(c => c.id !== id));
    setConfirmDeleteId(null);
    if (editingId === id) setEditingId(null);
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
      }), e("input", {
        type: "number",
        placeholder: "Saldo",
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
    return e("div", {
      key: c.id,
      className: "lf-reserva-card lf-cartera-card"
    }, e("div", {
      className: "lf-reserva-card-head"
    }, e(Wallet, {
      size: 16
    }), e("span", {
      className: "lf-reserva-card-nombre"
    }, c.nombre)), e("span", {
      className: "lf-num"
    }, fmt(c.saldo)), e("div", {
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
  }), e("input", {
    type: "number",
    placeholder: "Saldo actual",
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
