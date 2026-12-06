import { createAgent } from "@ui-sdk/react/agent";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { NarysRepositoryExtraction } from "@narys/ui/legacy/catalog/NarysRepositoryExtraction";
import { layoutWithStableGroupWidths, repository, repositoryCanvasExample, serverPath, snapshot } from "../component-fixtures";
import type { RepositoryLocale } from "@narys/ui/legacy/workspace/repository-canvas/narys-repository/messages";

const meta = {
  title: "Narys/Components/Repository Localization",
  component: NarysRepositoryExtraction,
  args: { canvas: repositoryCanvasExample, layoutWithStableGroupWidths },
  tags: ["narys-catalog"],
  parameters: { controls: { disable: true } },
} satisfies Meta<typeof NarysRepositoryExtraction>;

export default meta;
type Story = StoryObj<typeof meta>;

const labels = {
  en: {
    map: "Code map",
    search: "Find a node on this canvas",
    empty: "No matches",
    inspect: "Inspect Narys web server",
    close: "Close inspector",
    files: "Files",
    fileSearch: "Search tracked files",
    source: "Pinned source",
  },
  fr: {
    map: "Carte du code",
    search: "Rechercher un nœud sur la carte",
    empty: "Aucun résultat",
    inspect: "Examiner Narys web server",
    close: "Fermer l’inspecteur",
    files: "Fichiers",
    fileSearch: "Rechercher dans les fichiers suivis",
    source: "Code source de la révision",
  },
  de: {
    map: "Codekarte",
    search: "Knoten auf der Karte suchen",
    empty: "Keine Treffer",
    inspect: "Narys web server untersuchen",
    close: "Inspektor schließen",
    files: "Dateien",
    fileSearch: "Versionierte Dateien suchen",
    source: "Quellcode der festen Revision",
  },
  cs: {
    map: "Mapa kódu",
    search: "Vyhledat uzel na mapě",
    empty: "Žádné výsledky",
    inspect: "Prozkoumat: Narys web server",
    close: "Zavřít inspektor",
    files: "Soubory",
    fileSearch: "Hledat ve verzovaných souborech",
    source: "Zdrojový kód v pevné revizi",
  },
} satisfies Record<RepositoryLocale, Record<string, string>>;

function localizedRepository(locale: RepositoryLocale, rtl = false): Story {
  return {
    globals: { locale },
    parameters: { verifyRtl: rtl },
    play: async ({ canvasElement }) => {
      const expected = labels[locale];
      const root = canvasElement.ownerDocument.documentElement;
      await expect(root).toHaveAttribute("lang", locale);
      await expect(root).toHaveAttribute("dir", rtl ? "rtl" : "ltr");
      const canvas = within(canvasElement);
      const map = within(canvas.getByRole("navigation", { name: expected.map }));
      const search = map.getByRole("searchbox", { name: expected.search });
      const agent = createAgent();
      const action = await agent.act({ steps: [{ ref: expected.search, action: "setValue", args: ["xyz-no-component"] }] });
      await expect(action.error).toBeUndefined();
      await expect(await map.findByText(expected.empty)).toHaveAttribute("role", "status");
      await userEvent.clear(search);

      const inspect = canvas.getByRole("button", { name: expected.inspect });
      inspect.focus();
      await userEvent.keyboard("{Enter}");
      const inspector = within(canvas.getByRole("complementary", { name: "Narys web server" }));
      await expect(inspector.getByRole("heading", { name: "Narys web server" })).toHaveFocus();
      await expect(inspector.getByText(expected.source)).toBeVisible();
      await expect(inspector.getByText(snapshot.revision)).toHaveAttribute("dir", "ltr");
      await expect(inspector.getByRole("link", { name: /workspace-runtime.ts/ }))
        .toHaveAttribute("href", repository.sourceRoot + serverPath + "#L76-L94");
      await userEvent.click(inspector.getByRole("button", { name: expected.close }));
      await expect(inspect).toHaveFocus();

      await userEvent.click(map.getByRole("radio", { name: expected.files }));
      await userEvent.type(map.getByRole("searchbox", { name: expected.fileSearch }), "workspace-runtime.ts");
      await expect(map.getByRole("link", { name: /workspace-runtime.ts/ })).toHaveAttribute("href", repository.sourceRoot + serverPath);
    },
  };
}

export const English = localizedRepository("en");
export const French = localizedRepository("fr");
export const German = localizedRepository("de");
export const Czech = localizedRepository("cs");
export const RightToLeftPreview = localizedRepository("en", true);
