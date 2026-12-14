/** Skiny prevzaté z Filmy (data-skin na <html>). */
export type Skin = "dark" | "slate" | "crimson" | "forest" | "linen" | "paper";

export const SKIN_STORAGE_KEY = "matcher_skin";
export const DEFAULT_SKIN: Skin = "dark";

export const SKINS: { id: Skin; name: string; desc: string; mode: "Tmavý" | "Svetlý"; swatch: [string, string, string] }[] = [
  { id: "dark", name: "Dark", desc: "Neutrálny tmavý, zlatý akcent", mode: "Tmavý", swatch: ["#131316", "#26262d", "#d4a943"] },
  { id: "slate", name: "Slate", desc: "Chladný tmavý, modrý akcent", mode: "Tmavý", swatch: ["#0e131a", "#202a38", "#5aabff"] },
  { id: "crimson", name: "Crimson", desc: "Teplý tmavý, červený akcent", mode: "Tmavý", swatch: ["#150e0e", "#2c1e1e", "#e85555"] },
  { id: "forest", name: "Forest", desc: "Tmavozelený, limetkový akcent", mode: "Tmavý", swatch: ["#0d130c", "#1f2a1c", "#6ac840"] },
  { id: "linen", name: "Linen", desc: "Teplý svetlý, hnedý akcent", mode: "Svetlý", swatch: ["#f7f2e8", "#e5dcc8", "#7a5c18"] },
  { id: "paper", name: "Paper", desc: "Chladný svetlý, námornícky akcent", mode: "Svetlý", swatch: ["#f4f7fb", "#d8e2ee", "#1a4e7c"] }
];

const SKIN_IDS = new Set<string>(SKINS.map((s) => s.id));

export function isSkin(value: unknown): value is Skin {
  return typeof value === "string" && SKIN_IDS.has(value);
}

export function getInitialSkin(): Skin {
  if (typeof window === "undefined") return DEFAULT_SKIN;
  try {
    const stored = window.localStorage.getItem(SKIN_STORAGE_KEY);
    if (isSkin(stored)) return stored;
    // Migrácia zo starého prepínača svetlý/tmavý
    if (window.localStorage.getItem("theme") === "light") return "linen";
  } catch {}
  return DEFAULT_SKIN;
}

export function isLightSkin(skin: Skin): boolean {
  return skin === "linen" || skin === "paper";
}

export function applySkin(skin: Skin) {
  const root = document.documentElement;
  root.setAttribute("data-skin", skin);
  root.style.colorScheme = isLightSkin(skin) ? "light" : "dark";
  try {
    window.localStorage.setItem(SKIN_STORAGE_KEY, skin);
  } catch {}
}

/** Inline skript pre <head> — nastaví skin pred prvým vykreslením (bez bliknutia). */
export const SKIN_BOOTSTRAP_SCRIPT = `(function(){try{var s=localStorage.getItem('${SKIN_STORAGE_KEY}');var ok=${JSON.stringify(
  SKINS.map((s) => s.id)
)};if(ok.indexOf(s)<0){s=localStorage.getItem('theme')==='light'?'linen':'${DEFAULT_SKIN}';}document.documentElement.setAttribute('data-skin',s);document.documentElement.style.colorScheme=(s==='linen'||s==='paper')?'light':'dark';}catch(e){}})();`;
