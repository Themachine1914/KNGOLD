import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { COMPANY } from "@/lib/constants";
import { formatRD } from "@/lib/pricing";

export type ChecksPdfRow = {
  customerName: string;
  quoteNumber: number | null;
  bank: string | null;
  checkNumber: string | null;
  statusLabel: string;
  amount: number;
  /** La factura se anuló o venció: el cheque sale pero no suma. */
  annulled: boolean;
};

export type ChecksPdfDay = {
  label: string;
  total: number;
  rows: ChecksPdfRow[];
};

export type ChecksPdfData = {
  generatedAt: Date;
  generatedBy: string | null;
  periodLabel: string;
  filterLabel: string | null;
  total: number;
  count: number;
  customers: number;
  pending: number;
  collected: number;
  bounced: number;
  days: ChecksPdfDay[];
};

const GOLD = "#9a7a2f";
const INK = "#151311";
const MUTED = "#6b645b";
const LINE = "#e4ddd2";
const CREAM = "#f6f3ec";

const styles = StyleSheet.create({
  page: {
    paddingTop: 28,
    paddingHorizontal: 32,
    paddingBottom: 48,
    fontSize: 9.5,
    fontFamily: "Helvetica",
    color: INK,
  },
  brand: { fontSize: 18, marginBottom: 2 },
  gold: { color: GOLD },
  muted: { color: MUTED, marginBottom: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
  },
  title: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 3 },
  period: { fontSize: 12, fontFamily: "Helvetica-Bold", marginBottom: 1 },
  kpis: { flexDirection: "row", marginTop: 8, marginBottom: 12 },
  kpi: {
    flex: 1,
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: CREAM,
    padding: 7,
    borderRadius: 4,
    marginRight: 6,
  },
  kpiLast: {
    flex: 1,
    borderWidth: 1,
    borderColor: LINE,
    backgroundColor: CREAM,
    padding: 7,
    borderRadius: 4,
  },
  kpiLabel: { fontSize: 7.5, color: MUTED, marginBottom: 3, textTransform: "uppercase" },
  kpiValue: { fontSize: 11, fontFamily: "Helvetica-Bold" },
  dayHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    backgroundColor: CREAM,
    paddingVertical: 4,
    paddingHorizontal: 6,
    borderBottomWidth: 1,
    borderBottomColor: LINE,
    fontFamily: "Helvetica-Bold",
    marginTop: 8,
  },
  row: {
    flexDirection: "row",
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: LINE,
  },
  colCustomer: { width: "38%" },
  colCheck: { width: "30%", color: MUTED },
  colStatus: { width: "14%" },
  colAmount: { width: "18%", textAlign: "right" },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 10,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: INK,
    fontFamily: "Helvetica-Bold",
    fontSize: 11,
  },
  empty: { marginTop: 16, color: MUTED, textAlign: "center" },
  footer: {
    position: "absolute",
    bottom: 22,
    left: 32,
    right: 32,
    color: MUTED,
    fontSize: 8,
    flexDirection: "row",
    justifyContent: "space-between",
  },
});

function fmtDate(d: Date) {
  const timeZone = "America/Santo_Domingo";
  const date = d.toLocaleDateString("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone,
  });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  return `${date}, ${time}`;
}

function capitalize(s: string) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function ChecksProjectionDocument({ data }: { data: ChecksPdfData }) {
  return (
    <Document title={`Relación de cobros · ${data.periodLabel}`} author={COMPANY.brand}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header} fixed>
          <View>
            <Text style={styles.brand}>
              KN <Text style={styles.gold}>GOLD</Text>
            </Text>
            <Text style={styles.muted}>
              {COMPANY.legalName} · RNC {COMPANY.rnc}
            </Text>
            <Text style={styles.muted}>{COMPANY.phone}</Text>
          </View>
          <View>
            <Text style={styles.title}>Relación de cobros</Text>
            <Text style={styles.muted}>Cheques de garantía</Text>
            <Text style={styles.muted}>Documento interno</Text>
          </View>
        </View>

        <Text style={styles.period}>{capitalize(data.periodLabel)}</Text>
        <Text style={styles.muted}>
          {data.filterLabel ? `Solo cheques ${data.filterLabel} · ` : ""}
          {data.count} cheque{data.count === 1 ? "" : "s"} · {data.customers} cliente
          {data.customers === 1 ? "" : "s"}
        </Text>

        <View style={styles.kpis}>
          <View style={styles.kpi}>
            <Text style={styles.kpiLabel}>Total del listado</Text>
            <Text style={styles.kpiValue}>{formatRD(data.total)}</Text>
          </View>
          <View style={styles.kpi}>
            <Text style={styles.kpiLabel}>Por cobrar</Text>
            <Text style={[styles.kpiValue, { color: GOLD }]}>{formatRD(data.pending)}</Text>
          </View>
          <View style={styles.kpi}>
            <Text style={styles.kpiLabel}>Cobrado</Text>
            <Text style={styles.kpiValue}>{formatRD(data.collected)}</Text>
          </View>
          <View style={styles.kpiLast}>
            <Text style={styles.kpiLabel}>Devuelto</Text>
            <Text style={styles.kpiValue}>{formatRD(data.bounced)}</Text>
          </View>
        </View>

        {data.days.length === 0 ? (
          <Text style={styles.empty}>No hay cheques en este periodo.</Text>
        ) : (
          data.days.map((day) => (
            <View key={day.label} wrap={day.rows.length > 12}>
              <View style={styles.dayHeader} wrap={false}>
                <Text>{capitalize(day.label)}</Text>
                <Text>{formatRD(day.total)}</Text>
              </View>
              {day.rows.map((r, i) => (
                <View key={i} style={styles.row} wrap={false}>
                  <Text style={styles.colCustomer}>
                    {r.customerName}
                    {"\n"}
                    <Text style={{ color: MUTED, fontSize: 8 }}>
                      {r.quoteNumber ? `Factura #${r.quoteNumber}` : "Sin pedido"}
                      {r.annulled ? " · anulada, no suma" : ""}
                    </Text>
                  </Text>
                  <Text style={styles.colCheck}>
                    {[r.bank, r.checkNumber ? `No. ${r.checkNumber}` : null].filter(Boolean).join(" · ") ||
                      "—"}
                  </Text>
                  <Text style={styles.colStatus}>{r.statusLabel}</Text>
                  <Text
                    style={[
                      styles.colAmount,
                      r.annulled ? { color: MUTED, textDecoration: "line-through" } : {},
                    ]}
                  >
                    {formatRD(r.amount)}
                  </Text>
                </View>
              ))}
            </View>
          ))
        )}

        {data.days.length > 0 ? (
          <View style={styles.totalRow} wrap={false}>
            <Text>Total</Text>
            <Text>{formatRD(data.total)}</Text>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>
            Generado el {fmtDate(data.generatedAt)}
            {data.generatedBy ? ` por ${data.generatedBy}` : ""}. Documento interno KN GOLD.
          </Text>
          <Text render={({ pageNumber, totalPages }) => `Página ${pageNumber} de ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
