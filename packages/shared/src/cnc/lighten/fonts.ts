/**
 * The fonts the text tool can cut (phase 8). All SIL OFL 1.1, vendored in ./fonts/ with their licence texts, from
 * github.com/google/fonts at commit ba5b6e5 (fonts/vendor_fonts.py documents exactly how each file was made).
 * Browser and server load the same bytes, so a preview is the same outline the server cuts (except "brand", see below).
 */
import { ALLERTA_STENCIL_BASE64 } from "./fonts/AllertaStencil-Regular";
import { BEBAS_NEUE_BASE64 } from "./fonts/BebasNeue-Regular";
import { BIG_SHOULDERS_STENCIL_BASE64 } from "./fonts/BigShouldersStencil-Bold";
import { BLACK_OPS_ONE_BASE64 } from "./fonts/BlackOpsOne-Regular";
import { BRAND_LOOKALIKE_BASE64 } from "./fonts/Cinzel-Black";
import { OSWALD_BOLD_BASE64 } from "./fonts/Oswald-Bold";
import { PASSION_ONE_BLACK_BASE64 } from "./fonts/passionOneBlack";
import { RUSSO_ONE_BASE64 } from "./fonts/RussoOne-Regular";
import { SAIRA_STENCIL_ONE_BASE64 } from "./fonts/SairaStencilOne-Regular";

export const FONT_IDS = ["passion_one", "allerta_stencil", "saira_stencil_one", "big_shoulders_stencil", "russo_one", "black_ops_one", "oswald_bold", "bebas_neue", "brand"] as const;
export type FontId = (typeof FONT_IDS)[number];
export const DEFAULT_FONT: FontId = "passion_one";

export interface FontInfo {
  id: FontId;
  label: string;
  /** stencil faces have gaps built into the letters (O, A, B...), so they suit cutting all the way through */
  stencil: boolean;
  /** one line for the picker */
  hint: string;
  /** licence file next to the font file, and the copyright holder */
  licence: string;
  base64: string;
}

export const FONTS: Record<FontId, FontInfo> = {
  passion_one: { id: "passion_one", label: "Passion One Black", stencil: false, hint: "Heavy and round. The smallest letters of any font here.", licence: "fonts/OFL.txt (Fontstage)", base64: PASSION_ONE_BLACK_BASE64 },
  allerta_stencil: { id: "allerta_stencil", label: "Allerta Stencil", stencil: true, hint: "Stencil. Best for cut-through.", licence: "fonts/AllertaStencil-Regular-OFL.txt (Matt McInerney)", base64: ALLERTA_STENCIL_BASE64 },
  saira_stencil_one: { id: "saira_stencil_one", label: "Saira Stencil One", stencil: true, hint: "Stencil, wide and sporty. Best for cut-through.", licence: "fonts/SairaStencilOne-Regular-OFL.txt (Omnibus-Type)", base64: SAIRA_STENCIL_ONE_BASE64 },
  big_shoulders_stencil: { id: "big_shoulders_stencil", label: "Big Shoulders Stencil Bold", stencil: true, hint: "Stencil, tall and narrow. Best for cut-through.", licence: "fonts/BigShouldersStencil-Bold-OFL.txt (Big Shoulders Project)", base64: BIG_SHOULDERS_STENCIL_BASE64 },
  russo_one: { id: "russo_one", label: "Russo One", stencil: false, hint: "Wide, blocky sans.", licence: "fonts/RussoOne-Regular-OFL.txt (Jovanny Lemonad)", base64: RUSSO_ONE_BASE64 },
  black_ops_one: { id: "black_ops_one", label: "Black Ops One", stencil: false, hint: "Military stencil look (bridges are thin).", licence: "fonts/BlackOpsOne-Regular-OFL.txt (Black-Ops Project)", base64: BLACK_OPS_ONE_BASE64 },
  oswald_bold: { id: "oswald_bold", label: "Oswald Bold", stencil: false, hint: "Tall, condensed sans.", licence: "fonts/Oswald-Bold-OFL.txt (Oswald Project)", base64: OSWALD_BOLD_BASE64 },
  bebas_neue: { id: "bebas_neue", label: "Bebas Neue", stencil: false, hint: "Tall capitals, clean.", licence: "fonts/BebasNeue-Regular-OFL.txt (Dharma Type)", base64: BEBAS_NEUE_BASE64 },
  // The 5090 wordmark is Copperplate Gothic Bold (commercial, cannot be shipped). This is Cinzel Black: flared capitals, wide, heavy.
  brand: { id: "brand", label: "5090 brand (lookalike)", stencil: false, hint: "Closest free lookalike of the 5090 wordmark (flared capitals). If the team's own font is installed on the server, the cut uses that instead.", licence: "fonts/Cinzel-Black-OFL.txt (Cinzel Project)", base64: BRAND_LOOKALIKE_BASE64 },
};

export function fontBase64(id: FontId): string {
  return FONTS[id].base64;
}
