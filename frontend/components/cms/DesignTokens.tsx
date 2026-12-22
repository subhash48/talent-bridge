import { getDesignSettings } from "@/lib/cms/content";
import { defaultTheme, designCss } from "@/lib/cms/design";
import { THEME_STORAGE_KEY } from "@/lib/theme";

/**
 * Design & Branding on a marketing page: the Studio's checked tokens as CSS variables (lib/cms/design.ts), and the
 * default theme for visitors who haven't chosen one. Rendered inside the page, so it applies to the marketing pages
 * only and goes when a visitor moves on to the product. With the approved design, it renders nothing.
 */
export async function DesignTokens() {
  const settings = await getDesignSettings();
  const css = designCss(settings);
  const theme = defaultTheme(settings);
  return (
    <>
      {css && <style data-cms-design>{css}</style>}
      {theme && (
        <script
          // A fixed script around one of two literal words: nothing from the CMS is interpolated as code.
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(!localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)}))document.documentElement.dataset.theme=${JSON.stringify(theme)}}catch(e){}})();`,
          }}
        />
      )}
    </>
  );
}
