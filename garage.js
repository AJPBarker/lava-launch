"use strict";

function createGarage({ dialog, balanceLabel, shopLabel, list, status, applyPaint, load, save }) {
  const finishes = [
    { id: "red", name: "Factory Red", color: 0xb80f13, price: 0 },
    { id: "blue", name: "Glacier Blue", color: 0x167ca9, price: 650 },
    { id: "gold", name: "Ember Gold", color: 0xcc7e1d, price: 1450 },
    { id: "purple", name: "Abyss Violet", color: 0x59218c, price: 2500 },
    { id: "obsidian", name: "Obsidian Black", color: 0x202733, price: 4200 }
  ];
  const storageKey = "lava-launch-garage";
  const number = new Intl.NumberFormat("en");
  let saved;
  try { saved = JSON.parse(load(storageKey)) ?? {}; } catch { saved = {}; }
  let points = Number.isSafeInteger(saved.points) && saved.points >= 0 ? saved.points : 0;
  const owned = new Set(["red", ...finishes.filter(item => Array.isArray(saved.owned) && saved.owned.includes(item.id)).map(item => item.id)]);
  const cleared = new Set(Array.isArray(saved.cleared) ? saved.cleared.filter(Number.isInteger) : []);
  let equipped = owned.has(saved.equipped) ? saved.equipped : "red";

  const entries = finishes.map(item => {
    const row = document.createElement("li");
    const swatch = document.createElement("span");
    swatch.className = "paint-swatch";
    swatch.style.setProperty("--paint", "#" + item.color.toString(16).padStart(6, "0"));
    swatch.setAttribute("aria-hidden", "true");
    const name = document.createElement("strong");
    name.textContent = item.name;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "quiet-button";
    button.addEventListener("click", () => {
      if (equipped === item.id || (!owned.has(item.id) && points < item.price)) return;
      const purchased = !owned.has(item.id);
      if (purchased) {
        points -= item.price;
        owned.add(item.id);
      }
      equipped = item.id;
      persist();
      applyPaint(item.color);
      render();
      status.textContent = item.name + (purchased ? " purchased and equipped." : " equipped.");
      list.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    });
    row.append(swatch, name, button);
    list.append(row);
    return { item, button };
  });

  function persist() {
    save(storageKey, JSON.stringify({ points, owned: [...owned], equipped, cleared: [...cleared] }));
  }

  function render() {
    const label = number.format(points) + " pts";
    balanceLabel.textContent = label;
    shopLabel.textContent = label;
    for (const { item, button } of entries) {
      const selected = equipped === item.id;
      const purchased = owned.has(item.id);
      button.textContent = selected ? "Equipped" : purchased ? "Equip" : "Buy · " + number.format(item.price) + " pts";
      button.disabled = selected || !purchased && item.price > points;
      button.setAttribute("aria-label", selected ? item.name + " equipped" : purchased ? "Equip " + item.name :
        "Buy " + item.name + " for " + number.format(item.price) + " points");
    }
  }

  function reward(level) {
    if (cleared.has(level)) return 0;
    cleared.add(level);
    const earned = level * 100 + (level === 10 ? 5000 : 0);
    points += earned;
    persist();
    render();
    return earned;
  }

  function open() {
    if (dialog.open) return;
    status.textContent = "";
    dialog.showModal();
  }

  render();
  return { open, reward, hasCleared: level => cleared.has(level), paint: () => finishes.find(item => item.id === equipped).color };
}
