import * as Schema from "effect/Schema";
import { KeybindingsConfig } from "./keybindings.ts";
import {
  AppearanceContrast,
  InterfaceFontSize,
  PromptFontSize,
  CodeFontSize,
  TerminalFontSize,
  FontFamilyPreference,
} from "./settings.ts";

export const T3Appearance = Schema.Struct({
  appearanceContrast: Schema.optionalKey(AppearanceContrast),
  fontSizeInterface: Schema.optionalKey(InterfaceFontSize),
  fontSizeCode: Schema.optionalKey(CodeFontSize),
  fontSizeTerminal: Schema.optionalKey(TerminalFontSize),
  fontSizePrompt: Schema.optionalKey(PromptFontSize),
  fontFamilyCode: Schema.optionalKey(FontFamilyPreference),
  fontFamilySans: Schema.optionalKey(FontFamilyPreference),
  fontFamilyComposer: Schema.optionalKey(FontFamilyPreference),
  fontFamilyTerminal: Schema.optionalKey(FontFamilyPreference),
  fontSmoothing: Schema.optionalKey(Schema.Boolean),
});
export const T3Project = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  path: Schema.String,
  available: Schema.Boolean,
  existing: Schema.Boolean,
});
export const T3Catalogue = Schema.Struct({
  projects: Schema.Array(T3Project),
  appearance: T3Appearance,
  shortcuts: KeybindingsConfig,
  warnings: Schema.Array(Schema.String),
});
export type T3Catalogue = typeof T3Catalogue.Type;
export const T3Archive = Schema.Array(
  Schema.Struct({
    id: Schema.String,
    title: Schema.String,
    project: Schema.String,
    role: Schema.String,
    text: Schema.String,
    date: Schema.String,
  }),
);
export type T3Archive = typeof T3Archive.Type;
