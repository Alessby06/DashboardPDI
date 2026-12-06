// Utilidad: Calculadora de Anemia según Norma Técnica MINSA
export const AnemiaCalculator = {
  /**
   * Clave canónica del semáforo. Es la que se guarda y la que comparan los
   * filtros y los conteos; el `label` es solo para mostrar.
   */
  normalizar(valor) {
    const txt = String(valor == null ? "" : valor).trim().toLowerCase();
    if (!txt) return null;
    if (txt === "normal" || txt.includes("sin anemia")) return "Normal";
    if (txt.includes("severa")) return "Severa";
    if (txt.includes("moderada")) return "Moderada";
    if (txt.includes("leve") || txt.includes("riesgo")) return "Leve";
    return null;
  },

  calculate(hb) {
    const val = parseFloat(hb);
    if (isNaN(val)) {
      return {
        label: "Dato inválido",
        clase: null,
        accion: "Ingrese un valor numérico de hemoglobina",
        color: "var(--text-muted)",
        markClass: "status-mark--info"
      };
    }

    if (val < 7.0) {
      return {
        label: "Anemia Severa",
        clase: "Severa",
        accion: "Derivación Hospitalaria Inmediata + Alerta Médica",
        color: "var(--gt-red)",
        markClass: "status-mark--danger"
      };
    } else if (val < 10.0) {
      return {
        label: "Anemia Moderada",
        clase: "Moderada",
        accion: "Sulfato Ferroso 2 gotas/kg/día + Visita Domiciliaria ASP",
        color: "var(--gt-red)",
        markClass: "status-mark--danger"
      };
    } else if (val < 11.0) {
      return {
        label: "Anemia Leve",
        clase: "Leve",
        accion: "Suplementación con Gotas de Hierro + Taller Nutricional",
        color: "var(--gt-orange)",
        markClass: "status-mark--severe"
      };
    } else if (val < 11.5) {
      return {
        label: "En riesgo (Sub-estándar)",
        clase: "Normal",
        resultadoDb: "En riesgo",
        accion: "Monitoreo Preventivo + Consejería Alimentaria Rica en Hierro",
        color: "var(--gt-yellow)",
        markClass: "status-mark--warn"
      };
    } else {
      return {
        label: "Normal (Sin Anemia)",
        clase: "Normal",
        resultadoDb: "Regular",
        accion: "Desayuno Fortificado Diario + Control de Crecimiento cada 3 meses",
        color: "var(--gt-green)",
        markClass: "status-mark--ok"
      };
    }
  },

  /**
   * Traduce la clase o la etiqueta del semáforo al valor exacto que admite el
   * esquema de la nube (`resultado` en tamizaje_hemoglobina). Es la única
   * fuente para ese mapeo: la vista y la capa de datos la usan para no volver
   * a enviar etiquetas en minúsculas, que la base rechaza.
   */
  resultadoDb(valor) {
    const txt = String(valor == null ? "" : valor).trim().toLowerCase();
    if (!txt) return null;
    if (txt.includes("riesgo")) return "En riesgo";
    if (txt.includes("grave") || txt.includes("sever")) return "Anemia grave";
    if (txt.includes("moder")) return "Anemia moderada";
    if (txt.includes("leve")) return "Anemia leve";
    if (txt.includes("normal") || txt.includes("sin anemia") || txt.includes("regular")) return "Regular";
    return null;
  }
};

if (typeof window !== "undefined") {
  window.PDI = window.PDI || {};
  window.PDI.AnemiaCalculator = AnemiaCalculator;
}
