import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import type { Guardrails } from "@/lib/brand";
import { BRIEF_KEYS, BRIEF_LABELS } from "@/lib/brief";
import { formatDate, formatMinutes, todayIso } from "@/lib/format";
import { groupShotsByScene, shotTotals, totalMinutes } from "@/lib/shots";
import { colors } from "@/lib/theme";
import type { MarketingItem } from "@/lib/types";

// Kept as exports for existing callers and tests.
export { formatMinutes, totalMinutes };

const SERIF = "Times-Roman";
const SERIF_ITALIC = "Times-Italic";
const SANS = "Helvetica";
const SANS_BOLD = "Helvetica-Bold";

const s = StyleSheet.create({
  page: { paddingTop: 44, paddingBottom: 58, paddingHorizontal: 44, fontSize: 9.5, color: colors.ink2, fontFamily: SANS },
  // Line height lives on text styles: on the Page it stops react-pdf drawing the page-number footer.
  body: { lineHeight: 1.45 },
  topBar: { position: "absolute", top: 0, left: 0, right: 0, height: 5, backgroundColor: colors.brand },

  // Header
  headRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end" },
  brand: { fontSize: 8, letterSpacing: 2.4, color: colors.brand, fontFamily: SANS_BOLD },
  docType: { fontSize: 7.5, letterSpacing: 1.6, color: colors.muted, fontFamily: SANS_BOLD },
  title: { fontSize: 28, fontFamily: SERIF, color: colors.ink, marginTop: 14, lineHeight: 1.1 },
  pills: { flexDirection: "row", marginTop: 8 },
  pill: { fontSize: 7.5, color: colors.ink2, borderWidth: 0.75, borderColor: colors.lineStrong, borderRadius: 8, paddingHorizontal: 7, paddingTop: 3, paddingBottom: 2.5, marginRight: 5, lineHeight: 1 },

  // Facts
  facts: { flexDirection: "row", marginTop: 18, borderTopWidth: 1, borderTopColor: colors.ink, borderBottomWidth: 0.75, borderBottomColor: colors.line },
  fact: { flex: 1, paddingVertical: 9, paddingRight: 10 },
  factWide: { flex: 1.4, paddingVertical: 9, paddingRight: 10 },
  factLabel: { fontSize: 6.5, letterSpacing: 1.2, color: colors.muted, fontFamily: SANS_BOLD, marginBottom: 3 },
  factValue: { fontSize: 10, color: colors.ink, lineHeight: 1.35 },
  factSub: { fontSize: 8, color: colors.brand, marginTop: 1 },
  idea: { marginTop: 14, fontSize: 11, lineHeight: 1.5, color: colors.ink2, fontFamily: SERIF },

  // Sections
  h2Row: { flexDirection: "row", alignItems: "baseline", marginTop: 26, marginBottom: 10, paddingBottom: 5, borderBottomWidth: 0.75, borderBottomColor: colors.line },
  h2Num: { fontSize: 9, color: colors.muted, fontFamily: SERIF, marginRight: 8 },
  h2: { fontSize: 17, fontFamily: SERIF, color: colors.ink },
  h2Meta: { marginLeft: "auto", fontSize: 8, color: colors.muted },

  // Concept
  hook: { borderLeftWidth: 2, borderLeftColor: colors.brand, paddingLeft: 12, paddingVertical: 2, marginBottom: 12 },
  hookLabel: { fontSize: 6.5, letterSpacing: 1.2, color: colors.muted, fontFamily: SANS_BOLD, marginBottom: 4 },
  hookText: { fontSize: 16, fontFamily: SERIF_ITALIC, color: colors.ink, lineHeight: 1.3 },
  row: { flexDirection: "row", paddingVertical: 6, borderTopWidth: 0.5, borderTopColor: colors.line },
  rowLabel: { width: "22%", fontSize: 6.5, letterSpacing: 1.1, color: colors.muted, fontFamily: SANS_BOLD, paddingTop: 2 },
  rowValue: { width: "78%" },
  keyMessage: { fontFamily: SERIF, fontSize: 12, color: colors.ink, lineHeight: 1.3 },
  cta: { fontFamily: SANS_BOLD, color: colors.ink },

  // Locations
  locRow: { flexDirection: "row", marginHorizontal: -5 },
  loc: { flex: 1, marginHorizontal: 5, borderWidth: 0.75, borderColor: colors.line, borderRadius: 3, padding: 9 },
  locEyebrow: { fontSize: 6.5, letterSpacing: 1.2, color: colors.muted, fontFamily: SANS_BOLD },
  locName: { fontSize: 11.5, fontFamily: SERIF, color: colors.ink, marginTop: 3, marginBottom: 6, lineHeight: 1.2 },
  locLabel: { fontSize: 7.5, fontFamily: SANS_BOLD, color: colors.ink, marginTop: 7, marginBottom: 1.5 },
  locText: { fontSize: 8.5, color: colors.ink2, lineHeight: 1.45 },
  check: { marginTop: 8, backgroundColor: colors.warnSoft, borderWidth: 0.75, borderStyle: "dashed", borderColor: colors.warnLine, borderRadius: 2, padding: 6 },
  checkLabel: { fontSize: 6.5, letterSpacing: 1.1, color: colors.warn, fontFamily: SANS_BOLD, marginBottom: 3 },
  checkItem: { flexDirection: "row", marginTop: 2 },
  box: { width: 6.5, height: 6.5, flexShrink: 0, borderWidth: 0.75, borderColor: colors.warn, marginTop: 3, marginRight: 5 },

  // Shot list
  totals: { flexDirection: "row", borderWidth: 0.75, borderColor: colors.line, borderRadius: 3, marginBottom: 10 },
  total: { flex: 1, paddingVertical: 7, paddingHorizontal: 10 },
  totalDivider: { borderLeftWidth: 0.75, borderLeftColor: colors.line },
  totalLabel: { fontSize: 6.5, letterSpacing: 1.1, color: colors.muted, fontFamily: SANS_BOLD },
  totalValue: { fontSize: 15, fontFamily: SERIF, color: colors.ink, marginTop: 3, lineHeight: 1.15 },
  totalValueKey: { color: colors.brand },
  totalSub: { fontSize: 7, color: colors.muted, marginTop: 2 },
  th: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: colors.ink, paddingBottom: 4 },
  thCell: { fontSize: 6.5, letterSpacing: 1, color: colors.muted, fontFamily: SANS_BOLD, paddingRight: 6 },
  group: { flexDirection: "row", alignItems: "baseline", backgroundColor: colors.surface, paddingVertical: 4, paddingHorizontal: 5, marginTop: 4 },
  groupName: { fontSize: 10.5, fontFamily: SERIF, color: colors.ink },
  groupMeta: { fontSize: 7, color: colors.muted, marginLeft: 8 },
  tr: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: colors.line, paddingVertical: 5 },
  td: { fontSize: 8, paddingRight: 6, color: colors.ink2, lineHeight: 1.35 },
  num: { fontFamily: SERIF, fontSize: 9.5, color: colors.muted, paddingLeft: 5 },
  action: { fontSize: 8.5, fontFamily: SANS_BOLD, color: colors.ink, lineHeight: 1.3 },
  framing: { fontSize: 7.5, color: colors.muted, marginTop: 1 },
  must: { fontSize: 6.5, fontFamily: SANS_BOLD, color: colors.brand, borderWidth: 0.75, borderColor: colors.brand, borderRadius: 6, paddingHorizontal: 5, paddingTop: 2.5, paddingBottom: 2, lineHeight: 1, alignSelf: "flex-start", letterSpacing: 0.6 },
  nice: { fontSize: 6.5, color: colors.muted, borderWidth: 0.75, borderColor: colors.lineStrong, borderRadius: 6, paddingHorizontal: 5, paddingTop: 2.5, paddingBottom: 2, lineHeight: 1, alignSelf: "flex-start", letterSpacing: 0.6 },

  // Guardrails
  guard: { marginTop: 24, backgroundColor: colors.surface, borderLeftWidth: 2, borderLeftColor: colors.brand, padding: 12 },
  guardTitle: { fontSize: 6.5, letterSpacing: 1.2, color: colors.ink, fontFamily: SANS_BOLD, marginBottom: 5 },
  guardTone: { fontFamily: SERIF_ITALIC, fontSize: 11, color: colors.ink, marginBottom: 8, lineHeight: 1.35 },
  guardList: { flexDirection: "row", flexWrap: "wrap" },
  guardItem: { width: "50%", marginBottom: 3, paddingRight: 8 },
  guardDash: { color: colors.brand, fontFamily: SANS_BOLD },

  // Footer
  footerRule: { position: "absolute", bottom: 38, left: 44, right: 44, borderTopWidth: 0.5, borderTopColor: colors.line },
  footerLeft: { position: "absolute", bottom: 24, left: 44, fontSize: 7, color: colors.muted },
  footerRight: { position: "absolute", bottom: 24, left: 44, right: 44, textAlign: "right", fontSize: 7, color: colors.muted },
});

const COLS = { num: "6%", shot: "36%", talent: "14%", product: "13%", props: "13%", time: "8%", priority: "10%" } as const;

function SectionHead({ num, title, meta, min = 80 }: { num?: string; title: string; meta?: string; min?: number }) {
  return (
    <View style={s.h2Row} minPresenceAhead={min} wrap={false}>
      {num ? <Text style={s.h2Num}>{num}</Text> : null}
      <Text style={s.h2}>{title}</Text>
      {meta ? <Text style={s.h2Meta}>{meta}</Text> : null}
    </View>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={s.row} wrap={false}>
      <Text style={s.rowLabel}>{label.toUpperCase()}</Text>
      <View style={s.rowValue}>{children}</View>
    </View>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const orDash = (v: string) => (v && v.trim() ? v : "—");
const checklist = (text: string) =>
  (text ?? "")
    .split(/\n|;\s*/)
    .map((t) => t.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean);

export function BriefDocument({
  item,
  guardrails,
  today = todayIso(),
}: {
  item: MarketingItem;
  guardrails: Guardrails;
  today?: string;
}) {
  const shots = item.shot_list ?? [];
  const totals = shotTotals(shots);
  const groups = groupShotsByScene(shots);
  let n = 0;
  const next = () => pad(++n);
  const briefRows = BRIEF_KEYS.filter((k) => item.brief?.[k]?.trim());
  const answers = (item.brief?.clarifications ?? []).filter((c) => c.answer.trim());

  return (
    <Document title={`${item.title} · Production brief`} author="Harry Taylor Golf" subject="Production brief">
      <Page size="LETTER" style={s.page} wrap>
        <View style={s.topBar} fixed />

        {/* Header */}
        <View style={s.headRow}>
          <Text style={s.brand}>HARRY TAYLOR GOLF</Text>
          <Text style={s.docType}>PRODUCTION BRIEF · {formatDate(today).toUpperCase()}</Text>
        </View>
        <Text style={s.title}>{item.title}</Text>
        <View style={s.pills}>
          <Text style={s.pill}>{item.category}</Text>
          <Text style={s.pill}>{item.product_line}</Text>
        </View>

        <View style={s.facts}>
          <View style={s.fact}>
            <Text style={s.factLabel}>SHOOT DATE</Text>
            <Text style={s.factValue}>{item.shoot_date ? formatDate(item.shoot_date) : "To be confirmed"}</Text>
          </View>
          <View style={s.factWide}>
            <Text style={s.factLabel}>LOCATION</Text>
            <Text style={s.factValue}>{item.shoot_location || "To be confirmed"}</Text>
          </View>
          <View style={s.factWide}>
            <Text style={s.factLabel}>DELIVERABLES</Text>
            <Text style={s.factValue}>{item.deliverables || "To be confirmed"}</Text>
          </View>
          {shots.length > 0 ? (
            <View style={s.fact}>
              <Text style={s.factLabel}>SHOOT TIME</Text>
              <Text style={s.factValue}>{formatMinutes(totals.total)}</Text>
              <Text style={s.factSub}>{formatMinutes(totals.must)} must-have</Text>
            </View>
          ) : null}
        </View>

        {item.idea ? <Text style={s.idea}>{item.idea}</Text> : null}

        {/* Brief (optional fields and answered clarifications) */}
        {briefRows.length || answers.length ? (
          <View>
            <SectionHead title="Brief" min={60} />
            {briefRows.map((k) => (
              <Row key={k} label={BRIEF_LABELS[k]}>
                <Text style={s.body}>{item.brief![k]}</Text>
              </Row>
            ))}
            {answers.map((c) => (
              <Row key={c.question} label="Clarified">
                <Text style={s.body}>
                  {c.question} {c.answer}
                </Text>
              </Row>
            ))}
          </View>
        ) : null}

        {/* Concept */}
        {item.concept ? (
          <View>
            <SectionHead num={next()} title="Concept" />
            <View style={s.hook} wrap={false}>
              <Text style={s.hookLabel}>THE HOOK</Text>
              <Text style={s.hookText}>“{item.concept.hook}”</Text>
            </View>
            <Row label="Story">
              <Text style={s.body}>{orDash(item.concept.story)}</Text>
            </Row>
            <Row label="Key message">
              <Text style={s.keyMessage}>{orDash(item.concept.key_message)}</Text>
            </Row>
            <Row label="Proof">
              <Text style={s.body}>{orDash(item.concept.proof)}</Text>
            </Row>
            <Row label="Call to action">
              <Text style={s.cta}>{orDash(item.concept.call_to_action)}</Text>
            </Row>
            <Row label="Tone notes">
              <Text style={s.body}>{orDash(item.concept.tone_notes)}</Text>
            </Row>
          </View>
        ) : null}

        {/* Locations */}
        {item.locations && item.locations.length > 0 ? (
          <View wrap={item.locations.length > 3}>
            <SectionHead num={next()} title="Locations" meta={`${item.locations.length} options`} />
            {Array.from({ length: Math.ceil(item.locations.length / 3) }, (_, r) => item.locations!.slice(r * 3, r * 3 + 3)).map(
              (row, r) => (
                <View key={r} style={[s.locRow, r > 0 ? { marginTop: 10 } : {}]} wrap={false}>
                  {row.map((loc, i) => {
                    const idx = r * 3 + i;
                    const items = checklist(loc.check_before_booking);
                    return (
                      <View key={idx} style={s.loc}>
                        <Text style={s.locEyebrow}>
                          OPTION {idx + 1}
                          {idx === 0 && item.shoot_location ? " · BOOKED VENUE" : ""}
                        </Text>
                        <Text style={s.locName}>{loc.name || "Untitled location"}</Text>
                        <Text style={s.locLabel}>Why it fits</Text>
                        <Text style={s.locText}>{orDash(loc.why_it_fits)}</Text>
                        <Text style={s.locLabel}>What to shoot</Text>
                        <Text style={s.locText}>{orDash(loc.what_to_shoot)}</Text>
                        {items.length > 0 ? (
                          <View style={s.check}>
                            <Text style={s.checkLabel}>CHECK BEFORE BOOKING</Text>
                            {items.map((c, j) => (
                              <View key={j} style={s.checkItem}>
                                <View style={s.box} />
                                <Text style={[s.locText, { flex: 1 }]}>{c}</Text>
                              </View>
                            ))}
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  {/* Keep card widths equal on a short last row. */}
                  {Array.from({ length: 3 - row.length }, (_, k) => (
                    <View key={`pad${k}`} style={{ flex: 1, marginHorizontal: 5 }} />
                  ))}
                </View>
              ),
            )}
          </View>
        ) : null}

        {/* Shot list */}
        {shots.length > 0 ? (
          <View>
            <SectionHead
              num={next()}
              min={180}
              title="Shot list"
              meta={`${totals.count} shots · ${formatMinutes(totals.total)}`}
            />
            <View style={s.totals} wrap={false}>
              <View style={s.total}>
                <Text style={s.totalLabel}>MUST-HAVE</Text>
                <Text style={s.totalValue}>{formatMinutes(totals.must)}</Text>
                <Text style={s.totalSub}>{totals.mustCount} shots</Text>
              </View>
              <View style={[s.total, s.totalDivider]}>
                <Text style={s.totalLabel}>NICE-TO-HAVE</Text>
                <Text style={s.totalValue}>{formatMinutes(totals.nice)}</Text>
                <Text style={s.totalSub}>{totals.count - totals.mustCount} shots</Text>
              </View>
              <View style={[s.total, s.totalDivider]}>
                <Text style={s.totalLabel}>TOTAL</Text>
                <Text style={[s.totalValue, s.totalValueKey]}>{formatMinutes(totals.total)}</Text>
                <Text style={s.totalSub}>{totals.count} shots</Text>
              </View>
            </View>
            <View style={s.th} fixed>
              <Text style={[s.thCell, { width: COLS.num, paddingLeft: 5 }]}>#</Text>
              <Text style={[s.thCell, { width: COLS.shot }]}>SHOT</Text>
              <Text style={[s.thCell, { width: COLS.talent }]}>TALENT</Text>
              <Text style={[s.thCell, { width: COLS.product }]}>PRODUCT</Text>
              <Text style={[s.thCell, { width: COLS.props }]}>PROPS</Text>
              <Text style={[s.thCell, { width: COLS.time, textAlign: "right" }]}>TIME</Text>
              <Text style={[s.thCell, { width: COLS.priority, paddingLeft: 6 }]}>PRIORITY</Text>
            </View>
            {groups.map((g) => (
              <View key={g.scene}>
                <View style={s.group} wrap={false} minPresenceAhead={48}>
                  <Text style={s.groupName}>{g.scene}</Text>
                  <Text style={s.groupMeta}>
                    {g.shots.length} {g.shots.length === 1 ? "shot" : "shots"} · {formatMinutes(g.minutes)}
                  </Text>
                </View>
                {g.shots.map(({ shot, detail }) => (
                  <View key={shot.number} style={s.tr} wrap={false}>
                    <Text style={[s.num, { width: COLS.num }]}>{pad(shot.number)}</Text>
                    <View style={{ width: COLS.shot, paddingRight: 6 }}>
                      <Text style={s.action}>{orDash(shot.action)}</Text>
                      <Text style={s.framing}>{[shot.framing, detail].filter(Boolean).join(" · ") || "—"}</Text>
                    </View>
                    <Text style={[s.td, { width: COLS.talent }]}>{orDash(shot.talent)}</Text>
                    <Text style={[s.td, { width: COLS.product }]}>{orDash(shot.product)}</Text>
                    <Text style={[s.td, { width: COLS.props }]}>{orDash(shot.props)}</Text>
                    <Text style={[s.td, { width: COLS.time, textAlign: "right" }]}>{shot.est_minutes} min</Text>
                    <View style={{ width: COLS.priority, paddingLeft: 6 }}>
                      <Text style={shot.priority === "must" ? s.must : s.nice}>
                        {shot.priority === "must" ? "MUST" : "NICE"}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : null}

        {/* Guardrails */}
        {guardrails.tone || guardrails.doNots.length > 0 ? (
          <View style={s.guard} wrap={false}>
            <Text style={s.guardTitle}>BRAND GUARDRAILS</Text>
            {guardrails.tone ? <Text style={s.guardTone}>{guardrails.tone}</Text> : null}
            {guardrails.doNots.length > 0 ? (
              <View>
                <Text style={[s.guardTitle, { color: colors.muted }]}>DO NOT</Text>
                <View style={s.guardList}>
                  {guardrails.doNots.map((d, i) => (
                    <Text key={i} style={s.guardItem}>
                      <Text style={s.guardDash}>–  </Text>
                      {d}
                    </Text>
                  ))}
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={s.footerRule} fixed />
        <Text style={s.footerLeft} fixed>
          Harry Taylor Golf · {item.title} · Confidential
        </Text>
        <Text
          style={s.footerRight}
          fixed
          render={({ pageNumber, totalPages }) =>
            `Page ${pageNumber} of ${totalPages}`
          }
        />
      </Page>
    </Document>
  );
}
