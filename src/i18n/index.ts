import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import resourcesToBackend from 'i18next-resources-to-backend'

export const SUPPORTED_LANGUAGES = [
  { code: 'pt-BR', label: 'Português (Brasil)', nativeLabel: 'Português (Brasil)' },
  { code: 'en',    label: 'English',             nativeLabel: 'English' },
  { code: 'es',    label: 'Español',             nativeLabel: 'Español' },
  { code: 'zh',    label: 'Chinese (中文)',       nativeLabel: '中文' },
  { code: 'ru',    label: 'Russian (Русский)',    nativeLabel: 'Русский' },
] as const

export type LanguageCode = typeof SUPPORTED_LANGUAGES[number]['code']

export const LANGUAGE_CODES = SUPPORTED_LANGUAGES.map(l => l.code)

// Lazy-load: Vite/Rolldown gera chunks separados por idioma+namespace automaticamente.
// Nenhum idioma extra é carregado no bundle inicial — apenas o idioma detectado/selecionado.
void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .use(
    resourcesToBackend(
      (language: string, namespace: string) =>
        import(`./locales/${language}/${namespace}.json`)
    )
  )
  .init({
    supportedLngs: LANGUAGE_CODES,
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: ['common', 'scan', 'findings', 'settings', 'report', 'dns'],
    interpolation: {
      escapeValue: false, // React já faz escape de XSS
    },
    detection: {
      // A preferência persistida vem de AppSettings/Tauri Store.
      // O detector usa apenas o locale do SO até as settings carregarem.
      order: ['navigator'],
      caches: [],
    },
    // Não bloqueia a renderização — mostra o app imediatamente
    // e atualiza quando as traduções carregarem (imperceptível com lazy-load)
    react: {
      useSuspense: false,
    },
  })

export default i18n

/**
 * Muda o idioma em runtime. A persistência fica centralizada em AppSettings.
 * @param code - código de idioma ('pt-BR' | 'en' | 'es' | 'zh' | 'ru') ou 'auto'
 */
export async function changeLanguage(code: LanguageCode | 'auto') {
  const resolved = code === 'auto'
    ? (navigator.language || 'en')
    : code

  // i18next normaliza automaticamente para o idioma suportado mais próximo
  await i18n.changeLanguage(resolved)

}
