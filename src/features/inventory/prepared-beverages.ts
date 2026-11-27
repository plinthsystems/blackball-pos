const preparedBeverageNames = [
  "Americano",
  "Blue Lagoon Mojito",
  "Blueberry Mojito",
  "Brownie Cold Coffee",
  "Cappuccino",
  "Caramel Cold Coffee",
  "Chocolate Milk Shake",
  "Classic Cold Coffee",
  "Ginger Tea",
  "Elaichi Tea",
  "Green Apple Mojito",
  "Hazelnut Cold Coffee",
  "Hot Chocolate",
  "KitKat Shake",
  "Kiwi Mojito",
  "Masala Chai",
  "Nutella Shake",
  "Oreo Milk Shake",
  "Regular Tea",
  "Strawberry Milk Shake",
  "Strawberry Mojito",
  "Vanilla Cold Coffee",
  "Virgin Mojito",
  "Hot Coffee",
  "Marlboro Shift Stellar"
] as const;

const normalizedPreparedBeverageNames = new Set(
  preparedBeverageNames.map((name) => normalizeBeverageName(name))
);

export function isPreparedBeverageName(name: string) {
  return normalizedPreparedBeverageNames.has(normalizeBeverageName(name));
}

function normalizeBeverageName(name: string) {
  return name.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}
