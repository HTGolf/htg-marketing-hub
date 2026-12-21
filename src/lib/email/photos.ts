const names = {
  grip: "HTG glove at address",
  gloves: "HTG gloves",
  green: "Walking off the green",
  set: "Three HTG wedges on the course",
  black: "HTG wedge on black",
  bunker: "HTG wedge and ball by the bunker",
  fall: "HTG wedge in autumn",
  grass: "Three HTG wedges on grass",
  links: "HTG 56° wedge on the links",
  studio: "The three-wedge set",
  tee: "Glove on the tee box",
  cart: "Glove on the cart",
  pocket: "Glove in a back pocket",
  divot: "Repair a pitch mark and open a bottle",
  tool: "HTG divot tool in satin steel",
  towel: "Black, pink and navy magnetic towels",
  logo: "Harry Taylor Golf",
};
export type Photo = keyof typeof names;
export const photo = (key: Photo) => ({
  name: names[key],
  url: "/email-assets/" + key + (key === "logo" || key === "towel" ? ".png" : ".jpg"),
});
export const photos = (Object.keys(names) as Photo[]).map(photo);
export const localPhoto = (path: string) => photos.some((p) => p.url === path);
