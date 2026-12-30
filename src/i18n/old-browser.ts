import type { Language } from './index';

// What a browser reads that cannot show the app. Apart from the other texts, which come with the app: this comes before it,
// and stays small.

interface OldBrowserTexts {
  title: string;
  text: string;
  /** With {found}, the version there is. */
  found: string;
  android: string;
  apple: string;
  other: string;
}

export const OLD_BROWSER: Record<Language, OldBrowserTexts> = {
  nl: {
    title: 'Deze browser is te oud',
    text: 'Expressive Home heeft Chrome 107 of nieuwer nodig, of Safari 16.4 of nieuwer.',
    found: 'Dit apparaat heeft versie {found}.',
    android: 'Werk Android System WebView en Chrome bij op dit apparaat, en open deze pagina opnieuw. Op een bedienpaneel zonder Play Store kan dat soms alleen via een computer, of niet.',
    apple: 'Werk iOS, iPadOS of macOS bij, en open deze pagina opnieuw.',
    other: 'Werk de browser bij, en open deze pagina opnieuw.',
  },
  en: {
    title: 'This browser is too old',
    text: 'Expressive Home needs Chrome 107 or newer, or Safari 16.4 or newer.',
    found: 'This device has version {found}.',
    android: 'Update Android System WebView and Chrome on this device, and open this page again. On a control panel without the Play Store that sometimes takes a computer, or cannot be done.',
    apple: 'Update iOS, iPadOS or macOS, and open this page again.',
    other: 'Update the browser, and open this page again.',
  },
};
