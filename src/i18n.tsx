import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import englishMessages from './translations.en.json';

export type InterfaceLanguage = 'vi' | 'en';
const STORAGE_KEY = 's2v-interface-language';
const english: Record<string, string> = englishMessages;

function readLanguage(): InterfaceLanguage {
  try { return typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'vi'; }
  catch { return 'vi'; }
}

let activeLanguage = readLanguage();
const LanguageContext = createContext<{ language: InterfaceLanguage; setLanguage: (value: InterfaceLanguage) => void }>({ language: activeLanguage, setLanguage: () => {} });

const incomingPatterns = Object.entries(english).flatMap(([source, target]) => {
  const params = [...source.matchAll(/\{(\d+)\}/g)].map(match => Number(match[1]));
  if (!params.length) return [];
  const parts = source.split(/\{\d+\}/g).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return [{ pattern: new RegExp(`^${parts.join('(.*?)')}$`), target, params }];
});

function interpolate(message: string, values: readonly unknown[]): string {
  return message.replace(/\{(\d+)\}/g, (placeholder, i) => i < values.length ? String(values[i] ?? '') : placeholder);
}

export function translate(message: string, ...values: unknown[]): string {
  if (activeLanguage === 'vi') return interpolate(message, values);
  const direct = Object.hasOwn(english, message) ? english[message] : undefined;
  if (direct || values.length) return interpolate(direct ?? message, values);
  // Status messages can arrive from the server with their numbers already inserted.
  for (const { pattern, target, params } of incomingPatterns) {
    const match = pattern.exec(message);
    if (!match) continue;
    const args: string[] = [];
    params.forEach((position, index) => { args[position] = match[index + 1]; });
    return interpolate(target, args);
  }
  return message;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, updateLanguage] = useState(activeLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    window.s2vDesktop?.setLanguage?.(language);
  }, [language]);

  function setLanguage(value: InterfaceLanguage) {
    activeLanguage = value;
    updateLanguage(value);
    try { window.localStorage.setItem(STORAGE_KEY, value); } catch { /* The selection still applies for this session. */ }
  }

  return <LanguageContext.Provider value={{ language, setLanguage }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function useTranslation() {
  useLanguage();
  return translate;
}
