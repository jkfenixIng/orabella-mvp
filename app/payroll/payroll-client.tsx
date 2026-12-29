"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { Eye, HandCoins, Pencil, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import {
  calculatePayrollAction,
  closePayrollPeriodAction,
  correctPayrollPeriodAction,
  deletePayrollPeriodAction,
  getPayrollPeriodCorrectionAction,
  getPayrollSettlementSourcesAction,
  getPeriodDetailAction,
  getPayrollStartDateAction,
  listPayrollExtrasAction,
  listPayrollMonthOptionsAction,
  listPayrollMonthRowsAction,
  listPayrollPeriodsPageAction,
  listPeriodsAction,
  listVouchersAction,
  openPayrollPeriodAction,
  payPayrollExtraAction,
  payPayrollItemAction,
  setPayrollCadenceAnchorAction,
} from "@/src/features/payroll/actions";
import { getInvoiceAction } from "@/src/features/billing/actions";
import type {
  PayrollCadenceAnchorConfirmed,
  PayrollCadenceAnchors,
  PayrollExtraRow,
  PayrollItemPaymentDetail,
  PayrollPeriodCorrectionResult,
  PayrollPeriodList,
  PayrollPeriodRow,
  PayrollPeriodSummary,
  PayrollSettlementSources,
  PayrollSettlementVoucher,
  PeriodDetail,
  VoucherRequestRow,
} from "@/src/features/payroll/service";
import type { InvoiceDetail } from "@/src/features/billing/service";
import {
  ADJUSTMENT_REASON_MAX_LENGTH,
  buildPayrollEmployeeIndex,
  cadenceAnchorFromDeclaration,
  cycleDaysForFrequency,
  declaredStartForFirstLiquidation,
  detailLineCommissionOrigin,
  filterPeriodsByCadence,
  isPayrollCycleSettled,
  isRangeBeforePayrollStart,
  normalizePayFrequency,
  openPayrollRejectionMessage,
  payrollCycleRange,
  payrollEmployeeName,
  payrollExtraGuide,
  payrollExtraKindSchema,
  payrollMonthLabel,
  payrollPeriodCountLabel,
  payrollTrimmedCycle,
  payFrequencySchema,
  pendingPayrollSettlements,
  periodCadenceBucket,
  periodCadenceFilterLabel,
  periodCadenceFilterOptions,
  periodCadenceLabel,
  periodCadenceTabKey,
  periodExcludesEmployeeByCadence,
  periodRangeDays,
  resolveOpenPayrollRange,
  roundMoney,
  splitCommissionByOrigin,
  sumMoney,
  summarizePayrollItems,
  type PayrollCorrectionView,
  type PayrollExtraKind,
  type PayFrequency,
  type PayrollItemTotals,
  type PayrollMonthEmployeeRow,
  type PendingPayrollSettlement,
  type PeriodCadenceFilter,
} from "@/src/features/payroll/schemas";
import type { EmployeeRow, PaymentMethodRow } from "@/src/features/admin/service";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/lib/dialog";
import { cn } from "@/src/components/ui/lib/utils";
import { DataTable } from "@/src/components/ui/lib/data-table";
import { ListPager, ListToolbar } from "@/src/components/ui/lib/list-toolbar";
import { Alert } from "@/src/components/ui/lib/alert";
import { Badge } from "@/src/components/ui/lib/badge";
import { Tabs, TabsList, TabsPanel, TabsTrigger } from "@/src/components/ui/lib/tabs";
import {
  buttonClass,
  ghostClass,
  inputClass,
  labelClass,
  sectionClass,
  tableCellClass,
  tableHeaderClass,
  tableRowClass,
} from "@/src/shared/lib/ui-styles";
import type { ActionResult } from "@/src/shared/lib/api-response";
import { bogotaDay } from "@/src/shared/lib/dates";
import { formatBogotaDate, formatBogotaFullDateTime, toNumber } from "@/src/shared/lib/format";
import { refreshPayrollMonthAfterExtra } from "./payroll-month-refresh";
import { formatMoney } from "@/src/shared/lib/money";
import { MoneyInput } from "@/src/components/ui/lib/money-input";
import { copInputDigits } from "@/src/shared/money/cop";

/** Acción destructiva (borrar borrador): contorno y texto en rojo, separada de las demás. */
const dangerOutlineClass = cn(
  "inline-flex items-center justify-center gap-2 rounded-md border border-error bg-transparent px-4 py-2 text-sm font-medium text-error shadow-sm transition-all duration-200 hover:bg-error/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
);
const dangerSolidClass = cn(
  "inline-flex items-center justify-center gap-2 rounded-md bg-error-600 px-6 py-2 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:bg-error-600/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-error-600 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]",
);
const tableInputClass = cn(
  "w-28 rounded-md border border-border-color bg-surface px-2 py-1 text-right text-sm text-text-primary shadow-sm",
  "dark:border-border-color-2",
);

/*
 * Decoración de las DOS tablas de liquidación (12 columnas). Vive acá y no en
 * `ui-styles.ts` a propósito: es la letra de ESTE módulo, no un estándar.
 *
 * - El dinero va a la derecha y con cifras tabulares, para que los dígitos de
 *   una fila se lean en columna; su encabezado también va a la derecha, para
 *   que titule el mismo borde donde termina el número.
 * - `whitespace-nowrap` evita el rótulo de tres palabras partido en cuatro
 *   renglones dentro de una columna angosta.
 *
 * El padding NO se aprieta. `px-3` viene ya en `tableCellClass` y las celdas
 * de vales y de motivo lo tienen escrito (las congela la guarda de la regla
 * del dueño); apretarlo solo en las otras diez movería 4px el borde derecho de
 * la columna de vales y despegaría las cifras entre sí. El ancho lo gana el
 * diálogo, no la celda.
 */
/** Rows per server page of «Pagos del mes» (same size the service defaults to). */
const MONTH_PAGE_SIZE = 10;
const headCellClass = cn(tableCellClass, "whitespace-nowrap");
const moneyHeadClass = cn(tableCellClass, "whitespace-nowrap text-right");
const moneyCellClass = cn(tableCellClass, "text-right tabular-nums whitespace-nowrap");

/** Etiquetas del tipo de pago del empleado (ADM-08: fijo, porcentaje o mixto). */
const PAY_TYPE_LABELS: Record<string, string> = {
  fijo: "Fijo",
  porcentaje: "Porcentaje",
  mixto: "Mixto",
};

/**
 * Etiqueta legible del tipo de línea del desglose de comisiones. El
 * `detail_json` guarda el tipo y la cantidad, pero NO el nombre del catálogo
 * (ni `product_id`/`service_id` ni `custom_name`), así que no hay con qué
 * resolver el nombre real en el cliente. Se muestra una etiqueta en español
 * en lugar del tipo crudo: `custom` deja de verse como "custom" y pasa a
 * "Personalizado".
 */
function detailLineLabel(itemType: string): string {
  if (itemType === "producto") return "Producto";
  if (itemType === "servicio") return "Servicio";
  if (itemType === "custom") return "Personalizado";
  return itemType;
}

/** Origen administrativo de la comisión de una línea de factura. */
export function invoiceCommissionOrigin(row: {
  no_commission: boolean;
  commission_mode: string | null;
  commission_amount: number | null;
  employee_full_name: string | null;
}): string {
  if (row.no_commission || row.commission_mode === "ninguna") return "Sin comisión";
  if (row.commission_amount === null) return "Sin empleado asignado";
  const mode = row.commission_mode === "porcentaje" ? "Porcentaje" : row.commission_mode === "comision" ? "Valor fijo" : "Regla del empleado";
  return `${mode} · ${formatMoney(row.commission_amount)}${row.employee_full_name ? ` · ${row.employee_full_name}` : ""}`;
}

/** Porcentaje sin decimales innecesarios (10 → "10", 10.5 → "10.5"). */
function formatPercent(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

/**
 * Texto de ayuda del celular de vales: el número es el TOTAL del período de los
 * vales del empleado (puede sumar varios), no el vale puntual que la pantalla de
 * vales muestra por separado. Cuando los descuentos consumen todo el bruto, el
 * tope de descuentos (`capPayrollDiscounts`) recorta el monto respecto a la suma
 * real de vales; se dice para que la cifra no se lea como "la suma de los vales".
 * Solo presentación: no recalcula ni mueve el monto.
 */
function voucherCellTitle(item: {
  base_fixed: number;
  commissions: number;
  bonuses: number;
  deductions_vales: number;
  other_discounts: number;
}): string {
  const base =
    "Total de los vales del período de este empleado (puede sumar varios vales). Se descuenta del neto.";
  const gross = roundMoney(item.base_fixed + item.commissions + item.bonuses);
  const discounts = roundMoney(item.deductions_vales + item.other_discounts);
  return gross > 0 && discounts >= gross
    ? `${base} El descuento topa contra el bruto ganado del período.`
    : base;
}

/**
 * Tipo de pago legible para la liquidación ("Fijo", "Porcentaje 10%",
 * "Mixto 10%"). El porcentaje se anexa solo en porcentaje/mixto con valor
 * definido, para no mostrar "Porcentaje null%".
 */
function formatPayType(payType: string, percent: number | null): string {
  const label = PAY_TYPE_LABELS[payType] ?? payType;
  if ((payType === "porcentaje" || payType === "mixto") && percent !== null) {
    return `${label} ${formatPercent(percent)}%`;
  }
  return label;
}

const MONTHS_SHORT = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** PA-2a: etiqueta legible de cada caso extraordinario. */
const PAYROLL_EXTRA_KIND_LABELS: Record<PayrollExtraKind, string> = {
  despido: "Despido",
  renuncia: "Renuncia",
  emergencia: "Emergencia",
  otro: "Otro",
};

/**
 * PA-2b: lo que la pantalla dice de una corrección. Se escribe UNA vez y se
 * muestra tal cual: la corrección NO mueve dinero y la diferencia no queda
 * saldada, y eso no puede depender de cómo se redactó cada párrafo.
 */
const CORRECTION_MOVES_NO_MONEY =
  "La corrección deja el registro de lo que debía pagarse; NO mueve dinero: no paga, no descuenta ni arrastra saldos.";
const CORRECTION_DIFFERENCE_IS_MANUAL =
  "La diferencia (pagado - corregido) NO queda saldada por la corrección: se salda con un pago extraordinario cuyo motivo diga que es el ajuste por la corrección del período.";
const CORRECTION_KEEPS_ORIGINAL =
  "El período cerrado no se reabre ni se pisa: se guarda una corrección con las dos versiones y un motivo obligatorio.";
const CORRECTION_ORIGINAL_STILL_SHOWN =
  "La liquidación firmada del período queda intacta y se sigue mostrando tal como se cerró.";

/** Máximo de nombres listados en el aviso de pendientes antes de resumir. */
const PENDING_VISIBLE_LIMIT = 8;

/**
 * PA3: máximo de períodos listados dentro del diálogo de apertura antes de
 * resumir. La lectura de períodos ya no se recorta (la sede con más de 20
 * perdía historia), así que el diálogo nombra el total y dice cuántos quedan
 * fuera en vez de renderizar cientos de filas sin decirlo.
 */
const PERIOD_VISIBLE_LIMIT = 12;

interface SimpleDate {
  year: number;
  month: number;
  day: number;
}

/** Parsea yyyy-mm-dd sin pasar por Date (evita el desfase de zona horaria). */
function parseIsoDate(value: string): SimpleDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/** Etiqueta compacta de un periodo ("1–15 sep"); si comparten mes, un solo nombre. */
function formatPeriodLabel(row: { start_date: string; end_date: string }): string {
  const start = parseIsoDate(row.start_date);
  const end = parseIsoDate(row.end_date);
  if (!start || !end) return `${row.start_date} → ${row.end_date}`;
  const sameMonth = start.year === end.year && start.month === end.month;
  const startText = sameMonth ? `${start.day}` : `${start.day} ${MONTHS_SHORT[start.month - 1]}`;
  return `${startText}–${end.day} ${MONTHS_SHORT[end.month - 1]}`;
}

/** Fecha legible con año ("1 oct 2026"). */
function formatFullDate(value: string): string {
  const date = parseIsoDate(value);
  if (!date) return value;
  return `${date.day} ${MONTHS_SHORT[date.month - 1]} ${date.year}`;
}

/**
 * F9: texto de un ciclo pendiente en el aviso. Nombra la cadencia, el rango del
 * ciclo y a quién le toca; cuando la cadencia tiene más gente que nombres,
 * resume el resto con el conteo (que siempre dice el total).
 */
function pendingSettlementText(entry: PendingPayrollSettlement): string {
  const employees =
    entry.employeeCount === 1
      ? "1 empleado con esa cadencia"
      : `${entry.employeeCount} empleados con esa cadencia`;
  const extra = entry.employeeCount - entry.employeeNames.length;
  const who =
    extra > 0
      ? `${entry.employeeNames.join(", ")} y ${extra} más`
      : entry.employeeNames.join(", ");
  return `Falta liquidar el ciclo ${entry.frequency} ${entry.label} (${employees}: ${who}).`;
}

/**
 * F11/T5B: la frase del CICLO RECORTADO, o `null` cuando el ciclo es completo.
 * El primer ciclo de cada cadencia se recorta al arranque de la nómina, así que
 * el primer mensual paga 7 de sus 28 días: sin decirlo, el dueño lo lee como un
 * error de cálculo. Los dos números salen de `payrollTrimmedCycle` —que los
 * toma de las mismas tablas que el resto del módulo—, así que acá no hay un 7
 * ni un 28 escritos a mano.
 *
 * Se muestra al lado de la ENTRADA pendiente, que es donde el ciclo recortado
 * se lista de verdad: el estado vacío del diálogo ya explica el recorte una vez
 * y no hace falta repetirlo en cada fila.
 */
function trimmedCycleNote(entry: PendingPayrollSettlement): string | null {
  const cycle = payrollTrimmedCycle({
    frequency: entry.frequency,
    startDate: entry.start_date,
    endDate: entry.end_date,
  });
  if (!cycle.trimmed || cycle.days === null || cycle.cycleDays === null) return null;
  return `Primer ciclo recortado: paga ${cycle.days} de ${cycle.cycleDays} días del ciclo ${entry.frequency}, porque la nómina arrancó dentro del rango.`;
}

const ANCHOR_WINDOW_CLOSED_TEXT =
  "La declaración de este anclaje ya está cerrada: la cadencia tiene períodos registrados, y el primero es la evidencia de hasta cuándo se pagó.";

/**
 * T6 (decisión 3 del dueño, 2026-10-06): la pantalla tiene DOS vistas de nivel
 * superior. «Períodos» es la operación diaria (el aviso de pendientes y la
 * lista); «Pagos del mes» es la CONSULTA, que antes vivía apilada debajo de
 * todo. El valor es el `value` de las pestañas y el estado nace en la operación.
 */
type PayrollViewTab = "periodos" | "pagos-mes";

/**
 * T5 (decisión 1 del dueño: «no esconderlo»): la línea de los días que el ajuste
 * al sábado ABSORBE. Los números salen del DATO —`absorbedFrom`/`absorbedDays`,
 * del anclaje leído en la base o de la regla pura en la vista previa— y nunca de
 * un rango escrito a mano: el ajuste declara pagados días que nadie declaró, así
 * que la pantalla tiene que decir cuántos y cuáles, no esconderlo en una frase.
 */
function absorbedDaysText(anchor: {
  anchor: string;
  absorbedFrom: string;
  absorbedDays: number;
}): string {
  if (anchor.absorbedDays === 0) {
    return `El ajuste al sábado absorbe ${anchor.absorbedDays} días: el día declarado ya cae en sábado.`;
  }
  const days = anchor.absorbedDays === 1 ? "1 día" : `${anchor.absorbedDays} días`;
  return `El ajuste al sábado absorbe ${days}: del ${formatFullDate(anchor.absorbedFrom)} al ${formatFullDate(anchor.anchor)} también quedan declarados como pagados.`;
}

/**
 * T5: los anclajes DECLARADOS —el ancla ya ajustada al sábado— en la forma que
 * consumen las reglas puras del módulo (`PendingPayrollSettlement` y
 * `resolveOpenPayrollRange`). El piso global NO entra: no es cobertura. La cuenta
 * es la misma que hace el servicio para el resumen de la sede, para que el aviso
 * del cliente y el del servidor no puedan discrepar.
 */
function declaredAnchorDays(
  anchors: PayrollCadenceAnchors,
): Partial<Record<PayFrequency, string | null>> {
  const days: Partial<Record<PayFrequency, string | null>> = {};
  for (const frequency of payFrequencySchema.options) {
    const anchor = anchors[frequency];
    if (anchor !== undefined) days[frequency] = anchor.anchor;
  }
  return days;
}

/**
 * F4: primer período que COLISIONA con [start, end]: comparte días y cae en el
 * MISMO cubo de cadencia (`coalesce(frequency, '')`, el de la restricción de
 * 063). Es la MISMA regla que aplican el servicio y la base: un semanal y un
 * mensual pueden superponerse; dos del mismo ciclo —o los dos sin cadencia— no.
 * El servidor sigue siendo la autoridad; esto es el aviso en vivo del diálogo.
 */
function findOverlappingPeriod(
  rows: PayrollPeriodRow[],
  start: string,
  end: string,
  frequency: string | null,
): PayrollPeriodRow | null {
  const bucket = periodCadenceBucket(frequency);
  return (
    rows.find(
      (row) =>
        periodCadenceBucket(row.frequency) === bucket &&
        start <= row.end_date &&
        end >= row.start_date,
    ) ?? null
  );
}

/** Días de un rango inclusivo (mismo criterio que la prorata del servidor). */
function rangeDayCount(start: string, end: string): number {
  const [startY, startM, startD] = start.split("-").map(Number);
  const [endY, endM, endD] = end.split("-").map(Number);
  const days =
    Math.round((Date.UTC(endY, endM - 1, endD) - Date.UTC(startY, startM - 1, startD)) / 86_400_000) + 1;
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/**
 * PR1: la base del fijo, a la vista. El fijo de un período NO es el sueldo del
 * mes: es la parte que corresponde a sus días (el servidor prorratea el sueldo
 * mensual por los días nominados). Sin esta nota el administrador ve un número
 * sin explicación —que era el defecto: cada período pagaba el sueldo completo—.
 * Presentación pura: los días salen del rango del período que ya está cargado.
 */
function FixedBasisNote({ start, end }: { start: string; end: string }) {
  const days = rangeDayCount(start, end);
  return (
    <p className="mt-3 text-xs text-text-tertiary">
      Fijo de estos días: la parte del sueldo mensual que corresponde a los {days}{" "}
      {days === 1 ? "día" : "días"} del período ({start} a {end}) es el máximo que se paga por
      ellos; si el período cruza el fin de mes, el sueldo se prorratea en los dos meses. Las
      comisiones y los bonos van aparte, encima del fijo; los mismos días no se pueden nominar
      en otro período de la instalación.
    </p>
  );
}

/** Totales por período, indexados por id para leerlos en la lista y por mes. */
function indexPeriodTotals(rows: readonly PayrollPeriodSummary[]): Record<string, PayrollItemTotals> {
  const index: Record<string, PayrollItemTotals> = {};
  for (const row of rows) {
    index[row.period.id] = {
      employeeCount: row.employeeCount,
      netTotal: row.netTotal,
      paidTotal: row.paidTotal,
      remainingTotal: row.remainingTotal,
    };
  }
  return index;
}

interface PayrollClientProps {
  initialEmployees: EmployeeRow[];
  initialPeriods: PayrollPeriodRow[];
  /** S4: primera página acotada y total exacto leídos por el SSR. */
  initialPeriodPage: PayrollPeriodList;
  /**
   * PA3: totales por período (neto, pagado, saldo y cuántos empleados liquidó).
   * Agregan plata de TODA la planta, así que llegan vacíos para el empleado.
   */
  initialSummaries: PayrollPeriodSummary[];
  /**
   * T5: los anclajes DECLARADOS por cadencia, ya derivados por el servicio —el
   * día declarado, el ancla ajustada al sábado y los días absorbidos—. Llegan
   * del servidor (una sola lectura para las tres cadencias) y sólo los usa la
   * superficie del admin; para el empleado van vacíos.
   */
  initialCadenceAnchors: PayrollCadenceAnchors;
  /**
   * F10 (evidencia): el piso de la nómina —el más antiguo entre el piso de los
   * períodos y la primera factura—, leído UNA vez por SSR. El cliente NO lo
   * deriva: no tiene facturas, y derivarlo de los períodos le hacía ofrecer
   * ciclos que la facturación ya desmentía.
   */
  initialHistoryFloor: string | null;
  methods: PaymentMethodRow[];
  canAdmin: boolean;
  canPay: boolean;
}

type DetailItem = PeriodDetail["items"][number];

interface PeriodDetailTableProps {
  items: DetailItem[];
  employeeName: (id: string) => string;
  payLabel: (id: string) => string;
  canPay: boolean;
  onView: (item: DetailItem) => void;
  onViewSources: (item: DetailItem) => void;
}

const tableActionClass = cn(ghostClass, "min-h-9 min-w-9 p-2");

/** Tabla del detalle del periodo (solo presentación). */
function PeriodDetailTable({ items, employeeName, payLabel, canPay, onView, onViewSources }: PeriodDetailTableProps) {
  return (
    <DataTable minWidth="2xl" wrapperClassName="mt-4">
      <thead>
        <tr className={tableHeaderClass}>
          <th className={headCellClass} scope="col">
            Empleado
          </th>
          <th className={moneyHeadClass} scope="col">
            Fijo (días)
          </th>
          <th className={moneyHeadClass} scope="col">
            Comisión fija
          </th>
          <th className={moneyHeadClass} scope="col">
            Comisión por porcentaje
          </th>
          <th className={moneyHeadClass} scope="col">
            Bonos
          </th>
          <th className={moneyHeadClass} scope="col">
            Vales (descuento)
          </th>
          <th className={moneyHeadClass} scope="col">
            Otros (descuento)
          </th>
          <th className={headCellClass} scope="col">
            Motivo del ajuste
          </th>
          <th className={moneyHeadClass} scope="col">
            Neto
          </th>
          <th className={moneyHeadClass} scope="col">
            Pagado
          </th>
          <th className={moneyHeadClass} scope="col">
            Saldo
          </th>
          <th className={headCellClass} scope="col">
            Detalle
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((item) => {
          // Reclasificación sin mover el total: fija = comisiones − porcentaje.
          const commission = splitCommissionByOrigin({
            commissions: item.commissions,
            detail: item.detail_json,
          });
          return (
            <tr key={item.id} className={tableRowClass}>
              <td className={tableCellClass}>
                <span className="block">{employeeName(item.employee_id)}</span>
                <span className="block text-xs text-text-tertiary">
                  {payLabel(item.employee_id)}
                </span>
              </td>
              <td className={moneyCellClass}>{formatMoney(item.base_fixed)}</td>
              <td className={moneyCellClass}>{formatMoney(commission.fixed)}</td>
              <td className={moneyCellClass}>{formatMoney(commission.percent)}</td>
              <td className={moneyCellClass}>{formatMoney(item.bonuses)}</td>
              {/*
                Regla del dueño (2026-10-01): «vales es solo vales y punto».
                La celda muestra ÚNICAMENTE el total REAL de vales del período
                (`voucher_total`) con el signo de descuento. Antes imprimía
                además `aplicado` y `deuda pendiente`; el aplicado igualaba la
                comisión en el caso del dueño y la columna terminaba nombrando
                la comisión bajo otra etiqueta. Esa conciliación vive en el
                modal «Ver facturas y vales», que es donde se lee el desglose.
                El signo es solo presentación: el vale se guarda positivo.

                El `className` de esta celda lo congela la guarda del dueño: el
                alineado del dinero va en el `span` de adentro.
              */}
              <td className={tableCellClass} title={voucherCellTitle(item)}>
                <span className="block text-right tabular-nums">{`-${formatMoney(item.voucher_total)}`}</span>
              </td>
              <td className={moneyCellClass}>{`-${formatMoney(item.other_discounts)}`}</td>
              {/*
                F8: la respuesta a «¿por qué este empleado tiene este ajuste?».
                El motivo se guarda en el ítem (misma fila y misma
                transacción que el monto) y acá se muestra tal cual: una
                liquidación cerrada tiene que poder explicarse sola.
              */}
              <td className={tableCellClass}>{item.adjustment_reason ?? "—"}</td>
              <td className={cn(moneyCellClass, "font-semibold")}>{formatMoney(item.net_pay)}</td>
              <td className={moneyCellClass}>{formatMoney(item.paid)}</td>
              <td className={moneyCellClass}>{formatMoney(item.remaining)}</td>
              <td className={tableCellClass}>
                <span className="inline-flex gap-1">
                  <button
                    type="button"
                    title={canPay && item.remaining > 0 ? "Pagar" : "Ver detalle"}
                    onClick={() => onView(item)}
                    aria-label={`${canPay && item.remaining > 0 ? "Pagar" : "Ver detalle"} de ${employeeName(item.employee_id)}`}
                    className={tableActionClass}
                  >
                    {canPay && item.remaining > 0 ? (
                      <HandCoins className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Ver fuentes"
                    onClick={() => onViewSources(item)}
                    aria-label={`Ver fuentes de ${employeeName(item.employee_id)}`}
                    className={tableActionClass}
                  >
                    <ReceiptText className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </DataTable>
  );
}

/**
 * PA-2b: la comparación de una corrección. Muestra las tres cifras —lo que el
 * período decía antes, lo que dicen las reglas vigentes y lo pagado— y la
 * diferencia (pagado - corregido), por empleado y para el período.
 *
 * NO hay ninguna acción acá y no se puede pagar desde un período cerrado: la
 * corrección es un registro, la diferencia se salda a mano. El orden es por
 * nombre del empleado para leer, no por id.
 */
function CorrectionComparison({
  view,
  employeeName,
}: {
  view: PayrollCorrectionView;
  employeeName: (id: string) => string;
}) {
  const rows = [...view.rows].sort((left, right) =>
    employeeName(left.employee_id).localeCompare(employeeName(right.employee_id), "es-CO"),
  );
  return (
    <div className="mt-3 overflow-x-auto">
      <table className={cn("w-full text-left text-sm", "min-w-[880px]")}>
        <thead>
          <tr className={tableHeaderClass}>
            <th className={tableCellClass} scope="col">
              Empleado
            </th>
            <th className={tableCellClass} scope="col">
              Debido antes (versión anterior)
            </th>
            <th className={tableCellClass} scope="col">
              Debido corregido (versión vigente)
            </th>
            <th className={tableCellClass} scope="col">
              Pagado
            </th>
            <th className={tableCellClass} scope="col">
              Diferencia (pagado - corregido)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.employee_id} className={tableRowClass}>
              <td className={tableCellClass}>{employeeName(row.employee_id)}</td>
              <td className={tableCellClass}>{formatMoney(Number(row.previous.net_pay))}</td>
              <td className={cn(tableCellClass, "font-semibold")}>
                {formatMoney(Number(row.corrected.net_pay))}
              </td>
              <td className={tableCellClass}>{formatMoney(row.paid)}</td>
              <td className={cn(tableCellClass, "font-semibold")}>{formatMoney(row.difference)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={tableRowClass}>
            <td className={cn(tableCellClass, "font-semibold")}>Total del período</td>
            <td className={tableCellClass}>{formatMoney(view.previousNetTotal)}</td>
            <td className={cn(tableCellClass, "font-semibold")}>
              {formatMoney(view.correctedNetTotal)}
            </td>
            <td className={tableCellClass}>{formatMoney(view.paidTotal)}</td>
            <td className={cn(tableCellClass, "font-semibold")}>{formatMoney(view.differenceTotal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type AdjustmentMoneyField = "bonuses" | "others";
type AdjustmentField = AdjustmentMoneyField | "reason";

interface DraftRow {
  employeeId: string;
  item: DetailItem | null;
}

interface DraftPayrollTableProps {
  rows: DraftRow[];
  employeeName: (id: string) => string;
  payLabel: (id: string) => string;
  adjustmentValue: (employeeId: string, field: AdjustmentMoneyField) => string;
  adjustmentReasonValue: (employeeId: string) => string;
  onEditAdjustment: (employeeId: string, field: AdjustmentMoneyField) => void;
  canPay: boolean;
  onView: (item: DetailItem) => void;
  onViewSources: (item: DetailItem) => void;
}

/**
 * Tabla del borrador. Bonos y otros descuentos son de solo lectura; cada uno se
 * edita en un diálogo con su motivo.
 */
function DraftPayrollTable({
  rows,
  employeeName,
  payLabel,
  adjustmentValue,
  adjustmentReasonValue,
  onEditAdjustment,
  canPay,
  onView,
  onViewSources,
}: DraftPayrollTableProps) {
  return (
    <DataTable minWidth="2xl" wrapperClassName="mt-4">
      <thead>
        <tr className={tableHeaderClass}>
          <th className={headCellClass} scope="col">
            Empleado
          </th>
          <th className={moneyHeadClass} scope="col">
            Fijo (días)
          </th>
          <th className={moneyHeadClass} scope="col">
            Comisión fija
          </th>
          <th className={moneyHeadClass} scope="col">
            Comisión por porcentaje
          </th>
          <th className={moneyHeadClass} scope="col">
            Bonos
          </th>
          <th className={moneyHeadClass} scope="col">
            Vales (descuento)
          </th>
          <th className={moneyHeadClass} scope="col">
            Otros (descuento)
          </th>
          <th className={headCellClass} scope="col">
            Motivo del ajuste
          </th>
          <th className={moneyHeadClass} scope="col">
            Neto
          </th>
          <th className={moneyHeadClass} scope="col">
            Pagado
          </th>
          <th className={moneyHeadClass} scope="col">
            Saldo
          </th>
          <th className={headCellClass} scope="col">
            Detalle
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const item = row.item;
          // Reclasificación sin mover el total: fija = comisiones − porcentaje.
          const commission = item
            ? splitCommissionByOrigin({ commissions: item.commissions, detail: item.detail_json })
            : null;
          return (
            <tr key={row.employeeId} className={tableRowClass}>
              <td className={tableCellClass}>
                <span className="block">{employeeName(row.employeeId)}</span>
                <span className="block text-xs text-text-tertiary">{payLabel(row.employeeId)}</span>
              </td>
              <td className={moneyCellClass}>{item ? formatMoney(item.base_fixed) : "—"}</td>
              <td className={moneyCellClass}>{commission ? formatMoney(commission.fixed) : "—"}</td>
              <td className={moneyCellClass}>{commission ? formatMoney(commission.percent) : "—"}</td>
              <td className={tableCellClass}>
                <span className="inline-flex items-center gap-1 text-right tabular-nums">
                  {formatMoney(toNumber(adjustmentValue(row.employeeId, "bonuses")) ?? 0)}
                  <button
                    type="button"
                    title="Editar bonos"
                    aria-label={`Editar bonos de ${employeeName(row.employeeId)}`}
                    onClick={() => onEditAdjustment(row.employeeId, "bonuses")}
                    className={tableActionClass}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </td>
              {/*
                Regla del dueño (2026-10-01): mismo criterio que la tabla
                cerrada —la celda muestra SOLO el total REAL de vales
                (`voucher_total`), sin líneas secundarias—. La conciliación del
                monto aplicado y de la deuda vive en el modal «Ver facturas y
                vales». El signo es solo presentación: el vale se guarda
                positivo.

                El `className` de esta celda lo congela la guarda del dueño: el
                alineado del dinero va en el `span` de adentro.
              */}
              <td className={tableCellClass} title={item ? voucherCellTitle(item) : undefined}>
                {item ? (
                  <span className="block text-right tabular-nums">{`-${formatMoney(item.voucher_total)}`}</span>
                ) : (
                  "—"
                )}
              </td>
              <td className={tableCellClass}>
                <span className="inline-flex items-center gap-1 text-right tabular-nums">
                  {`-${formatMoney(toNumber(adjustmentValue(row.employeeId, "others")) ?? 0)}`}
                  <button
                    type="button"
                    title="Editar otros descuentos"
                    aria-label={`Editar otros descuentos de ${employeeName(row.employeeId)}`}
                    onClick={() => onEditAdjustment(row.employeeId, "others")}
                    className={tableActionClass}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </td>
              <td className={tableCellClass}>{adjustmentReasonValue(row.employeeId) || "—"}</td>
                <td className={cn(moneyCellClass, "font-semibold")}>
                {item ? formatMoney(item.net_pay) : "—"}
              </td>
              <td className={moneyCellClass}>{item ? formatMoney(item.paid) : "—"}</td>
              <td className={moneyCellClass}>{item ? formatMoney(item.remaining) : "—"}</td>
              <td className={tableCellClass}>
                {item ? (
                  <span className="inline-flex gap-1">
                    <button
                      type="button"
                      title={canPay && item.remaining > 0 ? "Pagar" : "Ver detalle"}
                      onClick={() => onView(item)}
                      aria-label={`${canPay && item.remaining > 0 ? "Pagar" : "Ver detalle"} de ${employeeName(row.employeeId)}`}
                      className={tableActionClass}
                    >
                      {canPay && item.remaining > 0 ? (
                        <HandCoins className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Ver fuentes"
                      onClick={() => onViewSources(item)}
                      aria-label={`Ver fuentes de ${employeeName(row.employeeId)}`}
                      className={tableActionClass}
                    >
                      <ReceiptText className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </span>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          );
        })}
        {rows.length === 0 && (
          <tr className={tableRowClass}>
            <td className={tableCellClass} colSpan={12}>
              No hay empleados activos para liquidar.
            </td>
          </tr>
        )}
      </tbody>
    </DataTable>
  );
}

/** Fila editable del pago por porciones: método y monto como campos separados. */
interface PortionDraft {
  key: string;
  method_code: string;
  amount: string;
}

interface ExpandedItemPanelProps {
  item: DetailItem;
  methods: PaymentMethodRow[];
  canPay: boolean;
  busy: boolean;
  error: string | null;
  portions: PortionDraft[];
  onPortionChange: (key: string, patch: Partial<Pick<PortionDraft, "method_code" | "amount">>) => void;
  onAddPortion: () => void;
  onRemovePortion: (key: string) => void;
  onTotalize: () => void;
  onPay: () => void;
}

/**
 * Desglose de comisiones y pago por porciones de un ítem (contenido del modal
 * de detalle). Las porciones se capturan en una tabla con método y monto como
 * columnas independientes, en lugar del string "metodo:monto" que había que
 * escribir y parsear.
 */
function ExpandedItemPanel({
  item,
  methods,
  canPay,
  busy,
  error,
  portions,
  onPortionChange,
  onAddPortion,
  onRemovePortion,
  onTotalize,
  onPay,
}: ExpandedItemPanelProps) {
  const filled = portions.reduce((acc, portion) => acc + (toNumber(portion.amount) ?? 0), 0);
  const missing = Math.max(0, item.remaining - filled);
  const canTotalize = portions.some((portion) => portion.amount.trim() === "") && missing > 0;
  return (
    <div
      id={`payroll-item-detail-${item.id}`}
      className="mt-2 rounded bg-surface-hover p-3 text-xs text-text-secondary"
    >
      {item.detail_json.length === 0 ? (
        <p>Sueldo fijo: sin reporte de comisiones.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {item.detail_json.map((line) => (
            <li key={line.item_id}>
              Factura #{line.consecutive_number ?? "?"} · {detailLineLabel(line.item_type)} × {line.qty} a{" "}
              {formatMoney(line.unit_price)} = {formatMoney(line.line_subtotal)} →{" "}
              {detailLineCommissionOrigin(line) === "percent"
                ? `comisión por porcentaje ${formatMoney(line.commission)}${
                    line.commission_percent != null
                      ? ` (${formatPercent(line.commission_percent)}%)`
                      : ""
                  }`
                : `comisión fija ${formatMoney(line.commission)}`}
            </li>
          ))}
        </ul>
      )}
      {error ? <Alert variant="destructive" className="mt-3">{error}</Alert> : null}
      {canPay && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onPay();
          }}
          className="mt-3 flex flex-col gap-3"
        >
          <div className="overflow-x-auto">
            <table className={cn("w-full text-left text-xs", "min-w-[420px]")}>
              <thead>
                <tr className={tableHeaderClass}>
                  <th className={tableCellClass} scope="col">
                    Método
                  </th>
                  <th className={tableCellClass} scope="col">
                    Monto
                  </th>
                  <th className={tableCellClass} scope="col">
                    Acciones
                  </th>
                </tr>
              </thead>
              <tbody>
                {portions.map((portion, index) => (
                  <tr key={portion.key} className={tableRowClass}>
                    <td className={tableCellClass}>
                      <select
                        value={portion.method_code}
                        onChange={(event) => onPortionChange(portion.key, { method_code: event.target.value })}
                        aria-label={`Método de la porción ${index + 1}`}
                        className={inputClass}
                      >
                        <option value="">Método…</option>
                        {methods.map((row) => (
                          <option key={row.id} value={row.code}>
                            {row.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={tableCellClass}>
                      <MoneyInput
                        value={portion.amount}
                        onValueChange={(amount) => onPortionChange(portion.key, { amount })}
                        aria-label={`Monto de la porción ${index + 1}`}
                        placeholder="0"
                        className={tableInputClass}
                      />
                    </td>
                    <td className={tableCellClass}>
                      {portions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onRemovePortion(portion.key)}
                          aria-label={`Quitar la porción ${index + 1}`}
                          className={ghostClass}
                        >
                          Quitar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {portions.length === 0 && (
                  <tr className={tableRowClass}>
                    <td className={tableCellClass} colSpan={3}>
                      Sin porciones. Agregue al menos una para pagar.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onAddPortion} className={ghostClass}>
              Agregar porción
            </button>
            <button
              type="button"
              onClick={onTotalize}
              disabled={!canTotalize}
              title={canTotalize ? "Rellena una porción vacía con lo que falta" : "Nada por rellenar"}
              className={ghostClass}
            >
              Totalizar
            </button>
            <span className="text-text-tertiary">
              Saldo: {formatMoney(item.remaining)} · Porciones: {formatMoney(filled)} · Falta:{" "}
              {formatMoney(missing)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={busy} className={buttonClass}>
              {busy ? "Pagando…" : "Pagar"}
            </button>
            <span className="text-text-tertiary">
              Métodos activos: {methods.map((row) => row.code).join(", ") || "sin métodos activos"}
            </span>
          </div>
        </form>
      )}
    </div>
  );
}

/** Rótulo de la opción de fuentes: el detalle se carga sólo al seleccionarla. */
export function settlementSourceLabel(kind: "invoices" | "vouchers"): string {
  return kind === "invoices" ? "Facturas" : "Vales";
}

/** Campo de solo lectura del detalle de una factura o un vale. */
function SourceDetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wide text-text-tertiary">{label}</dt>
      <dd className="break-words text-sm text-text-primary">{children}</dd>
    </div>
  );
}

interface SettlementSourcesPanelProps {
  invoiceSources: Extract<PayrollSettlementSources, { kind: "invoices" }> | null;
  voucherSources: Extract<PayrollSettlementSources, { kind: "vouchers" }> | null;
  selectedKind: "invoices" | "vouchers" | null;
  /**
   * F6/regla del dueño (2026-10-01): el ítem de nómina del empleado.
   *
   * Es la fuente del monto APLICADO (`deductions_vales`, lo que el neto
   * descuenta de verdad) y de la deuda PENDIENTE (`pending_debt`) que la
   * columna de vales ya no imprime. Vive acá y no en la lectura de fuentes
   * porque el detalle del período ya lo trae leído: no se duplica consulta.
   */
  item: DetailItem | null;
  busy: boolean;
  onViewInvoice: (invoiceId: string) => void;
  onViewVoucher: (voucher: PayrollSettlementVoucher) => void;
}

/**
 * F6: listas de facturas y vales de la liquidación. Cada detalle se abre en su
 * propio diálogo con las lecturas existentes de facturación y vales.
 *
 * El ajuste del mixto (`ajuste_mixto`) NO es una factura: se muestra aparte, con
 * su monto y su explicación, para que el lector no lo confunda con un
 * consecutivo. Los vacíos describen lo esperado ("no tiene facturas/vales") y
 * son texto plano, no un aviso.
 *
 * Regla del dueño (2026-10-01): «vales es solo vales y punto». La columna de
 * vales de las dos tablas muestra solo el total; la conciliación —cuánto
 * descontó el neto y cuánta deuda quedó— se lee acá, junto a los vales que la
 * componen, y solo cuando cada cifra aplica.
 */
export function SettlementSourcesPanel({
  invoiceSources,
  voucherSources,
  selectedKind,
  item,
  busy,
  onViewInvoice,
  onViewVoucher,
}: SettlementSourcesPanelProps) {
  const invoices = invoiceSources?.invoices ?? [];
  const vouchers = voucherSources?.vouchers ?? [];
  const sources = selectedKind === "invoices" ? invoiceSources : voucherSources;
  return (
    <div className="mt-3 flex flex-col gap-5">
      {busy && !sources ? <p className="text-sm text-text-tertiary">Leyendo {selectedKind === "invoices" ? "facturas" : "vales"}…</p> : null}
      {selectedKind === "invoices" && invoiceSources ? (
        <>
          {invoiceSources.adjustment ? (
            <section className="rounded-md border border-border-color p-3 dark:border-border-color-2">
              <h3 className="text-sm font-semibold text-text-primary">Comisiones cubiertas por sueldo base</h3>
              <p className="mt-1 text-sm text-text-secondary">
                {`Las comisiones por porcentaje suman ${formatMoney(-invoiceSources.adjustment.commission)}. Como no superan su sueldo base, no generan un pago adicional.`}
              </p>
            </section>
          ) : null}
          <section>
            <h3 className="text-sm font-semibold text-text-primary">Facturas de la liquidación</h3>
            {invoices.length === 0 ? <p className="mt-1 text-sm text-text-tertiary">La liquidación no tiene facturas: no hubo comisiones por factura en este período.</p> : null}
            {invoices.length > 0 ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-full table-fixed text-left text-sm">
                  <thead>
                    <tr className={tableHeaderClass}>
                      <th className={cn(headCellClass, "w-32")} scope="col">Factura</th>
                      <th className={cn(moneyHeadClass, "w-28")} scope="col">Fija</th>
                      <th className={cn(moneyHeadClass, "w-28")} scope="col">Porcentaje</th>
                      <th className={cn(moneyHeadClass, "w-28")} scope="col">Total</th>
                      <th className={cn(headCellClass, "w-28")} scope="col">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((invoice) => (
                      <tr key={invoice.invoice_id} className={tableRowClass}>
                        <td className={cn(tableCellClass, "truncate")}>{`#${invoice.consecutive_number ?? "sin consecutivo"}`}</td>
                        <td className={moneyCellClass}>{formatMoney(invoice.fixed_commission)}</td>
                        <td className={moneyCellClass}>{formatMoney(invoice.percent_commission)}</td>
                        <td className={moneyCellClass}>{formatMoney(invoice.commission)}</td>
                        <td className={cn(tableCellClass, "whitespace-nowrap")}><button type="button" onClick={() => onViewInvoice(invoice.invoice_id)} aria-label={`Ver el detalle de la factura ${invoice.consecutive_number ?? "sin consecutivo"}`} className={ghostClass}>Ver detalle</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        </>
      ) : null}
      {selectedKind === "vouchers" && voucherSources ? (
        <section>
          <h3 className="text-sm font-semibold text-text-primary">Vales de la liquidación</h3>
          {vouchers.length === 0 ? <p className="mt-1 text-sm text-text-tertiary">La liquidación no tiene vales: no hubo vales descontados en este período.</p> : null}
          {vouchers.length > 0 ? (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-full table-fixed text-left text-sm">
                <thead>
                  <tr className={tableHeaderClass}>
                    <th className={cn(headCellClass, "w-40")} scope="col">Fecha</th>
                    <th className={cn(moneyHeadClass, "w-28")} scope="col">Monto</th>
                    <th className={cn(headCellClass, "w-28")} scope="col">Estado</th>
                    <th className={cn(headCellClass, "w-28")} scope="col">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {vouchers.map((voucher) => (
                    <tr key={voucher.id} className={tableRowClass}>
                      <td className={cn(tableCellClass, "truncate")} title={formatFullDate(voucher.request_date)}>{formatFullDate(voucher.request_date)}</td>
                      <td className={moneyCellClass}>{formatMoney(voucher.amount)}</td>
                      <td className={cn(tableCellClass, "truncate")}>{voucher.status}</td>
                      <td className={cn(tableCellClass, "whitespace-nowrap")}><button type="button" onClick={() => onViewVoucher(voucher)} aria-label={`Ver el detalle del vale del ${voucher.request_date}`} className={ghostClass}>Ver detalle</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {item && item.deductions_vales < item.voucher_total ? (
            <p className="mt-2 text-sm text-text-secondary">
              {`Del total de vales, el neto de este período descuenta ${formatMoney(item.deductions_vales)}: el tope de descuentos no aplicó el resto.`}
            </p>
          ) : null}
          {item && item.pending_debt > 0 ? (
            <p className="mt-1 text-sm text-text-secondary">
              {`Queda una deuda de ${formatMoney(item.pending_debt)} originada en este período: es el sobrante de vales que el tope no alcanzó a descontar.`}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

export function PayrollClient(props: PayrollClientProps) {
  const [periods, setPeriods] = useState<PayrollPeriodRow[]>(props.initialPeriods);
  /**
   * The period TABLE is a server page (filters + page travel to the action).
   * `periods` above stays the exhaustive domain read that cadence, overlap and
   * pending-cycle rules need; it is never sliced for display.
   */
  const [periodTable, setPeriodTable] = useState<PayrollPeriodList | null>(props.initialPeriodPage);
  const [periodTableBusy, setPeriodTableBusy] = useState(false);
  const [periodTableVersion, setPeriodTableVersion] = useState(0);
  const periodTableRequestRef = useRef(0);
  const initialTablePageRef = useRef(true);
  const [selectedId, setSelectedId] = useState<string | null>(props.initialPeriods[0]?.id ?? null);
  const [detail, setDetail] = useState<PeriodDetail | null>(null);
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  // Errors of the payment dialog stay inside that dialog.
  const paymentFeedback = { setError: setPaymentError };
  // PA3: el resumen por período llega leído del servidor (agrega plata de TODA
  // la planta) y se PISA con el detalle más fresco de cada período: abrir,
  // calcular, pagar, cerrar o borrar. Es estado, no derivación, porque el
  // servidor es la única fuente de un agregado de la sede y lo único que lo
  // actualiza es una lectura suya.
  const [summaries, setSummaries] = useState<Record<string, PayrollItemTotals>>(() =>
    indexPeriodTotals(props.initialSummaries),
  );
  // Filtro de estado de la lista de períodos.
  const [statusFilter, setStatusFilter] = useState<string>("todos");
  const [periodSearch, setPeriodSearch] = useState("");
  const [periodMonth, setPeriodMonth] = useState("");
  const [periodPage, setPeriodPage] = useState(0);
  const [monthSearch, setMonthSearch] = useState("");
  const [monthPage, setMonthPage] = useState(0);
  /**
   * F11: la cadencia ELEGIDA es estado del usuario y arranca en `null` —en el
   * primer render no eligió nadie—. Lo que se ve lo resuelve el ciclo
   * pendiente (abajo, ya derivados los avisos): meter `pendingSettlements`
   * adentro de un `useState` guardaría un default que queda viejo en cuanto
   * cambia el pendiente, y `null` deja el filtro de cadencia DERIVADO de las
   * props en cada render.
   */
  const [cadenceChoice, setCadenceChoice] = useState<PeriodCadenceFilter | null>(null);
  // PA3 (consulta puntual): "pagos del mes por empleado" NO llega leído del
  // servidor. El formulario guarda lo ELEGIDO y `monthQuery` lo ÚLTIMO
  // consultado con su resultado; `null` es el estado previo a la consulta, que
  // no muestra tabla ni número alguno.
  const [monthOptions, setMonthOptions] = useState<string[]>([]);
  const [queryMonth, setQueryMonth] = useState<string>("");
  const [queryEmployeeId, setQueryEmployeeId] = useState<string>("");
  const [monthQuery, setMonthQuery] = useState<{
    month: string;
    employeeId: string;
    search: string;
    rows: PayrollMonthEmployeeRow[];
    total: number;
  } | null>(null);
  const [monthPaymentTarget, setMonthPaymentTarget] = useState<string | null>(null);
  const [monthPaymentRows, setMonthPaymentRows] = useState<PayrollItemPaymentDetail[] | null>(null);
  const [monthPaymentBusy, setMonthPaymentBusy] = useState(false);
  const [monthPaymentError, setMonthPaymentError] = useState<string | null>(null);
  // Un solo canal de ESTADO: lo que sigue siendo el caso mientras no se
  // corrija (fallo de acción o validación incompleta). Lo que acaba de pasar
  // (éxito) es EVENTO y sale por `toast`, no por estado.
  const [error, setError] = useState<string | null>(null);

  /**
   * F10 (evidencia): el piso de la nómina lo deriva el SERVIDOR —el piso de los
   * períodos compuesto con la primera factura— y viaja como prop. Acá NO se
   * recalcula: la pantalla no tiene facturas, y su propia derivación ofrecía
   * ciclos que la facturación ya desmentía. Vive en estado para poder releerlo
   * cuando los períodos cambian (`refreshPeriods`), sin recargar la página.
   * `null` = todavía no hay evidencia, y entonces lo declara esta liquidación.
   */
  const [payrollStartDate, setPayrollStartDate] = useState<string | null>(props.initialHistoryFloor);

  /**
   * T5: el anclaje DECLARADO por cadencia. Arranca con lo que el servidor leyó y
   * se PISA sólo con lo que la declaración devuelve CONFIRMADO por la base: el
   * cliente no deriva su propia versión del ancla ajustada ni de los días
   * absorbidos, así que lo que muestra es lo mismo que el servicio va a aplicar.
   */
  const [cadenceAnchors, setCadenceAnchors] = useState<PayrollCadenceAnchors>(
    props.initialCadenceAnchors,
  );
  /**
   * T5: los anclajes declarados, en la forma que consumen las reglas puras del
   * módulo. El piso global no entra acá: no es cobertura. Es la MISMA cuenta que
   * el resumen de la sede (servicio), así que el aviso del cliente y el del
   * servidor no pueden discrepar sobre qué ciclos faltan.
   */
  const declaredAnchors = declaredAnchorDays(cadenceAnchors);
  /**
   * T5 (decisión 3): las cadencias en las que el anclaje se PREGUNTA —y se
   * muestra— son las que tienen al menos un empleado ACTIVO. Sin gente de esa
   * cadencia no hay nada que liquidar y la pregunta es ruido; un legajo dado de
   * baja tampoco la sostiene (la MISMA condición de la regla 1 del aviso de
   * pendientes).
   */
  const activeCadences = payFrequencySchema.options.filter((frequency) =>
    props.initialEmployees.some(
      (employee) =>
        employee.is_active !== false && normalizePayFrequency(employee.pay_frequency) === frequency,
    ),
  );
  /** Lo que se está escribiendo en el campo de declaración de cada cadencia. */
  const [anchorDrafts, setAnchorDrafts] = useState<Partial<Record<PayFrequency, string>>>({});
  /**
   * El error de cada declaración, por cadencia. Es el MENSAJE del servicio, no
   * su código: `CADENCE_ANCHOR_*` es vocabulario interno y no se imprime en
   * pantalla (el defecto AUTH-01 fue exactamente lo contrario: mostrarle al
   * usuario un código que no puede resolver).
   */
  const [anchorErrors, setAnchorErrors] = useState<Partial<Record<PayFrequency, string>>>({});
  /** La cadencia cuya declaración está en vuelo (bloquea sólo su propio botón). */
  const [anchorBusy, setAnchorBusy] = useState<PayFrequency | null>(null);

  // F10: abrir un período NO se pregunta el rango. La única entrada al diálogo
  // es la lista de ciclos pendientes: su ciclo queda ELEGIDO y el rango se
  // DERIVA del ciclo y del arranque. `openTarget` es ese ciclo pendiente.
  const [openDialogOpen, setOpenDialogOpen] = useState(false);
  const [openTarget, setOpenTarget] = useState<PendingPayrollSettlement | null>(null);
  /**
   * La fecha desde la que la nómina OPERA, tal como la escribe quien abre la
   * PRIMERA liquidación. Es estado del diálogo (no de la instalación): sólo
   * existe mientras no haya períodos, y en cuanto el primer período se crea
   * deja de preguntarse — el arranque pasa a ser un hecho derivado.
   */
  const [openDeclaredStart, setOpenDeclaredStart] = useState<string>("");
  const [openError, setOpenError] = useState<string | null>(null);
  /** T6 (decisión 3 del dueño): la vista de nivel superior que se está mirando. */
  const [viewTab, setViewTab] = useState<PayrollViewTab>("periodos");
  // Pagos: porciones por ítem (método y monto como campos separados en tabla).
  const [portions, setPortions] = useState<Record<string, PortionDraft[]>>({});
  // Contador para claves estables de las filas de porciones (no usar el índice:
  // al quitar una fila intermedia el índice cambia y React reusaría el input equivocado).
  const portionKeyRef = useRef(0);
  /**
   * CL-2: marca de idempotencia del INTENTO de pago, por ítem.
   *
   * Se acuña cuando el intento EMPIEZA (al confirmar el pago de ese ítem) y se
   * conserva mientras el intento se reintenta: si la red se corta y el usuario
   * vuelve a oprimir Pagar, el servidor recibe la MISMA marca y devuelve el pago
   * ya registrado, en vez de pagar otra vez. Se renueva sólo cuando el intento
   * anterior terminó bien, o cuando el desglose se cierra (el siguiente intento
   * es otro distinto).
   *
   * Es un mapa por ÍTEM y no una marca sola: la identidad de la operación es
   * (ítem, marca) —el ítem es el que identifica la URL—, y así un intento fallido
   * del ítem A no le presta su marca a un pago del ítem B.
   *
   * No es por tecla ni por render: los montos y los métodos del borrador cambian
   * libremente sin tocar la marca, así que dos abonos legítimos del mismo monto
   * son dos intentos con dos marcas (dos pagos), no una repetición.
   */
  const paymentKeyRef = useRef(new Map<string, string>());
  /**
   * CL-5: marca de idempotencia del INTENTO de pago extraordinario (PA-2a).
   *
   * Una sola marca (no un mapa): el formulario escribe UN pago a la vez, así que
   * su identidad es (empleado, marca) y el registro del intento alcanza con una
   * marca mientras el diálogo está abierto. Se acuña cuando el intento EMPIEZA
   * (al confirmar) y se conserva si el intento falla: el reintento tiene que
   * llevar la misma para que el servidor reconozca la repetición en vez de
   * escribir un segundo pago extraordinario. Se suelta cuando el intento termina
   * bien y al cerrar el diálogo.
   *
   * Acá no hay tope que frene nada: el monto lo escribe el admin y NO se topa
   * (decisión del dueño, 036). Por eso la marca es la única barrera posible.
   *
   * No es por tecla ni por render: los campos del formulario (monto, motivo,
   * tipo, días) cambian libremente sin tocar la marca, así que dos pagos
   * legítimos distintos son dos intentos con dos marcas.
   */
  const extraKeyRef = useRef<string | null>(null);
  // Ajustes por empleado al calcular (bonos y otros descuentos editables).
  const [adjustments, setAdjustments] = useState<
    Record<string, Partial<Record<AdjustmentField, string>>>
  >({});
  const [adjustmentDialog, setAdjustmentDialog] = useState<{
    employeeId: string;
    field: AdjustmentMoneyField;
    value: string;
    reason: string;
  } | null>(null);
  const [adjustmentError, setAdjustmentError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [detailDialogOpen, setDetailDialogOpen] = useState(false);
  // Confirmación clásica antes de una acción destructiva (borrar borrador).
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  // Transición para los cambios de vista (detalle del periodo / vales):
  // la UI no se congela mientras la server action responde.
  const [isViewPending, startViewTransition] = useTransition();

  // PA-2a: pagos extraordinarios (nómina individual). La lista es el registro
  // visible del módulo; el formulario es el único lugar donde se escribe un
  // monto con motivo. `extraError` es ESTADO del diálogo (lo que sigue mal
  // mientras no se corrija), separado del error de la página.
  const [extras, setExtras] = useState<PayrollExtraRow[]>([]);
  const [extraDialogOpen, setExtraDialogOpen] = useState(false);
  const [extraError, setExtraError] = useState<string | null>(null);
  const [extraBusy, setExtraBusy] = useState(false);
  const [extraEmployeeId, setExtraEmployeeId] = useState("");
  const [extraKind, setExtraKind] = useState<PayrollExtraKind | "">("");
  const [extraReason, setExtraReason] = useState("");
  const [extraAmount, setExtraAmount] = useState("");
  const [extraMethodCode, setExtraMethodCode] = useState("");
  const [extraReference, setExtraReference] = useState("");
  const [extraDaysFrom, setExtraDaysFrom] = useState("");
  const [extraDaysTo, setExtraDaysTo] = useState("");

  // PA-2b: la corrección del período cerrado que se está mirando, con las dos
  // versiones ya comparadas. Es lectura del período (se recarga con el detalle)
  // y el formulario es el único lugar donde se escribe el motivo.
  const [correction, setCorrection] = useState<PayrollPeriodCorrectionResult | null>(null);
  const [correctionDialogOpen, setCorrectionDialogOpen] = useState(false);
  const [correctionReason, setCorrectionReason] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [correctionBusy, setCorrectionBusy] = useState(false);

  /**
   * F6: las fuentes de la liquidación (facturas, ajuste del mixto y vales) del
   * empleado cuyo modal está abierto. `sourcesTarget` guarda a QUIÉN y de QUÉ
   * período pertenece, para que el modal no pueda mostrar las fuentes de otro
   * empleado si el usuario cambia de período mientras carga.
   */
  const [sourcesTarget, setSourcesTarget] = useState<{ periodId: string; employeeId: string } | null>(null);
  const [invoiceSources, setInvoiceSources] = useState<Extract<PayrollSettlementSources, { kind: "invoices" }> | null>(null);
  const [voucherSources, setVoucherSources] = useState<Extract<PayrollSettlementSources, { kind: "vouchers" }> | null>(null);
  const [selectedSourceKind, setSelectedSourceKind] = useState<"invoices" | "vouchers" | null>(null);
  const [sourcesBusy, setSourcesBusy] = useState<{ invoices: boolean; vouchers: boolean }>({ invoices: false, vouchers: false });
  /** F6: detalle de la factura abierta con la lectura existente de facturación. */
  const [invoiceTargetId, setInvoiceTargetId] = useState<string | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceDetail | null>(null);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  /** F6: detalle del vale abierto con la lectura existente de vales. */
  const [voucherTargetId, setVoucherTargetId] = useState<string | null>(null);
  const [voucherDetail, setVoucherDetail] = useState<VoucherRequestRow | null>(null);
  const [voucherBusy, setVoucherBusy] = useState(false);

  // Los pagos extraordinarios no llegan por props (la página los arma para los
  // períodos): se leen al montar. Sólo el admin tiene la superficie, así que el
  // efecto no dispara para el empleado.
  useEffect(() => {
    if (!props.canAdmin) return;
    let active = true;
    void listPayrollExtrasAction().then((result) => {
      if (!active) return;
      if (result.success) setExtras(result.data);
      else setError(`${result.code}: ${result.message}`);
    });
    return () => {
      active = false;
    };
  }, [props.canAdmin]);

  useEffect(() => {
    if (!props.canAdmin) return;
    void listPayrollMonthOptionsAction().then((result) => {
      if (result.success) setMonthOptions(result.data);
      else setError(`${result.code}: ${result.message}`);
    });
  }, [props.canAdmin]);

  // Filas del borrador: la planta activa más los empleados ya calculados que
  // hayan quedado inactivos después del cálculo (no se pierden al recalcular).
  const itemByEmployee = new Map((detail?.items ?? []).map((item) => [item.employee_id, item]));
  const selectedPeriodFrequency = periods.find((row) => row.id === selectedId)?.frequency ?? null;
  const activeEmployeeIds = props.initialEmployees
    .filter(
      (row) =>
        row.is_active &&
        !periodExcludesEmployeeByCadence({
          employeeFrequency: row.pay_frequency,
          periodFrequency: selectedPeriodFrequency,
        }),
    )
    .map((row) => row.id);
  const draftEmployeeIds = [
    ...activeEmployeeIds,
    ...(detail?.items ?? [])
      .map((item) => item.employee_id)
      .filter((id) => !activeEmployeeIds.includes(id)),
  ];
  const draftRows: DraftRow[] = draftEmployeeIds.map((employeeId) => ({
    employeeId,
    item: itemByEmployee.get(employeeId) ?? null,
  }));

  function show<T>(
    result: ActionResult<T>,
    okText?: string,
    setFailure?: (message: string) => void,
  ): result is { success: true; data: T } {
    if (!result.success) {
      // El fallo es ESTADO: un modal lo muestra adentro; la página, arriba.
      if (setFailure) setFailure(result.message);
      else setError(`${result.code}: ${result.message}`);
      return false;
    }
    if (okText) {
      // El éxito de una acción es EVENTO: acaba de pasar y no tiene que
      // quedarse en pantalla compitiendo con lo que sí importa. Antes era un
      // <p role="status"> que persistía hasta la siguiente acción. El texto es
      // el mismo.
      toast.success(okText);
    }
    return true;
  }

  /**
   * Valor vigente de un ajuste: lo editado por el usuario o, si todavía no lo
   * tocó, el monto ya calculado del ítem (así la tabla "viene" con lo
   * calculado y recalcular no borra los ajustes previos).
   */
  function adjustmentValue(employeeId: string, field: AdjustmentMoneyField): string {
    const edited = adjustments[employeeId]?.[field];
    if (edited !== undefined) return edited;
    const item = itemByEmployee.get(employeeId);
    if (!item) return "";
    return copInputDigits(field === "bonuses" ? item.bonuses : item.other_discounts);
  }

  /**
   * F8: motivo vigente de un ajuste. Igual que los montos, si el admin todavía
   * no lo tocó se muestra el motivo ya persistido del ítem (así recalcular no
   * borra el escrito antes).
   */
  function adjustmentReasonValue(employeeId: string): string {
    const edited = adjustments[employeeId]?.reason;
    if (edited !== undefined) return edited;
    return itemByEmployee.get(employeeId)?.adjustment_reason ?? "";
  }

  function updateAdjustment(employeeId: string, field: AdjustmentField, value: string) {
    setAdjustments((prev) => ({
      ...prev,
      [employeeId]: { ...prev[employeeId], [field]: value },
    }));
  }

  function openAdjustmentDialog(employeeId: string, field: AdjustmentMoneyField) {
    setAdjustmentError(null);
    setAdjustmentDialog({
      employeeId,
      field,
      value: adjustmentValue(employeeId, field),
      reason: adjustmentReasonValue(employeeId),
    });
  }

  function saveAdjustmentDialog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!adjustmentDialog) return;
    const current = toNumber(adjustmentValue(adjustmentDialog.employeeId, adjustmentDialog.field)) ?? 0;
    const next = toNumber(adjustmentDialog.value) ?? 0;
    if (next !== current && !adjustmentDialog.reason.trim()) {
      setAdjustmentError("Escriba el motivo del cambio.");
      return;
    }
    updateAdjustment(adjustmentDialog.employeeId, adjustmentDialog.field, adjustmentDialog.value);
    updateAdjustment(adjustmentDialog.employeeId, "reason", adjustmentDialog.reason);
    setAdjustmentDialog(null);
  }

  async function loadPeriodTable(page = periodPage) {
    const request = periodTableRequestRef.current + 1;
    periodTableRequestRef.current = request;
    setPeriodTableBusy(true);
    const result = await listPayrollPeriodsPageAction({
      page,
      limit: 10,
      status: statusFilter === "todos" ? "" : statusFilter,
      frequency: periodCadenceParam,
      month: periodMonth,
      search: periodSearch,
    });
    if (periodTableRequestRef.current !== request) return;
    setPeriodTableBusy(false);
    if (result.success) setPeriodTable(result.data);
    else show(result);
  }

  async function refreshPeriods(select?: string) {
    // El PISO se relee ANTES de que los períodos cambien de estado: el aviso y
    // el diálogo se derivan de los dos en el mismo render, así que un piso viejo
    // con períodos nuevos —nulo en la primera apertura— mostraría por un viaje
    // de red ciclos anteriores a la evidencia. Las dos lecturas van primero y
    // los dos estados se fijan después, en el mismo paso: no hay ventana en la
    // que la pantalla tenga períodos y un piso que no les corresponde.
    // Si esta lectura falla, el piso NO se olvida: queda el último bueno —el que
    // el servidor entregó al cargar la página— y los períodos sí se aceptan, así
    // que la pantalla nunca cae a `null` ni pierde un período recién creado.
    let floor: ActionResult<string | null> | null = null;
    if (props.canAdmin) {
      floor = (await getPayrollStartDateAction()) as ActionResult<string | null>;
    }
    const result = (await listPeriodsAction()) as ActionResult<PayrollPeriodRow[]>;
    if (!result.success) return;
    if (floor !== null && floor.success) setPayrollStartDate(floor.data);
    setPeriods(result.data);
    setPeriodTableVersion((version) => version + 1);
    if (select) setSelectedId(select);
    else if (!selectedId && result.data[0]) setSelectedId(result.data[0].id);
  }

  /**
   * Acepta el detalle MÁS FRESCO de un período. Es la única lectura de nómina
   * que vuelve de una acción, así que es la que pisa el resumen del período: sin
   * esto, el monto que el admin acaba de pagar (o recalcular) seguiría
   * mostrándose viejo en la lista hasta recargar.
   */
  function acceptDetail(next: PeriodDetail) {
    setDetail(next);
    setSummaries((prev) => ({ ...prev, [next.period.id]: summarizePayrollItems(next.items) }));
  }

  // Inventory-style cancel: closing the dialog always resets its state.
  function closeDetail() {
    setDetail(null);
    setDetailTargetId(null);
    setAdjustments({});
    setPortions({});
    // CL-2: cerrar el desglose abandona los intentos de pago pendientes; el
    // próximo acuña marcas nuevas. Si un intento falló y se reabre el desglose
    // para OTRO pago, ese pago no puede quedar pegado a la marca abandonada.
    paymentKeyRef.current.clear();
    setDetailDialogOpen(false);
    setCorrection(null);
    closeCorrectionDialog();
    // F6: cerrar la liquidación cierra también su modal de facturas y vales.
    closeSettlementSources();
  }

  /**
   * PA-2b: la corrección del período (o `null`). Se lee SIEMPRE al cargar el
   * detalle: si no, la pantalla mostraría la corrección del período anterior.
   */
  async function loadCorrection(id: string) {
    const result = (await getPayrollPeriodCorrectionAction(
      id,
    )) as ActionResult<PayrollPeriodCorrectionResult | null>;
    if (result.success) setCorrection(result.data);
    else setError(`${result.code}: ${result.message}`);
  }

  function loadDetail(id: string) {
    setSelectedId(id);    startViewTransition(async () => {
      const result = (await getPeriodDetailAction(id)) as ActionResult<PeriodDetail>;
      if (show(result)) {
        acceptDetail(result.data);
        setDetailDialogOpen(true);
      }
      // Sólo el admin tiene la superficie de la corrección (es nómina de la
      // sede); para el empleado se limpia para no dejar la del período previo.
      if (props.canAdmin) await loadCorrection(id);
      else setCorrection(null);
    });
  }

  /**
   * F10: abre el diálogo en el ciclo pendiente MÁS ATRASADO. La lista de
   * pendientes ya viene ordenada así (lo más vencido primero), y si está vacía
   * el diálogo lo dice: no hay rango que elegir ni período que abrir.
   */
  function openPeriodDialog() {
    setOpenError(null);
    setOpenTarget(pendingSettlements[0] ?? null);
    setOpenDeclaredStart("");
    setOpenDialogOpen(true);
  }

  /**
   * F9/F10: abre el diálogo ya POSICIONADO en el ciclo que el aviso acaba de
   * nombrar. Es la única entrada: el ciclo queda elegido y su rango se deriva
   * (completo, o recortado al arranque de la nómina).
   */
  function openPendingSettlement(entry: PendingPayrollSettlement) {
    setOpenError(null);
    setOpenTarget(entry);
    // La fecha declarada es del CICLO elegido: al cambiar de ciclo, la que se
    // había escrito ya no aplica (el campo está acotado al nuevo ciclo).
    setOpenDeclaredStart("");
    setOpenDialogOpen(true);
  }

  /**
   * T5: declara el anclaje de UNA cadencia («hasta qué día se pagaron los
   * sueldos de este grupo»).
   *
   * El éxito PISA el anclaje local con lo que la base CONFIRMÓ —el ancla
   * ajustada al sábado y los días absorbidos, que son los que la pantalla
   * muestra—: el cliente no re-deriva la regla. El error que se muestra es el
   * MENSAJE del servicio y nunca su código: `CADENCE_ANCHOR_*` es vocabulario
   * interno, no algo que el admin pueda resolver.
   */
  async function declareCadenceAnchor(event: FormEvent, frequency: PayFrequency) {
    event.preventDefault();
    setAnchorBusy(frequency);
    const result = (await setPayrollCadenceAnchorAction({
      frequency,
      paid_through: (anchorDrafts[frequency] ?? "").trim(),
    })) as ActionResult<PayrollCadenceAnchorConfirmed>;
    setAnchorBusy(null);
    if (!result.success) {
      setAnchorErrors((prev) => ({ ...prev, [frequency]: result.message }));
      return;
    }
    setCadenceAnchors((prev) => ({
      ...prev,
      [frequency]: {
        paidThrough: result.data.paidThrough,
        anchor: result.data.anchor,
        absorbedFrom: result.data.absorbedFrom,
        absorbedDays: result.data.absorbedDays,
      },
    }));
    setAnchorDrafts((prev) => {
      const next = { ...prev };
      delete next[frequency];
      return next;
    });
    setAnchorErrors((prev) => {
      const next = { ...prev };
      delete next[frequency];
      return next;
    });
    // EVENTO: la declaración quedó guardada. El aviso de ciclos pendientes y la
    // apertura ya leen el anclaje nuevo en este mismo render.
    toast.success(
      `Anclaje ${periodCadenceLabel(frequency)} declarado: cubre hasta el ${formatFullDate(result.data.anchor)}.`,
    );
  }

  async function handleOpen(event: FormEvent) {
    event.preventDefault();
    if (openTarget === null) {
      setOpenError("No hay ciclos cerrados sin liquidar: no hay período que abrir.");
      return;
    }
    if (!startDate || !endDate) {
      // F10: el rango no sale cuando el CICLO no se puede abrir, y el motivo lo
      // dice el MISMO validador del servicio (`resolveOpenPayrollRange`): sin
      // ciclos que elegir no es lo que impide abrir, así que decirlo sería
      // mentir sobre la causa.
      setOpenError(
        // Guarda defensiva: con un ciclo elegido el rango SIEMPRE sale del
        // validador, así que esta rama no debería dispararse — queda como el
        // invariante, con la copia de siempre.
        openResolution === null || openResolution.ok
          ? "Indique el rango del período."
          : openPayrollRejectionMessage(openResolution.reason, {
              payrollStartDate,
              cycle: openCycle,
              // T5: el ancla de la cadencia elegida, para que el rechazo por
              // cobertura nombre la fecha declarada —el MISMO texto que el
              // servicio responde si el envío llegara igual.
              anchor: declaredAnchors[openTarget.frequency] ?? null,
            }),
      );
      return;
    }
    if (endDate < startDate) {
      setOpenError("La fecha final no puede ser anterior a la inicial.");
      return;
    }
    // F10: la guarda de apertura repite las DOS verdades del servidor sobre el
    // ciclo elegido, con las MISMAS funciones puras que el aviso y el servicio:
    // no se abre un ciclo ANTERIOR al arranque de la nómina
    // (`isRangeBeforePayrollStart`, la regla única del arranque) y no se abre uno
    // que YA tiene su liquidación (`isPayrollCycleSettled`). El rango del primer
    // ciclo —recortado al arranque— sale de `resolveOpenPayrollRange`, el mismo
    // validador que el servicio aplica antes del INSERT; la autoridad final
    // sigue siendo el servidor, que decide sobre lo que el cliente no ve.
    if (isRangeBeforePayrollStart({ payrollStartDate, startDate, endDate })) {
      setOpenError(
        `Este ciclo cierra antes del ${payrollStartDate}, el día del primer período: la nómina de la instalación arranca ese día y nada anterior existe para el sistema.`,
      );
      return;
    }
    const collision = findOverlappingPeriod(periods, startDate, endDate, openTarget.frequency);
    if (collision) {
      // F10: el remedio que el diálogo REALMENTE deja es elegir otro ciclo —no
      // hay fechas que ajustar ni cadencia que elegir: el rango sale del ciclo
      // elegido—. Y en la primera liquidación tampoco sería el día declarado lo
      // que arreglara esto: el solape exige un período registrado, así que en ese
      // caso el campo ni siquiera está a la vista.
      setOpenError(
        `El rango se solapa con ${formatPeriodLabel(collision)} (${collision.status}). Elija otro ciclo.`,
      );
      return;
    }
    const settledCycle = isPayrollCycleSettled({
      periods,
      frequency: openTarget.frequency,
      cycle: { start_date: startDate, end_date: endDate },
    });
    if (settledCycle) {
      setOpenError(
        "Este ciclo ya tiene su liquidación para la cadencia elegida (o lo cubre un período heredado sin cadencia, que pagó a todo el plantel). Elija otro ciclo.",
      );
      return;
    }
    setOpenError(null);
    setBusy(true);
    // F10: el cuerpo lleva la CADENCIA del ciclo pendiente y su CIERRE. No hay
    // fechas en el envío: el rango (y su recorte) lo deriva el servidor. La
    // ÚNICA fecha que viaja es la que declara la PRIMERA liquidación —con
    // períodos ya no se manda, porque el arranque lo dan ellos—. `declaredStartDate`
    // ya es el valor EFECTIVO: si nadie escribió, es el inicio del ciclo elegido
    // (`declaredStartForFirstLiquidation`), la misma verdad que muestra el campo.
    const result = (await openPayrollPeriodAction({
      frequency: openTarget.frequency,
      cycle_end_date: openTarget.end_date,
      ...(declaredStartDate ? { declared_start_date: declaredStartDate } : {}),
    })) as ActionResult<PayrollPeriodRow>;
    if (!result.success) {
      setBusy(false);
      // El MENSAJE, no el código: el código es vocabulario interno del servicio y
      // el mensaje ya nombra el remedio que existe. Por acá llega el rechazo por
      // anclaje (`covered-by-anchor`), y un «VALIDATION: …» no le dice nada a
      // quien lo lee.
      setOpenError(result.message);
      return;
    }
    const created = result.data;
    setOpenTarget(null);
    setOpenDialogOpen(false);
    await refreshPeriods(created.id);

    // Calcular de inmediato el período recién creado: así el borrador "viene"
    // calculado y el usuario no tiene que apretar "Recalcular".
    //
    // ATENCIÓN — efecto lateral real: `calculatePayroll` marca como
    // `descontada` los vales pendientes/aprobados del rango y escribe
    // auditoría. Por eso este cálculo se dispara SOLO al crear un período
    // nuevo; NUNCA al abrir uno existente (eso movería vales sin que nadie lo
    // pida). Crear un período, por lo tanto, descuenta vales sin intervención
    // adicional del usuario.
    const calculated = (await calculatePayrollAction(created.id, {
      adjustments: [],
    })) as ActionResult<PeriodDetail>;
    setBusy(false);
    if (calculated.success) {
      acceptDetail(calculated.data);
      setDetailDialogOpen(true);
      // EVENTO: el período recién abierto y calculado. Es la única salida de
      // éxito que no pasa por `show()` porque este flujo tiene dos desenlaces.
      toast.success("Periodo abierto y calculado.");
      return;
    }
    // Si el cálculo falla, el período igual quedó creado en borrador: se
    // muestra su detalle vacío para poder recalcular a mano. ESTADO: el
    // problema sigue ahí hasta que el usuario recalcule.
    setError(`Periodo abierto, pero el cálculo falló — ${calculated.code}: ${calculated.message}`);
    await loadDetail(created.id);
  }

  // Cerrar el modal de apertura siempre limpia su estado (mismo criterio que closeDetail).
  function closeOpenDialog() {
    setOpenTarget(null);
    setOpenDeclaredStart("");
    setOpenError(null);
    setOpenDialogOpen(false);
  }

  /**
   * Recalcula el borrador enviando el ajuste vigente de cada fila. Se envían
   * todas las filas (no solo las modificadas) porque el backend parte de cero
   * por empleado: omitir una fila borraría su bono/descuento previo.
   */
  async function handleRecalculate() {
    if (!selectedId) return;
    // F8: el motivo es obligatorio cuando la fila lleva un bono o un descuento.
    // Se rechaza acá con el canal de error que el módulo ya usa (el Alert de la
    // página), nombrando al empleado, para que el admin no mande un envío que el
    // servicio va a rechazar igual. La guarda de verdad es la del servicio: esto
    // es sólo la respuesta inmediata en pantalla.
    const missingReason = draftRows.find((row) => {
      const hasAdjustment =
        (toNumber(adjustmentValue(row.employeeId, "bonuses")) ?? 0) !== 0 ||
        (toNumber(adjustmentValue(row.employeeId, "others")) ?? 0) !== 0;
      return hasAdjustment && adjustmentReasonValue(row.employeeId).trim() === "";
    });
    if (missingReason) {
      setError(
        `Falta el motivo del ajuste de ${employeeName(missingReason.employeeId)}: escriba por qué se carga el bono o el descuento.`,
      );
      return;
    }
    const list = draftRows.map((row) => {
      const reason = adjustmentReasonValue(row.employeeId).trim();
      return {
        employee_id: row.employeeId,
        bonuses: toNumber(adjustmentValue(row.employeeId, "bonuses")) ?? 0,
        other_discounts: toNumber(adjustmentValue(row.employeeId, "others")) ?? 0,
        // Un motivo sin ajuste se envía como null: el servicio lo descarta y la
        // columna queda NULL («sin ajuste manual»), nunca un motivo suelto.
        adjustment_reason: reason === "" ? null : reason,
      };
    });
    setBusy(true);
    const result = (await calculatePayrollAction(selectedId, {
      adjustments: list,
    })) as ActionResult<PeriodDetail>;
    setBusy(false);
    if (show(result, "Borrador recalculado: vales pendientes/aprobados quedaron descontados.")) {
      acceptDetail(result.data);
    }
  }

  /** Filas de porción vigentes de un ítem. */
  function itemPortions(itemId: string): PortionDraft[] {
    return portions[itemId] ?? [];
  }

  /**
   * Crea una fila de porción con el primer método aún no usado y, si hay saldo,
   * prellena el monto con lo que falta por pagar (el usuario solo confirma).
   */
  function createPortion(item: DetailItem, rows: PortionDraft[]): PortionDraft {
    const used = new Set(rows.map((row) => row.method_code));
    const free = props.methods.find((row) => !used.has(row.code))?.code ?? "";
    const filled = rows.reduce((acc, row) => acc + (toNumber(row.amount) ?? 0), 0);
    const remaining = Math.max(0, item.remaining - filled);
    portionKeyRef.current += 1;
    return {
      key: `portion-${portionKeyRef.current}`,
      method_code: free,
      amount: remaining > 0 ? copInputDigits(remaining) : "",
    };
  }

  function addPortion(item: DetailItem) {
    const row = createPortion(item, itemPortions(item.id));
    setPortions((prev) => ({ ...prev, [item.id]: [...(prev[item.id] ?? []), row] }));
  }

  function removePortion(itemId: string, key: string) {
    setPortions((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] ?? []).filter((row) => row.key !== key),
    }));
  }

  function changePortion(
    itemId: string,
    key: string,
    patch: Partial<Pick<PortionDraft, "method_code" | "amount">>,
  ) {
    setPortions((prev) => ({
      ...prev,
      [itemId]: (prev[itemId] ?? []).map((row) => (row.key === key ? { ...row, ...patch } : row)),
    }));
  }

  /** Rellena la primera porción vacía con el saldo que falta (patrón de facturas). */
  function totalizePortions(item: DetailItem) {
    setPortions((prev) => {
      const rows = prev[item.id] ?? [];
      const index = rows.findIndex((row) => row.amount.trim() === "");
      if (index === -1) return prev;
      const filled = rows.reduce((acc, row) => acc + (toNumber(row.amount) ?? 0), 0);
      const remaining = Math.max(0, item.remaining - filled);
      if (remaining <= 0) return prev;
      return {
        ...prev,
        [item.id]: rows.map((row, i) => (i === index ? { ...row, amount: copInputDigits(remaining) } : row)),
      };
    });
  }

  /** Abre el desglose de un ítem y deja una porción lista con el saldo pendiente. */
  function openItemDetail(item: DetailItem) {
    setPaymentError(null);
    setDetailTargetId(item.id);
    if (!props.canPay || item.remaining <= 0) return;
    if (itemPortions(item.id).length > 0) return;
    const row = createPortion(item, []);
    setPortions((prev) => (prev[item.id]?.length ? prev : { ...prev, [item.id]: [row] }));
  }

  /**
   * F6: abre el modal "Ver facturas y vales" de la liquidación de un empleado.
   * El empleado logueado solo puede abrir la suya (el alcance por fila lo aplica
   * la action, igual que el detalle del período).
   */
  function openSettlementSources(periodId: string, employeeId: string) {
    setSourcesTarget({ periodId, employeeId });
    setInvoiceSources(null);
    setVoucherSources(null);
    setSelectedSourceKind(null);
    setSourcesBusy({ invoices: false, vouchers: false });
    setInvoiceTargetId(null);
    setInvoiceDetail(null);
    setVoucherTargetId(null);
    setVoucherDetail(null);
  }

  /** Carga una sola fuente a pedido; la otra no se consulta. */
  async function toggleSettlementSourceKind(kind: "invoices" | "vouchers") {
    if (selectedSourceKind === kind) {
      setSelectedSourceKind(null);
      return;
    }
    setSelectedSourceKind(kind);
    const loaded = kind === "invoices" ? invoiceSources : voucherSources;
    if (!sourcesTarget || loaded !== null || sourcesBusy[kind]) return;
    setSourcesBusy((current) => ({ ...current, [kind]: true }));
    const result = (await getPayrollSettlementSourcesAction(
      sourcesTarget.periodId,
      sourcesTarget.employeeId,
      kind,
    )) as ActionResult<PayrollSettlementSources>;
    setSourcesBusy((current) => ({ ...current, [kind]: false }));
    if (!show(result)) return;
    if (result.data.kind === "invoices") setInvoiceSources(result.data);
    else setVoucherSources(result.data);
  }

  function closeSettlementSources() {
    setSourcesTarget(null);
    setInvoiceSources(null);
    setVoucherSources(null);
    setSelectedSourceKind(null);
    setSourcesBusy({ invoices: false, vouchers: false });
    setInvoiceTargetId(null);
    setInvoiceDetail(null);
    setVoucherTargetId(null);
    setVoucherDetail(null);
  }

  /**
   * F6: detalle de una factura con la lectura EXISTENTE de facturación
   * (`getInvoiceAction`): no se duplica la consulta ni el alcance por sede.
   */
  async function openInvoiceDetail(invoiceId: string) {
    setInvoiceTargetId(invoiceId);
    setInvoiceDetail(null);
    setInvoiceBusy(true);
    const result = (await getInvoiceAction(invoiceId)) as ActionResult<InvoiceDetail>;
    setInvoiceBusy(false);
    if (show(result)) setInvoiceDetail(result.data);
  }

  /**
   * F6: detalle de un vale con la lectura EXISTENTE de vales
   * (`listVouchersAction`): se filtra por el mismo empleado y la MISMA fecha de
   * solicitud del vale de la liquidación, y se elige la fila por id.
   */
  async function openVoucherDetail(voucher: PayrollSettlementVoucher) {
    setVoucherTargetId(voucher.id);
    setVoucherDetail(null);
    setVoucherBusy(true);
    const result = (await listVouchersAction({
      employee_id: sourcesTarget?.employeeId,
      request_date: voucher.request_date,
      limit: 200,
    })) as ActionResult<VoucherRequestRow[]>;
    setVoucherBusy(false);
    if (show(result)) setVoucherDetail(result.data.find((row) => row.id === voucher.id) ?? null);
  }

  async function handlePay(item: DetailItem) {
    const rows = itemPortions(item.id);
    if (rows.length === 0) {
      paymentFeedback.setError("Agregue al menos una porción de pago.");
      return;
    }
    const parts: Array<{ method_code: string; amount: number }> = [];
    for (const row of rows) {
      const amount = toNumber(row.amount);
      if (!row.method_code.trim() || amount === null || amount <= 0) {
        paymentFeedback.setError("Complete el método y un monto mayor a 0 en cada porción.");
        return;
      }
      parts.push({ method_code: row.method_code.trim(), amount });
    }
    // El backend permite pago parcial: solo se rechaza pasarse del saldo
    // pendiente (misma regla OVERPAID que `assertNoOverpay`).
    const total = parts.reduce((acc, part) => acc + part.amount, 0);
    if (total - item.remaining > 0.009) {
      setPaymentError(
        `Las porciones (${formatMoney(total)}) superan el saldo pendiente (${formatMoney(item.remaining)}).`,
      );
      return;
    }
    setPaymentError(null);
    setBusy(true);
    // CL-2: la marca del INTENTO. Se acuña al empezar y se conserva si el
    // intento falla (el reintento tiene que llevar la misma para que el
    // servidor reconozca la repetición en vez de pagar dos veces). `crypto`
    // existe en el navegador (contexto seguro) y en el runtime de Node: no
    // hace falta ninguna dependencia nueva.
    const paymentKey = paymentKeyRef.current.get(item.id) ?? crypto.randomUUID();
    paymentKeyRef.current.set(item.id, paymentKey);
    const result = (await payPayrollItemAction(item.id, {
      idempotency_key: paymentKey,
      portions: parts,
    })) as ActionResult<{ paid: number; remaining: number }>;
    setBusy(false);
    if (show(result, "Pago registrado.", setPaymentError)) {
      // El intento TERMINÓ bien: el próximo pago de este ítem es OTRO intento y
      // merece otra marca (si no, devolvería este mismo pago).
      paymentKeyRef.current.delete(item.id);
      setPortions((prev) => ({ ...prev, [item.id]: [] }));
      if (selectedId) await loadDetail(selectedId);
    }
  }

  /** PA-2a: recarga el registro visible de pagos extraordinarios. */
  async function loadExtras() {
    const result = (await listPayrollExtrasAction()) as ActionResult<PayrollExtraRow[]>;
    if (show(result)) setExtras(result.data);
  }

  function closeExtraDialog() {
    setExtraDialogOpen(false);
    setExtraError(null);
    setExtraEmployeeId("");
    setExtraKind("");
    setExtraReason("");
    setExtraAmount("");
    setExtraMethodCode("");
    setExtraReference("");
    setExtraDaysFrom("");
    setExtraDaysTo("");
    // CL-5: cerrar el diálogo abandona el intento de pago extraordinario; el
    // próximo pago es otro intento y acuña su propia marca. Si el intento
    // anterior falló y se reabre para pagar OTRA cosa, ese pago no puede quedar
    // pegado a la marca abandonada.
    extraKeyRef.current = null;
  }

  /**
   * PA-2a: registra un pago extraordinario. El monto se escribe libre (la guía
   * se muestra, no se aplica); el motivo es obligatorio. La validación de acá
   * es la misma del esquema del servidor, para no ir y volver con un error.
   */
  async function handlePayExtra(event: FormEvent) {
    event.preventDefault();
    setExtraError(null);
    const amount = toNumber(extraAmount);
    if (!extraEmployeeId) {
      setExtraError("Elija el empleado.");
      return;
    }
    if (!extraKind) {
      setExtraError("Elija el tipo de caso extraordinario.");
      return;
    }
    if (!extraReason.trim()) {
      setExtraError("El motivo del pago es obligatorio.");
      return;
    }
    if (amount === null || amount <= 0) {
      setExtraError("El monto debe ser mayor a 0.");
      return;
    }
    if (!extraMethodCode) {
      setExtraError("Elija el método de pago.");
      return;
    }
    if (Boolean(extraDaysFrom) !== Boolean(extraDaysTo)) {
      setExtraError("Indique las dos fechas de los días liquidados, o ninguna.");
      return;
    }
    if (extraDaysFrom && extraDaysTo && extraDaysTo < extraDaysFrom) {
      setExtraError("La fecha final no puede ser anterior a la inicial.");
      return;
    }

    setExtraBusy(true);
    // CL-5: la marca del INTENTO. Se acuña al empezar y se conserva si el
    // intento falla (el reintento tiene que llevar la misma para que el servidor
    // reconozca la repetición en vez de escribir un segundo pago extraordinario).
    // `crypto` existe en el navegador (contexto seguro) y en el runtime de Node:
    // no hace falta ninguna dependencia nueva.
    const extraKey = extraKeyRef.current ?? crypto.randomUUID();
    extraKeyRef.current = extraKey;
    const result = (await payPayrollExtraAction({
      idempotency_key: extraKey,
      employee_id: extraEmployeeId,
      amount,
      method_code: extraMethodCode,
      reference: extraReference.trim() || null,
      reason: extraReason.trim(),
      kind: extraKind,
      days_from: extraDaysFrom || null,
      days_to: extraDaysTo || null,
    })) as ActionResult<PayrollExtraRow>;
    setExtraBusy(false);
    if (show(result, "Pago extraordinario registrado.")) {
      // El intento TERMINÓ bien: el próximo pago es OTRO intento y merece otra
      // marca (si no, devolvería este mismo pago). `closeExtraDialog` la suelta.
      closeExtraDialog();
      await loadExtras();
      await refreshPayrollMonthAfterExtra({
        extra: result.data,
        monthQuery,
        page: monthPage,
        pageSize: MONTH_PAGE_SIZE,
        loadRows: listPayrollMonthRowsAction,
        loadOptions: listPayrollMonthOptionsAction,
        show,
        setMonthQuery,
        setMonthOptions,
      });
    }
  }

  async function handleClose() {
    if (!selectedId) return;
    setBusy(true);
    const result = (await closePayrollPeriodAction(selectedId)) as ActionResult<PayrollPeriodRow>;
    setBusy(false);
    if (show(result, "Periodo cerrado.")) {
      await refreshPeriods(selectedId);
      await loadDetail(selectedId);
    }
  }

  function closeCorrectionDialog() {
    setCorrectionDialogOpen(false);
    setCorrectionReason("");
    setCorrectionError(null);
  }

  /**
   * PA-2b: corrige el período CERRADO. Recalcula con las reglas vigentes y
   * guarda las dos versiones con el motivo obligatorio. NO mueve dinero: acá no
   * hay pago, descuento ni ajuste; la diferencia se muestra y se salda a mano
   * con un pago extraordinario. La liquidación firmada no se reabre.
   */
  async function handleCorrectPeriod(event: FormEvent) {
    event.preventDefault();
    if (!selectedId) return;
    if (!correctionReason.trim()) {
      setCorrectionError("El motivo de la corrección es obligatorio.");
      return;
    }
    setCorrectionBusy(true);
    const result = (await correctPayrollPeriodAction(selectedId, {
      reason: correctionReason,
    })) as ActionResult<PayrollPeriodCorrectionResult>;
    setCorrectionBusy(false);
    if (
      show(result, "Período corregido. La corrección queda registrada y no mueve dinero.", setCorrectionError)
    ) {
      closeCorrectionDialog();
      // La corrección no cambia la liquidación firmada: se recarga igual para
      // que la pantalla lea el estado del servidor y no una copia.
      await loadDetail(selectedId);
    }
  }

  /**
   * Borra el borrador seleccionado tras la confirmación clásica. El backend
   * rechaza períodos cerrados y arrastra ítems/pagos; los vales descontados
   * vuelven a su estado previo. Al terminar se refresca la lista y se cierra
   * el detalle (el período ya no existe).
   */
  async function handleDelete() {
    if (!selectedId) return;
    setBusy(true);
    const result = (await deletePayrollPeriodAction(selectedId)) as ActionResult<{ id: string }>;
    setBusy(false);
    if (show(result, "Borrador borrado.")) {
      setConfirmDeleteOpen(false);
      const removed = periods.find((row) => row.id === selectedId) ?? null;
      closeDetail();
      setSelectedId(null);
      // El período borrado sale también del resumen: si quedara, la vista
      // seguiría mostrando plata de un período que ya no existe (y cuyos pagos
      // se devolvieron).
      if (removed) {
        setSummaries((prev) => {
          const rest = { ...prev };
          delete rest[removed.id];
          return rest;
        });
      }
      await refreshPeriods();
    }
  }


  const selected = periods.find((row) => row.id === selectedId) ?? null;
  // Ítem cuyo desglose se muestra en el modal de detalle. Se resuelve contra el
  // detalle vigente para que un pago o recálculo refresque sus montos.
  const detailTarget = detailTargetId
    ? detail?.items.find((item) => item.id === detailTargetId) ?? null
    : null;

  // F10: el ciclo pendiente elegido y SU RANGO. El rango no se escribe ni se
  // elige: sale del ÚNICO validador de la forma del período
  // (`resolveOpenPayrollRange`), el mismo que el servicio aplica antes del
  // INSERT —un ciclo COMPLETO de la cadencia, o el PRIMER ciclo recortado al
  // arranque de la nómina—. `openResolution` es `null` sólo mientras el
  // diálogo no eligió nada; `startDate`/`endDate` alimentan la guarda en vivo,
  // el texto del diálogo y el envío.
  //
  // La PRIMERA liquidación (sin períodos) es la única que declara el arranque:
  // entonces lo que se escribió manda, y el resto de la vida del módulo manda
  // el derivado. Con historial, `declaredStartDate` viaja en `null` a propósito.
  const primeraLiquidacion = periods.length === 0;
  const openCycle = openTarget
    ? payrollCycleRange({ frequency: openTarget.frequency, cycleEndDate: openTarget.end_date })
    : null;
  // F10: el día declarado EFECTIVO. En la primera liquidación, si no se escribió
  // nada, es el inicio del ciclo ofrecido CLAMPADO AL PISO —la fecha no se
  // pregunta porque el ciclo ya está elegido—; lo escrito la pisa. Una sola
  // definición, en `schemas.ts`: el estado vacío significa «usa el default de
  // este ciclo».
  //
  // El campo de la fecha está ACOTADO por el MAYOR de dos días: el inicio del
  // ciclo elegido (el recorte sólo existe dentro de él) y el PISO por EVIDENCIA
  // (`payrollStartDate`, el que el servidor ya resolvió y el mismo que muestra
  // el aviso). Con piso, el `min` y el default caen en él, así que el diálogo
  // y el aviso dicen el MISMO primer día pagable; sin piso (instalación nueva)
  // la cota sigue siendo el inicio del ciclo, exactamente como hoy.
  const cycleStartDate = openCycle?.start_date ?? "";
  const declaredMin =
    payrollStartDate !== null && payrollStartDate > cycleStartDate
      ? payrollStartDate
      : cycleStartDate;
  const declaredStartDate = primeraLiquidacion
    ? declaredStartForFirstLiquidation({
        typed: openDeclaredStart,
        cycleStartDate: declaredMin,
      })
    : "";
  // El tope del campo NO cambia: el cierre del ciclo elegido, acotado a hoy.
  const declaredMax = openCycle
    ? [openCycle.end_date, bogotaDay()].sort()[0]
    : "";
  // Anclaje por cadencia (T5): la MISMA regla y el MISMO anclaje declarado que el
  // servicio aplica antes del INSERT. Un ciclo que cierra en o antes del ancla ya
  // está pagado y no se abre; uno que la contiene se abre recortado a
  // `ancla + 1`, que es el mismo rango que el aviso reporta. El PISO no entra
  // acá: el piso dice desde cuándo HAY historia, no hasta cuándo se pagó.
  const openResolution =
    openTarget === null
      ? null
      : resolveOpenPayrollRange({
          frequency: openTarget.frequency,
          cycleEndDate: openTarget.end_date,
          payrollStartDate: payrollStartDate,
          declaredStartDate,
          periods,
          referenceDate: bogotaDay(),
          cadenceAnchor: declaredAnchors[openTarget.frequency] ?? null,
        });
  //
  // T6 (decisión 1 del dueño, 2026-10-06): el paso del anclaje vive DENTRO de
  // «Abrir período» y se rinde SÓLO cuando importa: la cadencia del ciclo
  // elegido no tiene anclaje declarado, o el ciclo elegido está cubierto (total
  // o parcialmente) por el anclaje ya declarado. Con el anclaje puesto y un
  // ciclo NO cubierto no hay nada que preguntar y el paso no ocupa lugar. La
  // cadencia sale de la MISMA condición de gente activa del anclaje: sin gente
  // de esa cadencia el paso no aparece.
  const openAnchorFrequency =
    openTarget !== null && activeCadences.includes(openTarget.frequency)
      ? openTarget.frequency
      : null;
  const openAnchorDeclared =
    openAnchorFrequency === null ? undefined : cadenceAnchors[openAnchorFrequency];
  // El ciclo elegido TOCA el anclaje declarado: cierra en o antes del ancla (ya
  // pagado) o la contiene (se liquidará desde `ancla + 1`). El ancla y el ciclo
  // son días ISO, así que la comparación de cadenas ES la de fechas.
  const openCycleTouchesAnchor =
    openTarget !== null &&
    openAnchorDeclared !== undefined &&
    openTarget.start_date <= openAnchorDeclared.anchor;
  const openAnchorStepVisible =
    openAnchorFrequency !== null && (openAnchorDeclared === undefined || openCycleTouchesAnchor);

  const startDate = openResolution?.ok ? openResolution.start_date : "";
  const endDate = openResolution?.ok ? openResolution.end_date : "";
  // F10: el rango derivado, en palabras, y la nota del PRIMER ciclo recortado.
  // El día del rango se muestra porque un ciclo recortado paga menos que uno
  // completo (la prorrata de F5), y eso no puede sorprender al admin.
  const openCycleDays = periodRangeDays(startDate, endDate);
  const openCycleDaysTotal =
    openTarget === null ? null : cycleDaysForFrequency(openTarget.frequency);
  // La PRORRATA del rango recortado, dicha con números: `x de y días del
  // ciclo`. Es la misma cuenta que hace F5 al pagar, mostrada antes de pagar.
  const openProrationText =
    openCycleDays === null || openCycleDaysTotal === null
      ? null
      : `${openCycleDays} de ${openCycleDaysTotal} días del ciclo`;
  /**
   * F10: de dónde sale el rango, en palabras. La última frase tiene que decir la
   * verdad en las DOS situaciones: en la PRIMERA liquidación hay un campo de
   * fecha a la vista («Desde qué día opera la nómina») y el rango arranca en el
   * día que se escribió, así que «el rango sale del ciclo y del arranque» —y su
   * «no hay campos de fecha»— eran mentira en el caso que el dueño tenía
   * delante. La misma bandera decide si ese campo se renderiza, así que la
   * frase no puede contradecir al formulario.
   */
  const openRangeText =
    openResolution === null || !openResolution.ok
      ? null
      : `Del ${formatFullDate(startDate)} al ${formatFullDate(endDate)}${
          openCycleDays === null ? "" : ` (${openCycleDays} ${openCycleDays === 1 ? "día" : "días"})`
        }. ${
          primeraLiquidacion
            ? "El rango sale del ciclo cerrado y del día que declaró que opera la nómina."
            : "El rango sale del ciclo y del arranque de la nómina: no hay campos de fecha."
        }`;
  const openTrimmedNote =
    openResolution === null || !openResolution.ok || !openResolution.trimmed
      ? null
      : `Primer ciclo recortado: ${
          primeraLiquidacion
            ? "declaraste que la nómina de la instalación opera desde ese día"
            : "la nómina de la instalación arranca ese día, el del primer período"
        }, así que este ciclo se liquida sólo desde ahí. Su fijo se prorratea por los días del rango (${openProrationText ?? "la parte del ciclo"}).`;
  const draftPeriods = periods.filter((row) => row.status === "borrador");
  // Guarda defensiva conservada: el rango resuelto siempre termina después de
  // empezar, así que no puede dispararse; se deja a la vista por si el día de
  // mañana el rango volviera a tener otra fuente.
  const rangeInvalid = Boolean(startDate && endDate && endDate < startDate);
  const overlap =
    startDate && endDate && !rangeInvalid
      ? findOverlappingPeriod(periods, startDate, endDate, openTarget?.frequency ?? null)
      : null;

  /**
   * Nombre legible del empleado: nombre + ID interno (el código de empleado
   * `employee_code`; si no está definido, el documento). Nunca el número de
   * documento solo, para distinguir homónimos igual que en vales.
   *
   * PA3: la planta se indexa UNA sola vez. Antes cada nombre era un `find`
   * sobre la lista, y la lista venía recortada en 50, así que más allá de ese
   * tope el nombre caía al fragmento del id.
   */
  const employeeIndex = buildPayrollEmployeeIndex(props.initialEmployees);
  const employeeName = (id: string) => payrollEmployeeName(employeeIndex, id);

  /**
   * Tipo de pago del empleado (fijo/porcentaje/mixto y su porcentaje) para la
   * columna de liquidación. Se resuelve contra la configuración vigente del
   * empleado, igual que el nombre.
   */
  const employeePayLabel = (id: string) => {
    const found = employeeIndex.get(id);
    if (!found) return "Sin definir";
    return formatPayType(found.pay_type, found.commission_percent);
  };

  /**
   * PA3: el filtro de estado de la lista de períodos. El conteo se lee SIEMPRE
   * contra el total.
   */
  const statusOptions = [...new Set(periods.map((row) => row.status))].sort();

  /**
   * F9: los ciclos ya CERRADOS que sigue sin liquidar la sede, por cadencia (el
   * atraso que nadie notaba). Sale de los períodos y la planta que la pantalla
   * YA tiene cargados: no agrega ninguna lectura —un `select` por cadencia serían
   * N consultas para el mismo dato— y usa la MISMA función pura que el servicio,
   * así que la lista y el resumen de la sede no pueden discrepar. Sólo el admin:
   * es información de la nómina de la sede.
   *
   * F10 (2026-10-04): el arranque se deriva de esos mismos períodos, así que el
   * aviso se acota con la regla de siempre (un ciclo que cierra antes del
   * primer período no existe para el sistema) y, sin períodos, ofrece los
   * últimos ciclos cerrados de cada cadencia. Es la MISMA función que el
   * servicio, así que el aviso y el resumen no pueden discrepar.
   */
  // T5: los anclajes DECLARADOS por cadencia. Un ciclo que cierra en o antes del
  // ancla ya está pagado, así que el aviso deja de pedirlo; uno que la contiene se
  // reporta recortado a `ancla + 1`. Es la MISMA regla y los MISMOS anclajes con
  // los que el servicio arma el resumen de la sede y con los que la apertura
  // valida el ciclo, así que el aviso y el resumen no pueden discrepar.
  const pendingSettlements = props.canAdmin
    ? pendingPayrollSettlements({
        periods,
        employees: props.initialEmployees,
        referenceDate: bogotaDay(),
        floor: payrollStartDate,
        anchors: declaredAnchors,
      })
    : [];

  /**
   * F11: el filtro de CADENCIA. Las pestañas se derivan de los períodos
   * **sin filtrar por estado**: si salieran de la lista ya recortada, elegir un
   * estado sin períodos abiertos borraría el juego de pestañas y dejaría al
   * usuario sin forma de volver a "todas". Una cadencia que no aparece NO
   * recibe pestaña (`periodCadenceFilterOptions`), y el filtro comparte su
   * MISMO cubo, así que una pestaña no puede quedar vacía por construcción.
   *
   * La pestaña inicial se DERIVA y no se guarda: `null` = el usuario no eligió
   * nada todavía, así que se resuelve contra el ciclo pendiente más atrasado
   * (el que hay que liquidar primero) y, sin pendientes, contra "todas". Se
   * acota a las opciones EXISTENTES porque un pendiente de una cadencia que
   * todavía no tiene períodos no tendría pestaña donde aparecer.
   */
  const cadenceOptions = periodCadenceFilterOptions(periods);
  const preferredCadence: PeriodCadenceFilter =
    cadenceChoice ?? pendingSettlements[0]?.frequency ?? "todas";
  const cadenceFilter: PeriodCadenceFilter = cadenceOptions.includes(preferredCadence)
    ? preferredCadence
    : "todas";

  /**
   * PA3: status, cadence, month and search are SERVER filters. The table shows
   * only the page the action returned, and the count always names the total.
   */
  const periodMonthOptions = [...new Set(periods.map((row) => row.start_date.slice(0, 7)).filter((month) => /^\d{4}-\d{2}$/.test(month)))].sort((left, right) => left < right ? 1 : -1);
  const periodQuery = periodSearch.trim();
  const PERIOD_PAGE_SIZE = 10;
  const periodCadenceParam = periodCadenceTabKey(cadenceFilter);
  const tablePeriods = periodTable?.rows ?? [];
  const tablePeriodTotal = periodTable?.total ?? 0;

  // Debounced so typing does not fire one request per key; filters and page
  // changes reuse the same path. The SSR page already delivered the unfiltered
  // first page; only re-read on mount when the derived query differs from it.
  // S7: el ref se consume DENTRO del temporizador, no en el cuerpo del efecto.
  // StrictMode invoca el efecto de montaje dos veces con el mismo ref; si la
  // primera invocación lo marcara consumido al salir, la segunda programaría
  // `loadPeriodTable(0)`, descartando la página SSR y pidiéndola de nuevo. La
  // vista inicial (página 0, filtros por defecto, versión 0) sale sin tocarlo
  // las dos veces; una recarga real —filtros, página o refresco— sí lo consume.
  useEffect(() => {
    const isInitialView =
      initialTablePageRef.current &&
      periodTableVersion === 0 &&
      periodPage === 0 &&
      statusFilter === "todos" &&
      periodCadenceParam === "todas" &&
      periodMonth === "" &&
      periodQuery === "";
    if (isInitialView) return;
    const timer = setTimeout(() => {
      initialTablePageRef.current = false;
      void loadPeriodTable(periodPage);
    }, periodQuery === "" ? 0 : 250);
    return () => clearTimeout(timer);
  }, [periodPage, statusFilter, periodCadenceParam, periodMonth, periodQuery, periodTableVersion]);

  /**
   * F11: por qué la lista quedó vacía. Con dos filtros hay que NOMBRAR los dos,
   * o el usuario ve un vacío sin salida y no sabe cuál de sus dos elecciones
   * lo produjo.
   */
  function emptyPeriodListText(): string {
    if (periods.length === 0) return "Sin periodos todavía.";
    if (periodQuery !== "" || periodMonth !== "") return "Ningún período coincide con los filtros.";
    if (statusFilter !== "todos" && cadenceFilter !== "todas") {
      return `Ningún período con estado ${statusFilter} en la cadencia ${periodCadenceFilterLabel(cadenceFilter)}.`;
    }
    if (statusFilter !== "todos") return `Ningún período con estado ${statusFilter}.`;
    return `Ningún período en la cadencia ${periodCadenceFilterLabel(cadenceFilter)}.`;
  }

  /**
   * F11: los grupos por mes de UNA lista de períodos, con su vacío. Es un solo
   * lugar con el marcado para que las cuatro pestañas no puedan desincronizarse
   * entre sí (copiarlo cuatro veces es como vuelve la fila sin cadencia).
   * Devuelve JSX y no es un componente: un componente declarado adentro del
   * cliente sería un tipo NUEVO en cada render y remontaría la lista entera.
   */
  function renderPeriodList(rows: PayrollPeriodRow[]): ReactNode {
    if (rows.length === 0) return <p className="mt-3 text-sm text-text-tertiary">{emptyPeriodListText()}</p>;
    return (
      <DataTable minWidth="xl" wrapperClassName="mt-4">
        <thead>
          <tr className={tableHeaderClass}>
            <th className={headCellClass} scope="col">Período</th>
            <th className={headCellClass} scope="col">Cadencia</th>
            <th className={headCellClass} scope="col">Estado</th>
            {props.canAdmin ? <th className={headCellClass} scope="col">Liquidación</th> : null}
            <th className={headCellClass} scope="col">Cierre</th>
            <th className={headCellClass} scope="col">Acción</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={tableRowClass}>
              <td className={cn(tableCellClass, "max-w-60 truncate")} title={formatPeriodLabel(row)}>{formatPeriodLabel(row)}</td>
              <td className={cn(tableCellClass, "whitespace-nowrap")}>{periodCadenceLabel(row.frequency)}</td>
              <td className={tableCellClass}><Badge variant="secondary">{row.status}</Badge></td>
              {props.canAdmin ? <td className={cn(tableCellClass, "max-w-80 truncate")} title={periodSummaryText(row)}>{periodSummaryText(row)}</td> : null}
              <td className={cn(tableCellClass, "whitespace-nowrap")}>{row.status === "cerrado" && row.closed_at ? formatBogotaFullDateTime(row.closed_at) : "—"}</td>
              <td className={cn(tableCellClass, "whitespace-nowrap")}>
                <button type="button" onClick={() => loadDetail(row.id)} disabled={isViewPending} aria-current={row.id === selectedId ? "true" : undefined} className={tableActionClass}>Ver detalle</button>
              </td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    );
  }

  /**
   * Totales de los períodos filtrados: SÓLO si TODOS tienen resumen. Con uno sin
   * resumen el total mentiría por omisión, así que se dice.
   */
  function filteredTotalsText(rows: readonly PayrollPeriodRow[]): string {
    const totals = rows.map((row) => summaries[row.id]);
    if (totals.some((row) => row === undefined)) return "Totales parciales: abra los períodos sin resumen.";
    return `Neto ${formatMoney(sumMoney(totals.map((row) => row?.netTotal ?? 0)))} · Pagado ${formatMoney(sumMoney(totals.map((row) => row?.paidTotal ?? 0)))} · Saldo ${formatMoney(sumMoney(totals.map((row) => row?.remainingTotal ?? 0)))}`;
  }

  /** Resumen de un período en la lista: se lee sin abrirlo. */
  function periodSummaryText(row: PayrollPeriodRow): string {
    const totals = summaries[row.id];
    if (!totals) return "Abra el período para ver sus totales.";
    const employees = totals.employeeCount === 1 ? "1 empleado" : `${totals.employeeCount} empleados`;
    return `${employees} · Neto ${formatMoney(totals.netTotal)} · Pagado ${formatMoney(totals.paidTotal)} · Saldo ${formatMoney(totals.remainingTotal)}`;
  }

  /**
   * T5/T6: el paso del anclaje, DENTRO del diálogo de «Abrir período» y para
   * UNA sola cadencia (la del ciclo elegido). Es el MISMO cuerpo que la pantalla
   * tenía en su sección —los tres estados, la vista previa con la regla pura y
   * el aviso de la ventana de reparación—, así que la regla no cambia: cambia su
   * lugar. Devuelve JSX y no es un componente por la misma razón que
   * `renderPeriodList`: un componente declarado adentro del cliente es un tipo
   * NUEVO en cada render y remontaría el campo.
   */
  function renderAnchorStep(frequency: PayFrequency): ReactNode {
    const declared = cadenceAnchors[frequency];
    // La ventana de reparación se cierra con el primer período de ESA cadencia:
    // el período es la evidencia de hasta cuándo se pagó.
    const windowClosed = filterPeriodsByCadence(periods, frequency).length > 0;
    if (declared !== undefined) {
      return (
        <div className="mt-2">
          <p className="text-sm font-medium text-text-primary">{periodCadenceLabel(frequency)}</p>
          <p className="mt-1 text-sm text-text-secondary">
            {`Declarado pagado hasta el ${formatFullDate(declared.paidThrough)}. El anclaje vigente es el ${formatFullDate(declared.anchor)}: el último día cubierto de esta cadencia.`}
          </p>
          <p className="mt-1 text-sm text-text-secondary">{absorbedDaysText(declared)}</p>
          {windowClosed && (
            <p className="mt-1 text-xs text-text-tertiary">{ANCHOR_WINDOW_CLOSED_TEXT}</p>
          )}
        </div>
      );
    }
    if (windowClosed) {
      return (
        <div className="mt-2">
          <p className="text-sm font-medium text-text-primary">{periodCadenceLabel(frequency)}</p>
          <p className="mt-1 text-sm text-text-secondary">{ANCHOR_WINDOW_CLOSED_TEXT}</p>
        </div>
      );
    }
    const draft = anchorDrafts[frequency] ?? "";
    // La vista previa aplica la MISMA regla que el servicio
    // (`cadenceAnchorFromDeclaration`): el ancla ajustada al sábado y los días
    // absorbidos que se van a guardar, antes de enviar.
    const preview = cadenceAnchorFromDeclaration({
      paidThrough: draft,
      referenceDate: bogotaDay(),
    });
    const error = anchorErrors[frequency];
    return (
      <form className="mt-2" onSubmit={(event) => declareCadenceAnchor(event, frequency)}>
        <label className={labelClass} htmlFor={`payroll-anchor-${frequency}`}>
          {`¿Hasta qué día se pagaron los sueldos de este grupo? (${periodCadenceLabel(frequency)})`}
          <input
            id={`payroll-anchor-${frequency}`}
            type="date"
            value={draft}
            max={bogotaDay()}
            onChange={(event) => {
              const value = event.target.value;
              setAnchorDrafts((prev) => ({ ...prev, [frequency]: value }));
              setAnchorErrors((prev) => {
                const next = { ...prev };
                delete next[frequency];
                return next;
              });
            }}
            className={inputClass}
          />
          <span className="text-xs font-normal text-text-tertiary">
            El último día consumido y pagado de esta cadencia, no la fecha del pago. El ajuste al
            sábado corre el anclaje hacia adelante.
          </span>
        </label>
        {draft.trim() !== "" && !preview.ok && (
          <p className="mt-1 text-sm text-text-secondary">
            {preview.reason === "anchor-in-the-future"
              ? "Ese día todavía no pasó: el anclaje declara días ya pagados, así que no puede ser una fecha futura."
              : "Escriba una fecha del calendario (aaaa-mm-dd)."}
          </p>
        )}
        {preview.ok && (
          <>
            <p className="mt-1 text-sm text-text-secondary">
              {`El anclaje vigente queda el ${formatFullDate(preview.anchor)}.`}
            </p>
            <p className="mt-1 text-sm text-text-secondary">{absorbedDaysText(preview)}</p>
          </>
        )}
        {error !== undefined && <p className="mt-1 text-sm text-error">{error}</p>}
        <button
          type="submit"
          className={`${buttonClass} mt-2`}
          disabled={anchorBusy === frequency || draft.trim() === ""}
        >
          Declarar anclaje
        </button>
      </form>
    );
  }

  /**
   * PA3 (consulta puntual): el admin pide los pagos de UN mes de UN empleado.
   * Es una lectura del servidor (agrega plata de la sede) envuelta en la
   * transición de vista, para que la UI no se congele mientras responde. El
   * resultado reemplaza al anterior; `monthQuery` nace en `null` (nada leído) y
   * aquí pasa a tener lo consultado.
   */
  function handleMonthQuery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!queryMonth) return;
    loadMonthPage({ month: queryMonth, employeeId: queryEmployeeId, search: monthSearch.trim() }, 0);
  }

  /** One server page of «Pagos del mes» for the criteria last submitted. */
  function loadMonthPage(criteria: { month: string; employeeId: string; search: string }, page: number) {
    setMonthPage(page);
    startViewTransition(async () => {
      const result = (await listPayrollMonthRowsAction({
        month: criteria.month,
        employeeId: criteria.employeeId || undefined,
        search: criteria.search,
        page,
        limit: MONTH_PAGE_SIZE,
      })) as ActionResult<{ rows: PayrollMonthEmployeeRow[]; total: number }>;
      if (show(result)) setMonthQuery({ ...criteria, rows: result.data.rows, total: result.data.total });
    });
  }

  async function openMonthPaymentDetail(entry: PayrollMonthEmployeeRow["periods"][number]) {
    setMonthPaymentTarget(entry.itemId);
    setMonthPaymentRows(null);
    setMonthPaymentError(null);
    setMonthPaymentBusy(true);
    const result = (await getPeriodDetailAction(entry.periodId)) as ActionResult<PeriodDetail>;
    setMonthPaymentBusy(false);
    if (!show(result, undefined, setMonthPaymentError)) return;
    const item = result.data.items.find((candidate) => candidate.id === entry.itemId);
    if (item) setMonthPaymentRows(item.payments);
    else setMonthPaymentError("No se encontró el pago.");
  }

  // Unión de meses: los períodos vivos de la pantalla y los meses Bogotá de los
  // extraordinarios que devuelve el servidor.
  const queryMonthOptions = [...new Set(monthOptions)].sort((left, right) => (left < right ? 1 : -1));
  const monthPageRows = monthQuery?.rows ?? [];
  const monthTotal = monthQuery?.total ?? 0;

  /** Sueldo mensual del empleado: la base de la prorata, a la vista. */
  function monthSalaryLabel(id: string): string {
    const found = employeeIndex.get(id);
    if (!found) return "Empleado fuera de la planta.";
    if (found.salary_fixed === null || Number(found.salary_fixed) <= 0) {
      return "Sin sueldo fijo configurado.";
    }
    return `Sueldo mensual ${formatMoney(found.salary_fixed)}.`;
  }

  // Ítems del detalle con saldo pendiente de pago: bloquean el cierre del borrador.
  const pendingItems = (detail?.items ?? []).filter((item) => item.remaining > 0);

  // PA-2a: la GUÍA del pago extraordinario (el sueldo prorrateado por los días
  // que se liquidan). Se MUESTRA, nunca se aplica: el dueño fue explícito en
  // que el sueldo mensual es la base guía y no un tope (un despido liquida
  // prestaciones; una emergencia puede costar más). Un rango invertido lanza
  // (misma regla que la prorata); acá se convierte en aviso, no en pantalla
  // rota.
  const extraEmployee = props.initialEmployees.find((row) => row.id === extraEmployeeId) ?? null;
  let extraGuide: ReturnType<typeof payrollExtraGuide> | null = null;
  let extraGuideInvalid = false;
  try {
    extraGuide = payrollExtraGuide({
      salaryFixed: extraEmployee?.salary_fixed ?? null,
      daysFrom: extraDaysFrom || null,
      daysTo: extraDaysTo || null,
      amount: toNumber(extraAmount),
    });
  } catch {
    extraGuideInvalid = true;
  }

  /** Nombre del método por su código; el código si ya no está en el catálogo. */
  const methodLabel = (code: string) =>
    props.methods.find((row) => row.code === code)?.name ?? code;

  return (
    /*
      T6 (decisión 3 del dueño, 2026-10-06): la pantalla deja de ser el módulo
      entero en una vista. La vista raíz tiene DOS pestañas: «Períodos» es la
      operación diaria (el aviso de pendientes, la lista y la apertura) y «Pagos
      del mes» es la CONSULTA, que antes vivía apilada debajo de todo. Se usa la
      primitiva de pestañas del proyecto: el par `aria-controls`/`aria-labelledby`
      no puede quedar a medias.
    */
    <Tabs
      value={viewTab}
      onValueChange={(next) => setViewTab(next as PayrollViewTab)}
      label="Vistas de nómina"
      className="flex flex-col gap-6"
    >
      {error && (
        // Fallo de acción o validación incompleta = ESTADO: sigue siendo el
        // caso mientras no se corrija, así que va inline y persistente arriba
        // de los períodos. `destructive` deriva role="alert" (asertivo), el
        // mismo rol que la rama de error escribía a mano.
        <Alert variant="destructive">{error}</Alert>
      )}

      <TabsList>
        <TabsTrigger value="periodos">Períodos</TabsTrigger>
        {/* «Pagos del mes» agrega plata de TODA la planta y siempre fue del
            admin (PA3): para el empleado la pestaña no existe, así que el juego
            queda con una sola pestaña y su panel, sin promesa a medias. */}
        {props.canAdmin && (
          <TabsTrigger value="pagos-mes">Pagos del mes</TabsTrigger>
        )}
      </TabsList>

      <TabsPanel value="periodos" className={sectionClass}>
        <h2 className="text-lg font-semibold">Períodos</h2>
        {/*
          F10 (2026-10-04): la fecha desde la que la nómina OPERA ya NO se
          configura en ninguna pantalla — la declara la primera liquidación, en
          el diálogo de más abajo—. Esta pantalla conserva el ARRANQUE porque el
          aviso de pendientes y el diálogo lo necesitan para acotar los ciclos,
          y lo deriva de los períodos que ya tiene.
        */}
        {/*
          F9: el atraso, a la vista donde el admin aterriza. Un ciclo que ya
          cerró y no tiene liquidación es plata que la sede debe: mientras el
          aviso no existía, una sede podía liquidar semanal durante meses y
          nunca pagarle su ciclo a quien cobra quincenal, sin que nadie lo
          notara. ESTADO, no evento: sigue ahí hasta que el ciclo se liquide,
          así que va inline y persistente. `warning` (no `destructive`) porque
          no es un fallo de la pantalla: es un pendiente que exige acción, y la
          variante deriva su propio rol, sin escribirlo a mano.

          F10 (2026-10-04): cada entrada es la ÚNICA puerta al diálogo de apertura
          (su ciclo queda elegido y el rango se deriva). El aviso NO manda a
          otra pantalla: la fecha de arranque la declara la primera liquidación,
          dentro de ese diálogo.
        */}
        {props.canAdmin && pendingSettlements.length > 0 && (
          <Alert variant="warning" className="mt-3">
            <p>
              Hay ciclos ya cerrados sin liquidar. Mientras sigan pendientes, los empleados que
              cobran por esas cadencias no reciben su pago.
            </p>
            <ul className="mt-1 flex flex-col gap-1">
              {pendingSettlements.map((entry) => (
                <li key={`${entry.frequency}-${entry.end_date}`}>
                  <button
                    type="button"
                    onClick={() => openPendingSettlement(entry)}
                    className="text-left font-medium text-text-primary underline"
                  >
                    {pendingSettlementText(entry)}
                  </button>
                  {/* F11/T5B: aquí es donde el ciclo recortado REALMENTE se
                      lista, así que es aquí donde se declara. El estado vacío
                      del diálogo ya lo explica una vez; repetirlo en cada fila
                      sería ruido. Los días salen del helper puro: un mensual
                      puede pagar 7 de 28 y sin esta frase se lee como un error
                      de cálculo. */}
                  {trimmedCycleNote(entry) !== null && (
                    <span className="block text-xs text-text-tertiary">
                      {trimmedCycleNote(entry)}
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {/* F11/T5A: la confusión real del dueño fue leer estas dos entradas
                como el mismo período repetido. No lo son: cada cadencia se
                liquida por su lado porque son poblaciones distintas. */}
            <p className="mt-1">
              Cada cadencia se liquida por su lado: un ciclo paga a los empleados que cobran con
              esa cadencia y a nadie más, así que liquidar uno no paga el otro. Varias entradas no
              son el mismo período repetido, son cadencias distintas que vencen a la vez.
            </p>
            <p className="mt-1">
              Cada uno abre el diálogo con su ciclo ya elegido y listo para liquidarlo: el rango
              sale del ciclo y del arranque de la nómina.
            </p>
          </Alert>
        )}
        {props.canAdmin && (
          <p className="mt-2 text-sm text-text-secondary">
            {/* PA3: el conteo se lee SIEMPRE contra el total (la lista se
                recortaba en 20 sin decirlo) y el resumen de cada período evita
                tener que abrirlo para saber cuánto hay y a cuántos empleados.
                F11: `shown` son los períodos que quedan con los DOS filtros
                (estado y cadencia), así que el rótulo nombra lo que de verdad
                se está viendo. */}
            {payrollPeriodCountLabel({ total: tablePeriodTotal, shown: tablePeriods.length })}
            {tablePeriods.length > 0 ? ` ${filteredTotalsText(tablePeriods)}` : ""}
          </p>
        )}
        {props.canAdmin && (
          <ListToolbar
            className="mt-3"
            searchId="payroll-period-search"
            searchLabel="Buscar período"
            searchValue={periodSearch}
            searchPlaceholder="Fecha, cadencia o estado"
            onSearchChange={(value) => { setPeriodSearch(value); setPeriodPage(0); }}
            statusLabel="Estado"
            statusValue={statusFilter}
            statusOptions={[{ value: "todos", label: "Todos los estados" }, ...statusOptions.map((status) => ({ value: status, label: status }))]}
            onStatusChange={(value) => { setStatusFilter(value); setPeriodPage(0); }}
            onClear={() => { setPeriodSearch(""); setStatusFilter("todos"); setCadenceChoice(null); setPeriodMonth(""); setPeriodPage(0); }}
            secondaryFilters={
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={labelClass} htmlFor="payroll-cadence-filter">
                  Cadencia
                  <select id="payroll-cadence-filter" value={cadenceFilter} onChange={(event) => { setCadenceChoice(event.target.value as PeriodCadenceFilter); setPeriodPage(0); }} className={inputClass}>
                    {cadenceOptions.map((option) => <option key={periodCadenceTabKey(option)} value={option}>{periodCadenceFilterLabel(option)}</option>)}
                  </select>
                </label>
                <label className={labelClass} htmlFor="payroll-period-month-filter">
                  Mes
                  <select id="payroll-period-month-filter" value={periodMonth} onChange={(event) => { setPeriodMonth(event.target.value); setPeriodPage(0); }} className={inputClass}>
                    <option value="">Todos los meses</option>
                    {periodMonthOptions.map((month) => <option key={month} value={month}>{payrollMonthLabel(month)}</option>)}
                  </select>
                </label>
              </div>
            }
            activeFilterCount={(cadenceFilter === "todas" ? 0 : 1) + (periodMonth === "" ? 0 : 1)}
          />
        )}
        {props.canAdmin && props.initialEmployees.length === 0 && (
          // VACÍO: no es un aviso, es el estado base de la sede sin planta.
          <p className="mt-2 text-sm text-text-secondary">
            Aún no hay empleados en la instalación: créelos en /admin antes de liquidar.
          </p>
        )}
        {props.canAdmin && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={openPeriodDialog} className={buttonClass}>
              Abrir período
            </button>
            {/*
              T6 (decisión 2 del dueño, 2026-10-06): «Pagos extraordinarios» sale
              de la vista principal como ACCIÓN de excepción. El botón vive donde
              el ojo ya mira —el encabezado de la lista de períodos— y abre el
              mismo diálogo de siempre, sin tocar su código. La tabla de lo
              registrado dejó de apilarse acá: es un registro, no operación
              diaria.
            */}
            <button
              type="button"
              onClick={() => {
                setExtraError(null);
                setExtraDialogOpen(true);
              }}
              className={ghostClass}
            >
              Pago extraordinario
            </button>
          </div>
        )}
        {/*
          F11: la lista de períodos, POR CADENCIA. Se usa la primitiva de
          pestañas y no un tablist escrito a mano: un contrato ARIA a medias
          (pestañas sin panel, sin `aria-controls`, sin `tabIndex` rotativo)
          promete más de lo que cumple. Con un solo cajón no hay nada que
          elegir y no se dibuja el control. Cada panel pinta la MISMA lista por
          el mismo helper: el marcado vive en un solo lugar.
        */}
        {periodTableBusy && periodTable === null ? (
          <p className="mt-3 text-sm text-text-tertiary">Consultando períodos…</p>
        ) : renderPeriodList(tablePeriods)}
        {tablePeriodTotal > 0 ? (
          <ListPager page={periodPage} pageSize={PERIOD_PAGE_SIZE} total={tablePeriodTotal} onPageChange={setPeriodPage} />
        ) : null}
      </TabsPanel>



      {/*
        PA3: pagos del mes por empleado. Es la respuesta práctica a "qué lleva
        cada persona este mes": lo liquidado, lo pagado y el saldo, contra qué
        períodos, con el fijo prorrateado por los días nominados a la vista.
        Solo admin: agrega plata de TODA la planta (el mismo dato que el detalle
        sin alcance por fila). Se LEE, no se aplica: la porción prorrateada no
        topa ni bloquea nada.
      */}
      {props.canAdmin && (
        <TabsPanel value="pagos-mes" className={sectionClass}>
          <h2 className="text-lg font-semibold">Pagos del mes por empleado</h2>
          <p className="mt-2 text-sm text-text-secondary">
            Períodos cerrados y pagos extraordinarios del mes.
          </p>
          {/*
            PA3 (consulta puntual): el mes y el empleado los ELIGE el admin; la
            lectura no ocurre antes. La transición de vista (`isViewPending`) es
            la misma del resto de la pantalla, así que la UI no se congela
            mientras el servidor responde.
          */}
          <ListToolbar
            className="mt-3"
            searchId="payroll-month-search"
            searchLabel="Buscar empleado"
            searchValue={monthSearch}
            searchPlaceholder="Nombre, código o documento"
            onSearchChange={setMonthSearch}
            statusLabel="Mes"
            statusValue={queryMonth}
            statusOptions={[{ value: "", label: "Mes…" }, ...queryMonthOptions.map((month) => ({ value: month, label: payrollMonthLabel(month) }))]}
            onStatusChange={setQueryMonth}
            onFilter={() => handleMonthQuery({ preventDefault: () => undefined } as FormEvent<HTMLFormElement>)}
            onClear={() => { setMonthSearch(""); setQueryMonth(""); setQueryEmployeeId(""); setMonthQuery(null); setMonthPage(0); }}
            secondaryFilters={
              <label className={labelClass} htmlFor="payroll-month-employee">
                Empleado
                <select id="payroll-month-employee" value={queryEmployeeId} onChange={(event) => setQueryEmployeeId(event.target.value)} className={inputClass}>
                  <option value="">Todos los empleados</option>
                  {props.initialEmployees.map((row) => <option key={row.id} value={row.id}>{employeeName(row.id)}</option>)}
                </select>
              </label>
            }
            activeFilterCount={queryEmployeeId === "" ? 0 : 1}
          />
          {monthQuery === null ? (
            // Antes de la consulta no hay tabla ni número: la pantalla sólo pide
            // el mes y el empleado.
            <p className="mt-3 text-sm text-text-tertiary">
              Elija un mes y pulse Filtrar.
            </p>
          ) : isViewPending ? (
            <p className="mt-3 text-sm text-text-tertiary">Consultando…</p>
          ) : (
            <>
              <DataTable minWidth="xl" wrapperClassName="mt-3" className="table-fixed">
                <thead>
                  <tr className={tableHeaderClass}>
                    <th className={cn(headCellClass, "w-48")} scope="col">Empleado</th>
                    <th className={cn(moneyHeadClass, "w-40")} scope="col">Fijo prorrateado (días)</th>
                    <th className={cn(moneyHeadClass, "w-28")} scope="col">Neto</th>
                    <th className={cn(moneyHeadClass, "w-32")} scope="col">Pagado períodos</th>
                    <th className={cn(moneyHeadClass, "w-28")} scope="col">Pagado mes</th>
                    <th className={cn(moneyHeadClass, "w-28")} scope="col">Saldo</th>
                    <th className={cn(headCellClass, "w-80")} scope="col">Pagos</th>
                  </tr>
                </thead>
                <tbody>
                  {monthPageRows.map((row) => (
                    <tr key={`${row.month}-${row.employeeId}`} className={tableRowClass}>
                      <td className={tableCellClass}>
                        <span className="block truncate" title={employeeName(row.employeeId)}>{employeeName(row.employeeId)}</span>
                        <span className="block truncate text-xs text-text-tertiary" title={monthSalaryLabel(row.employeeId)}>
                          {monthSalaryLabel(row.employeeId)}
                        </span>
                      </td>
                      <td className={moneyCellClass}>
                        <span className="block">{formatMoney(row.fixedTotal)}</span>
                        <span className="block text-xs text-text-tertiary">
                          {row.days === 1 ? "1 día nominado" : `${row.days} días nominados`}
                        </span>
                      </td>
                      <td className={moneyCellClass}>{formatMoney(row.periodNet)}</td>
                      <td className={moneyCellClass}>{formatMoney(row.periodPaid)}</td>
                      <td className={moneyCellClass}>{formatMoney(row.monthPaid)}</td>
                      <td className={cn(moneyCellClass, "font-semibold")}>
                        {formatMoney(row.periodRemaining)}
                      </td>
                      <td className={tableCellClass}>
                        <ul className="flex flex-col gap-0.5">
                          {row.periods.map((entry) => (
                            <li key={entry.periodId} className="flex min-w-0 items-center gap-2">
                              <span className="min-w-0 truncate" title={`${formatPeriodLabel(entry)}: pagado ${formatMoney(entry.paid)}`}>
                                {formatPeriodLabel(entry)}: pagado {formatMoney(entry.paid)}
                              </span>
                              <button
                                type="button"
                                title="Ver detalle"
                                aria-label={`Ver detalle de pagos de ${formatPeriodLabel(entry)}`}
                                onClick={() => void openMonthPaymentDetail(entry)}
                                className={cn(tableActionClass, "shrink-0")}
                              >
                                <Eye className="h-4 w-4" aria-hidden="true" />
                              </button>
                            </li>
                          ))}
                          {row.extras.map((entry) => (
                            <li key={entry.id} className="break-words">
                              Pago extraordinario · {PAYROLL_EXTRA_KIND_LABELS[entry.kind]} ·{" "}
                              {methodLabel(entry.method_code)} · {formatBogotaFullDateTime(entry.paid_at)}:{" "}
                              {formatMoney(entry.amount)} — {entry.reason}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  ))}
                  {monthTotal === 0 && (
                    <tr className={tableRowClass}>
                      <td className={tableCellClass} colSpan={7}>
                        {`Sin pagos cerrados en ${payrollMonthLabel(monthQuery.month)}.`}
                      </td>
                    </tr>
                  )}
                </tbody>
              </DataTable>
              {monthTotal > 0 ? (
                <ListPager page={monthPage} pageSize={MONTH_PAGE_SIZE} total={monthTotal} onPageChange={(page) => loadMonthPage(monthQuery, page)} />
              ) : null}
            </>
          )}
        </TabsPanel>
      )}

      {/* PA-2a: el formulario del pago extraordinario. */}
      {props.canAdmin && (
        <Dialog
          open={extraDialogOpen}
          onOpenChange={(open) => {
            if (!open) closeExtraDialog();
            else setExtraDialogOpen(true);
          }}
        >
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Registrar pago extraordinario</DialogTitle>
              <DialogDescription>
                Nómina individual por despido, renuncia o emergencia. No crea ni reabre períodos:
                puede pagar días que un período cerrado ya cubrió. El motivo es obligatorio.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handlePayExtra} className="mt-4 flex flex-col gap-4">
              <div className="flex flex-wrap gap-3">
                <label className={labelClass} htmlFor="payroll-extra-employee">
                  Empleado
                  <select
                    id="payroll-extra-employee"
                    value={extraEmployeeId}
                    onChange={(event) => {
                      setExtraEmployeeId(event.target.value);
                      setExtraError(null);
                    }}
                    className={inputClass}
                    required
                  >
                    <option value="">Empleado…</option>
                    {props.initialEmployees.map((row) => (
                      <option key={row.id} value={row.id}>
                        {employeeName(row.id)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass} htmlFor="payroll-extra-kind">
                  Tipo de caso
                  <select
                    id="payroll-extra-kind"
                    value={extraKind}
                    onChange={(event) => {
                      setExtraKind(event.target.value as PayrollExtraKind);
                      setExtraError(null);
                    }}
                    className={inputClass}
                    required
                  >
                    <option value="">Tipo…</option>
                    {payrollExtraKindSchema.options.map((kind) => (
                      <option key={kind} value={kind}>
                        {PAYROLL_EXTRA_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass} htmlFor="payroll-extra-amount">
                  Monto
                  <MoneyInput
                    id="payroll-extra-amount"
                    value={extraAmount}
                    onValueChange={(amount) => {
                      setExtraAmount(amount);
                      setExtraError(null);
                    }}
                    placeholder="0"
                    className={tableInputClass}
                    required
                  />
                </label>
              </div>

              <label className={labelClass} htmlFor="payroll-extra-reason">
                Motivo
                <textarea
                  id="payroll-extra-reason"
                  value={extraReason}
                  onChange={(event) => {
                    setExtraReason(event.target.value);
                    setExtraError(null);
                  }}
                  rows={2}
                  maxLength={500}
                  placeholder="Por qué se paga (renuncia del 16 de septiembre, emergencia médica…)"
                  className={inputClass}
                  required
                />
              </label>

              <div className="flex flex-wrap gap-3">
                <label className={labelClass} htmlFor="payroll-extra-method">
                  Método de pago
                  <select
                    id="payroll-extra-method"
                    value={extraMethodCode}
                    onChange={(event) => {
                      setExtraMethodCode(event.target.value);
                      setExtraError(null);
                    }}
                    className={inputClass}
                    required
                  >
                    <option value="">Método…</option>
                    {props.methods.map((row) => (
                      <option key={row.id} value={row.code}>
                        {row.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass} htmlFor="payroll-extra-reference">
                  Referencia (opcional)
                  <input
                    id="payroll-extra-reference"
                    type="text"
                    value={extraReference}
                    onChange={(event) => setExtraReference(event.target.value)}
                    maxLength={120}
                    placeholder="N.º de comprobante o transferencia"
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-3">
                <label className={labelClass} htmlFor="payroll-extra-days-from">
                  Días liquidados desde (opcional)
                  <input
                    id="payroll-extra-days-from"
                    type="date"
                    value={extraDaysFrom}
                    onChange={(event) => {
                      setExtraDaysFrom(event.target.value);
                      setExtraError(null);
                    }}
                    className={inputClass}
                  />
                </label>
                <label className={labelClass} htmlFor="payroll-extra-days-to">
                  Hasta
                  <input
                    id="payroll-extra-days-to"
                    type="date"
                    value={extraDaysTo}
                    onChange={(event) => {
                      setExtraDaysTo(event.target.value);
                      setExtraError(null);
                    }}
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="rounded-md border border-border-color bg-surface-hover p-3 text-sm text-text-secondary dark:border-border-color-2">
                <p className="font-medium text-text-primary">Guía (no es un tope)</p>
                {extraGuideInvalid ? (
                  <p className="mt-1">La fecha final no puede ser anterior a la inicial.</p>
                ) : extraGuide && extraGuide.monthlySalary === null ? (
                  <p className="mt-1">
                    El empleado no tiene sueldo fijo configurado: no hay guía que mostrar. El monto lo
                    define usted.
                  </p>
                ) : extraGuide ? (
                  <>
                    <p className="mt-1">
                      {extraGuide.proratedAmount !== null
                        ? `Porción de ${extraGuide.days} día(s) liquidado(s): ${formatMoney(extraGuide.proratedAmount)}.`
                        : `Sueldo mensual de referencia: ${formatMoney(extraGuide.monthlySalary ?? 0)}.`}
                    </p>
                    {extraGuide.exceedsGuide && (
                      <p className="mt-1">
                        El monto supera la guía. Está permitido —un despido liquida prestaciones y una
                        emergencia puede costar más que los días trabajados—: se registrará tal como lo
                        escribió.
                      </p>
                    )}
                  </>
                ) : null}
              </div>

              {extraError ? <Alert variant="destructive">{extraError}</Alert> : null}

              <DialogFooter>
                <button type="button" className={ghostClass} onClick={closeExtraDialog}>
                  Cancelar
                </button>
                <button type="submit" disabled={extraBusy} className={buttonClass}>
                  {extraBusy ? "Registrando…" : "Registrar pago"}
                </button>
              </DialogFooter>
            </form>

            {/*
              T6 (decisión 2 del dueño, 2026-10-06): el registro de lo pagado
              dejó la vista principal, pero NO se borra. Vive acá, en el mismo
              diálogo que abre el botón «Pago extraordinario» del encabezado de
              períodos: la acción de excepción y su registro, en un solo lugar.
            */}
            <section className="mt-4 border-t border-border-color pt-3 dark:border-border-color-2">
              <p className="font-medium text-text-primary">Pagos extraordinarios registrados</p>
              {extras.length === 0 ? (
                <p className="mt-2 text-sm text-text-tertiary">
                  Sin pagos extraordinarios registrados.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className={cn("w-full text-left text-sm", "min-w-[880px]")}>
                    <thead>
                      <tr className={tableHeaderClass}>
                        <th className={tableCellClass} scope="col">
                          Fecha
                        </th>
                        <th className={tableCellClass} scope="col">
                          Empleado
                        </th>
                        <th className={tableCellClass} scope="col">
                          Tipo
                        </th>
                        <th className={tableCellClass} scope="col">
                          Monto
                        </th>
                        <th className={tableCellClass} scope="col">
                          Método
                        </th>
                        <th className={tableCellClass} scope="col">
                          Motivo
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {extras.map((row) => (
                        <tr key={row.id} className={tableRowClass}>
                          <td className={tableCellClass}>
                            {formatBogotaDate(row.paid_at)}
                          </td>
                          <td className={tableCellClass}>{employeeName(row.employee_id)}</td>
                          <td className={tableCellClass}>{PAYROLL_EXTRA_KIND_LABELS[row.kind]}</td>
                          <td className={tableCellClass}>{formatMoney(row.amount)}</td>
                          <td className={tableCellClass}>{methodLabel(row.method_code)}</td>
                          <td className={tableCellClass}>{row.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </DialogContent>
        </Dialog>
      )}

      {props.canAdmin && (
        <Dialog
          open={openDialogOpen}
          onOpenChange={(open) => {
            if (!open) closeOpenDialog();
            else setOpenDialogOpen(true);
          }}
        >
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Abrir período</DialogTitle>
              <DialogDescription>
                Elija una liquidación pendiente: la cadencia no se elige y el rango se deriva
                del ciclo cerrado; sólo la primera liquidación declara el día desde el que
                opera la nómina, acotado a ese ciclo. El período se abre en borrador, y desde
                el segundo el arranque ya no se vuelve a preguntar.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex flex-col gap-4">
              {pendingSettlements.length === 0 ? (
                // VACÍO dentro del diálogo: describe lo esperado, no bloquea nada y
                // nunca anunció nada. Sin ciclos cerrados sin liquidar no hay rango
                // que elegir —ni período que abrir—, así que el diálogo no ofrece
                // ninguna opción libre. Es el ÚNICO vacío: el arranque ya no se
                // configura en ninguna parte, así que no hay otra causa que
                // nombrar (y esa otra causa mandaba a una pantalla que el admin
                // no puede abrir).
                <p className="text-sm text-text-secondary">
                  No hay ciclos cerrados sin liquidar: no hay período que abrir. Cuando un ciclo
                  cierre sin su liquidación aparecerá en el aviso de la pantalla, y desde ahí se
                  abre.
                </p>
              ) : (
                <fieldset className="flex flex-col gap-2">
                  <legend className={labelClass}>
                    Ciclo a liquidar
                    <span className="mt-1 block text-xs font-normal text-text-tertiary">
                      Son los ciclos ya cerrados que todavía no tienen liquidación, el más atrasado
                      primero. Al elegir uno quedan derivados su cadencia y su rango, y la fecha
                      que se pide —sólo en la primera liquidación— es un día de ese mismo ciclo.
                    </span>
                  </legend>
                  {pendingSettlements.map((entry) => (
                    <label
                      key={`${entry.frequency}-${entry.end_date}`}
                      className="flex items-start gap-2 rounded-md border border-border-color p-2 text-sm text-text-secondary dark:border-border-color-2"
                    >
                      <input
                        type="radio"
                        name="payroll-open-target"
                        value={`${entry.frequency}-${entry.end_date}`}
                        checked={
                          openTarget?.frequency === entry.frequency &&
                          openTarget?.end_date === entry.end_date
                        }
                        onChange={() => {
                          setOpenError(null);
                          setOpenTarget(entry);
                          // La fecha declarada pertenece al CICLO: al cambiar de
                          // ciclo, la que estaba escrita ya no aplica (el campo
                          // está acotado al nuevo). Vaciar el estado es correcto
                          // POR CONSTRUCCIÓN: «sin escribir» significa «usa el
                          // inicio de ESTE ciclo» (el default derivado).
                          setOpenDeclaredStart("");
                        }}
                        className="mt-1"
                      />
                      <span>
                        <span className="block font-medium text-text-primary">
                          {`Ciclo ${entry.frequency} ${entry.label}`}
                        </span>
                        <span className="mt-1 block text-xs text-text-tertiary">
                          {entry.employeeCount === 1
                            ? "1 empleado con esa cadencia"
                            : `${entry.employeeCount} empleados con esa cadencia`}
                          {entry.employeeNames.length > 0
                            ? `: ${entry.employeeNames.join(", ")}`
                            : ""}
                        </span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}

              {/* F10 (2026-10-04): el arranque de la nómina lo declara QUIEN abre
                  la PRIMERA liquidación —este mismo diálogo—, no una pantalla
                  que el admin no puede abrir. Con períodos registrados el campo
                  no aparece: el arranque es un hecho derivado y nadie vuelve a
                  preguntar nada.
                  T6: el arranque y el anclaje viven FUERA del formulario de
                  apertura porque cada uno tiene su propio envío (`handleOpen`
                  contra `declareCadenceAnchor`) y anidar formularios es HTML
                  inválido. Los dos son estado controlado, no datos de formulario. */}
              {primeraLiquidacion && openTarget !== null && (
                <label className={labelClass} htmlFor="payroll-open-start-date">
                  Desde qué día opera la nómina
                  <input
                    id="payroll-open-start-date"
                    type="date"
                    value={declaredStartDate}
                    min={declaredMin}
                    max={declaredMax}
                    onChange={(event) => {
                      setOpenError(null);
                      setOpenDeclaredStart(event.target.value);
                    }}
                    className={inputClass}
                  />
                  <span className="text-xs font-normal text-text-tertiary">
                    {declaredMin !== "" && declaredMax !== "" && (
                      <>Elige un día entre el {formatFullDate(declaredMin)} y el {formatFullDate(declaredMax)}: </>
                    )}
                    el primer ciclo se liquida desde ese día y su fijo paga sólo los días del rango.
                    Con el primer período creado, el arranque queda fijado y no se vuelve a preguntar.
                  </span>
                </label>
              )}

              {/*
                T6 (decisión 1 del dueño, 2026-10-06): el anclaje dejó de ser una
                sección de la pantalla y pasó a ser un PASO de este diálogo. Se
                rinde SÓLO cuando importa: la cadencia del ciclo elegido no tiene
                anclaje declarado, o el ciclo elegido está cubierto —total o
                parcialmente— por el anclaje ya declarado. Con el anclaje puesto
                y un ciclo no cubierto no hay nada que preguntar y el paso no
                ocupa lugar. La condición de gente activa de la cadencia sigue en
                pie (`activeCadences`), como en el aviso.
              */}
              {props.canAdmin && openAnchorStepVisible && openAnchorFrequency !== null && (
                <section className="rounded-md border border-border-color p-3 dark:border-border-color-2">
                  <p className="font-medium text-text-primary">Anclaje de la cadencia</p>
                  <p className="mt-1 text-sm text-text-secondary">
                    Hasta qué día se pagaron los sueldos de este grupo. No es la fecha del pago: es el
                    último día consumido y pagado de esa cadencia, y existe para que la primera
                    liquidación no vuelva a pagar días ya pagados.
                  </p>
                  {renderAnchorStep(openAnchorFrequency)}
                </section>
              )}
            </div>

            <form onSubmit={handleOpen} className="mt-4 flex flex-col gap-4">
              {openRangeText !== null && (
                <p className="text-xs text-text-tertiary">{openRangeText}</p>
              )}
              {openTrimmedNote !== null && (
                <p className="text-xs text-text-tertiary">{openTrimmedNote}</p>
              )}

              <div className="rounded-md border border-border-color bg-surface-hover p-3 text-sm text-text-secondary dark:border-border-color-2">
                <p className="font-medium text-text-primary">Períodos existentes</p>
                {periods.length === 0 ? (
                  // VACÍO dentro del diálogo: describe lo esperado (el primero
                  // de la lista), no bloquea nada y nunca anunció nada.
                  <>
                    <p className="mt-1">Sin períodos todavía: este será el primero.</p>
                    {/* F5 corregido (F8) + F10: cada período NUEVO sale de un
                        ciclo CERRADO —el rango no se escribe—, así que paga la
                        fracción entera de la cadencia, igual que las
                        siguientes. La EXCEPCIÓN es el primer ciclo —de esta
                        liquidación o de cada cadencia— cuando el arranque de la
                        nómina cae dentro de él: se recorta a ese día y se
                        prorratea por los días del rango (la regla del ciclo
                        parcial de F5).
                        Si hay que completar algo (por ejemplo, días que el
                        ciclo no alcanza a cubrir), se carga como bono u otro
                        descuento por empleado en el borrador, y ESE ajuste
                        exige su motivo. Nota informativa en texto plano, como
                        los otros vacíos del diálogo. */}
                    <p className="mt-1">
                      La primera liquidación recorta el ciclo al día desde el que declaraste que
                      opera la nómina y paga sólo los días del rango; los períodos siguientes son
                      ciclos completos y pagan la fracción entera de la cadencia. Si hay que
                      completar algo, se carga como bono u otro descuento por empleado en el
                      borrador, con su motivo.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="mt-1">
                      {periods.length === 1
                        ? "1 período registrado."
                        : `${periods.length} períodos registrados.`}
                    </p>
                    <ul className="mt-1 flex flex-col gap-1">
                      {periods.slice(0, PERIOD_VISIBLE_LIMIT).map((row) => (
                        <li key={row.id} className="flex items-center justify-between gap-3">
                          <span className="flex items-center gap-2">
                            <span>{formatPeriodLabel(row)}</span>
                            {/* F11: también acá la cadencia. Tres períodos del
                                mismo rango son tres filas iguales si nadie dice
                                de qué cadencia es cada uno. */}
                            <span className="text-xs text-text-secondary">
                              {periodCadenceLabel(row.frequency)}
                            </span>
                          </span>
                          <span className="text-xs text-text-tertiary">{row.status}</span>
                        </li>
                      ))}
                    </ul>
                    {periods.length > PERIOD_VISIBLE_LIMIT && (
                      <p className="mt-1">
                        {`y ${periods.length - PERIOD_VISIBLE_LIMIT} más (vea la lista de períodos de la pantalla).`}
                      </p>
                    )}
                  </>
                )}
                {draftPeriods.length > 0 && (
                  <p className="mt-2 text-text-tertiary">
                    {draftPeriods.length === 1
                      ? "Hay un período en borrador"
                      : `Hay ${draftPeriods.length} períodos en borrador`}
                    : no se pueden solapar rangos del mismo ciclo.
                  </p>
                )}
              </div>

              {rangeInvalid ? (
                // ESTADO calculado en vivo. Con el ciclo como única fuente del
                // rango esta rama no puede dispararse (el ciclo siempre termina
                // después de empezar); se conserva como guarda defensiva y como
                // el canal ya adoptado para el rango inválido, no como UI viva.
                //
                // `role="status"` explícito (polite): este aviso se DERIVA del
                // formulario, no es el desenlace de una acción enviada.
                // `destructive` derivaría `alert` (asertivo), y una región
                // asertiva que interrumpe a quien está eligiendo es el
                // antipatrón de sobreanuncio. Los fallos confirmados del mismo
                // archivo (arriba, `{error}`) siguen asertivos porque hay que
                // enterarse antes de salir.
                <Alert variant="destructive" role="status">
                  La fecha final no puede ser anterior a la inicial.
                </Alert>
              ) : overlap ? (
                // Mismo caso derivado en vivo y por la misma razón: `polite`.
                // F10: la frase dice lo que el diálogo deja hacer —elegir otro
                // ciclo— y no lo que ya no ofrece; el período que choca y su
                // estado quedan a la vista porque son el dato del rechazo.
                <Alert variant="destructive" role="status">
                  El rango se solapa con {formatPeriodLabel(overlap)} ({overlap.status}). Elija otro ciclo.
                </Alert>
              ) : openError ? (
                <Alert variant="destructive">{openError}</Alert>
              ) : null}

              <DialogFooter>
                <button type="button" className={ghostClass} onClick={closeOpenDialog}>
                  Cancelar
                </button>
                <button type="submit" disabled={busy || openTarget === null} className={buttonClass}>
                  {busy ? "Creando…" : "Crear"}
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {selected && (
        <Dialog
          open={detailDialogOpen}
          onOpenChange={(open) => {
            if (!open) closeDetail();
            else setDetailDialogOpen(open);
          }}
        >
          {/*
            El ancho que la liquidación necesita, no el de un modal normal. Con
            `max-w-6xl` y su `p-6` el diálogo ofrecía 1098px útiles en cualquier
            monitor, y las 12 columnas piden unos 1450: por eso la tabla leía
            apretada («espichada») sin que nada estuviera mal escrito. Este es
            el cambio que devuelve el espacio; el carril angosto lo resuelve
            `DataTable`, y el dinero alineado y los rótulos en una línea lo que
            se lee de un vistazo.
          */}
          <DialogContent className="sm:max-w-[96vw]" aria-busy={isViewPending}>
            <DialogHeader>
              <DialogTitle>
                Liquidación {selected.start_date} → {selected.end_date} ({selected.status})
              </DialogTitle>
            </DialogHeader>
            <div className="max-h-[calc(100dvh-12rem)] overflow-y-auto pr-1">
              {selected.status === "cerrado" ? (
                <>
                  <p className="mt-2 text-sm text-text-secondary">
                    Periodo cerrado. La liquidación quedó registrada.
                  </p>
                  <FixedBasisNote start={selected.start_date} end={selected.end_date} />
                  {detail && (
                    <PeriodDetailTable
                      items={detail.items}
                      employeeName={employeeName}
                      payLabel={employeePayLabel}
                      canPay={props.canPay}
                      onView={openItemDetail}
                      onViewSources={(item) =>
                        openSettlementSources(selected.id, item.employee_id)
                      }
                    />
                  )}
                  {/*
                    PA-2b: un período cerrado y equivocado no tenía salida —no
                    se borra, no se recalcula y sus días no se vuelven a
                    nominar—. La corrección es un REGISTRO con las dos
                    versiones, con motivo, y no mueve dinero. Sólo admin.
                  */}
                  {props.canAdmin && (
                    <section className="mt-5 rounded-md border border-border-color p-3 dark:border-border-color-2">
                      <h3 className="text-sm font-semibold text-text-primary">
                        Corrección del período
                      </h3>
                      {correction ? (
                        <>
                          <p className="mt-2 text-sm text-text-secondary">
                            {CORRECTION_MOVES_NO_MONEY}
                          </p>
                          <p className="mt-1 text-sm text-text-secondary">
                            {CORRECTION_DIFFERENCE_IS_MANUAL}
                          </p>
                          <p className="mt-1 text-sm text-text-tertiary">
                            {CORRECTION_ORIGINAL_STILL_SHOWN}
                          </p>
                          <p className="mt-2 text-xs text-text-tertiary">
                            {`Corregido el ${formatBogotaFullDateTime(correction.correction.corrected_at)} — motivo: ${correction.correction.reason}`}
                          </p>
                          <CorrectionComparison view={correction.view} employeeName={employeeName} />
                        </>
                      ) : (
                        <>
                          <p className="mt-2 text-sm text-text-secondary">
                            La liquidación de este período ya está firmada. Si quedó mal, se corrige sin
                            reabrirlo: se recalcula con las reglas vigentes y se guarda una corrección con las
                            dos versiones. NO mueve dinero.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionError(null);
                              setCorrectionDialogOpen(true);
                            }}
                            className={`${buttonClass} mt-3`}
                          >
                            Corregir período (recalcula con las reglas vigentes)
                          </button>
                        </>
                      )}
                    </section>
                  )}
                </>
              ) : props.canAdmin ? (
                <>
                  <p className="mt-3 text-sm text-text-secondary">
                    Tabla del borrador: ajuste bonos y otros descuentos por empleado y recalcule si hubo
                    cambios.
                  </p>
                  <FixedBasisNote start={selected.start_date} end={selected.end_date} />
                  <DraftPayrollTable
                    rows={draftRows}
                    employeeName={employeeName}
                    payLabel={employeePayLabel}
                    adjustmentValue={adjustmentValue}
                    adjustmentReasonValue={adjustmentReasonValue}
                    onEditAdjustment={openAdjustmentDialog}
                    canPay={props.canPay}
                    onView={openItemDetail}
                    onViewSources={(item) =>
                      openSettlementSources(selected.id, item.employee_id)
                    }
                  />
                  {pendingItems.length > 0 && (
                    // ESTADO que bloquea el cierre de la nómina: el botón
                    // "Cerrar nómina" queda deshabilitado hasta pagar todo.
                    // No es un error — es un pendiente — así que la variante
                    // deliberada es `warning`, que es además el par de tokens
                    // que el marcado ya usaba (bg-warning-light + text-warning).
                    <Alert variant="warning" className="mt-4">
                      <p>
                        {`Pendientes de pago (${pendingItems.length}): páguelos todos antes de cerrar la nómina.`}
                      </p>
                      <ul className="mt-1 flex flex-col gap-0.5">
                        {pendingItems.slice(0, PENDING_VISIBLE_LIMIT).map((item) => (
                          <li key={item.id}>
                            {employeeName(item.employee_id)} — {formatMoney(item.remaining)}
                          </li>
                        ))}
                      </ul>
                      {pendingItems.length > PENDING_VISIBLE_LIMIT && (
                        <p className="mt-1">
                          {`y ${pendingItems.length - PENDING_VISIBLE_LIMIT} más (vea la columna Saldo de la tabla).`}
                        </p>
                      )}
                    </Alert>
                  )}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => void handleRecalculate()}
                      disabled={busy}
                      className={buttonClass}
                    >
                      {busy ? "Recalculando…" : "Recalcular borrador"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleClose()}
                      disabled={busy || pendingItems.length > 0}
                      title={
                        pendingItems.length > 0
                          ? "Hay empleados con saldo pendiente de pago."
                          : undefined
                      }
                      className={buttonClass}
                    >
                      {busy ? "Cerrando…" : "Cerrar nómina"}
                    </button>
                  </div>
                </>
              ) : (
                detail && (
                  <PeriodDetailTable
                    items={detail.items}
                    employeeName={employeeName}
                    payLabel={employeePayLabel}
                    canPay={props.canPay}
                    onView={openItemDetail}
                    onViewSources={(item) =>
                      openSettlementSources(selected.id, item.employee_id)
                    }
                  />
                )
              )}
            </div>
            <DialogFooter>
              {selected.status === "borrador" && props.canAdmin && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  disabled={busy}
                  className={dangerOutlineClass}
                >
                  Borrar borrador
                </button>
              )}
              <button type="button" className={ghostClass} onClick={closeDetail}>
                Cancelar
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Detalle de un ítem en modal propio, apilado sobre el del período. */}
      {detailTarget && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setDetailTargetId(null);
          }}
        >
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>Desglose de {employeeName(detailTarget.employee_id)}</DialogTitle>
              <DialogDescription>Comisiones y pagos del período.</DialogDescription>
            </DialogHeader>
            <ExpandedItemPanel
              item={detailTarget}
              methods={props.methods}
              canPay={props.canPay && detailTarget.remaining > 0}
              busy={busy}
              error={paymentError}
              portions={itemPortions(detailTarget.id)}
              onPortionChange={(key, patch) => changePortion(detailTarget.id, key, patch)}
              onAddPortion={() => addPortion(detailTarget)}
              onRemovePortion={(key) => removePortion(detailTarget.id, key)}
              onTotalize={() => totalizePortions(detailTarget)}
              onPay={() => void handlePay(detailTarget)}
            />
            <DialogFooter className="mt-4">
              <button type="button" className={ghostClass} onClick={() => setDetailTargetId(null)}>
                Cerrar
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {monthPaymentTarget && (
        <Dialog open onOpenChange={(open) => !open && setMonthPaymentTarget(null)}>
          <DialogContent className="max-w-xl">
            <DialogHeader><DialogTitle>Detalle de pagos</DialogTitle></DialogHeader>
            {monthPaymentBusy ? <p className="text-sm text-text-tertiary">Leyendo pagos…</p> : null}
            {monthPaymentError ? <Alert variant="destructive">{monthPaymentError}</Alert> : null}
            {monthPaymentRows ? (
              <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm">
                <thead><tr className={tableHeaderClass}><th className={tableCellClass}>Método</th><th className={moneyHeadClass}>Monto</th><th className={tableCellClass}>Fecha</th><th className={tableCellClass}>Pagó</th></tr></thead>
                <tbody>{monthPaymentRows.map((payment) => <tr key={payment.id} className={tableRowClass}><td className={tableCellClass}>{methodLabel(payment.method_code)}</td><td className={moneyCellClass}>{formatMoney(payment.amount)}</td><td className={tableCellClass}>{formatBogotaFullDateTime(payment.paid_at)}</td><td className={tableCellClass}>{payment.paid_by_name ?? "—"}</td></tr>)}</tbody>
              </table></div>
            ) : null}
            <DialogFooter><button type="button" className={ghostClass} onClick={() => setMonthPaymentTarget(null)}>Cerrar</button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {adjustmentDialog && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setAdjustmentDialog(null);
          }}
        >
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>
                {adjustmentDialog.field === "bonuses" ? "Editar bonos" : "Editar otros descuentos"}
              </DialogTitle>
              <DialogDescription>{employeeName(adjustmentDialog.employeeId)}</DialogDescription>
            </DialogHeader>
            <form onSubmit={saveAdjustmentDialog} className="mt-4 flex flex-col gap-4">
              <label className={labelClass} htmlFor="payroll-adjustment-value">
                Nuevo valor
                <MoneyInput
                  id="payroll-adjustment-value"
                  value={adjustmentDialog.value}
                  onValueChange={(value) => {
                    setAdjustmentDialog({ ...adjustmentDialog, value });
                    setAdjustmentError(null);
                  }}
                  className={inputClass}
                  autoFocus
                />
              </label>
              <label className={labelClass} htmlFor="payroll-adjustment-reason">
                Motivo
                <textarea
                  id="payroll-adjustment-reason"
                  value={adjustmentDialog.reason}
                  onChange={(event) => {
                    setAdjustmentDialog({ ...adjustmentDialog, reason: event.target.value });
                    setAdjustmentError(null);
                  }}
                  maxLength={ADJUSTMENT_REASON_MAX_LENGTH}
                  rows={2}
                  className={inputClass}
                />
              </label>
              {adjustmentError ? <Alert variant="destructive">{adjustmentError}</Alert> : null}
              <DialogFooter>
                <button type="button" className={ghostClass} onClick={() => setAdjustmentDialog(null)}>
                  Cancelar
                </button>
                <button type="submit" className={buttonClass}>
                  Aplicar
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/*
        F6: modal "Ver facturas y vales" de la liquidación de UN empleado.
        Apilado sobre el detalle del período y con su propio `DialogTitle`.
      */}
      {sourcesTarget && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closeSettlementSources();
          }}
        >
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>
                {`Facturas y vales de ${employeeName(sourcesTarget.employeeId)}`}
              </DialogTitle>
              <DialogDescription>
                Elija qué revisar. Cada lista se carga al abrirla.
              </DialogDescription>
            </DialogHeader>
            <div className="max-h-[calc(100dvh-12rem)] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Fuentes de la liquidación">
                {(["invoices", "vouchers"] as const).map((kind) => {
                  const selected = selectedSourceKind === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => void toggleSettlementSourceKind(kind)}
                      aria-pressed={selected}
                      className={cn(ghostClass, "justify-between", selected && "border-primary-600 bg-primary-600/10")}
                    >
                      <span>{settlementSourceLabel(kind)}</span>
                    </button>
                  );
                })}
              </div>
              {selectedSourceKind ? (
                <SettlementSourcesPanel
                  invoiceSources={invoiceSources}
                  voucherSources={voucherSources}
                  selectedKind={selectedSourceKind}
                  item={itemByEmployee.get(sourcesTarget.employeeId) ?? null}
                  busy={sourcesBusy[selectedSourceKind]}
                  onViewInvoice={(invoiceId) => void openInvoiceDetail(invoiceId)}
                  onViewVoucher={(voucher) => void openVoucherDetail(voucher)}
                />
              ) : null}
            </div>
            <DialogFooter className="mt-4">
              <button type="button" className={ghostClass} onClick={closeSettlementSources}>
                Cerrar
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/*
        PA-2b: corrección de un período cerrado. El motivo es obligatorio y el
        diálogo dice, en el mismo lugar donde se firma, que la corrección no
        mueve dinero y que la diferencia se salda con un pago extraordinario.
      */}
      {invoiceTargetId && (
        <Dialog open onOpenChange={(open) => !open && setInvoiceTargetId(null)}>
          <DialogContent className="w-[calc(100%-2rem)] max-w-7xl">
            <DialogHeader>
              <DialogTitle>Detalle de factura</DialogTitle>
            </DialogHeader>
            {invoiceBusy ? (
              <p className="text-sm text-text-tertiary">Leyendo la factura…</p>
            ) : invoiceDetail ? (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border-color pb-4">
                  <div><p className="text-lg font-bold">Factura #{invoiceDetail.invoice.consecutive_number}</p><p className="text-sm text-text-secondary">Detalle administrativo de la liquidación</p></div>
                  <div className="text-right"><span className="text-sm text-text-secondary">{invoiceDetail.invoice.status}</span><p className="mt-2 text-lg font-semibold">{formatMoney(invoiceDetail.invoice.total)}</p></div>
                </div>
                <DataTable minWidth="lg" wrapperClassName="rounded-md border border-border-color"><thead><tr className={tableHeaderClass}><th className={headCellClass}>Descripción</th><th className={moneyHeadClass}>Cant.</th><th className={moneyHeadClass}>V. unitario</th><th className={moneyHeadClass}>Subtotal</th><th className={headCellClass}>Origen comisión</th></tr></thead><tbody>{invoiceDetail.items.map((row) => <tr key={row.id} className={tableRowClass}><td className={cn(tableCellClass, "max-w-64 truncate")} title={row.custom_name ?? detailLineLabel(row.item_type)}>{row.custom_name ?? detailLineLabel(row.item_type)}</td><td className={moneyCellClass}>{row.qty}</td><td className={moneyCellClass}>{formatMoney(row.unit_price)}</td><td className={moneyCellClass}>{formatMoney(row.subtotal)}</td><td className={cn(tableCellClass, "whitespace-nowrap")}>{invoiceCommissionOrigin(row)}</td></tr>)}</tbody></DataTable>
                <div className="flex justify-end"><dl className="w-full max-w-md space-y-2 rounded-md border border-border-color p-4 text-sm"><div className="flex justify-between gap-3"><dt>Subtotal</dt><dd>{formatMoney(invoiceDetail.invoice.subtotal)}</dd></div><div className="flex justify-between gap-3"><dt>Descuento</dt><dd>{formatMoney(invoiceDetail.invoice.discount)}</dd></div><div className="flex justify-between gap-3"><dt>Impuestos</dt><dd>{formatMoney(invoiceDetail.invoice.tax)}</dd></div><div className="flex justify-between gap-3 border-t border-border-color pt-2 text-base font-semibold"><dt>Total</dt><dd>{formatMoney(invoiceDetail.invoice.total)}</dd></div></dl></div>
              </div>
            ) : <p className="text-sm text-text-tertiary">No se pudo abrir la factura.</p>}
            <DialogFooter><button type="button" className={ghostClass} onClick={() => setInvoiceTargetId(null)}>Cerrar</button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {voucherTargetId && (
        <Dialog open onOpenChange={(open) => !open && setVoucherTargetId(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>Detalle del vale</DialogTitle></DialogHeader>
            {voucherBusy ? <p className="text-sm text-text-tertiary">Leyendo el vale…</p> : voucherDetail ? (
              <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><SourceDetailField label="Empleado">{employeeName(voucherDetail.employee_id)}</SourceDetailField><SourceDetailField label="Monto">{formatMoney(voucherDetail.amount)}</SourceDetailField><SourceDetailField label="Fecha de solicitud">{formatFullDate(voucherDetail.request_date)}</SourceDetailField><SourceDetailField label="Estado">{voucherDetail.status}{voucherDetail.status === "descontada" ? " (ya descontado en nómina)" : ""}</SourceDetailField><SourceDetailField label="Método de pago">{voucherDetail.method_code ? methodLabel(voucherDetail.method_code) : "—"}</SourceDetailField><SourceDetailField label="Abierto por">{voucherDetail.created_by_name ?? "—"}</SourceDetailField><SourceDetailField label="Aprobado por">{voucherDetail.approved_by_name ?? "—"}</SourceDetailField><SourceDetailField label="Observación">{voucherDetail.observation ?? "—"}</SourceDetailField><SourceDetailField label="Identificador">{voucherDetail.id}</SourceDetailField></dl>
            ) : <p className="text-sm text-text-tertiary">No se pudo abrir el vale.</p>}
            <DialogFooter><button type="button" className={ghostClass} onClick={() => setVoucherTargetId(null)}>Cerrar</button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {props.canAdmin && selected && (
        <Dialog
          open={correctionDialogOpen}
          onOpenChange={(open) => {
            if (!open) closeCorrectionDialog();
            else setCorrectionDialogOpen(true);
          }}
        >
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Corregir período cerrado</DialogTitle>
              <DialogDescription>{CORRECTION_KEEPS_ORIGINAL}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCorrectPeriod} className="mt-4 flex flex-col gap-4">
              <p className="text-sm text-text-secondary">{CORRECTION_MOVES_NO_MONEY}</p>
              <p className="text-sm text-text-secondary">{CORRECTION_DIFFERENCE_IS_MANUAL}</p>

              <label className={labelClass} htmlFor="payroll-correction-reason">
                Motivo de la corrección
                <textarea
                  id="payroll-correction-reason"
                  value={correctionReason}
                  onChange={(event) => {
                    setCorrectionReason(event.target.value);
                    setCorrectionError(null);
                  }}
                  rows={2}
                  maxLength={500}
                  placeholder="Por qué se corrige (por ejemplo: el fijo se pagó completo cuando correspondía la parte de los días)"
                  className={inputClass}
                  required
                />
              </label>

              {correctionError ? <Alert variant="destructive">{correctionError}</Alert> : null}

              <DialogFooter>
                <button type="button" className={ghostClass} onClick={closeCorrectionDialog}>
                  Cancelar
                </button>
                <button type="submit" disabled={correctionBusy} className={buttonClass}>
                  {correctionBusy ? "Corrigiendo…" : "Corregir período"}
                </button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Confirmación clásica: ¿Está seguro? … Cancelar/Borrar. */}
      {selected && (
        <Dialog
          open={confirmDeleteOpen}
          onOpenChange={(open) => {
            if (!open && !busy) setConfirmDeleteOpen(false);
          }}
        >
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Borrar borrador</DialogTitle>
              <DialogDescription>
                ¿Está seguro de borrar el borrador {selected.start_date} → {selected.end_date}? Se
                eliminarán sus ítems y pagos, y los vales que haya descontado volverán a su estado
                anterior. No se puede deshacer.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4">
              <button
                type="button"
                className={ghostClass}
                onClick={() => setConfirmDeleteOpen(false)}
                disabled={busy}
              >
                Cancelar
              </button>
              <button
                type="button"
                className={dangerSolidClass}
                onClick={() => void handleDelete()}
                disabled={busy}
              >
                {busy ? "Borrando…" : "Borrar borrador"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

    </Tabs>
  );
}
