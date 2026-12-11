"use client";

import { createContext, useContext } from "react";
import type { Lang } from "@/lib/i18n";

// Host UI language (Rik, 2026-12-10): the whole host app follows the host's menu choice (NL/EN).
// The voucher flow above (TEXT) has its own guest switch; it starts in the host's language.

export type Pick2 = (nl: string, en: string) => string;
export const pick = (lang: Lang): Pick2 => (nl, en) => (lang === "en" ? en : nl);
export const UiLangContext = createContext<Lang>("nl");
/** In host-UI components: `const L = useL(); L("Winkelwagen", "Cart")`. */
export const useL = (): Pick2 => pick(useContext(UiLangContext));
export const useUiLang = (): Lang => useContext(UiLangContext);
