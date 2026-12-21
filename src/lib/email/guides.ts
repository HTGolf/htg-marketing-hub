import type { Photo } from "./photos";
import type { Target } from "./shop";

export type Guide = {
  slug: string;
  name: string;
  hero: Photo;
  feature: Photo;
  detail: Photo;
  target: Target;
  ink: string;
  paper: string;
  subject: string;
  headline: string;
  intro: string;
  question: string;
  prompt: string;
  choices: [string, string, string, Target][];
  lesson: string;
  advice: string;
  close: string;
  summary: string;
};
export const guides: Guide[] = [
  {
    slug: "wedges",
    name: "Pick your wedge",
    hero: "lofts",
    feature: "sand",
    detail: "grass",
    target: "Wedges",
    ink: "#102856",
    paper: "#C6EAFF",
    subject: "Which wedge would you pull?",
    headline: "Start with the shot.",
    intro:
      "A full approach, a bunker lip and a tucked pin call for three different flights. Give each wedge in your bag a job.",
    question: "Where’s your ball?",
    prompt: "Pick a lie for a practice shot.",
    choices: [
      [
        "On the fairway",
        "52° gap wedge",
        "Find the space between your pitching wedge and your sand wedge. Hit five comfortable shots with each club and compare the middle carry distances.",
        "Gap",
      ],
      [
        "In a bunker",
        "56° sand wedge",
        "Draw a line in the practice bunker. Make a few swings that brush the sand at the line, then set a ball just ahead of it.",
        "Sand",
      ],
      [
        "Behind a mound",
        "60° lob wedge",
        "When you have a soft lie and little green to work with, try a higher flight. Start with a short swing and a landing spot just over the mound.",
        "Lob",
      ],
    ],
    lesson: "Take ten to the range.",
    advice:
      "Hit ten balls with one wedge. Mark where the middle six land, before they roll. Repeat with the next loft. Now you have a carry chart that belongs to you.",
    close: "Three spots in the bag.",
    summary: "52° gap   /   56° sand   /   60° lob\nExplore the complete Harry Taylor set.",
  },
  {
    slug: "gloves",
    name: "The glove rotation",
    hero: "rotation",
    feature: "change",
    detail: "gloves",
    target: "Gloves",
    ink: "#073E34",
    paper: "#E0FF73",
    subject: "Give your glove a hole off",
    headline: "Play one. Rest one.",
    intro:
      "That damp glove in your back pocket could use a break. Start with three cabretta leather gloves and rotate them through the round.",
    question: "How does yours fit?",
    prompt: "Choose what you feel on the grip.",
    choices: [
      [
        "Loose at the tips",
        "Check the length",
        "Smooth the leather along each finger. Pinch any extra at the tips and compare a smaller size before you play.",
        "Gloves",
      ],
      [
        "Tight across the palm",
        "Try a grip check",
        "Close your hand around a club. If the seam pulls or the tab barely reaches, compare the next size up.",
        "Gloves",
      ],
      [
        "Slipping mid-round",
        "Bring in a dry glove",
        "Swap as soon as the palm feels damp. Hang the first glove where air can circulate and keep the spare in a dry pocket.",
        "Gloves",
      ],
    ],
    lesson: "A spot for every glove.",
    advice:
      "One on your hand. One airing on the bag. One tucked away for the back nine. After the round, smooth them flat and let them air-dry away from heat.",
    close: "Ready for the back nine?",
    summary: "Put a fresh three-pack of HTG cabretta leather gloves in your bag.",
  },
  {
    slug: "greens",
    name: "Green to clubhouse",
    hero: "greens",
    feature: "clubhouse",
    detail: "tool",
    target: "Tool",
    ink: "#BB133D",
    paper: "#FFF5E6",
    subject: "One pocket tool for holes 1 through 19",
    headline: "Leave a better green.",
    intro:
      "A good approach leaves a mark. The HTG divot tool slips into your pocket for a quick repair and doubles as a bottle opener after the round.",
    question: "Spot a pitch mark?",
    prompt: "Tap a step to see how it works.",
    choices: [
      [
        "01  Find the edge",
        "Start outside the dent",
        "Look for the raised rim around the mark. Insert the prongs into that rim at a slight angle toward the center.",
        "Tool",
      ],
      [
        "02  Ease the turf in",
        "Work in a circle",
        "Push the surrounding turf gently toward the center. Move around the rim and repeat. Avoid levering up the roots.",
        "Tool",
      ],
      [
        "03  Smooth the surface",
        "Finish with the putter",
        "When the edges meet, tap the surface lightly with the sole of your putter until it sits level with the green.",
        "Tool",
      ],
    ],
    lesson: "One last job.",
    advice:
      "Back at the clubhouse, turn the tool around. Slip the opener under the cap of a cold soda and lift. Time to settle the scorecard.",
    close: "Keep it in your pocket.",
    summary: "Two prongs for the green and an opener for the clubhouse, all in one HTG tool.",
  },
];
export const guidePath = (slug: string) => "/field-guide/" + slug;
