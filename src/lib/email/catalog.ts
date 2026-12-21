import { makeBlock, type Block, type BlockKind } from "./blocks";
import { template, type Template } from "./design";
import { emptyDraft, type Draft } from "./model";
import { photo, type Photo } from "./photos";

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
const red = "#BC133E",
  ink = "#0A0A0A",
  bone = "#F4F2EE",
  white = "#FFFFFF";
export const categories = ["HTG originals", "Holidays", "Deals", "Golf season", "Products", "Customer care"] as const;
export type Category = (typeof categories)[number];
export type Target = keyof typeof links;
type Style = "cover" | "ticket" | "story" | "split" | "night" | "guide" | "letter" | "poster";
type Spec = [
  name: string,
  style: Style,
  photo: Photo,
  target: Target,
  headline: string,
  body: string,
  subject?: string,
  detail?: string,
];
export type Design = {
  name: string;
  category: Category;
  style: Style;
  photo: Photo;
  target: Target;
  headline: string;
  body: string;
  subject: string;
  detail?: string;
  base?: Template;
};
const group = (category: Category, rows: Spec[]): Design[] =>
  rows.map(([name, style, photo, target, headline, body, subject, detail]) => ({
    category,
    name,
    style,
    photo,
    target,
    headline,
    body,
    subject: subject || name + " · " + headline.replaceAll("\n", " "),
    detail,
  }));
const originals = group("HTG originals", [
  [
    "The glove launch",
    "cover",
    "grip",
    "Gloves",
    "Play one.\nSpare one. Dry one.",
    "Keep a fresh glove in play and give the last one a chance to dry. Three cabretta leather gloves come in every pack.",
    "Three gloves for your next round",
    "Rotate them like the pros.\nMeasure once. Know your size.",
  ],
  [
    "Divot tool feature",
    "night",
    "divot",
    "Tool",
    "Fix the mark.\nOpen the bottle.",
    "One tool for the green and the clubhouse. Slip it in your pocket before you head to the first tee.",
    "Fix the mark. Open the bottle.",
    "01   REPAIR THE GREEN     /     02   OPEN A BOTTLE",
  ],
  [
    "The wedge set",
    "poster",
    "set",
    "Wedges",
    "Your short game,\nsharpened.",
    "Three different shots. Three lofts to cover them. Find a spot for each one between your pitching wedge and the putter.",
    "Meet the HTG three-wedge set",
    "52°   GAP     /     56°   SAND     /     60°   LOB",
  ],
  [
    "The shop is open",
    "cover",
    "grass",
    "Shop",
    "First tee to\nfinal green.",
    "Start with a wedge, pick up a fresh three-pack of gloves, or find the small things that live in your bag all season.",
    "Take a look inside the Harry Taylor Golf shop",
  ],
]);
const holiday = group("Holidays", [
  [
    "Custom holiday",
    "poster",
    "set",
    "Shop",
    "A round to remember.",
    "Gather your favorite group and pick a day to play. Some of the best holiday traditions start with a tee time.",
  ],
  [
    "New Year’s Day",
    "story",
    "links",
    "Wedges",
    "One shot to own this year.",
    "Pick a distance inside 100 yards and give it ten balls every time you practice. Keep a note of the ones that finish pin high.",
  ],
  [
    "Martin Luther King Jr. Day",
    "letter",
    "green",
    "Story",
    "Make room for one more.",
    "If you have an open spot in your group, think of someone who hasn’t had an invitation. A first round starts with someone asking.",
  ],
  [
    "Lunar New Year",
    "poster",
    "tee",
    "Shop",
    "A fresh year on the tee.",
    "Here’s to good company, a clear fairway and a year of finding time to play together.",
  ],
  [
    "Valentine’s Day",
    "poster",
    "divot",
    "Tool",
    "For your favorite twosome.",
    "Tuck a little something in their golf bag. Then put a tee time for two on the calendar.",
  ],
  [
    "Presidents’ Day",
    "ticket",
    "studio",
    "Wedges",
    "A long weekend. A short game.",
    "Take a look at the lofts in your bag before the next three-day weekend. Where do you have to take something off a full swing?",
  ],
  [
    "Mardi Gras",
    "night",
    "towel",
    "Towel",
    "A little color for the bag.",
    "Pink on the bag, a clean face on the wedge. Choose the magnetic towel that matches your game.",
  ],
  [
    "St. Patrick’s Day",
    "cover",
    "grass",
    "Wedges",
    "Find a little more green.",
    "Aim at the wide part of the green today. Let your wedge do the work and save the luck for the putt.",
  ],
  [
    "Passover",
    "letter",
    "green",
    "Story",
    "Time around the table.",
    "Wishing everyone observing Passover a peaceful holiday with family, friends and the people who make the trip home worthwhile.",
  ],
  [
    "Ramadan",
    "letter",
    "green",
    "Story",
    "Ramadan Mubarak.",
    "Wishing everyone observing Ramadan a peaceful month of reflection, generosity and time with loved ones.",
  ],
  [
    "Eid al-Adha",
    "letter",
    "set",
    "Story",
    "Wishing you a joyful Eid.",
    "To everyone celebrating Eid al-Adha, may your time with loved ones be full of generosity and good company.",
  ],
  [
    "Eid al-Fitr",
    "letter",
    "links",
    "Shop",
    "Eid Mubarak.",
    "Wishing you a joyful celebration, good company and a little extra time together in the days ahead.",
  ],
  [
    "Easter",
    "story",
    "pocket",
    "Gloves",
    "Save the hunt for the eggs.",
    "Put a spare glove in the bag before the family round. That way you only have to go looking for the golf ball.",
  ],
  [
    "Earth Day",
    "guide",
    "tool",
    "Tool",
    "Leave the green a little better.",
    "Repair your pitch mark and look around for one more while the others line up their putts.",
  ],
  [
    "Cinco de Mayo",
    "poster",
    "divot",
    "Tool",
    "From the green to the patio.",
    "A pitch mark on eighteen and a cold bottle after the round. One pocket tool handles both.",
  ],
  [
    "Mother’s Day",
    "split",
    "pocket",
    "Shop",
    "Book the round with Mom.",
    "A small gift for her bag is a good start. The part she’ll remember is the afternoon you set aside to play.",
  ],
  [
    "Memorial Day",
    "letter",
    "green",
    "Story",
    "In remembrance.",
    "Today we remember the people who gave their lives in service to our country. Our thoughts are with their families.",
  ],
  [
    "Father’s Day",
    "cover",
    "set",
    "Wedges",
    "Dad taught you the game.",
    "Give him a reason to pick the course. A wedge for his favorite shot and a round together make a pretty good Sunday.",
    "For the dad who handed you your first club",
  ],
  [
    "Juneteenth",
    "letter",
    "links",
    "Story",
    "A day to honor freedom.",
    "On Juneteenth, we join our community in remembering the history of emancipation and celebrating freedom.",
  ],
  [
    "Independence Day • July 4",
    "poster",
    "grip",
    "Gloves",
    "First light.\nFirst tee.",
    "A morning round leaves plenty of time for the cookout. Put a fresh glove in the bag before you head out.",
    "Fourth of July golf starts early",
  ],
  [
    "Labor Day",
    "ticket",
    "links",
    "Shop",
    "Save Monday for golf.",
    "Start the long weekend with a quick bag check. Clean the grooves, restock the gloves and save a spot for one more round.",
  ],
  [
    "Grandparents’ Day",
    "story",
    "green",
    "Shop",
    "Ask about their first round.",
    "Walk a few holes with the person who taught you the game. You might hear a story that’s never made it onto the scorecard.",
  ],
  [
    "Rosh Hashanah",
    "letter",
    "tee",
    "Story",
    "A sweet new year.",
    "Wishing everyone celebrating Rosh Hashanah good health, quiet mornings and more time with the people you love.",
  ],
  [
    "Indigenous Peoples’ Day",
    "letter",
    "green",
    "Story",
    "A moment to reflect.",
    "Today we honor Indigenous peoples, their histories and their living communities. We’re taking time to learn about the places where we play.",
  ],
  [
    "Halloween",
    "night",
    "black",
    "Sand",
    "Take the fear out of sand.",
    "A bunker between you and the flag can change the whole hole. See where a 56° sand wedge fits in your bag.",
  ],
  [
    "Diwali",
    "poster",
    "links",
    "Shop",
    "A bright year ahead.",
    "Happy Diwali from Harry Taylor Golf. Here’s to evenings with family and early mornings on the course.",
  ],
  [
    "Election Day",
    "letter",
    "green",
    "Story",
    "A little time for the polls.",
    "Whether you play at dawn or finish as the sun sets, make time to cast your ballot today.",
  ],
  [
    "Veterans Day",
    "letter",
    "set",
    "Story",
    "Thank you for your service.",
    "To the veterans in our golf community and the families who support them, we’re grateful for your service.",
  ],
  [
    "Thanksgiving",
    "letter",
    "green",
    "Story",
    "Grateful for this group.",
    "For the early starts, the stories from your rounds and the friends you’ve brought to the game, thank you. Happy Thanksgiving from Harry Taylor Golf.",
  ],
  [
    "Black Friday",
    "night",
    "black",
    "Wedges",
    "The Black Friday lineup.",
    "Start with the shot you want to hit more often. Pick a single loft or take a closer look at the full set.",
    "Black Friday at Harry Taylor Golf",
  ],
  [
    "Small Business Saturday",
    "story",
    "set",
    "Story",
    "The player behind the name.",
    "There’s a golfer behind every club we make. Meet Harry and see where the short game fits into his story.",
  ],
  [
    "Cyber Monday",
    "ticket",
    "studio",
    "Shop",
    "One last bag check.",
    "Before you close the laptop, take a look at what’s missing from the bag. We’ve put the whole lineup in one place.",
  ],
  [
    "Giving Tuesday",
    "letter",
    "green",
    "Story",
    "Give someone a start.",
    "Have a spare club gathering dust? Ask a local junior program what it needs, or take a new player to the practice green.",
  ],
  [
    "Hanukkah",
    "night",
    "tool",
    "Tool",
    "A little gift for the bag.",
    "For one of eight nights, give the golfer in the family something they can take to every green.",
  ],
  [
    "Christmas gift guide",
    "story",
    "grass",
    "Shop",
    "Under the tree.\nIn the bag.",
    "For the golfer who knows every yardage, try a new loft. For the one who has everything, a fresh three-pack always has a place.",
  ],
  [
    "Christmas Eve",
    "letter",
    "green",
    "Story",
    "One more sleep.",
    "Here’s to a quiet evening, a full house and the golf stories that get a little better every Christmas.",
  ],
  [
    "Christmas Day",
    "letter",
    "set",
    "Story",
    "Merry Christmas.",
    "From all of us at Harry Taylor Golf, we hope you get time with your people and a chance to try out whatever was under the tree.",
  ],
  [
    "Winter solstice",
    "story",
    "fall",
    "Wind",
    "The shortest day.",
    "From here the evenings start getting longer. Here’s a low shot to practice until there’s enough light for nine after work.",
  ],
  [
    "Boxing Day",
    "cover",
    "grip",
    "Gloves",
    "A fresh start for the bag.",
    "Swap out the glove that’s been hanging on since summer. A three-pack leaves two ready for the next round.",
  ],
  [
    "Kwanzaa",
    "letter",
    "links",
    "Story",
    "Celebrating community.",
    "Wishing everyone celebrating Kwanzaa a week of togetherness, reflection and joy with family and friends.",
  ],
  [
    "New Year’s Eve",
    "story",
    "fall",
    "Shop",
    "One round worth remembering.",
    "Before you put this year’s scorecards away, think back to the one shot you’d hit all over again. Here’s to more of those next year.",
  ],
]);
const deals = group("Deals", [
  [
    "Percentage off",
    "ticket",
    "grass",
    "Shop",
    "A better price on your favorites.",
    "Take another look at the clubs and course gear you’ve had your eye on.",
  ],
  [
    "Dollar discount",
    "poster",
    "set",
    "Wedges",
    "Put the savings toward a round.",
    "Check the lofts in your bag and see which wedge fills the gap.",
  ],
  [
    "Buy one, get one",
    "cover",
    "gloves",
    "Gloves",
    "One for you. One for your partner.",
    "Stock the bag you carry and share the rest with the person who’s always first to the tee.",
  ],
  [
    "Free shipping",
    "cover",
    "links",
    "Shop",
    "From our shop to your door.",
    "Check off the last few things on your list before your next trip to the course.",
  ],
  [
    "Free gift with purchase",
    "poster",
    "studio",
    "Wedges",
    "A little extra for the bag.",
    "Find your wedge setup and see what comes with it this time around.",
  ],
  [
    "Wedge bundle",
    "night",
    "black",
    "Wedges",
    "Three lofts. One set.",
    "Cover the full approach, the bunker and the high shot over trouble with 52°, 56° and 60°.",
  ],
  [
    "Pick two wedges",
    "story",
    "grass",
    "Wedges",
    "Find your pair.",
    "Choose the two distances you struggle with most, then look for the lofts that give you a comfortable swing at both.",
  ],
  [
    "Glove multi-pack",
    "poster",
    "gloves",
    "Gloves",
    "Play one. Spare one. Dry one.",
    "Three gloves make it easy to rotate through a humid afternoon without putting a damp one back on.",
  ],
  [
    "Spend more, save more",
    "ticket",
    "cart",
    "Shop",
    "Check the whole bag.",
    "Start with the glove you need and take a look at the gear that goes with it.",
  ],
  [
    "Flash sale",
    "night",
    "tool",
    "Shop",
    "A short window for a short game.",
    "If you’ve been waiting to freshen up the bag, this is a good time to take a look.",
  ],
  [
    "Weekend special",
    "cover",
    "tee",
    "Gloves",
    "Ready for Saturday?",
    "Get a spare glove in the bag before the next weekend with back-to-back rounds.",
  ],
  [
    "VIP early access",
    "night",
    "black",
    "Shop",
    "You get the first look.",
    "Thanks for playing Harry Taylor Golf. Here’s a little time to look around before we share this with everyone.",
  ],
  [
    "Last call",
    "ticket",
    "studio",
    "Wedges",
    "One more look.",
    "If you’ve narrowed it down to a loft or two, now’s the time to check the details.",
  ],
  [
    "Extended sale",
    "poster",
    "links",
    "Shop",
    "Extra holes.",
    "A little more time to pick the gear you want to have in the bag for your next round.",
  ],
  [
    "Clearance",
    "night",
    "towel",
    "Shop",
    "Make room for next season.",
    "Check the remaining colors and sizes before you choose your next piece of course gear.",
  ],
  [
    "Subscriber code",
    "ticket",
    "gloves",
    "Shop",
    "Just for the list.",
    "Thanks for following along. Take this subscriber offer with you the next time you shop.",
  ],
  [
    "Win-back offer",
    "story",
    "green",
    "Shop",
    "Been a few rounds?",
    "Take a look at the wedge lineup and the small things we’ve added for the walk between shots.",
  ],
  [
    "Birthday treat",
    "poster",
    "divot",
    "Tool",
    "The birthday round is yours.",
    "Pick the course, call your favorite group and bring something along for the nineteenth hole.",
  ],
  [
    "Holiday shipping cutoff",
    "ticket",
    "grass",
    "Shop",
    "Give your gift a head start.",
    "Check the order deadline and the delivery estimate for your address before checking out.",
  ],
  [
    "Black Friday early access",
    "night",
    "set",
    "Shop",
    "Black Friday starts here.",
    "Take a first look at the lineup and get your holiday list in order.",
  ],
  [
    "Memorial weekend sale",
    "cover",
    "set",
    "Shop",
    "Ready for the long weekend?",
    "Get the bag ready for an early start and three days to fit in a round.",
  ],
  [
    "Christmas sale",
    "poster",
    "tee",
    "Shop",
    "One more gift for the golfer.",
    "Still looking? A fresh glove or a magnetic towel fits in a stocking and goes straight into the bag.",
  ],
  [
    "New Year sale",
    "night",
    "black",
    "Wedges",
    "New year. New loft.",
    "Choose one distance to work on this year. Start with a wedge that fits the gap.",
  ],
  [
    "Cyber Monday final hours",
    "poster",
    "black",
    "Wedges",
    "One more swing at Cyber Monday.",
    "Still deciding between one loft and all three? Compare the options side by side.",
  ],
  [
    "Father’s Day bundle",
    "poster",
    "set",
    "Wedges",
    "A set for Dad.",
    "If he’s still opening the same club for every shot around the green, show him what three lofts can do.",
  ],
  [
    "Fourth of July sale",
    "cover",
    "grip",
    "Shop",
    "Gear up for the Fourth.",
    "Put a fresh glove and a clean towel in the bag for the long weekend.",
  ],
  [
    "Labor Day sale",
    "ticket",
    "links",
    "Shop",
    "Long weekend. Short list.",
    "Pick up the one thing that’s been missing from your bag all summer.",
  ],
]);
const season = group("Golf season", [
  [
    "Spring opener",
    "cover",
    "grass",
    "Wedges",
    "First round back.",
    "Start the season on the practice green. Pick one landing spot and see how far each wedge rolls out.",
  ],
  [
    "Masters week",
    "story",
    "green",
    "Lob",
    "Watch the landing spot.",
    "When you’re watching the golf from Augusta, look at where each chip first touches down. Then try picking your own landing spot at the practice green.",
    "A short-game lesson from watching in April",
  ],
  [
    "PGA Championship week",
    "guide",
    "bunker",
    "Sand",
    "Look at the lie first.",
    "This week, watch how often the ball sits above or below the edge of a bunker. Then look at the route the player chooses out.",
  ],
  [
    "U.S. Open week",
    "night",
    "black",
    "Gap",
    "When the rough gets deep.",
    "Watch which side of the green the players choose to miss on. Take the same question to the first tee this weekend.",
  ],
  [
    "The Open week",
    "story",
    "links",
    "Wind",
    "Play it under the wind.",
    "Links golf gives you a reason to practice the low wedge. Try the knockdown on your next range visit.",
  ],
  [
    "Club championship",
    "poster",
    "studio",
    "Loft",
    "Know your numbers.",
    "Write down the carry you trust for every wedge before you tee it up with a scorecard in your pocket.",
  ],
  [
    "Member guest",
    "cover",
    "tool",
    "Tool",
    "A welcome for your guest.",
    "Make up a small kit for the first tee. A divot tool and a spare glove are two things a traveling player can use all weekend.",
  ],
  [
    "End of daylight saving time",
    "story",
    "fall",
    "Shop",
    "Chase the last light.",
    "Move that afternoon tee time up an hour. Pack a layer, a spare glove and a towel for the walk back to the clubhouse.",
  ],
  [
    "Summer heat",
    "split",
    "cart",
    "Gloves",
    "Give the glove a break.",
    "Switch to a dry glove at the turn and let the first one air out on the way to ten.",
  ],
  [
    "Fall golf",
    "cover",
    "towel",
    "Towel",
    "Dew on the first tee.",
    "Keep a towel close on wet mornings. Dry the face before a short approach and give the grooves a quick clean.",
  ],
  [
    "Winter practice",
    "guide",
    "bunker",
    "Wind",
    "Keep it down.",
    "Take a shorter finish to the range this winter. Here’s how to work on a lower flight when the wind picks up.",
  ],
  [
    "Golf trip checklist",
    "split",
    "pocket",
    "Shop",
    "Packed for 36?",
    "Start with a dry glove for each round. Add a magnetic towel, a divot tool and the wedges you trust away from home.",
  ],
  [
    "National Golf Month",
    "story",
    "tee",
    "Shop",
    "Bring a friend in August.",
    "Pick a quiet time at the range. Give a first-time player a wedge, a few balls and one nearby target.",
  ],
  [
    "Summer solstice",
    "cover",
    "grip",
    "Gloves",
    "Time for another nine.",
    "Make the most of the longest day of the year. Stash an extra glove and call the friend who never turns down a late tee time.",
  ],
  [
    "Women’s Golf Day",
    "letter",
    "green",
    "Shop",
    "Who got you started?",
    "Today we’re celebrating the women who make this game better. Call the one who taught you, and invite someone new to play.",
  ],
]);
const products = group("Products", [
  [
    "52° gap wedge",
    "guide",
    "grass",
    "Gap",
    "Fill the gap.",
    "Start with the loft stamped on your pitching wedge. See how a 52° fits before your sand wedge.",
    "Where a 52° fits in your bag",
  ],
  [
    "56° sand wedge",
    "cover",
    "bunker",
    "Sand",
    "Start in the sand.",
    "For the shot over the lip and the pitch from just off the green, take a closer look at the 56°.",
  ],
  [
    "60° lob wedge",
    "night",
    "black",
    "Lob",
    "Up and over.",
    "When there’s a bunker in front and hardly any green to work with, the highest loft in the set earns its place.",
  ],
  [
    "Magnetic towel",
    "poster",
    "towel",
    "Towel",
    "Snap it on.\nWipe it clean.",
    "Wet grass on the clubface? The magnetic towel stays within reach. Choose black, pink or navy for your bag.",
  ],
  [
    "Glove sizing",
    "cover",
    "grip",
    "Gloves",
    "Measure once.\nKnow your size.",
    "Check your hand against the size guide before you choose. Our left-hand glove is for right-handed golfers.",
  ],
  [
    "Divot tool details",
    "guide",
    "tool",
    "Tool",
    "Two jobs. One tool.",
    "Fix your mark before you leave the green. At the clubhouse, turn the tool around to open a bottle.",
  ],
  [
    "Compare lofts",
    "guide",
    "studio",
    "Loft",
    "52, 56, 60?",
    "Your pitching wedge is the place to start. Compare two common ways to space out the rest of your wedges.",
  ],
  [
    "Flop shot lesson",
    "story",
    "bunker",
    "Flop",
    "When the flag is tucked.",
    "Sometimes you need the ball to land softly just past the trouble. Here’s a way to practice that shot with a 60°.",
  ],
  [
    "Harry’s story",
    "story",
    "links",
    "Story",
    "Meet Harry Taylor.",
    "Harry played on the PGA Tour. Get to know the golfer behind the name on your wedges.",
  ],
  [
    "The towel lineup",
    "night",
    "towel",
    "Towel",
    "Pick your color.",
    "Black for the classic bag, pink to stand out on the range or navy to go with your favorite headcover.",
  ],
  [
    "The gift shortlist",
    "story",
    "set",
    "Shop",
    "Three ways to fill a golf bag.",
    "A club for their favorite shot. A fresh glove for the next round. Or a pocket tool for every green.",
  ],
]);
const care = group("Customer care", [
  [
    "Thank you",
    "letter",
    "green",
    "Story",
    "Thanks for playing HTG.",
    "Hi {{first_name}},\n\nWe’re glad a piece of Harry Taylor Golf is going in your bag. Let us know how that first round goes.",
  ],
  [
    "After the first round",
    "story",
    "set",
    "Loft",
    "How did the new wedge play?",
    "Think back to the distance that felt easiest. Write it down, then compare it with the clubs on either side.",
  ],
  [
    "Glove care",
    "split",
    "tee",
    "Gloves",
    "Let it dry between rounds.",
    "Open the glove flat after play and let it dry naturally. Keep a spare handy for your next early start.",
  ],
  [
    "Replenishment",
    "cover",
    "pocket",
    "Gloves",
    "Time for a fresh glove?",
    "Check the palm and thumb for wear. If the leather feels slick or stretched, it might be time to rotate in a new one.",
  ],
  [
    "Cross-sell",
    "poster",
    "towel",
    "Towel",
    "Something for the new grooves.",
    "A clean towel is a good partner for a fresh wedge. Keep it close for wet mornings and sandy practice sessions.",
  ],
  [
    "Back in stock",
    "night",
    "studio",
    "Wedges",
    "Back in the lineup.",
    "Take another look at the three-wedge set and check today’s availability before you order.",
  ],
  [
    "Practice newsletter",
    "guide",
    "bunker",
    "Flop",
    "Ten balls. One target.",
    "Pick a patch of green just beyond a bunker. See how many of ten shots land on it before you change clubs.",
  ],
  [
    "Holiday thank you",
    "letter",
    "green",
    "Shop",
    "Thanks for a year of golf.",
    "The best part of this year was hearing where you played and who you played with. Thanks for taking us along.",
  ],
  [
    "Come back for nine",
    "story",
    "cart",
    "Shop",
    "It’s been a while.",
    "A quick nine with a friend can be all it takes to get back into the game. Here’s what we’ve been working on since your last visit.",
  ],
]);
const basics = group("Customer care", [
  ["Welcome", "letter", "green", "Shop", "Glad you’re here.", "A welcome for new Shopify signups."],
  ["Short game tip", "guide", "links", "Shop", "Know your carry.", "A ten-ball practice drill."],
  ["Product feature", "cover", "grip", "Gloves", "It starts with the grip.", "A classic product introduction."],
  ["Blank", "letter", "green", "Shop", "Start from scratch", "Create your own design."],
]).map((d) => ({ ...d, base: d.name as Template }));
export const catalog: Design[] = [...originals, ...holiday, ...deals, ...season, ...products, ...care, ...basics];

export const featured = originals.find((d) => d.name === "The wedge set")!;
export const retail: Partial<Record<Target, Photo>> = {
  Shop: "grass",
  Wedges: "set",
  Gloves: "grip",
  Tool: "divot",
  Towel: "towel",
  Gap: "grass",
  Sand: "bunker",
  Lob: "black",
};
export function withProduct(d: Design, target: Target): Design {
  return d.target === target ? d : { ...d, target, photo: retail[target] || d.photo };
}
export type Offer = { offer: string; code: string; terms: string; destination: string };
export const destination = (d: Design) => "https://harrytaylorgolf.com" + links[d.target][1];
export function campaign(d: Design, deal?: Offer): Draft {
  if (d.base) return template(d.base);
  const { style, headline, body } = d;
  const url = deal?.destination.trim() || destination(d);
  const label = links[d.target][0].toUpperCase() + "  →";
  const dark = style === "night" || style === "poster",
    left = style === "guide" || style === "story" || style === "letter";
  const bg = dark ? ink : style === "ticket" || style === "guide" ? white : bone;
  const color = dark ? white : ink;
  const block = (kind: BlockKind, id: string, patch: Partial<Block>): Block => ({
    ...makeBlock(kind),
    id,
    align: left ? "left" : "center",
    inset: 32,
    padding: 10,
    background: bg,
    color,
    font: "Arial",
    ...patch,
  });
  const img = (key: Photo, id: string, href: string, patch: Partial<Block> = {}) =>
    block("image", id, {
      src: photo(key).url,
      alt: photo(key).name,
      inset: 0,
      padding: 0,
      align: "center",
      url: href,
      ...patch,
    });
  const stripe =
    d.category === "Customer care"
      ? "From Harry Taylor Golf"
      : d.category === "Deals"
        ? "HTG   /   Special offer"
        : d.name === "Divot tool feature"
          ? "Two jobs. One tool."
          : d.name === "The glove launch"
            ? "Cabretta leather   /   Three to a pack"
            : d.name;
  const ticker = block("text", "ticker", {
    font: "Courier New",
    size: 13,
    text: stripe.toUpperCase(),
    align: "center",
    background: red,
    color: white,
    bold: true,
    padding: 7,
    inset: 8,
  });
  const logo = img("logo", "masthead", "https://harrytaylorgolf.com/", { background: ink, width: 36, padding: 17 });
  const hero = img(d.photo, "photo", url, {
    width: ["towel", "gloves", "grip", "cart", "tee", "pocket", "green"].includes(d.photo)
      ? style === "cover"
        ? 100
        : 84
      : 100,
  });
  const title = block("heading", "headline", {
    bold: style !== "letter",
    font: style === "letter" ? "Georgia" : "Arial",
    text: style === "poster" ? headline.toUpperCase() : headline,
    size: style === "letter" ? 34 : style === "poster" ? 44 : 40,
    inset: left ? 32 : 16,
    padding: 18,
  });
  const bodyBlock = block("text", "message", { text: body, size: 16, padding: 12 });
  const button = block("button", "cta", {
    fill: red,
    color: white,
    radius: 0,
    bold: true,
    size: 14,
    padding: 20,
    text: label,
    url,
  });
  const foot = block("text", "signoff", { text: "Harry Taylor Golf", bold: true, size: 15, padding: 28 });
  const details = d.detail
    ? [
        block("text", "detail", {
          font: "Courier New",
          size: 14,
          bold: true,
          background: ink,
          color: white,
          text: d.detail,
          align: "center",
          padding: 18,
        }),
      ]
    : [];
  const blocks = [ticker, logo];
  const offer = deal?.offer.trim() || "";
  const promo = offer
    ? [
        block("heading", "offer", {
          background: red,
          color: white,
          align: "center",
          text: offer,
          size: 31,
          bold: true,
          inset: 16,
          padding: 16,
        }),
        ...(deal?.code.trim()
          ? [
              block("text", "code", {
                text: "USE CODE   " + deal.code.trim(),
                font: "Courier New",
                bold: true,
                size: 18,
                align: "center",
                background: bone,
                color: ink,
              }),
            ]
          : []),
        ...(deal?.terms.trim() ? [block("text", "terms", { text: deal.terms.trim(), size: 14, align: "center" })] : []),
      ]
    : [];
  switch (style) {
    case "letter":
      blocks.push(title, bodyBlock, foot, hero);
      break;
    case "ticket":
      blocks.push(title, ...promo, button, hero, bodyBlock);
      break;
    case "split": {
      const other: Photo =
        d.target === "Gloves" ? (d.photo === "cart" ? "tee" : "cart") : d.target === "Tool" ? "divot" : "grip";
      const otherLink =
        d.target === "Gloves" || d.target === "Tool" ? url : "https://harrytaylorgolf.com" + links.Gloves[1];
      blocks.push(
        title,
        { ...hero, width: 100, second: { src: photo(other).url, alt: photo(other).name, url: otherLink } },
        bodyBlock,
        ...promo,
        button,
      );
      break;
    }
    case "poster":
      blocks.push(title, hero, ...promo, bodyBlock, button);
      break;
    case "guide":
      blocks.push(
        hero,
        block("text", "kicker", {
          text: "HTG   /   FIELD NOTES",
          font: "Courier New",
          size: 14,
          color: red,
          bold: true,
          padding: 16,
        }),
        title,
        block("divider", "rule", { fill: red, width: 18, padding: 0 }),
        bodyBlock,
        button,
      );
      break;
    case "night":
      blocks.push(title, ...promo, hero, bodyBlock, button);
      break;
    case "story":
      blocks.push(title, bodyBlock, hero, ...promo, button);
      break;
    case "cover":
      blocks.push(hero, title, bodyBlock, ...promo, button);
      break;
  }
  blocks.push(...details);
  if (d.name === "Divot tool feature") blocks.push(img("tool", "diagram", url));
  if (d.name === "The glove launch") blocks.push(img("gloves", "rotation", url));
  if (d.name === "The shop is open" || d.name === "The gift shortlist") {
    for (const [i, target] of (["Wedges", "Gloves", "Tool"] as const).entries()) {
      blocks.push(
        block("text", "pick" + i, {
          text: "0" + (i + 1) + "   /   " + links[target][0].toUpperCase() + "  →",
          align: "left",
          font: "Courier New",
          size: 15,
          bold: true,
          url: "https://harrytaylorgolf.com" + links[target][1],
          background: i % 2 ? bone : ink,
          color: i % 2 ? ink : white,
          padding: 16,
        }),
      );
    }
  }
  const subject = offer
    ? d.category === "Deals"
      ? offer + " at Harry Taylor Golf"
      : d.name + " · " + offer
    : d.category === "Customer care"
      ? headline.replaceAll("\n", " ")
      : d.subject;
  const preheader = offer
    ? [deal?.code.trim() && "Use code " + deal.code.trim() + ".", deal?.terms.trim()].filter(Boolean).join(" ") || body
    : body;
  return {
    ...emptyDraft,
    subject,
    preheader: preheader.replace(/\s+/g, " ").slice(0, 180),
    headline,
    body,
    url,
    button: style === "letter" ? "" : label,
    blocks,
  };
}
