import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Guardrails } from "@/lib/brand";
import { colors } from "@/lib/theme";
import type { MarketingItem } from "@/lib/types";

export function totalMinutes(shots: { est_minutes: number }[] | null | undefined): number {
  return (shots ?? []).reduce((sum, s) => sum + (Number(s.est_minutes) || 0), 0);
}

export function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = Math.round(total % 60);
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}

const s = StyleSheet.create({
  page: { padding: 36, fontSize: 9.5, color: colors.ink, fontFamily: "Helvetica" },
  brandBar: { height: 4, backgroundColor: colors.brand, marginBottom: 14 },
  brand: { fontSize: 9, letterSpacing: 2, color: colors.brand, fontFamily: "Helvetica-Bold" },
  title: { fontSize: 22, fontFamily: "Helvetica-Bold", marginTop: 4, marginBottom: 10 },
  metaGrid: { flexDirection: "row", flexWrap: "wrap", marginBottom: 6 },
  metaCell: { width: "50%", marginBottom: 6, paddingRight: 8 },
  label: { fontSize: 7.5, color: colors.muted, textTransform: "uppercase", marginBottom: 1 },
  h2: {
    fontSize: 13,
    fontFamily: "Helvetica-Bold",
    marginTop: 16,
    marginBottom: 6,
    color: colors.brand,
  },
  field: { marginBottom: 6 },
  fieldLabel: { fontFamily: "Helvetica-Bold", marginBottom: 1 },
  card: { borderWidth: 1, borderColor: colors.line, padding: 8, marginBottom: 8 },
  cardTitle: { fontFamily: "Helvetica-Bold", fontSize: 10.5, marginBottom: 4 },
  tableHead: {
    flexDirection: "row",
    backgroundColor: colors.ink,
    color: colors.white,
    fontFamily: "Helvetica-Bold",
    fontSize: 8,
  },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.line },
  cell: { padding: 4, fontSize: 8 },
  must: { color: colors.brand, fontFamily: "Helvetica-Bold" },
  total: { marginTop: 6, fontFamily: "Helvetica-Bold", textAlign: "right" },
  guard: {
    marginTop: 18,
    padding: 10,
    backgroundColor: colors.surface,
    borderLeftWidth: 3,
    borderLeftColor: colors.brand,
  },
  guardTitle: { fontFamily: "Helvetica-Bold", marginBottom: 4 },
  footer: {
    position: "absolute",
    bottom: 18,
    left: 36,
    right: 36,
    fontSize: 7.5,
    color: colors.muted,
    textAlign: "center",
  },
});

const COLS = [
  { key: "number", label: "#", w: "4%" },
  { key: "scene", label: "Scene", w: "17%" },
  { key: "framing", label: "Framing", w: "13%" },
  { key: "action", label: "Action", w: "19%" },
  { key: "talent", label: "Talent", w: "10%" },
  { key: "product", label: "Product", w: "11%" },
  { key: "props", label: "Props", w: "10%" },
  { key: "est_minutes", label: "Min", w: "6%" },
  { key: "priority", label: "Priority", w: "10%" },
] as const;

function Meta({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <View style={s.metaCell}>
      <Text style={s.label}>{label}</Text>
      <Text>{value || "Not set"}</Text>
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.field}>
      <Text style={s.fieldLabel}>{label}</Text>
      <Text>{value || "-"}</Text>
    </View>
  );
}

export function BriefDocument({ item, guardrails }: { item: MarketingItem; guardrails: Guardrails }) {
  const shots = item.shot_list ?? [];
  return (
    <Document title={`${item.title} - HTG brief`} author="Harry Taylor Golf">
      <Page size="LETTER" style={s.page} wrap>
        <View style={s.brandBar} />
        <Text style={s.brand}>HARRY TAYLOR GOLF</Text>
        <Text style={s.title}>{item.title}</Text>
        <View style={s.metaGrid}>
          <Meta label="Category" value={item.category} />
          <Meta label="Product line" value={item.product_line} />
          <Meta label="Shoot date" value={item.shoot_date} />
          <Meta label="Location" value={item.shoot_location} />
          <Meta label="Deliverables" value={item.deliverables} />
        </View>
        {item.idea ? <Field label="Idea" value={item.idea} /> : null}

        {item.concept ? (
          <View>
            <Text style={s.h2}>Concept</Text>
            <Field label="Hook" value={item.concept.hook} />
            <Field label="Story" value={item.concept.story} />
            <Field label="Key message" value={item.concept.key_message} />
            <Field label="Proof" value={item.concept.proof} />
            <Field label="Call to action" value={item.concept.call_to_action} />
            <Field label="Tone notes" value={item.concept.tone_notes} />
          </View>
        ) : null}

        {item.locations && item.locations.length > 0 ? (
          <View>
            <Text style={s.h2}>Locations</Text>
            {item.locations.map((loc, i) => (
              <View key={i} style={s.card} wrap={false}>
                <Text style={s.cardTitle}>
                  {i + 1}. {loc.name}
                </Text>
                <Field label="Why it fits" value={loc.why_it_fits} />
                <Field label="What to shoot" value={loc.what_to_shoot} />
                <Field label="Check before booking" value={loc.check_before_booking} />
              </View>
            ))}
          </View>
        ) : null}

        {shots.length > 0 ? (
          <View>
            <Text style={s.h2}>Shot list</Text>
            <View style={s.tableHead} fixed>
              {COLS.map((c) => (
                <Text key={c.key} style={[s.cell, { width: c.w }]}>
                  {c.label}
                </Text>
              ))}
            </View>
            {shots.map((shot, i) => (
              <View key={i} style={s.row} wrap={false}>
                {COLS.map((c) => (
                  <Text
                    key={c.key}
                    style={[
                      s.cell,
                      { width: c.w },
                      c.key === "priority" && shot.priority === "must" ? s.must : {},
                    ]}
                  >
                    {c.key === "priority"
                      ? shot.priority === "must"
                        ? "MUST"
                        : "Nice"
                      : String(shot[c.key])}
                  </Text>
                ))}
              </View>
            ))}
            <Text style={s.total}>Total estimated time: {formatMinutes(totalMinutes(shots))}</Text>
          </View>
        ) : null}

        <View style={s.guard} wrap={false}>
          <Text style={s.guardTitle}>Brand guardrails</Text>
          {guardrails.tone ? <Text style={{ marginBottom: 4 }}>Tone: {guardrails.tone}</Text> : null}
          {guardrails.doNots.length > 0 ? (
            <View>
              <Text style={s.fieldLabel}>Do not</Text>
              {guardrails.doNots.map((d, i) => (
                <Text key={i}>- {d}</Text>
              ))}
            </View>
          ) : null}
        </View>

        <Text
          style={s.footer}
          fixed
          render={({ pageNumber, totalPages }) =>
            `Harry Taylor Golf - ${item.title} - page ${pageNumber} of ${totalPages}`
          }
        />
      </Page>
    </Document>
  );
}
