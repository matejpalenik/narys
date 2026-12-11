import type { Decorator } from "@storybook/react-vite";
import { useLayoutEffect } from "react";
import { IntlProvider } from "react-intl";
import { locales, messages, type RepositoryLocale } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/messages";

function DocumentLanguage({ locale, rtl }: { locale: RepositoryLocale; rtl: boolean }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previous = { lang: root.lang, dir: root.dir };
    root.lang = locale;
    root.dir = rtl ? "rtl" : "ltr";
    return () => { root.lang = previous.lang; root.dir = previous.dir; };
  }, [locale, rtl]);
  return null;
}

export const withRepositoryLocale: Decorator = (Story, context) => {
  const global = context.globals.locale as RepositoryLocale;
  const locale = locales.includes(global) ? global : "en";
  return <IntlProvider locale={locale} defaultLocale="en" messages={messages[locale]}>
    <DocumentLanguage locale={locale} rtl={context.parameters.verifyRtl === true} />
    <Story />
  </IntlProvider>;
};
