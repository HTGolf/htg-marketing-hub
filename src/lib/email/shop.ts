const product = "/products/";
export const links = {
  Shop: ["Shop Harry Taylor Golf", "/"],
  Wedges: ["Shop wedges", product + "the-three-wedge-set-52-56-60"],
  Gap: ["Shop the 52°", product + "tour-forged-gap-wedge-52"],
  Sand: ["Shop the 56°", product + "tour-forged-sand-wedge-56"],
  Lob: ["Shop the 60°", product + "tour-forged-lob-wedge-60"],
  Gloves: ["Shop the 3-pack", product + "htg-cabretta-leather-golf-glove-3-pack"],
  Towel: ["Shop the towel", product + "magnetic-golf-towel"],
  Tool: ["Shop the divot tool", product + "htg-divot-tool-bottle-opener"],
  Story: ["Meet Harry", "/pages/our-story"],
  Wind: ["Read the guide", "/blogs/news/how-to-hit-a-knockdown-wedge-shot"],
  Loft: ["Compare the lofts", "/blogs/news/52-56-60-vs-50-54-58-three-wedge-setup"],
  Flop: ["See the technique", "/blogs/news/how-to-hit-a-flop-shot-60-degree-wedge"],
} as const;
export type Target = keyof typeof links;
export const shop = (target: Target) => "https://harrytaylorgolf.com" + links[target][1];
