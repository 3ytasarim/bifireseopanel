import { Text, View } from "@react-pdf/renderer";
import type { Block, Cell, DocSection } from "./doc";
import { C, dirColor, Kpi, s, short, Table, Unavailable } from "./weekly-pdf";

/** Belge bölümlerini PDF'e çizer (haftalık ve aylık rapor ortak). */

function cellPdf(c: Cell, maxChars: number) {
  if (typeof c === "string") return { text: short(c, maxChars) };
  return { text: short(c.text, maxChars), color: c.dir ? dirColor(c.dir) : c.muted ? C.muted : undefined, bold: c.bold };
}

/** `grouped`: blok zaten bölünmez bir grubun içinde; iç içe wrap={false} kullanılmaz. */
function BlockPdf({ b, grouped = false }: { b: Block; grouped?: boolean }) {
  switch (b.kind) {
    case "kpis":
      return (
        <View style={[s.kpis, { flexWrap: "wrap" }]}>
          {b.items.map((i, k) => (
            <Kpi key={k} label={i.label} value={i.value} delta={i.delta ?? { text: "", dir: "flat" }} sub={i.sub ?? ""} />
          ))}
        </View>
      );
    case "table":
      return (
        <>
          {b.rows.length ? (
            <Table
              title={b.title}
              cols={b.widths.map((w, i) => ({ w, align: b.align?.[i] }))}
              head={b.head}
              // Sütun genişliğine göre kabaca karakter sınırı (A4, 9 pt).
              rows={b.rows.map((r) => r.map((c, i) => cellPdf(c, Math.max(8, Math.round(b.widths[i] * 1.05)))))}
            />
          ) : (
            <View wrap={false}>
              {b.title ? <Text style={s.h3}>{b.title}</Text> : null}
              <Unavailable text={b.empty ?? "Kayıt yok."} />
            </View>
          )}
        </>
      );
    case "text":
      return <Text style={{ marginTop: 3, color: b.muted ? C.muted : C.fg }}>{b.text}</Text>;
    case "box":
      return grouped ? <Text style={s.box}>{b.text}</Text> : <Unavailable text={b.text} />;
    case "actions":
      return b.items.length ? (
        <View>
          {b.items.map((x, i) => (
            <View key={i} style={s.action} wrap={false}>
              <Text style={{ fontWeight: 700, fontSize: 10 }}>
                {i + 1}. {x.title}
              </Text>
              <Text style={{ color: C.muted, marginTop: 2 }}>{x.why}</Text>
              {x.items.map((it, j) => (
                <Text key={j} style={{ marginTop: 1 }}>
                  • {it}
                </Text>
              ))}
            </View>
          ))}
        </View>
      ) : (
        <Unavailable text={b.empty} />
      );
  }
}

/** Kısa ilk blok (kutu, metin, gösterge) başlıkla aynı bölünmez grupta: başlık sayfa sonunda yalnız kalmaz. */
const SHORT: Block["kind"][] = ["box", "text", "kpis"];

export function SectionsPdf({ sections }: { sections: DocSection[] }) {
  return (
    <>
      {sections.map((sec, i) => {
        const [first, ...rest] = sec.blocks;
        const keep = first && SHORT.includes(first.kind);
        return (
          <View key={i}>
            <View wrap={false}>
              <Text style={s.h2}>{sec.title}</Text>
              {sec.note ? <Text style={s.note}>{sec.note}</Text> : null}
              {keep ? <BlockPdf b={first} grouped /> : null}
            </View>
            {(keep ? rest : sec.blocks).map((b, j) => (
              <BlockPdf key={j} b={b} />
            ))}
          </View>
        );
      })}
    </>
  );
}
